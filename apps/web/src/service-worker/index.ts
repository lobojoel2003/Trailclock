/// <reference lib="webworker" />
/**
 * Offline support: precache the app shell and every build asset, serve them
 * from the cache first, and never touch hub traffic (/api) or other origins.
 */
import { self } from '$app/service-worker';
import { assets, immutable } from '$app/manifest';
import { version } from '$app/env';

const CACHE = `trailclock-${version}`;
const scope = self.registration.scope;
const url = (path: string) => new URL(path.replace(/^\//, ''), scope).href;
const SHELL = url('./');
const PRECACHE = [SHELL, ...immutable.map((f) => url(f.path)), ...assets.map((f) => url(f.path))];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin !== self.location.origin || u.pathname.includes('/api/')) return;

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      if (req.mode === 'navigate') {
        // Single-page app: every route is the same shell.
        const shell = await cache.match(SHELL);
        if (shell) return shell;
        return fetch(req);
      }
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') void cache.put(req, res.clone());
      return res;
    })(),
  );
});
