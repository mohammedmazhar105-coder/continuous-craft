# Phase 9 launch readiness gate report

**Date:** 2026-11-27  
**Decision:** **NOT READY — blockers remain.**  
**Authority:** local engineering gate assessment only. This report does not grant deploy, purchase, publish, legal/tax, payment-integration, production-data or infrastructure approval.

## 1. Scope, approvals and method

Phase 9 re-opened the Phase 8 launch-readiness conclusion instead of assuming it was still valid. The initial audit was read-only. After the audit and plan were presented, the owner explicitly approved three gates:

1. the staged dependency-upgrade plan, starting with a new recovery backup;
2. a local-only Git baseline excluding secrets, with no remote or push;
3. local CI/CD and operations scaffolding only, with no provider contact, deploy, purchase or production change.

Actions performed after approval:

- created a new Phase 9 pre-upgrade source, database and upload recovery backup;
- upgraded Prisma, Zod, Sharp and Vitest in independently verified stages;
- added a Prisma 7 config file, driver adapter and minimal source migrations;
- added local CI/CD workflows and operations templates;
- created one local Git commit, verified secret exclusions and confirmed no remotes;
- reran all local functional, build, validation, restore and audit checks.

Actions **not** performed: no deploy, purchase, publish, provider contact, paid-provider connection, production-data change, legal conclusion, payment integration or UAT execution.

## 2. Recovery baseline

| Item | Evidence |
|---|---|
| Backup ID | `cc-phase9-dep-backup-20261127-131631` |
| Project copy | 288 files, 5,577,370 bytes, 0 hash mismatches |
| Root manifest | 293 files, 0 hash mismatches |
| Uploads | 70 public and 45 private files; all 115 copied files hash-match |
| Database dump | `continuous_craft-20261127-131631.custom.dump`, 106,449 bytes |
| Dump SHA-256 | `19688847fda9c9391baa26ee16fe4f93c7b47d4b2f707d825383f7a9c280315c` |
| Dump integrity | `PGDMP` header, `pg_restore --list` exit 0 with 259 TOC lines |
| Secret exclusion | real `.env` files excluded; only `.env.example` included |

Rollback was defined per stage: restore the affected files and lockfiles from this backup, reinstall with `npm ci`, rerun validation/tests/audit, and leave development data and uploads untouched. No production rollback was implied.

## 3. Changes applied

### Dependency versions

| Scope | Before | After |
|---|---|---|
| server | `@prisma/client 6.19.3`, `prisma 6.19.3` | `@prisma/client 7.10.1`, `prisma 7.10.1`, `@prisma/adapter-pg 7.10.1` |
| server | `sharp 0.33.5` | `sharp 0.35.5` |
| server | `zod 3.25.76` | `zod 4.6.7` |
| server transitive | `effect 3.20.0` | `effect 3.22.5` via explicit override |
| client | `vitest 2.1.9` | `vitest 5.1.2`; `vite 6.4.6` retained |

### Source and configuration changes

- Added `server/prisma.config.mjs` using `defineConfig`, `env('DATABASE_URL')`, explicit schema and migration paths, and local `.env` loading for the CLI.
- Removed the deprecated `datasource.url` property from `server/prisma/schema.prisma`.
- Updated `server/src/db.js` to pass a `PrismaPg` adapter to `PrismaClient`; retained the deprecated `prisma-client-js` generator to avoid introducing generated TypeScript into this JavaScript/ESM project.
- Hardened `server/src/app.js` P2002 handling because Prisma 7 no longer reliably exposes the unique target as a simple string array. Duplicate UPI references still return the specific conflict message.
- Migrated API error formatting to `z.flattenError()` and Zod 4 issue codes.
- Fixed a real Zod 4 regression: `.optional()` no longer suppresses `.default()`, so partial contractor edits were resetting `status`, `verificationLevel` and other omitted fields. Partial-update schemas now unwrap defaults before applying `.optional()`.
- Updated `z.record()` to the Zod 4 two-argument form and the literal error parameter from `errorMap` to `error`.
- Updated `allowScripts` entries and lockfiles.
- Added `.vitest/` to `.gitignore`.
- Added local workflows, ops templates and readiness documents.

### Effect advisory note

Prisma `7.10.1` still pins `@prisma/config` to `effect 3.20.0`, which is inside the advisory range `<=3.22.0`. The `npm audit` fix hint was to downgrade Prisma to `6.12.0`; that was rejected because it would reintroduce the older Prisma advisory chain and regress the planned migration. Instead, a pinned minor override to `effect 3.22.5` was applied and verified. This is not a blind major upgrade.

## 4. Final verification

| Check | Result |
|---|---|
| Server `npm ci` | exit 0, 0 advisories |
| Prisma validate | exit 0; schema valid |
| Prisma generate | exit 0; Prisma Client 7.10.1 generated |
| Prisma migrate status | 5 migrations found; database schema up to date |
| Server test suite | **66/66 passed, 0 failed** |
| Isolated restore drill | `success: true`; 29 tables, 1 active admin, 0 other business records, migration status and query round trip passed |
| Server audit | `0 info, 0 low, 0 moderate, 0 high, 0 critical` |
| Client `npm ci` | exit 0, 0 advisories |
| Client Vitest | **24/24 passed** across 7 files |
| Client build | exit 0; static bundle produced |
| Client audit | `0 info, 0 low, 0 moderate, 0 high, 0 critical` |
| Dev database after tests | `users 1`; all checked business models `0` |
| Uploads after tests | public `70/70`, private `45/45` match Stage 1 hashes |
| Local Git commit | one root commit, 186 files, no remote, clean working tree at commit time |
| Secret check | `server/.env` ignored; only `server/.env.example` staged |

The earlier Zod regression was caught by the full suite, fixed, and the suite was rerun to green before the final combined verification.

Evidence logs are in `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase9-upgrade-20261127-131631\`.

## 5. Resolved blockers

| ID | Blocker | Final status |
|---|---|---|
| SEC-001 | Prisma / `@prisma/config` / `deepmerge-ts` / `effect` advisories | RESOLVED — Prisma 7.10.1, `deepmerge-ts 8.0.2`, `effect 3.22.5`; server audit 0 |
| SEC-002 | Sharp advisories | RESOLVED — `sharp 0.35.5`; image pipeline tests passed |
| SEC-003 | Zod advisory | RESOLVED — `zod 4.6.7`; API/schema regression fixed and tests passed |
| SEC-009 | Client dev-tool advisories | RESOLVED — `vitest 5.1.2`; client audit 0 |
| EVIDENCE | Commit-pinned diff/review | RESOLVED for local baseline — one local Git commit with no remote and verified secret exclusion |

Previously resolved `SEC-006`, `SEC-007` and `SEC-008` remain resolved.

## 6. Unresolved blockers

| ID | Blocker | Current status |
|---|---|---|
| SEC-004 | No validated production HTTPS, reverse proxy, static-serving rules, private DB, secret store or firewall | OPEN — design only |
| SEC-005 | No assigned on-call, monitoring or alerting | OPEN — templates only; matrix is `NOT ASSIGNED` |
| UAT | Real homeowner, contractor and administrator sessions | NOT EXECUTED; programmes and blank register prepared |
| LEGAL | 5% homeowner / 10% contractor fees, GST/invoicing, refunds/cancellations, privacy, disputes, payment responsibilities | OPEN; no CA/legal/commercial approval |
| INFRA | Hosting, private PostgreSQL, TLS, persistent encrypted storage, backups and access control | OPEN; no provisioning |
| BACKUP | Automated encrypted backups, retention enforcement, PITR and provider DR rehearsal | OPEN; verified manual dumps and templates only |
| RELEASE | Deploy/rollback rehearsal and explicit release approval | OPEN; rehearsal checklist is blank and pack is `UNVALIDATED` |
| CI/CD | Workflows not executed on a hosted runner; protected environments and secrets not configured | OPEN; local scaffolding only |
| BROWSER | Safari, Firefox, physical-device and screen-reader-user testing | UNAVAILABLE — not claimed |
| AUTH-SCALE | In-process login limiter needs shared/edge store for multi-instance deployments | RESIDUAL GAP |

## 7. Area-by-area status

| Area | Status |
|---|---|
| Dependency status | All server and client advisories closed; full regression green |
| UAT results | No manual UAT executed. `docs/uat/evidence-register.md` contains 14 consolidated items, all `NOT EXECUTED`. |
| Legal approvals | None. Proposed 5%/10% fees remain proposals only; no escrow or money-holding wording is permitted. |
| Infrastructure readiness | Not ready. `docs/production-infrastructure.md` is a design; no production target exists. |
| CI/CD readiness | Local definitions only. See `docs/ci-cd-and-ops-readiness.md`; provider steps intentionally fail closed. |
| Backup/recovery evidence | Two verified dumps, repeated isolated restore success and local templates. Automation, encryption policy, retention enforcement, PITR and DR rehearsal remain open. |
| Git evidence | Local-only commit created; no remote, no push, no publish. |
| Release evidence | No deploy or rollback rehearsal; no release approval. |

## 8. Remaining risks

- Dependency upgrades are green locally but have not been exercised on a hosted CI runner or production-like infrastructure.
- Prisma 7 uses the deprecated `prisma-client-js` generator; a future generator migration may be required.
- The `pg` driver adapter has different timeout/pooling defaults from Prisma v6; production connection settings must be verified.
- Synthetic tests do not prove real-user acceptance, production capacity or legal compliance.
- Fee calculation, GST/invoicing, refunds/cancellations, privacy retention and dispute responsibilities remain unvalidated without professional review.
- No production TLS, secret management, private networking or backup automation exists.
- Named on-call owners and tested alert routing do not exist.
- The local Git commit pins the current tree, but there is no hosted repository or protected release environment.
- Safari, Firefox, physical-device and screen-reader-user testing remain unavailable and are not claimed.

## 9. Final decision

**NOT READY — blockers remain.**

The dependency and local release-evidence blockers are closed, and the automated baseline is green. Launch is still blocked by unexecuted manual UAT, absent legal/commercial approval, unprovisioned infrastructure, absent monitoring/on-call ownership, incomplete automated backup/PITR evidence, unvalidated deploy/rollback and hosted CI/CD not yet configured.
