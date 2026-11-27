# OWASP-aligned security review

**Date:** 2026-11-27  
**Scope:** source and API-level review of `server/` and the client API wrapper.  
**Limitation:** this is an internal review, not a professional penetration test. Launch remains blocked until the high findings below are resolved or formally accepted by an authorized owner.

## Summary

| Area | Status | Evidence / note |
|---|---|---|
| Broken access control | PASS (tested) | Role middleware, homeowner/contractor isolation, private proof routes, wrong-role and missing-session tests; 66/66 server tests. |
| Authentication | PASS with gap | bcrypt cost 12; JWT revalidated against DB `status` every request; suspended users rejected; login throttle at 5 failures/15 min. Gap: in-process limiter needs edge/shared store for multiple instances. |
| Session cookies | PASS | `HttpOnly`, `SameSite=Lax`, `Secure` in production, 8-hour expiry. No tokens in browser storage. |
| CSRF | PASS (tested) | Double-submit cookie + `x-csrf-token` on unsafe methods; public token endpoint; client wrapper attaches header. Test/performance harnesses explicitly disable it. |
| Injection | PASS (tested) | Prisma parameterized queries; strict Zod schemas; CSP; no raw SQL from user input except controlled test teardown. |
| Sensitive data exposure | PASS (tested) | Public contractor serializers omit phone, UPI, Udyam, ID proof, references and admin notes; proof DTO omits storage path. No third-party monitoring configured. |
| Cryptography | PARTIAL | Password hashing and signing present; TLS/HSTS depend on undeployed production proxy. No secrets committed in source. |
| Security misconfiguration | BLOCKED | Headers and strict production CSP implemented; no validated production proxy, TLS, firewall, secret manager or static-serving rules. |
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
| SEC-008 | No login throttling / security headers | Medium | RESOLVED. Implemented and tested; multi-instance limiter remains residual gap. |
| SEC-009 | Client dev-tool advisories: `vitest`/`tinypool` critical, `vite` high, `esbuild`/`@vitest/mocker`/`vite-node` moderate | Critical/High | RESOLVED. `vitest` 5.1.2 installed with Vite 6.4.6 retained; client audit 0 and 24/24 tests pass. |

The Stage 6 audit snapshot recorded 0 client vulnerabilities; later registry advisories changed the Phase 8 result. Phase 9 closed those advisories. Final audit evidence is in `cc-phase9-upgrade-20261127-131631/final-server-audit.json` and `final-client-audit.json`, both with 0 vulnerabilities. No claim is made that the application is penetration-test clean.

## Controls added in this work

- `server/src/middleware/security.js`: headers, CSRF, login throttle.
- `server/src/app.js`: mounts headers, CSRF, `/api/csrf`, login throttle.
- `server/src/routes/auth.js`: records failures and clears them on success.
- `server/src/services/bootstrapAdmin.js`: create-only bootstrap.
- `client/src/api.js`: fetches CSRF token when needed and attaches header to unsafe methods.
- `server/tests/security-controls.test.js`: four regression tests.

## Retest evidence

Phase 9 final combined verification: server `npm ci`, Prisma validate/generate/migrate status, `npm test` 66/66, isolated restore drill, server audit 0; client `npm ci`, Vitest 24/24, build exit 0, client audit 0. Logs are in `cc-phase9-upgrade-20261127-131631/`. Launch remains blocked by infrastructure, monitoring/on-call, UAT and legal/commercial gates documented in `docs/phase9-gate-report.md`.
