# Phase 10A security implementation report

**Date:** 2026-11-27
**Scope:** local engineering implementation only.
**Status:** `PHASE 10A — ENGINEERING COMPLETE, STAGING VALIDATION REQUIRED.`
**Authority:** explicit user approval of the Phase 10A threat model, six security decisions, rate-limit thresholds, NAT policy and dedicated HMAC secret. This report does not approve production deployment, migration, provider contact, purchase, payment integration, Git remote, push or package upgrade.

## 1. Boundary preserved

- React/Vite static client, Express API and PostgreSQL/Prisma 7 remain unchanged in architecture.
- Direct-UPI recording, append-only financial records, approval workflow and existing role permissions were not changed.
- No production environment, provider, participant, Git remote, package version or live data was touched.
- A verified local development backup was taken before the forward-only migration:
  - `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-pre-migration-20261127-212717.dump`
  - SHA-256 `a8ab2157fe19bd7512dc5de1233aafef04b6720f46d0f13fcfc11672b4248c6a`
  - 106,438 bytes; `pg_restore --list` returned 259 TOC lines; hash verification passed.
- The migration was applied only to the local development database and to isolated embedded test databases.

## 2. What was implemented

### 2.1 Shared PostgreSQL login throttle

- `server/prisma/schema.prisma` adds `LoginThrottle` and `AuthSession`.
- `server/prisma/migrations/20261127220000_phase10a_security/migration.sql` is forward-only and adds only new tables/indexes/foreign key. No existing workflow table is altered.
- `server/src/middleware/security.js` replaces the process-local `Map` with `prisma.loginThrottle`:
  - `ip+email`, `ip` and `email` scopes with an atomic upsert.
  - Subjects are HMAC-SHA256 hashes using `RATE_LIMIT_HMAC_SECRET`; raw emails and IPs are not stored.
  - New rows start with `count = 1` and no active block. The atomic upsert counts each attempt; when an attempt takes a scope above its limit, that request receives `429` and the block is set. The request that reaches exactly the limit is still allowed, so five failures precede the first `429`.
  - Counts reset after the approved 15-minute window; a 429 includes `Retry-After` based on the longest still-blocked scope.
  - Successful login clears only `ip+email` and `email`; the NAT-aware `ip` counter remains.
  - Bounded pruning deletes stale rows in batches using `ctid`.
  - Check or record failure throws a generic `ThrottleUnavailableError`; login returns `503 Authentication temporarily unavailable.` and issues no cookie.
- Thresholds are the approved values:

| Scope | Failures | Window | Block |
|---|---:|---:|---:|
| `ip+email` | 5 | 15 min | 15 min |
| `ip` | 30 | 15 min | 15 min |
| `email` | 10 | 15 min | 15 min |

### 2.2 Enumeration resistance

- Missing, inactive-role, suspended and wrong-password logins all return `401 Invalid credentials` and perform a real cost-12 bcrypt comparison using a dummy hash where no usable account exists.
- Malformed login payloads are counted in the shared throttle but keep the existing `400 Invalid request` validation response, which does not depend on account existence.
- Duplicate registration returns the generic `409 Unable to complete request`. The distinct UPI duplicate message is preserved.
- Auth responses do not include `passwordHash`.

### 2.3 Session revocation and JWT hardening

- `server/src/middleware/auth.js` pins verification to `HS256` and requires a `jti`.
- Login/registration issues a random `jti`, persists an `AuthSession` row with an 8-hour expiry and signs the JWT with HS256.
- Every authenticated request re-reads identity, role and status from PostgreSQL and verifies the session row is present, unrevoked and unexpired.
- Logout revokes only the current session and clears both auth and CSRF cookies; other sessions for the same user survive.
- Suspended identities receive `403` on an otherwise valid session.

### 2.4 Session-bound CSRF

- `/api/csrf` stores a SHA-256 hash of the issued token against the current `AuthSession` when the request has a valid session.
- `csrfProtection()` still requires the double-submit cookie/header (or body `_csrf`) match, and for authenticated requests additionally requires the hash to match the current session token.
- Token rotation and cross-session rejection are covered by tests. CSRF is enabled by default; the existing test runner disables it only for isolated business-workflow suites, and dedicated enabled-mode integration tests were added.

### 2.5 Secrets, proxy trust and response headers

- `server/src/config.js` requires long, sufficiently varied `JWT_SECRET` and `RATE_LIMIT_HMAC_SECRET`, rejects equality between them, and parses `TRUST_PROXY` as `false`, `true`, a hop count, or known IP/CIDR entries. Literal `true` now requires the separate explicit confirmation `TRUST_PROXY_TRUE_CONFIRMED=true`.
- `server/src/app.js` applies `app.set('trust proxy', config.trustProxy)`.
- `/api` responses set `Cache-Control: no-store` and `Pragma: no-cache`.
- CSP uses `font-src 'self' data:` and no external font/image origins; HSTS remains production-only.
- `docs/phase10-security-env.md` records the environment contract, including key-rotation consequences.

### 2.6 Uploads and client assets

- `server/src/services/upload.js` verifies the decoded Sharp format matches the declared MIME type and rejects images wider/taller than 8,000 px or above 20,000,000 pixels before resizing to the existing 1,600 px WebP output. These numeric caps are the implementation parameters of the already-approved “pixel-bomb constrained” remediation in `docs/phase10-execution-plan.md` §5.7 item 10, not a separate policy change. They bound decompression work while preserving the unchanged 1,600 px output and existing 5 MB file limit.
- External Google Fonts links were removed from `client/index.html`; `tailwind.config.js` and `index.css` use system fonts with local symbol fallbacks.
- The external Google logo URL was replaced by self-hosted `client/public/logo.svg`.

### 2.7 Test harness and new suite

- `server/tests/run.js` uses synthetic hardcoded test-only secrets and `TRUST_PROXY=1`; these values are isolated to the test harness and are not printed as part of the test results.
- `server/tests/helpers.js` now issues cookies through the real login route so tests create persisted sessions.
- `server/tests/phase10-security.test.js` adds exactly 57 tests across shared throttling, fail-closed behaviour, enumeration resistance, sessions/JWT, session-bound CSRF, secrets/proxy and headers/uploads/CSP assets. The shared-store test issues an eight-request parallel burst across two app instances and requires exactly five `401` responses followed by three `429` responses, proving the check and increment cannot race. An enabled-CSRF login test proves failures are counted with a valid token and that tokenless requests are rejected before throttling. Two proxy-configuration tests prove literal `TRUST_PROXY=true` is rejected without explicit confirmation and accepted only with `TRUST_PROXY_TRUE_CONFIRMED=true`.

## 3. Operational requirements before staging

- Set a distinct high-entropy `RATE_LIMIT_HMAC_SECRET` in the staging environment; never reuse `JWT_SECRET`.
- Set `TRUST_PROXY` to the real known proxy hop count or exact CIDR. Leave it unset only when the API is directly exposed. Do not set `TRUST_PROXY_TRUE_CONFIRMED` unless an owner explicitly accepts literal `TRUST_PROXY=true`.
- Keep `CSRF_ENABLED` at its default `true` outside isolated tests.
- Rotating `RATE_LIMIT_HMAC_SECRET` changes every stored subject hash, effectively resetting current login counters. Rotating `JWT_SECRET` invalidates all JWTs and sessions.
- Add the dedicated `RATE_LIMIT_HMAC_SECRET` to the ignored local `server/.env` before `npm start`. The `RATE_LIMIT_HMAC_SECRET` and `TRUST_PROXY` placeholders are now present in `server/.env.example`; the exact no-print local-secret command is in `docs/phase10-security-env.md`. The test runner injects its own isolated value, so the verification gates are unaffected.
- Alert on `503 Authentication temporarily unavailable.`; it means the shared throttle store is unavailable and login is intentionally failing closed.
- Verify the self-hosted assets, no-store headers, 429 behaviour and CSRF token flow in staging with the real proxy and database.

## 4. Residual risks

- Real concurrency and proxy behaviour have not been validated outside the isolated test harness.
- Production secret management, TLS, static serving, upload volume permissions, backup automation, monitoring/on-call and rollback rehearsal remain outside Phase 10A.
- Professional security review and real staging validation are still required before any launch decision.

Final local verification numbers and log locations are recorded in `docs/phase10-security-test-evidence.md`.
