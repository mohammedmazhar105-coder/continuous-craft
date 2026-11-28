# Phase 10B staging test plan

**Date:** 2026-11-28
**Status:** PLANNING ONLY — no staging test has been executed in Phase 10B.
**Boundary:** This plan does not change code, configuration, secrets, migrations, databases, DNS, TLS, proxy settings or CI/CD. It must not be used to claim staging or production readiness.
**Security rule:** CSRF remains enabled. Do not disable or weaken a control to make a test pass.

## 1. A–E work classification

| Code | Class | Use in this plan |
|---|---|---|
| **A** | OpenCode | Prepares procedures and evidence templates; executes only future explicitly approved work. |
| **B** | User | Approves environment, test window, data policy, test results and residual risks. |
| **C** | Professional | Reviews privacy/legal aspects of participant data or third-party monitoring if used. |
| **D** | Participant | Executes real UAT journeys only. |
| **E** | Paid provider | Supplies staging host, proxy, database, storage and browser/device access. |

## 2. Preconditions before any test execution

1. All required `docs/phase10b-owner-decisions.md` items related to the test are recorded by B.
2. Staging uses an isolated database and synthetic data only unless B and C explicitly approve otherwise.
3. The tested build is pinned to an exact commit/artifact.
4. A verified backup exists before migrations, resets or destructive test data changes.
5. `CSRF_ENABLED` is enabled/default `true` in the runtime under test.
6. At least two independent API processes share one PostgreSQL database and the same `RATE_LIMIT_HMAC_SECRET` for multi-process tests.
7. Test accounts include synthetic homeowner, contractor, admin and suspended-identity cases.
8. Evidence is stored with opaque IDs and contains no secrets, cookies, JWTs or private payloads.
9. Throttle tests use a reset procedure or unique synthetic subjects so other tests are not contaminated.
10. Any controlled outage or key-rotation test is explicitly approved, bounded and performed only in staging.

## 3. Evidence template

Each executed case must record: test ID, timestamp, pinned build, staging origin, process topology identifier, tester, input summary without secrets, expected result, observed result, HTTP status/headers where relevant, evidence reference, pass/fail, issue ID and retest reference.

## 4. CSRF-enabled auth and session tests

| ID | Scenario | Steps | Expected result | Class | Status |
|---|---|---|---|---|---|
| CS-01 | Token acquisition | `GET /api/csrf` through the real proxy with browser credentials. | `200`; `cc_csrf` cookie set; token available to client; no private data. | A plan + B execute | NOT EXECUTED |
| CS-02 | Login with CSRF | Obtain token, submit valid synthetic login with matching header/cookie. | Login succeeds; auth cookie set; CSRF binding persists; no token in browser storage. | A plan + B execute | NOT EXECUTED |
| CS-03 | Registration with CSRF | Obtain token, register unique synthetic account. | Registration succeeds; session created; duplicate uses generic `409 Unable to complete request` where applicable. | A plan + B execute | NOT EXECUTED |
| CS-04 | Missing/mismatched token | Repeat unsafe requests without token, with mismatched token and with body `_csrf` mismatch. | Non-2xx rejection; no state change; no auth cookie issued. | A plan + B execute | NOT EXECUTED |
| CS-05 | Cross-session token | Use token/cookie from session A against session B. | Rejected; session B state unchanged. | A plan + B execute | NOT EXECUTED |
| CS-06 | Token rotation | Request a new token after login and retry with the old token. | Old token rejected; new token accepted. | A plan + B execute | NOT EXECUTED |
| CS-07 | Logout and revocation | Log out from one session; replay its cookie; verify a second session survives. | Logged-out session rejected; auth and CSRF cookies cleared; other session unaffected. | A plan + B execute | NOT EXECUTED |
| CS-08 | Suspended identity | Suspend a synthetic user through an approved test path, then reuse a valid session. | `403` on otherwise valid session. | A plan + B execute | NOT EXECUTED |
| CS-09 | Failed login with CSRF | Send unknown, inactive, suspended and wrong-password credentials with valid CSRF. | Generic `401 Invalid credentials`; comparable bodies; no account-existence signal. | A plan + B execute | NOT EXECUTED |
| CS-10 | Malformed login with CSRF | Send an invalid schema body with a valid CSRF token. | `400 Invalid request` and throttle counter increments. | A plan + B execute | NOT EXECUTED |
| CS-11 | Middleware-order note | Repeat malformed login without a valid CSRF token. | May be rejected by CSRF before throttle counting; record this as a middleware-order limitation, not as proof that malformed payloads are uncounted. | A documentation + B acknowledgement | NOT EXECUTED |
| CS-12 | Enabled-mode throttled login | With valid CSRF, produce repeated failures and inspect 429 behavior. | 6th `ip+email` failure returns 429 with `Retry-After`; no enumeration signal. | A plan + B execute | NOT EXECUTED |
| CS-13 | Controlled throttle-store outage | In staging only, make the shared store unavailable for a bounded test. | `503 Authentication temporarily unavailable.`; no cookie/token; alert/relevant log observed. | A plan + B execute | NOT EXECUTED |
| CS-14 | CORS exact origin | Attempt credentialed requests from exact and non-exact origins. | Exact origin succeeds; others rejected; no wildcard. | A plan + B execute | NOT EXECUTED |

## 5. Multi-process shared rate-limit tests

**Requirement:** At least two independent API processes must run against one PostgreSQL database with the same `RATE_LIMIT_HMAC_SECRET`. Local Phase 10A evidence used two Express instances in one Node process and is not sufficient for staging sign-off.

| ID | Scenario | Steps | Expected result | Class | Status |
|---|---|---|---|---|---|
| MP-01 | Topology proof | Record separate process IDs/ports/hosts and shared DB identifier without secrets. | Independence and shared database are demonstrable. | B + E | NOT EXECUTED |
| MP-02 | Cross-process `ip+email` burst | From one client IP and one email, issue eight concurrent invalid logins split across both processes with valid CSRF. | Exactly five `401` then three `429`; counters shared; no process-local bypass. | A plan + B execute | NOT EXECUTED |
| MP-03 | `ip` spray limit | Use one IP and many synthetic emails across both processes. | 30 failures/15 min scope enforced with 15 min block. | A plan + B execute | NOT EXECUTED |
| MP-04 | `email` spray limit | Use one email across many synthetic source IPs or approved proxy subjects. | 10 failures/15 min scope enforced with 15 min block. | A plan + B execute | NOT EXECUTED |
| MP-05 | Success-clear rules | After blocks/retries, complete a successful login for the subject. | `ip+email` and `email` clear; `ip` counter remains for NAT-aware protection. | A plan + B execute | NOT EXECUTED |
| MP-06 | Window reset and `Retry-After` | Observe block response and retry after the recorded window. | `Retry-After` present on 429; longest active block governs; counts reset after 15 min. | A plan + B execute | NOT EXECUTED |
| MP-07 | Bounded pruning | Generate stale rows under an approved test setup and observe cleanup. | Cleanup is bounded and does not block login. | A plan + B execute | NOT EXECUTED |
| MP-08 | Key rotation behavior | With B approval, rotate `RATE_LIMIT_HMAC_SECRET` in staging. | Effective counters reset because subjects are rehashed; rotation logged; no secret printed. | B + E | NOT EXECUTED |
| MP-09 | Fail-closed across processes | Repeat controlled store outage against both processes. | Both return generic 503 and issue no cookie. | A plan + B execute | NOT EXECUTED |

## 6. Proxy, HTTPS, CORS and forwarding tests

| ID | Scenario | Expected result | Class | Status |
|---|---|---|---|---|
| PX-01 | Direct API access | Direct API endpoint is not publicly reachable if the approved topology is proxy-only. | B + E | NOT EXECUTED |
| PX-02 | HTTPS redirect | HTTP redirects to HTTPS; certificate is valid. | B + E | NOT EXECUTED |
| PX-03 | Trusted proxy client IP | With the recorded `TRUST_PROXY` value, throttling derives the intended client IP. | B + E, A verifies | NOT EXECUTED |
| PX-04 | Spoofed forwarded headers | Client-supplied `X-Forwarded-For` cannot bypass IP throttling or impersonate a trusted proxy. | B + E, A verifies | NOT EXECUTED |
| PX-05 | Body limits | Oversized JSON/multipart requests are rejected by proxy/application as designed. | B + E | NOT EXECUTED |
| PX-06 | SPA fallback | Deep links return the React app, not 404 or source files. | B + E | NOT EXECUTED |
| PX-07 | Cookie flags | Host-only, `HttpOnly`, `SameSite=Lax`, `Secure` on HTTPS, 8-hour expiry. | A verifies + B | NOT EXECUTED |
| PX-08 | HSTS/CSP/no-store headers | Headers match the owner's staging decision; `/api` is `no-store` through the proxy. | A verifies + B/E | NOT EXECUTED |

## 7. Browser, cache and CSP validation

| ID | Scenario | Expected result | Class | Status |
|---|---|---|---|---|
| BR-01 | Core role journeys in Chrome and Edge | Synthetic homeowner, contractor and admin journeys complete. | A preparation + B execution | NOT EXECUTED |
| BR-02 | Owner-selected additional browsers/devices | Firefox, Safari, physical mobile and screen-reader results are real or residual gaps are signed. | B + E/D/C | OWNER ACTION |
| BR-03 | Mobile/responsive check | No horizontal overflow or broken forms at owner-selected viewports. | A preparation + D/B execution | NOT EXECUTED |
| BR-04 | Self-hosted assets | Fonts and logo load from the approved origin; no external font/image origins are required. | A verifies + B | NOT EXECUTED |
| BR-05 | CSP console/network capture | No CSP violations in core journeys; residual `style-src 'self' 'unsafe-inline'` and dev inline-script exception are recorded. | A verifies + B | NOT EXECUTED |
| CA-01 | Private response caching | Browser, proxy and shared cache inspection shows no cached private `/api` JSON. | B + E + A verifies | NOT EXECUTED |
| CA-02 | Static/upload caching | Hashed assets and public `/uploads` obey the owner-approved cache policy; private proofs are never cached publicly. | B + E | OWNER ACTION |

## 8. Upload and private-file tests

| ID | Scenario | Expected result | Class | Status |
|---|---|---|---|---|
| UP-01 | Valid image | JPG/PNG/WebP within 5 MB and dimension/pixel caps is processed to WebP and served from public path if applicable. | A plan + B execute | NOT EXECUTED |
| UP-02 | Rejected formats | Non-image, SVG spoof, MIME/decoded-format mismatch and multi-file cases are rejected. | A plan + B execute | NOT EXECUTED |
| UP-03 | Resource exhaustion inputs | Over 5 MB, over 8,000 px per side and over 20,000,000 pixels are rejected before resize. | A plan + B execute | NOT EXECUTED |
| UP-04 | Private proof boundary | Direct static access to private proof path returns 404; authorized party/admin route works where applicable. | A plan + B execute | NOT EXECUTED |
| UP-05 | Volume permissions | Upload directories are writable only by the service account and private path is outside web root. | B + E | NOT EXECUTED |

## 9. Backup/restore and monitoring smoke

| ID | Scenario | Expected result | Class | Status |
|---|---|---|---|---|
| DR-01 | Pre-change backup manifest | Backup has size, SHA-256, `PGDMP` magic, TOC count and offsite record. | B + E | NOT EXECUTED |
| DR-02 | Isolated restore drill | Restore succeeds into an isolated restore database; migrations up to date; no live data touched. | B + E, A runbook | NOT EXECUTED |
| DR-03 | Upload file restore | Public/private upload files restore to an isolated location with hash/count verification. | B + E | NOT EXECUTED |
| OPS-01 | Health/CSRF smoke | `/api/health` and `/api/csrf` return 200 through the proxy. | A plan + B execute | NOT EXECUTED |
| OPS-02 | Alert payload review | Alerts contain aggregate counters only; no personal or sensitive data. | B + E, C review | NOT EXECUTED |
| OPS-03 | 503 alert path | Controlled fail-closed event produces the expected operational signal without exposing user data. | B + E | NOT EXECUTED |

## 10. Test-result decision rule

A scenario is closed only with real staging evidence. A local synthetic test, template or unchecked plan does not close it. Any failure that requires weakening CSRF, disabling security headers or bypassing the shared throttle is a failed test and must be escalated to B for an approved design decision.

**Staging test-plan status: PLANNING ONLY — NOT EXECUTED — OWNER DECISIONS REQUIRED.**
