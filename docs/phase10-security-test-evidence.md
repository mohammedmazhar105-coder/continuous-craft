# Phase 10A security test evidence

**Date:** 2026-11-27
**Status:** `PHASE 10A — ENGINEERING COMPLETE, STAGING VALIDATION REQUIRED.`
**Authority:** local verification only. This evidence does not approve or record any deployment, production migration, production-data change, provider contact, purchase, payment integration, Git remote, push, publish or package upgrade.

## 1. Evidence chain

| Stage | Command / action | Result | Evidence |
|---|---|---|---|
| Baseline before Phase 10A code | Server `npm test` | 66/66 passed, 31 suites | Pre-change baseline recorded in Phase 9 evidence and conversation log |
| Baseline before Phase 10A code | Client `npm test -- --run` | 24/24 passed | Pre-change baseline recorded in Phase 9 evidence and conversation log |
| Local DB protection | `pg_dump` before migration | Backup verified: 106,438 bytes; 259 TOC lines; SHA-256 `a8ab2157fe19bd7512dc5de1233aafef04b6720f46d0f13fcfc11672b4248c6a`; hash check `True` | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-pre-migration-20261127-212717.dump` |
| RED gate | Server `npm test` after adding the 54 mandatory tests but before remediation | **120 tests, 82 pass, 38 fail, 37 suites** | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-red.log` |
| GREEN final | Server `npm test` after remediation and the atomic-concurrency fix | **120 tests, 120 pass, 0 fail, 37 suites**; duration 289,333 ms | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-green-concurrency2.log` |
| Follow-up RED gate | Server `npm test` after adding the CSRF-enabled throttle test and `TRUST_PROXY=true` confirmation tests, before the config fix | **123 tests, 121 pass, 2 fail, 37 suites** | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10b-red.log` |
| Follow-up GREEN final | Server `npm test` after the explicit proxy confirmation gate, documentation reconciliation and script-template fixes | **123 tests, 123 pass, 0 fail, 37 suites**; duration 291,697 ms | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10b-server-final.log` |
| Client regression | `npm test -- --run` | **24/24 passed**, 7 test files, 4.68 s | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-client-tests-final2.log` |
| Client build | `npm run build` | Vite 6.4.6 build completed; 52 modules transformed; `dist/` produced; exit 0 | `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-client-build-final2.log` |
| Local migration state | `prisma migrate status --schema=prisma/schema.prisma` | 6 migrations found; `Database schema is up to date!` for `localhost:5432/continuous_craft` | Command output in session log |

Intermediate logs also exist at `cc-phase10a-green-attempt1.log` (105/120 after the first remediation pass), `cc-phase10a-green-attempt2.log` (superseded when the harness's 300-second limit interrupted the run), `cc-phase10a-green-final.log` (green before the concurrency review), and `cc-phase10a-green-concurrency.log` (failed after the atomic-check change because Prisma inferred the block-timestamp parameter as text; corrected with an explicit `::timestamp` cast). The final 600-second `cc-phase10a-green-concurrency2.log` run above is the authoritative gate.

## 2. Mandatory test count

`server/tests/phase10-security.test.js` contains exactly **57** `test(...)` declarations. The command used to verify this was a `Select-String -Pattern '^  test\('` count over the file.

The current server suite is 123 tests because the existing 66 server tests plus the 57 Phase 10A/follow-up tests are all included. No existing test was deleted to obtain the green result.

## 3. Coverage recorded in the final server run

All 13 shared-throttle tests passed, including HMAC storage without raw email, six-request block transition, `Retry-After`, an eight-request parallel burst split across two app instances that produced exactly five `401` and three `429` responses, fresh count after window expiry, bounded prune, IP and email spraying, NAT-aware success, success-clear scope rules, malformed-payload counting, key-rotation rehash and the new enabled-CSRF login test proving counted failures with a valid token plus 403 for a tokenless request. The longest remaining block now determines `Retry-After` when multiple scopes are blocked.

All 8 fail-closed/enumeration tests passed, including generic 503 on store check/record outage, uniform failure bodies, dummy bcrypt work, generic duplicate registration, strict-schema rejection and no error leakage or auth cookie.

All 10 session/JWT tests passed, including persisted `jti`, logout revocation, surviving second session, forged-role rejection, HS384 rejection, revoked/expired session rejection, suspended identity, registration session and no password hash in responses.

All 8 session-bound CSRF tests passed, including cookie flags, session binding, cross-session rejection, missing/mismatched tokens, body fallback, rotation and logout cookie clearing.

All 8 configuration/proxy tests passed, including missing/weak/equal secrets, `TRUST_PROXY` parsing, explicit-confirmation rejection and acceptance for literal `true`, and ignoring untrusted `X-Forwarded-For`.

All 10 header/upload/CSP tests passed, including `no-store`, a restrictive CSP with no external font/image origins, no external font links, self-hosted logo, non-image/SVG-spoof/oversize/multi-file rejection, dimension/pixel-bomb rejection and WebP output.

The remaining pre-existing suites also passed unchanged in behaviour: permissions, approvals/snapshots, payment/append-only records, constraints, isolated E2E journeys, briefs/scope/quotes/agreements, Phase 5–7 workflows, functional state, security controls and isolation/upload processing suites.

## 4. Migration and environment evidence

- Test runner applied all six migrations, including `20261127220000_phase10a_security`, to an isolated embedded PostgreSQL database before every final test process.
- The local development database was migrated only after the verified backup above. Final `prisma migrate status` reports it up to date.
- Synthetic hardcoded test-only secret values live in `server/tests/run.js`. They are not production secrets, are isolated to the test harness and are not printed as part of the test results. No production secret value is stored in tracked files.
- `server/.env` is ignored by Git. Adding the dedicated `RATE_LIMIT_HMAC_SECRET` to the local ignored file remains an owner action; the exact no-print command is in `docs/phase10-security-env.md`. The tracked `server/.env.example` now contains only the required `RATE_LIMIT_HMAC_SECRET` and `TRUST_PROXY` placeholders, with no real secret value. Tests are unaffected because they inject their own isolated secret.

## 5. Boundary verification

- `git status --short` shows no `package.json` or lockfile modification and no Git remote configuration change.
- No deployment, production migration, production data change, provider contact, purchase, payment integration, push or publish occurred.
- The application architecture and business rules remain React/Vite + Express + PostgreSQL/Prisma 7, company-collected payment recording, append-only financial records and the existing role model.

## 6. Conclusion

Every local engineering gate available for Phase 10A is green. Real proxy topology, staged database concurrency, cache behaviour, timing under load, staging secret management and browser asset behaviour have not been validated. Therefore the exact phase status is:

**PHASE 10A — ENGINEERING COMPLETE, STAGING VALIDATION REQUIRED.**
