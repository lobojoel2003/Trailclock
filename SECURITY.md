# Security policy

## Supported versions

Security fixes are made for the latest release.

## Reporting a vulnerability

Please report vulnerabilities privately through
[GitHub security advisories](https://github.com/lobojoel2003/Trailclock/security/advisories/new), not in public issues.
Include the version and build (shown on the app's **Sync** page or at `/api/health`), what an attacker could do, and
steps to reproduce. You can expect a first answer within a week.

## Running a hub safely

- Always set `TRAILCLOCK_TOKEN` to a long random secret, and share it only with race officials and checkers.
- Serve the hub over HTTPS (for example behind Caddy or nginx) whenever it is reachable from the internet.
- Allow browser access from other origins (`TRAILCLOCK_CORS_ORIGINS`) only for sites you trust.
- Back up the data directory (`/data` in the container): it holds the race log.
