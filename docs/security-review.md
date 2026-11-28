# OWASP-aligned security review

**Date:** 2026-11-27
**Scope:** source and API-level review of `server/` and the client API wrapper.
**Limitation:** this is an internal review, not a professional penetration test. Launch remains blocked until the high findings below are resolved or formally accepted by an authorized owner.

## Summary

| Area | Status | Evidence / note |
|---|---|---|
| Broken access control | PASS (tested) | Role middleware, homeowner/contractor isolation, private proof routes, wrong-role and missing-session tests; final Phase 10A run 120/120 server tests. |
| Authentication | PASS locally; staging validation required | bcrypt cost 12 with uniform failure work; JWT pinned to HS256; identity/status and session row revalidated against PostgreSQL every request. Shared three-scope PostgreSQL throttle replaces the in-process limiter. |
| Session cookies | PASS locally | `HttpOnly`, `SameSite=Lax`, `Secure` in production, 8-hour expiry. Logout now revokes the server-side `jti` session; other sessions survive. No tokens in browser storage. |
| CSRF | PASS locally; staging validation required | Double-submit cookie + `x-csrf-token` (or body `_csrf`) on unsafe methods; authenticated tokens are bound to and rotatable within the current session. Dedicated enabled-mode integration tests exist; business-workflow harnesses still disable it intentionally. |
| Injection | PASS (tested) | Prisma parameterized queries; strict Zod schemas; CSP; no raw SQL from user input except controlled test teardown. |
| Sensitive data exposure | PASS (tested) | Public contractor serializers omit phone, UPI, Udyam, ID proof, references and admin notes; proof DTO omits storage path. No third-party monitoring configured. |
| Cryptography | PARTIAL | Password hashing and HS256-pinned signing present; TLS/HSTS depend on undeployed production proxy. No production secrets are committed; `tests/run.js` injects isolated test-only values. |
| Security misconfiguration | BLOCKED | Headers and a restrictive production CSP with no external font/image origins implemented; no validated production proxy, TLS, firewall, secret manager or static-serving rules. |
| Vulnerable components | PASS (audited) | Phase 9 final `npm audit`: server 0 vulnerabilities; client 0 vulnerabilities. Prisma 7.10.1, `effect 3.22.5`, `sharp 0.35.5`, `zod 4.6.7` and `vitest 5.1.2` are installed with full regression green. |
| Integrity / audit | PASS (tested) | Append-only audit/status triggers; payment/fee records immutable; contractor confirmation is additive. |
| Logging & monitoring | BLOCKED | Procedures drafted; no operational log aggregation, alerts or assigned on-call contacts. |
| SSRF / outbound calls | N/A | No outbound HTTP, webhook, SMS, email or payment API integration found. |
| Business logic abuse | PARTIAL | Duplicate UPI reference rejected, issue freeze enforced, agreement snapshots immutable. Real fee/dispute abuse cases require business review. |

## High findings and launch disposition

| ID | Finding | Severity | Disposition |
|---|---|---|---|
| SEC-001 | `prisma`/`@prisma/config`/`deepmerge-ts`/`effect` advisories | High | RESOLVED. Prisma 7.10.1, `@prisma/config` 7.10.1, `deepmerge-ts` 8.0.2 and pinned `effect` 3.22.5; server audit 0. |
| SEC-002 | `sharp` libvips/libheif/librsvg advisories | High | RESOLVED. `sharp` 0.35.5 installed and image-pipeline tests passed. |
| SEC-003 | `zod` constrained-collection memory exhaustion | High | RESOLVED. `zod` 4.6.7 installed; Zod 4 API migration and partial-update regression fixed; 66/66 server tests pass. |
| SEC-004 | No validated production HTTPS/reverse-proxy/static-serving configuration | High | BLOCKS LAUNCH. Design exists in `docs/production-infrastructure.md`; not deployed. |
| SEC-005 | No assigned on-call, monitoring or alerting | High | BLOCKS LAUNCH. Procedure exists; contacts and systems absent. |
| SEC-006 | Admin bootstrap previously used upsert semantics | High | RESOLVED. Now create-only; regression test confirms no elevation/rewrite. |
| SEC-007 | No CSRF protection | High | RESOLVED. Double-submit token implemented and tested. |
| SEC-008 | No login throttling / security headers | Medium | RESOLVED locally. Shared PostgreSQL limiter, three approved scopes, fail-closed outage behaviour and hardened headers are implemented; staging/proxy validation still required. |
| SEC-010 | Per-process throttle, unpinned JWT algorithm, no session revocation, weak-secret acceptance | High | RESOLVED locally by Phase 10A. HS256 pinning, `jti` sessions with logout revocation, secret policy and shared HMAC-seeded counters are implemented; see `docs/phase10-security-implementation-report.md`. |
| SEC-009 | Client dev-tool advisories: `vitest`/`tinypool` critical, `vite` high, `esbuild`/`@vitest/mocker`/`vite-node` moderate | Critical/High | RESOLVED. `vitest` 5.1.2 installed with Vite 6.4.6 retained; client audit 0 and 24/24 tests pass. |

The Stage 6 audit snapshot recorded 0 client vulnerabilities; later registry advisories changed the Phase 8 result. Phase 9 closed those advisories. Final audit evidence is in `cc-phase9-upgrade-20261127-131631/final-server-audit.json` and `final-client-audit.json`, both with 0 vulnerabilities. No claim is made that the application is penetration-test clean.

## Controls added in this work

- `server/src/middleware/security.js`: headers, session-bound CSRF, shared PostgreSQL login throttle and fail-closed errors.
- `server/src/app.js`: mounts headers, CSRF, `/api/csrf`, login throttle, proxy trust and no-store responses.
- `server/src/routes/auth.js`: records failures across three scopes, performs uniform failure work and clears only the approved scopes on success.
- `server/src/services/bootstrapAdmin.js`: create-only bootstrap.
- `client/src/api.js`: fetches CSRF token when needed and attaches header to unsafe methods.
- `server/tests/security-controls.test.js`: four regression tests.
- Phase 10A additions: `server/prisma/schema.prisma`, `server/prisma/migrations/20261127220000_phase10a_security/`, `server/src/config.js`, `server/src/middleware/{auth,security}.js`, `server/src/routes/auth.js`, `server/src/app.js`, `server/src/services/upload.js`, `server/tests/phase10-security.test.js`, `client/index.html`, `client/tailwind.config.js`, `client/src/index.css`, `client/src/public/PublicApp.jsx`, `client/public/logo.svg`.

## Retest evidence

Phase 9 final combined verification: server `npm ci`, Prisma validate/generate/migrate status, `npm test` 66/66, isolated restore drill, server audit 0; client `npm ci`, Vitest 24/24, build exit 0, client audit 0. Logs are in `cc-phase9-upgrade-20261127-131631/`.

Phase 10A local verification: 54 new RED tests were written before implementation; the approved remediation then brought the full server suite to green, with client Vitest 24/24 and Vite build exit 0. Exact counts, commands and log paths are in `docs/phase10-security-test-evidence.md`. Launch remains blocked by staging validation, infrastructure, monitoring/on-call, UAT and legal/commercial gates documented in `docs/phase9-gate-report.md` and `docs/phase10-blocker-register.md`.
