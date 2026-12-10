# Phase 8 launch readiness scorecard

**Current gate:** see [Phase 9 gate report](phase9-gate-report.md) for the latest decision: **NOT READY — blockers remain.**

**Date:** 2026-12-08
**Recommendation:** **DO NOT LAUNCH.** All functional gates that can be automated are green, but critical/high dependency advisories, legal/commercial approval, production infrastructure, monitoring, backups/PITR and manual UAT remain open.

This scorecard distinguishes automated evidence from manual/professional evidence. Synthetic tests are not real-world validation, and no manual UAT result has been fabricated.

## Gate summary

| Gate | Status | Evidence / limitation |
|---|---|---|
| Baseline and recovery backup | PASS | Stage 1: 265 files, 5,451,537 bytes, 0 hash mismatches; DB dump hash `80c0f9...ce684` |
| Upload isolation regression | PASS | Synthetic upload files removed; public 70/70 and private 45/45 still match Stage 1 backup |
| Server functional/regression | PASS | Final `npm test`: 215/215 passed, 0 failed, 59 suites; current Phase 10B gate log is linked from `docs/phase10-security-test-evidence.md` |
| Client tests and build | PASS | Final `npx vitest run`: 69/69 passed; `npm run build` exit 0 |
| Synthetic API journeys | PASS | Homeowner, contractor and admin journeys with isolated fixtures; explicitly not manual UAT |
| Manual UAT | BLOCKED | Programmes exist in `docs/uat/`; all result fields remain blank for real testers |
| Local performance harness | PARTIAL | Zero HTTP errors across load/stress/spike/endurance/mobile/upload scenarios; local microbenchmark only, not production capacity proof |
| OWASP-aligned controls | PASS (implemented) | Headers, CSRF, PostgreSQL-backed login throttle, session revocation, non-elevating bootstrap, role isolation and private serializers; 215/215 security-inclusive suite |
| Dependency security | PASS (Phase 9) | Server and client audits are 0 vulnerabilities after Phase 9 remediation; see `docs/phase9-gate-report.md` |
| Database restore test | PASS (isolated) | Real `pg_restore` into temporary PostgreSQL 18 cluster; 29 tables, 1 active admin, migrations up to date; live DB untouched |
| Backup automation / retention / PITR | BLOCKED | One verified manual dump; no schedule, retention enforcement, PITR or provider DR test |
| Browser/accessibility | PASS (available browsers) | Chrome 158 role journeys, Edge 158 DOM smoke; mobile emulation no overflow; Lighthouse snapshot 100 accessibility/BP/SEO; no Safari/Firefox/physical devices |
| Monitoring and incident readiness | BLOCKED | Documented thresholds and procedure; no stack, alerts or assigned contacts |
| Production infrastructure | BLOCKED | Design only; no TLS, proxy, private DB, secret manager or storage volume provisioned |
| Privacy/legal/commercial | BLOCKED | Checklists open; 5% homeowner / 10% contractor fees need commercial and CA/legal validation; no unsafe payment wording |
| Deploy/rollback | BLOCKED | Pack written; no deployment target, approval or rehearsal |
| Git-based diff review | PARTIAL | Local Git repository exists with a Phase 9 root commit and no remotes; release diff and Phase 10 evidence must be reviewed at the gate |

## Final verification values

- Server: `215 tests`, `215 pass`, `0 fail`, `59 suites`; evidence: `cc-phase10b-server-final.log`; Prisma schema valid.
- Client: `15 files`, `69 tests`, exit code `0`; build exit code `0`; evidence: `cc-phase10b-client-tests-final.log` and `cc-phase10b-client-build-final.log`.
- Final server audit after Phase 9 remediation: `0 vulnerabilities`.
- Final client audit after Phase 9 remediation: `0 vulnerabilities`.
- Development DB after all testing: 1 user, 0 in every other checked business model.
- Upload directories after all testing: public 70/70 and private 45/45 match Stage 1 hashes.
- Ports 4000 and 5173 clear; no test processes or temporary browser/restore directories remain.

## Launch blockers (must be closed)

1. **SEC-001–003:** server dependency advisories were closed in Phase 9; verify against `docs/phase9-gate-report.md` rather than the historical Phase 8 result.
2. **SEC-009:** client dev-tool advisories were closed in Phase 9; verify against `docs/phase9-gate-report.md` rather than the historical Phase 8 result.
3. **SEC-004/005:** no validated production TLS/proxy/network configuration; no monitoring, alerts or on-call contacts.
4. **SEC/LEGAL:** 5%/10% fee model and privacy, tax, retention and contractor terms require professional review.
5. **OPS:** no automated encrypted backups, retention enforcement, PITR or provider-specific restore rehearsal.
6. **UAT:** real homeowner, contractor and admin programmes must be executed and signed off; currently blank.
7. **RELEASE:** deployment and rollback pack has not been rehearsed; no explicit release approval exists.
8. **EVIDENCE:** a local Git repository and Phase 9 root commit exist with no remotes; commit-pinned diff review is available for local work.

## Explicitly not claimed

- No real-world business validation or production traffic.
- No manual UAT results.
- No Safari, Firefox, physical-device or screen-reader-user testing.
- No professional penetration test or legal/tax advice.
- No deployment, publish, purchase, Git push, remote setup or production-data change. Local Git commits exist.
- No claim that the platform moves money automatically; the Continuous Craft team records company-collected funding, release, fee and refund entries, and the 3-day window routes to staff review without auto-approving.

## Evidence index

- `cc-phase8-backup-20261126-221634/` — pre-change recovery backup and manifests.
- `cc-phase8-baseline-20261126-221634/` — baseline validation.
- `cc-phase8-stage2-20261126-221634/` — upload-isolation RED/GREEN.
- `cc-phase8-stage3-20261126-221634/` — synthetic API journeys.
- `cc-phase8-stage5-20261126-221634/` — isolated performance harness and cleanup evidence.
- `cc-phase8-stage6-20261126-221634/` — security controls RED/intermediate/GREEN and audits.
- `cc-phase8-stage7-20261126-221634/` — isolated restore evidence.
- `cc-phase8-stage9-20261126-221634/` — browser, responsive, accessibility and cleanup evidence.
- `cc-phase8-final-20261126-221634/` — final tests, Prisma validation and final dependency audits.

All directories are under `C:\Users\fa479\AppData\Local\Temp\opencode`.
