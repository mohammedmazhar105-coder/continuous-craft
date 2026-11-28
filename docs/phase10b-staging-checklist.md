# Phase 10B staging readiness checklist

**Date:** 2026-11-28
**Status:** PLANNING ONLY — every checklist item below is `NOT EXECUTED` in Phase 10B.
**Boundary:** No application code, config, `.env`, secret, migration, database, DNS, TLS, proxy, CI/CD, deployment, provider contact, purchase, commit, remote or push was changed.
**Rule:** A planning document, template or local synthetic test does not close an operational, legal or staging-validation item. Only recorded evidence from the real staging environment closes an item.

## 1. A–E work classification

| Code | Class | Use in this checklist |
|---|---|---|
| **A** | OpenCode | Prepare documents/tests/checklists; execute only future explicitly approved local work. |
| **B** | User | Decide, approve, supply owners and accept residual risks. |
| **C** | Professional | Review legal/privacy/security/CA questions. |
| **D** | Participant | Execute real UAT only; not security sign-off. |
| **E** | Paid provider | Provision and operate hosting, DNS/TLS, database, storage, monitoring or CI. |

Legend for status values: `PLANNED`, `OWNER ACTION`, `BLOCKED`, `NOT EXECUTED`. No item is marked `PASS` in Phase 10B.

## 2. Scope and release boundary

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| SC-00 | Confirm Phase 10B changed only the six approved planning documents. | A | Read-only diff listing those documents. | PLANNED |
| SC-01 | Confirm no staging/production deployment, provider contact, purchase, DNS/TLS/proxy change, migration, database change or secret generation occurred. | A + B | Session evidence and final report boundary statement. | PLANNED |
| SC-02 | Record Phase 10A status as engineering complete but staging validation required; do not claim production readiness. | A + B | `docs/phase10-security-implementation-report.md` and gate report reference. | PLANNED |
| SC-03 | Pin the exact commit/artifact selected for staging. | B | Signed or recorded release identifier; no build from an unpinned tree. | OWNER ACTION |

## 3. Owner decisions

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| OD-CHK-01 | Provider, region, process count, static hosting method and budget chosen. | B + E | Written decision and provisioned environment record. | OWNER ACTION |
| OD-CHK-02 | Final staging HTTPS origin and eventual production origin recorded. | B | Domain/origin record; `CLIENT_ORIGIN` value confirmed without secrets. | OWNER ACTION |
| OD-CHK-03 | Reverse proxy product, header forwarding, body limits and edge-limit policy recorded. | B + E | Proxy configuration evidence. | OWNER ACTION |
| OD-CHK-04 | Final `TRUST_PROXY` value selected from actual topology; no permissive value on a directly exposed API. | B + E | Topology diagram, chosen value and spoofing test result. | OWNER ACTION |
| OD-CHK-05 | Database provider, private access, TLS mode and PITR capability decided. | B + E | Provider setting evidence. | OWNER ACTION |
| OD-CHK-06 | Secret store, owners and rotation procedure decided. | B + E | Secret inventory without values; rotation runbook. | OWNER ACTION |
| OD-CHK-07 | Backup schedule, retention, RTO/RPO, encrypted destination and upload backup decided. | B + E, C review | Approved policy and alert evidence. | OWNER ACTION |
| OD-CHK-08 | Named on-call, database, security, privacy, product and infrastructure owners recorded. | B | Completed `ops/on-call-matrix.template.md` equivalent. | OWNER ACTION |
| OD-CHK-09 | Registration throttle policy decided separately; no unapproved control added. | B | Written decision. | OWNER ACTION |

## 4. Environment, build and data isolation

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| ENV-01 | Staging database is isolated from production and development. | B + E | Connection/network record; no secret value in evidence. | BLOCKED |
| ENV-02 | Staging contains synthetic users and files only, or any real-data copy has explicit B approval and C review. | B + C | Seed manifest and privacy decision. | OWNER ACTION |
| ENV-03 | Build is produced from the pinned release identifier and served as `client/dist`. | B + E | Build log and served asset manifest. | NOT EXECUTED |
| ENV-04 | Vite dev proxy is not used as the staging production-like serving path. | A checklist + B/E | Proxy and static-host evidence. | NOT EXECUTED |
| ENV-05 | Staging reset procedure exists so throttle/auth tests can be repeated without touching production. | B + A support | Reset runbook and execution record. | OWNER ACTION |

## 5. Secrets and configuration

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| CFG-01 | `DATABASE_URL`, `JWT_SECRET`, `RATE_LIMIT_HMAC_SECRET`, `CLIENT_ORIGIN`, `TRUST_PROXY`, `CSRF_ENABLED`, `NODE_ENV`, admin bootstrap and upload paths are supplied through the approved secret/config source. | B + E | Config inventory with values redacted. | OWNER ACTION |
| CFG-02 | `JWT_SECRET` and `RATE_LIMIT_HMAC_SECRET` are distinct high-entropy values. | B + E | Secret-store metadata or controlled check result; no values printed. | OWNER ACTION |
| CFG-03 | `CSRF_ENABLED` remains unset/default `true` or explicitly `true`; it is never disabled for staging sign-off. | A verification + B | Runtime config evidence and enabled-mode test results. | NOT EXECUTED |
| CFG-04 | `CLIENT_ORIGIN` is the exact HTTPS origin with no wildcard. | B | Origin record and CORS test result. | OWNER ACTION |
| CFG-05 | Local `.env` remains ignored; `server/.env.example` placeholder additions are committed with no secret values. | B | Git ignore/template check; no secret values. | TEMPLATE COMPLETE / LOCAL ENV OWNER ACTION |
| CFG-06 | Rotation consequences are recorded: `JWT_SECRET` invalidates sessions; `RATE_LIMIT_HMAC_SECRET` resets throttle counters. | B + E | Rotation runbook and rehearsal record, if attempted. | OWNER ACTION |

## 6. TLS, proxy, CORS and cookies

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| NET-01 | HTTPS is active with a valid certificate and HTTP redirects to HTTPS. | B + E | TLS check and redirect result. | NOT EXECUTED |
| NET-02 | API is not directly reachable from the internet; only the approved proxy path is public. | B + E | Network scan/proxy evidence. | NOT EXECUTED |
| NET-03 | SPA deep links return the built app. | B + E | Browser/navigation results. | NOT EXECUTED |
| NET-04 | `/api` and `/uploads` route through the proxy as designed; request-body limits are active. | B + E | Route matrix and oversized-body result. | NOT EXECUTED |
| NET-05 | Forwarded headers derive the client IP correctly; spoofed headers are rejected. | B + E | `TRUST_PROXY` test result. | NOT EXECUTED |
| NET-06 | CORS succeeds only for the exact `CLIENT_ORIGIN` with credentials. | B + A test | Browser and curl evidence. | NOT EXECUTED |
| NET-07 | Cookies are host-only, `HttpOnly`, `SameSite=Lax` and `Secure` on HTTPS; 8-hour expiry is observed. | A test + B | Header capture. | NOT EXECUTED |
| NET-08 | `/api` responses include `no-store` and `Pragma: no-cache` through the proxy. | A test + B/E | Header capture from browser and proxy path. | NOT EXECUTED |
| NET-09 | HSTS behavior for staging is the owner's recorded decision; production-only implementation is not assumed away. | B + E | Header check and decision record. | OWNER ACTION |

## 7. Database, migration and rate-limit validation

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| DB-01 | Verified backup exists before any migration or destructive staging operation. | B + E | Manifest with size, hash and dump verification. | NOT EXECUTED |
| DB-02 | `prisma migrate deploy` applies the approved migration set; `prisma migrate status` reports up to date. | B + A support | Command output with no secrets. | NOT EXECUTED |
| DB-03 | No applied migration file is edited or rewritten. | A audit + B | Diff evidence. | NOT EXECUTED |
| RL-01 | At least two independent API processes share one PostgreSQL database and the same HMAC secret. | B + E | Process/network evidence. | NOT EXECUTED |
| RL-02 | Across both processes, `ip+email` 5 failures/15 min/15 min, `ip` 30/15 min/15 min and `email` 10/15 min/15 min are verified. | A test plan + B execution | HTTP test log and DB counter evidence. | NOT EXECUTED |
| RL-03 | The 6th `ip+email` failure returns 429 with `Retry-After`; successful login clears only `ip+email` and `email`, never `ip`. | A test plan + B execution | HTTP evidence. | NOT EXECUTED |
| RL-04 | Window reset, malformed-payload counting, bounded prune and controlled key-rotation behavior are verified. | A test plan + B execution | HTTP and operational log evidence. | NOT EXECUTED |
| RL-05 | Real or controlled shared-store failure returns 503 `Authentication temporarily unavailable.` and issues no cookie. | A test plan + B execution | HTTP evidence and alert record. | NOT EXECUTED |

## 8. CSRF-enabled auth validation

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| CSRF-01 | `/api/csrf` acquisition, cookie/header matching, missing token, mismatched token, cross-session token and rotation are tested with CSRF enabled. | A test plan + B execution | Enabled-mode test log. | NOT EXECUTED |
| CSRF-02 | Login, registration, logout, session revocation, second-session survival and suspended identity are retested after the Phase 10A auth changes. | A test plan + B execution + D for UAT | HTTP/browser evidence. | NOT EXECUTED |
| CSRF-03 | Failed login and throttle behavior are tested with valid CSRF tokens; the standard suite's disabled-CSRF workaround is not used as sign-off. | A test plan + B execution | Enabled-mode throttle log. | NOT EXECUTED |
| CSRF-04 | The middleware-order effect is documented: requests lacking valid CSRF may be rejected before the login throttle sees the body. | A documentation + B acknowledgement | Test-note evidence. | NOT EXECUTED |

## 9. Uploads, private files, browser, cache and CSP

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| UP-01 | Public WebP upload succeeds through the real proxy. | A test plan + B execution | Upload result and asset metadata. | NOT EXECUTED |
| UP-02 | Non-image, SVG spoof, oversize, dimension and pixel-bomb cases are rejected. | A test plan + B execution | Rejection log. | NOT EXECUTED |
| UP-03 | Private proof has no public URL and direct static path returns 404; authorized route works. | A test plan + B execution | Negative and positive evidence. | NOT EXECUTED |
| UP-04 | Upload volume permissions and backup ownership are recorded. | B + E | Permission and backup policy evidence. | OWNER ACTION |
| BR-01 | Chrome, Edge and owner-selected additional browsers/devices complete core journeys. | A preparation + B/E access + D execution | Browser matrix with actual results. | OWNER ACTION |
| BR-02 | Self-hosted fonts and logo load without external origins or CSP console errors. | A test plan + B execution | Browser console/network capture. | NOT EXECUTED |
| CACHE-01 | No private API JSON is stored in browser, proxy or shared caches. | B + E + A test | Cache header and cache inspection evidence. | NOT EXECUTED |
| CACHE-02 | Static asset and public upload cache policies are the recorded owner decision. | B + E | Cache policy record. | OWNER ACTION |
| CSP-01 | Production-like CSP headers are observed; `style-src 'self' 'unsafe-inline'` and dev-only inline-script exceptions are recorded as residual details. | A test plan + B acknowledgement | Header capture and decision note. | NOT EXECUTED |

## 10. Backup, restore, monitoring and release

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| DR-01 | Encrypted logical backup schedule and offsite destination are operating. | B + E | Three consecutive manifests and storage listing. | OWNER ACTION |
| DR-02 | Retention, RTO/RPO and PITR capability are approved and tested. | B + E | Policy and restore-to-point evidence or accepted residual risk. | OWNER ACTION |
| DR-03 | Isolated restore drill succeeds without touching live data; upload files are also restored. | B + E, A runbook | Timed restore report. | NOT EXECUTED |
| OPS-01 | Aggregate, non-sensitive monitoring and alert routing are active. | B + E, C review | Alert sample with no personal data. | OWNER ACTION |
| OPS-02 | Named on-call contacts are reachable and alert delivery is tested. | B | Delivery evidence. | OWNER ACTION |
| CI-01 | Hosted CI runs on the pinned commit; branch/environment protection is configured. | B + E | Hosted run record. | OWNER ACTION |
| CI-02 | Deploy workflow provider steps are explicitly approved before any `dry_run: false`; Phase 10B leaves them disabled. | B + E | approval record; no Phase 10B change. | OWNER ACTION |
| REL-01 | Rollback is rehearsed and release approval names commit, migration set and decision owner. | B | Signed release/rollback record. | OWNER ACTION |

## 11. UAT and professional gates outside Phase 10B execution

| ID | Checklist item | Class | Required evidence | Status |
|---|---|---|---|---|
| UAT-01 | Synthetic staging accounts and reset procedure exist for 5 homeowners, 5 contractors and 1 administrator. | B + A support | Participant-code table and reset record. | OWNER ACTION |
| UAT-02 | Real UAT programmes are executed and signed. | D + B | Completed `docs/uat/` evidence register. | OWNER ACTION |
| UAT-03 | Firefox, Safari, physical mobile and screen-reader-user testing are performed or explicitly accepted as residual gaps. | B + E/D/C | Actual test records or signed gap acceptance. | OWNER ACTION |
| LEG-01 | Privacy, retention, fee, tax and terms decisions remain separate launch gates. | C + B | Professional approvals. | OWNER ACTION |

## 12. Final staging gate rule

Staging readiness may be assessed only when every applicable item has real evidence and every owner decision is recorded. A completed plan is **not** a completed staging validation.

**Checklist status: PLANNING ONLY — NOT EXECUTED — OWNER DECISIONS REQUIRED.**
