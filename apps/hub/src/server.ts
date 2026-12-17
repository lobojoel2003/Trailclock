import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { timingSafeEqual } from 'node:crypto';
import { createGunzip, gzipSync } from 'node:zlib';
import {
  RACE_RE,
  SyncError,
  createBundle,
  decodeMessages,
  handleSyncRequest,
  materialize,
  type EventStore,
} from '@trailclock/sync';

export interface HubOptions {
  store: EventStore;
  /** Shared race token. When set, every /api route except /api/health requires it. */
  token?: string;
  /** Directory holding the built web app. */
  staticDir?: string;
  /** Allowed CORS origins (`*` for any). */
  corsOrigins?: string[];
  version: { version: string; build: string; commit: string };
  maxBodyBytes?: number;
  log?: (line: string) => void;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function tokenMatches(expected: string, header: string | undefined): boolean {
  const given = header?.startsWith('Bearer ') ? header.slice(7) : '';
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const encoding = (req.headers['content-encoding'] ?? '').toLowerCase();
  if (encoding && encoding !== 'gzip' && encoding !== 'identity')
    throw new HttpError(415, 'Unsupported content encoding.');
  const source = encoding === 'gzip' ? req.pipe(createGunzip()) : req;
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of source) {
      size += (chunk as Buffer).length;
      if (size > limit) throw new HttpError(413, 'Request body too large.');
      chunks.push(chunk as Buffer);
    }
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, 'Could not read the request body.');
  }
  return Buffer.concat(chunks);
}

function send(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  let payload: Buffer = Buffer.from(text);
  const out: Record<string, string> = {
    'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...headers,
  };
  if (payload.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    payload = gzipSync(payload);
    out['content-encoding'] = 'gzip';
    out.vary = 'accept-encoding';
  }
  out['content-length'] = String(payload.length);
  res.writeHead(status, out);
  res.end(payload);
}

/** Create the hub's HTTP server (not yet listening). */
export function createHubServer(opts: HubOptions): Server {
  const { store } = opts;
  const limit = opts.maxBodyBytes ?? 10 * 1024 * 1024;
  const log = opts.log ?? (() => undefined);
  const staticRoot = opts.staticDir && existsSync(opts.staticDir) ? resolve(opts.staticDir) : undefined;
  const cors = opts.corsOrigins ?? [];

  const requireAuth = (req: IncomingMessage) => {
    if (opts.token && !tokenMatches(opts.token, req.headers.authorization)) {
      throw new HttpError(401, 'Unauthorized: check the race token.');
    }
  };

  async function raceConfig(race: string) {
    const state = materialize(race, await store.events(race));
    if (!state.config) throw new HttpError(404, `Race "${race}" has no configuration on this hub yet.`);
    return state.config;
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const path = url.pathname;
    if (path === '/api/health' && req.method === 'GET') {
      return send(req, res, 200, { ok: true, ...opts.version, time: Date.now() });
    }
    requireAuth(req);
    if (path === '/api/races' && req.method === 'GET') {
      return send(req, res, 200, { races: await store.races() });
    }
    if (path === '/api/sync' && req.method === 'POST') {
      const body = await readBody(req, limit);
      let json: unknown;
      try {
        json = JSON.parse(body.toString('utf8'));
      } catch {
        throw new HttpError(400, 'Request body must be JSON.');
      }
      const reply = await handleSyncRequest(store, json);
      if (reply.accepted || reply.events.length) {
        log(
          `sync ${reply.race}: +${reply.accepted} in, ${reply.events.length} out${reply.rejected.length ? `, ${reply.rejected.length} rejected` : ''}`,
        );
      }
      return send(req, res, 200, reply);
    }
    if (path === '/api/messages' && req.method === 'POST') {
      const race = url.searchParams.get('race') ?? '';
      if (!RACE_RE.test(race)) throw new HttpError(400, 'Pass ?race=<race id>.');
      const text = (await readBody(req, 256 * 1024)).toString('utf8');
      const decoded = decodeMessages(text, await raceConfig(race));
      const inserted = await store.insert(decoded.events);
      log(`messages ${race}: ${decoded.messages} message(s), +${inserted.length} event(s)`);
      return send(req, res, 200, {
        messages: decoded.messages,
        events: decoded.events.length,
        inserted: inserted.length,
        errors: decoded.errors,
      });
    }
    const exportMatch = /^\/api\/races\/([a-z0-9-]+)\/export$/.exec(path);
    if (exportMatch && req.method === 'GET') {
      const race = exportMatch[1]!;
      if (!RACE_RE.test(race)) throw new HttpError(400, 'Invalid race id.');
      const events = await store.events(race);
      if (!events.length) throw new HttpError(404, 'Unknown race.');
      return send(req, res, 200, createBundle(race, events, { node: 'hub', label: 'Trailclock hub' }), {
        'content-disposition': `attachment; filename="${race}.trailclock.json"`,
      });
    }
    throw new HttpError(404, 'Not found.');
  }

  function serveStatic(req: IncomingMessage, res: ServerResponse, url: URL): void {
    if (!staticRoot) {
      return send(req, res, 404, 'The web app is not installed on this hub. API is at /api.');
    }
    let rel: string;
    try {
      rel = decodeURIComponent(url.pathname);
    } catch {
      return send(req, res, 400, 'Bad path.');
    }
    const target = normalize(join(staticRoot, rel));
    if (target !== staticRoot && !target.startsWith(staticRoot + sep)) return send(req, res, 403, 'Forbidden.');
    let file = target;
    if (!existsSync(file) || statSync(file).isDirectory()) {
      const index = join(file, 'index.html');
      if (existsSync(index)) file = index;
      else if (existsSync(`${file}.html`)) file = `${file}.html`;
      else file = join(staticRoot, existsSync(join(staticRoot, '200.html')) ? '200.html' : 'index.html');
    }
    if (!existsSync(file)) return send(req, res, 404, 'Not found.');
    const type = MIME[extname(file)] ?? 'application/octet-stream';
    const immutable = rel.includes('/_app/immutable/');
    const headers: Record<string, string> = {
      'content-type': type,
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
      'content-length': String(statSync(file).size),
    };
    if (rel.endsWith('service-worker.js')) headers['service-worker-allowed'] = '/';
    res.writeHead(200, headers);
    if (req.method === 'HEAD') return void res.end();
    createReadStream(file).pipe(res);
  }

  return createServer(async (req, res) => {
    const started = Date.now();
    res.setHeader('x-content-type-options', 'nosniff');
    res.setHeader('referrer-policy', 'no-referrer');
    res.setHeader('x-frame-options', 'DENY');
    const url = new URL(req.url ?? '/', 'http://hub.local');
    const origin = req.headers.origin;
    if (origin && url.pathname.startsWith('/api/') && (cors.includes('*') || cors.includes(origin))) {
      res.setHeader('access-control-allow-origin', cors.includes('*') ? '*' : origin);
      res.setHeader('access-control-allow-headers', 'authorization, content-type, content-encoding');
      res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
      res.setHeader('access-control-max-age', '86400');
      res.setHeader('vary', 'origin');
    }
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return void res.end();
      }
      if (url.pathname.startsWith('/api/')) await api(req, res, url);
      else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
      else send(req, res, 405, { error: 'Method not allowed.' });
    } catch (err) {
      const status = err instanceof HttpError || err instanceof SyncError ? (err.status ?? 400) : 500;
      if (status >= 500) log(`error ${req.method} ${url.pathname}: ${(err as Error).stack ?? err}`);
      if (!res.headersSent)
        send(req, res, status, { error: status >= 500 ? 'Internal error.' : (err as Error).message });
      else res.end();
    } finally {
      if (url.pathname.startsWith('/api/') && url.pathname !== '/api/health') {
        log(`${req.method} ${url.pathname} ${res.statusCode} ${Date.now() - started}ms`);
      }
    }
  });
}
