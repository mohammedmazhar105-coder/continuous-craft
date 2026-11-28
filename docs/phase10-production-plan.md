# Phase 10 production infrastructure plan

**Date:** 2026-11-27
**Status:** DESIGN AND RECOMMENDATION ONLY — no host, domain, certificate, database, secret store, monitoring account, deployment or production change exists.
**Constraint:** preserve React/Vite + Node/Express + PostgreSQL/Prisma. No Kubernetes, microservices, service mesh or rewrite.

## Legend

- **Verified fact** — observed in repository or Git state.
- **Recommendation** — proposed design; not provisioned or approved.
- **Unresolved assumption** — needs owner/provider evidence or decision.
- **Classification:** `OpenCode`, `User`, `Professional`, `Participant`, `Paid provider`.

## 1. Verified architecture assessment

| Area | Verified fact | Evidence |
|---|---|---|
| Frontend | React 18 + Vite 6; production build is static `client/dist`; SPA routes use pathname and need fallback to `index.html`. | `client/package.json:12-27`, `client/dist/index.html`, `client/src/App.jsx:6-32`, `client/vite.config.js:6-13` |
| Backend | Single Node/Express process on port 4000; same-origin relative `/api` and `/uploads`; no outbound integrations. | `server/src/index.js:7-20`, `server/src/app.js:32-63`, `client/src/api.js:12-38` |
| Database | PostgreSQL via Prisma 7 with driver adapter; 6 versioned migrations including Phase 10A security tables; local schema up to date. | `server/prisma/schema.prisma`, `server/prisma/migrations/`, `docs/phase10-security-test-evidence.md` |
| Auth/session | HS256-pinned JWT with persisted `jti` in host-only `HttpOnly` cookie, `SameSite=Lax`, `Secure` in production, 8h; identity/status/session revalidated against PostgreSQL every request; logout revokes the session. | `server/src/middleware/auth.js`, `server/src/routes/auth.js` |
| CORS/CSRF | CORS exact origin via `CLIENT_ORIGIN` + credentials; double-submit CSRF cookie/header with authenticated session binding; restrictive CSP, no-store API responses and production HSTS set in app. | `server/src/app.js`, `server/src/middleware/security.js`, `server/src/config.js` |
| Uploads | Public uploads served statically; private proofs are outside public URL space and served only by authorized routes; format, size, dimension and pixel checks before WebP re-encode. | `server/src/services/upload.js`, `routes/*Projects.js`, `.gitignore:8-11` |
| Secrets | Environment-driven with strength/equality checks; real `.env` ignored; `server/.env.example` now includes the `RATE_LIMIT_HMAC_SECRET`/`TRUST_PROXY` placeholders, while real local/staging values remain owner actions. | `server/src/config.js`, `.gitignore:5-7`, `docs/phase10-security-env.md` |
| Ops state | CI/deploy workflows and ops scripts are local scaffolding; no Dockerfile, compose, proxy config, systemd unit, IaC, monitoring config or provider account. | `docs/ci-cd-and-ops-readiness.md`, `ops/README.md:1-5`, repo file inventory |
| Known code gaps | Health endpoint is static `{ok:true}`; no request IDs, structured logs, metrics, graceful shutdown or process supervision config. | `server/src/app.js`, `server/src/index.js`, `docs/monitoring-and-incidents.md` |
| Asset risk | Local Phase 10A change removed external font links and the external logo URL; system fonts and `client/public/logo.svg` are self-hosted. Production browser evidence is still required. | `server/src/middleware/security.js`, `client/index.html`, `client/src/public/PublicApp.jsx`, `client/public/logo.svg` |
| Crawler state | `client/public/robots.txt` disallows all crawlers; acceptable pre-launch, must be revisited for launch. | `client/public/robots.txt:1-2` |

## 2. Recommended topology for a controlled first launch

**Recommendation:** Option A — one small Linux VM + managed PostgreSQL + encrypted object storage for backups. This suits a single Express process, avoids cross-origin cookie/CSRF changes and keeps operations understandable.

```
Internet
   |
HTTPS 443 (Caddy automatic TLS / Nginx + Let's Encrypt)
   |
Reverse proxy on one VM
   |-- /            -> static client/dist (SPA fallback to index.html)
   |-- /uploads     -> public upload volume, read-only, no execution
   |-- /api         -> 127.0.0.1:4000 Node/Express (systemd)
   |-- security headers, body limits, edge rate limits, no-store on API
   |
Private network / TLS to managed PostgreSQL
   |
Encrypted backup object storage (DB dumps + upload snapshots)
```

### Why this fits

- Same browser origin preserves the existing relative `/api` and `/uploads` calls, host-only cookie and CSRF design.
- A single VM avoids a shared-store requirement for multiple app instances; however, the login throttle still needs a reliable store if horizontal scaling is ever enabled. See `docs/phase10-execution-plan.md`.
- Private proof files remain on a non-web-served volume and are delivered only by authorized API routes.
- Managed PostgreSQL removes local DB patching, gives provider backups/PITR options and keeps the DB off the public internet.
- No Kubernetes, no service mesh, no payment integration.

## 3. Hosting options compared

Estimates are planning ranges only, not quotes. Verify with providers before any purchase.

| Option | Topology | Estimated cost | Time | Pros | Risks / classification |
|---|---|---:|---:|---|---|
| **A. Single VM + managed PostgreSQL (recommended)** | One small VM, Caddy/Nginx, systemd Node, managed private DB, object backup storage | VM `$5–60/mo`, DB `$15–60/mo` (+ `$20–100/mo` for PITR), backups `$1–20/mo`, domain `$10–20/yr`, TLS `$0` with Let’s Encrypt | 1–2 engineering days after account approval | Simplest, one origin, no app rewrite | Requires sysadmin discipline; user + paid provider |
| B. PaaS static + Node service + managed DB | Static host/CDN, Node web service, managed DB, proxy for one origin | `$30–120/mo` typical low-traffic range | 1–3 days | Less OS management | Persistent local uploads need volume or object-storage refactor; cross-subdomain cookies/CSRF need care; user + paid provider |
| C. Two VMs + managed DB | Proxy/static VM and API VM on private network | `$40–150/mo` | 2–4 days | Clear separation | More networking, monitoring and failure modes; not needed for first pilot |
| D. Kubernetes / microservices | Not recommended | Higher | Much higher | None needed for current single monolith | Unnecessary; rejected |

## 4. Configuration requirements

| Variable / setting | Recommendation | Classification |
|---|---|---|
| `DATABASE_URL` | Managed PostgreSQL private connection string from secret store; TLS required | User + Paid provider |
| `JWT_SECRET` | Long random secret in provider secret store; owner and rotation plan recorded; rotation forces logout/re-issue | User + OpenCode procedure |
| `CLIENT_ORIGIN` | Exact final HTTPS origin; no wildcard | User decision + OpenCode config |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Bootstrap only from secret store; never committed; rotate after first login per policy | User |
| `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR` | Absolute paths on encrypted, permission-restricted volumes; private path outside web root | User/Paid provider |
| `NODE_ENV=production` | Enables secure cookies, restrictive CSP with no external origins and HSTS | OpenCode config |
| `CSRF_ENABLED` | Must remain enabled in staging/production | OpenCode verification |
| Reverse proxy | TLS, HTTP→HTTPS, SPA fallback, `/uploads` read-only, API proxy, body limits, no-store API cache, trusted proxy IP configuration | User/Paid provider + OpenCode config |
| Edge rate limit | Defence in depth for login and abuse; never the only limiter if multiple app instances | User/Paid provider |
| Secrets | Provider secret manager or protected `EnvironmentFile` with restricted permissions; no secrets in Git/CI logs | User + OpenCode checklist |

## 5. Pre-launch infrastructure acceptance checks

1. HTTPS certificate valid and auto-renewing; HTTP redirects to HTTPS.
2. `/api/health` and `/api/csrf` return 200 through the proxy; mutating requests with CSRF succeed, without CSRF fail.
3. SPA deep links such as `/homeowner` and `/admin` return the built React app without exposing source.
4. `CLIENT_ORIGIN` is the exact production origin; no wildcard or stale localhost value.
5. Public `/uploads` serves only public WebP files; private proof and ID proof paths return 404 without authorization.
6. All required security headers are present; production CSP is compatible with locally hosted fonts/assets.
7. Database accepts only private/TLS connections; `prisma migrate status` reports up to date.
8. Secrets are injected from the store; no `.env` or secret value appears in Git, CI logs or artifacts.
9. Encrypted volumes/backups exist and a restore was rehearsed in an isolated target.
10. Logs and alerts contain aggregate/non-sensitive signals only, as required by `docs/monitoring-and-incidents.md:5-19`.
11. Health/readiness, graceful shutdown and process supervision are configured for the chosen host.
12. `client/public/robots.txt` is reviewed for the launch decision (currently disallow-all).

## 6. Monitoring, logging and on-call

**Verified fact:** alert thresholds and an incident procedure are documented, but no stack, routing or named owners exist (`docs/monitoring-and-incidents.md:3,28-40,63-73`; `ops/on-call-matrix.template.md:3-12`).

**Recommendation for the pilot:**

- Uptime check on `/api/health` and public home page; no personal data in third-party systems.
- Aggregate signals: HTTP status class by route family, p95 latency, process CPU/RSS, DB connections, disk used/free, backup age/size, 401/403/429/5xx counts.
- Structured local logs with opaque request IDs; rotate and restrict access; never log cookies, JWTs, UPI IDs/references, ID proof paths or message bodies.
- Named on-call owner, database owner, security reviewer, privacy contact and release decision owner in `ops/on-call-matrix.template.md`.
- Alert route tested before launch; every role currently `NOT ASSIGNED` must be filled by the user.

## 7. Specific template defects found in read-only audit

Planning findings: the restore path and smoke-script mode defects below were corrected locally; the remaining findings are not implemented fixes.

| Finding | Evidence | Required correction before use |
|---|---|---|
| `deploy.yml` calls `./ops/scripts/smoke-test.sh`; the former non-executable mode (`100644`) is fixed to `100755` locally. | `.github/workflows/deploy.yml:83`, Git index mode | Hosted smoke run still required. |
| `restore-postgres.sh` formerly changed to `ops/../server` (`ops/server`); the path is fixed to `ops/../../server` locally. | `ops/scripts/restore-postgres.sh:35-37` | Isolated restore drill still required. |
| `backup-postgres.sh` records plaintext hash but does not verify ciphertext or sync offsite. | `ops/scripts/backup-postgres.sh:22-50` | Add offsite sync and post-upload verification. |
| `ci.yml` does not run `test:restore`, browser checks, migration dry-run or artifact upload; hosted `embedded-postgres` behaviour is unvalidated. | `.github/workflows/ci.yml:12-66`, `server/package.json:35` | Validate hosted runner and extend CI if required. |
| `allowScripts` is not a standard npm configuration and no `.npmrc` exists. | `server/package.json:42-49` | Confirm install-script policy on target platform. |
| External font/logo assets conflict with strict production CSP. | `middleware/security.js:20-33`, `client/index.html`, `PublicApp.jsx:7` | Self-host or allowlist deliberately before launch. |

## 8. Human decisions and classification

| Decision / action | Classification |
|---|---|
| Choose hosting option, provider, region and budget | User + Paid provider |
| Purchase domain, VM, database, storage and monitoring | User + Paid provider |
| Approve production topology and DNS/CORS names | User |
| Provision and configure infrastructure | User/Paid provider with OpenCode-prepared configs |
| Register data-sharing/vendor decisions and privacy review | Professional + User |
| Verify privacy/legal implications of third-party monitoring | Professional |
| Operate on-call rota and incident decisions | User |

## 9. Unresolved assumptions

- Low-traffic pilot volume fits the smallest VM/database tier.
- Provider PITR and encrypted backup features are available in the selected region.
- A one-origin proxy design is acceptable to the chosen provider.
- The current local-filesystem upload model is acceptable with a persistent encrypted volume; no object-storage refactor is assumed.
- External assets can be self-hosted without changing product behaviour.

No production readiness is claimed until the acceptance checks in section 5 have real evidence.
