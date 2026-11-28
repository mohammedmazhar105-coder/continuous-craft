# Phase 10B staging architecture plan

**Date:** 2026-11-28
**Status:** PLANNING ONLY — staging plan complete; staging environment not provisioned, validated or approved.
**Boundary:** This document does not change application code, configuration, `.env` files, secrets, migrations, databases, DNS, TLS, proxy settings, CI/CD, remotes, deployments or production systems. No provider was contacted and no purchase was made.
**Authority:** Phase 10A approved security decisions and final audit decision `A. FINAL HANDOFF VERIFIED — READY FOR STAGING PREPARATION.` This document does not grant staging or production readiness.

## 1. A–E work classification

| Code | Class | Phase 10B meaning |
|---|---|---|
| **A** | OpenCode | Prepares read-only plans, checklists, test procedures and evidence templates only. No external change. |
| **B** | User | Owner makes all topology, domain, provider, budget, secret, release and risk-acceptance decisions. |
| **C** | Professional | Legal, privacy, security or CA reviewer approves professional questions such as upload retention and third-party data flows. |
| **D** | Participant | Real homeowner/contractor/admin user for UAT only; not a security sign-off. |
| **E** | Paid provider | Supplies hosting, DNS/TLS, managed database, storage, monitoring or CI account after owner approval. |

## 2. Verified Phase 10A baseline

| Fact | Evidence |
|---|---|
| Local engineering status is `PHASE 10A — ENGINEERING COMPLETE, STAGING VALIDATION REQUIRED.` | `docs/phase10-security-implementation-report.md:5` |
| Final server suite: 120 tests, 120 pass, 0 fail, 37 suites. | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-green-concurrency2.log` |
| Final client suite: 24/24 passed; Vite build succeeded. | `cc-phase10a-client-tests-final2.log`, `cc-phase10a-client-build-final2.log` |
| Local schema has 6 migrations applied and reports up to date. | `docs/phase10-security-test-evidence.md:18` |
| Local pre-migration backup was verified before the Phase 10A migration. | `docs/phase10-security-implementation-report.md:13-16` |
| Login throttling is shared through PostgreSQL; the local eight-request concurrency test used two Express instances in one Node process. | `docs/phase10-security-implementation-report.md:21-39`, `:80` |
| CSRF is enabled by default, but standard business suites disable it; staging must test the enabled path. | `docs/phase10-blocker-register.md:39` |
| No staging environment, production environment, proxy, TLS endpoint, hosted CI run or named on-call owner exists. | `docs/phase10-blocker-register.md`, `docs/ci-cd-and-ops-readiness.md`, `ops/on-call-matrix.template.md` |

## 3. Reference topology — not a selected deployment

The following is a **planning reference only**. It is not a final provider, domain, cost or topology decision.

```text
Internet
   |
   | HTTPS :443 — certificate, renewal and DNS are owner/provider decisions
   v
Reverse proxy / edge boundary
   |  TLS termination, HTTP->HTTPS, SPA fallback, /api proxy,
   |  /uploads read-only static serving, body limits,
   |  no-store API responses, controlled forwarded headers
   |
   +--> Static client: built client/dist, same browser origin
   |
   v
Private application network
   |
   +--> API process A :4000
   +--> API process B :4000   (validation topology: at least two independent
   |                           processes sharing one PostgreSQL database)
   v
Private PostgreSQL database
   |  no public listener, TLS/private network per owner decision
   v
Encrypted backup destination and persistent upload storage
      public uploads: only processed WebP under the static /uploads path
      private proofs: outside web root, served only by authorized routes
```

**Classification:** A prepared this reference. B/E choose and provision the actual staging topology. The final process count, static hosting method, provider and domain remain undecided.

For rate-limit validation, staging must be capable of running **at least two independent API processes** against one PostgreSQL database and the same `RATE_LIMIT_HMAC_SECRET`. This may be a temporary staging validation topology even if the eventually approved production process count differs.

## 4. Network boundaries

| Boundary | Required control | Evidence to collect in staging | Owner class |
|---|---|---|---|
| Internet → reverse proxy | HTTPS only after owner decision; HTTP redirect; certificate renewal; no direct API exposure. | TLS details, redirect result, proxy config evidence without secrets. | B + E |
| Proxy → static client | Serve `client/dist` with SPA fallback; do not expose source or server files. | Deep-link checks such as `/homeowner`, `/contractor`, `/admin`; asset responses. | B + E, A prepares checks |
| Proxy → API | Forward `/api` and `/uploads` as decided; body limits; preserve only trusted forwarded headers; keep private responses uncached. | Route matrix, header capture, body-limit result, no-store verification. | B + E, A prepares checks |
| API → PostgreSQL | Private connection; no public listener; TLS if provider/owner requires; one shared staging database for multi-process tests. | Network evidence, migration status, shared-counter test result. | B + E |
| API → upload storage | Public WebP path separated from private ID/milestone proofs; private path outside web root; OS permissions restricted to service account. | Directory permissions, direct-path 404, authorized-download result. | B + E |
| Database/uploads → backup storage | Encrypted, access-controlled, owner-approved retention and offsite location. | Manifest, encryption evidence, retention setting, restore drill report. | B + E, C reviews privacy |
| Application → monitoring | Aggregate, non-sensitive counters only; no personal data, cookies, JWTs, UPI IDs or proof paths in third-party systems. | Alert payload samples and data-flow review. | B + E, C if third party |

## 5. Reverse proxy and `TRUST_PROXY`

No final `TRUST_PROXY` value is selected in Phase 10B.

- With no trusted reverse proxy and a directly internet-exposed API, leave `TRUST_PROXY` unset or `false`. A permissive value must not be used in that layout.
- With one known reverse proxy, the owner/provider must choose either a hop count such as a verified numeric value or the proxy's exact IP/CIDR list. The number `1` is only an example, not an approved value.
- `TRUST_PROXY=true` must not be used when the API is directly internet-exposed. It is now rejected unless `TRUST_PROXY_TRUE_CONFIRMED=true`, and it remains a parser-supported option, not a staging default.
- The proxy must normalize or overwrite forwarded headers so a client cannot spoof a trusted internal address.
- Staging evidence must show correct client-IP derivation through the real proxy and rejection of untrusted spoofed `X-Forwarded-For` input.
- Edge rate limiting, if used, is defence in depth only. The PostgreSQL-backed application throttle remains authoritative.

**Decision owner:** B with E configuration evidence. **A role:** prepare checklist and tests only.

## 6. HTTPS, cookies, CORS and domains

| Item | Planning requirement | Decision status |
|---|---|---|
| Browser origin | Exact HTTPS origin for `CLIENT_ORIGIN`; no wildcard, stale localhost value or cross-subdomain cookie split. | Undecided: B/E |
| Cookies | Host-only, `HttpOnly`, `SameSite=Lax`; `Secure` when the scheme is HTTPS/production-like; 8-hour expiry. | Implemented locally; staging verification required |
| CSRF | `CSRF_ENABLED` remains at its default `true` in staging and production. It must not be weakened to make tests pass. | Requirement fixed by approved Phase 10A decision |
| CORS | Exact origin with credentials; no permissive wildcard. | Undecided origin; B |
| HSTS | Production-only behavior is currently implemented; staging behavior follows the owner's TLS decision. | Undecided for staging; B/E |
| API cache | `/api` responses send `no-store` and `Pragma: no-cache`; proxy must not override with private-response caching. | Implemented locally; staging verification required |
| Static/upload cache | Cache lifetimes for hashed assets and public `/uploads` are owner/provider decisions; private responses must never enter a shared cache. | Undecided; B/E |

## 7. Secret storage plan

No secret was generated, printed, read from the real `.env`, committed or sent to a provider in Phase 10B.

| Variable | Requirement | Owner action |
|---|---|---|
| `DATABASE_URL` | Private staging PostgreSQL URL; never logged. | B/E inject from approved secret source. |
| `JWT_SECRET` | Long, high-entropy, distinct value; rotation invalidates all JWTs/sessions. | B/E store and own rotation. |
| `RATE_LIMIT_HMAC_SECRET` | Dedicated high-entropy value, distinct from `JWT_SECRET`; rotation resets effective throttle counters. | B adds to ignored local `server/.env`; B/E set in staging store. |
| `TRUST_PROXY` | Value derived from actual proxy topology; no final value selected here. | B/E choose after topology evidence. |
| `CSRF_ENABLED` | Leave enabled outside isolated test harnesses. | A verifies checklist; B approves. |
| `CLIENT_ORIGIN` | Exact final browser origin. | B decides. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | Bootstrap only; never committed; follow owner rotation policy. | B/E supply through secret store. |
| `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR` | Absolute, permission-restricted paths; private path outside static root. | B/E choose persistent storage. |

Known owner action from Phase 10A: the `RATE_LIMIT_HMAC_SECRET` and `TRUST_PROXY` placeholders are now present in `server/.env.example`; the dedicated real secret must still be added to ignored `server/.env` before any future local `npm start`. Exact non-printing guidance is recorded in `docs/phase10-security-env.md`; Phase 10B does not edit the real `.env`.

## 8. Photo and private-file storage

- Only processed public WebP files may be served through the static `/uploads` route.
- ID proofs and milestone/private proofs must remain outside the public URL space and be reachable only through role/party-authorized application routes.
- The existing application enforces JPG/PNG/WebP, 5 MB, decoded-format/MIME agreement, 8,000 px per side and 20,000,000 pixels before producing 1,600 px WebP output. These are already-approved remediation parameters, not new Phase 10B policy.
- Upload volume ownership, mount path, encryption, snapshot/object backup, retention and deletion require B/E decision and C review where personal documents are involved.
- No object-storage refactor is assumed. If the selected host cannot provide a persistent private volume, B/E must decide whether to revise the staging topology in a later approved change.

## 9. Staging data and migration boundary

- Staging must use an isolated database and synthetic users only. Production data must not be copied into staging without explicit B approval and C privacy review.
- Before any future migration in staging, take and verify a database backup.
- Apply migrations with the approved project procedure (`prisma migrate deploy`), then verify `prisma migrate status` reports up to date.
- Phase 10B performs no migration, seed, reset or database connection.

## 10. Open architecture decisions

All of the following remain owner actions; see `docs/phase10b-owner-decisions.md`:

1. Hosting provider, region, process count and budget.
2. Final staging and eventual production domain/subdomain names.
3. Static client hosting method and same-origin layout.
4. Reverse proxy product, forwarded-header behavior and body limits.
5. Final `TRUST_PROXY` value derived from the real topology.
6. Database provider, private network/TLS mode and PITR capability.
7. Secret store, owners and rotation procedure.
8. Public/private upload persistence, permissions, backup and retention.
9. Backup schedule, retention, RTO/RPO and restore-test cadence.
10. Monitoring, alert routing and named on-call ownership.

## 11. Phase 10B conclusion

This document defines the staging architecture constraints and evidence requirements. It does not establish that a staging environment exists or that it is ready. Staging execution begins only after the owner decisions in `docs/phase10b-owner-decisions.md` are recorded.

**Phase 10B architecture status: PLANNING REFERENCE ONLY — OWNER DECISIONS REQUIRED.**
