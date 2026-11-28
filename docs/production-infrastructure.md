# Production infrastructure runbook (design only)

**Status:** proposed configuration. Nothing in this document has been deployed, purchased, provisioned or validated.

## Target topology

```
Internet
   |
HTTPS :443
   |
Reverse proxy (TLS termination, security headers, body-size limit, static uploads)
   |
Node/Express API :4000 (private network only)
   |
PostgreSQL (private network, encrypted at rest, daily logical backups + PITR if available)
```

The React/Vite build is static output (`client/dist`). It may be served by the same reverse proxy or an object store with cache controls; it must not depend on Node in production. The API must not be exposed directly to the internet.

## Required environment

Server environment (secrets supplied by a secret manager, never committed):

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection URL |
| `JWT_SECRET` | Session signing secret; rotate only with a controlled logout/re-issue plan |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, optional `ADMIN_NAME` | First-admin bootstrap only; bootstrap is non-elevating and never rewrites an existing account |
| `CLIENT_ORIGIN` | Exact browser origin for CORS |
| `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR` | Absolute storage paths outside the web root; private path must not be served publicly |
| `CSRF_ENABLED` | Defaults to enabled; set to `false` only for controlled test harnesses |
| `NODE_ENV=production` | Enables secure cookies, a restrictive CSP with no external font/image origins, and HSTS header |

`server/.env` is for local development only. Production secrets must come from the platform secret store.

## Reverse proxy responsibilities

- TLS 1.2+ with certificate renewal; redirect HTTP to HTTPS.
- Forward `/api` to the Node service; serve `/uploads` read-only from the public upload directory.
- Do **not** expose `server/private-uploads` or any identity-proof path.
- Limit request bodies for JSON and multipart uploads; application already rejects images over 5 MB.
- Set `Cache-Control: no-store` on authenticated API responses; avoid caching private JSON.
- Preserve `X-Forwarded-For` only from trusted proxies; login throttling uses the client IP.
- Add rate limits at the edge as defence in depth; application login throttling is in-memory and per-process.

## Database

- Private subnet/security group; no public listener.
- Logical backup: `pg_dump -Fc` at least daily, retained 30 days, stored encrypted with restricted access.
- Enable PITR/WAL archiving if the provider supports it; otherwise record the limitation as a residual risk.
- Restore must be tested in an isolated cluster before every launch and at least quarterly.
- Apply migrations with `npx prisma migrate deploy`, then `npx prisma generate`; never edit applied migration files.

## Storage

- Public upload directory contains only processed public WebP images.
- Private upload directory contains ID proofs and milestone proofs; no static route may serve it.
- Mount both on encrypted volumes with backups/snapshot policy.
- Restrict OS permissions to the service account.
- Retain and delete according to the privacy policy once professional review defines periods.

## Operational checks before traffic

1. `GET /api/health` returns 200 from the proxy.
2. `GET /api/csrf` sets `cc_csrf` and returns a token; browser mutating requests include `x-csrf-token`.
3. Login failure 6 returns 429 and does not reveal whether the account exists.
4. Security headers are present on API responses.
5. Public contractor detail omits phone, UPI, Udyam, ID proof, references and admin notes.
6. Private proof URL is not directly retrievable.
7. Database migration status reports up to date.
8. A backup restore test passes in an isolated cluster.
9. Logs and monitoring contain no private payloads or third-party personal data.
10. Rollback procedure has been rehearsed with explicit approval.

## Known production gaps

- No real proxy, TLS certificate, firewall, secret manager, managed database, volume snapshot or monitoring stack has been configured.
- Application rate limiting is process-local; multiple instances require edge coordination.
- No load test has been run against representative production infrastructure.
- No deployment or infrastructure change has been performed in this work.
