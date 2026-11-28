# Phase 10 CI/CD and release engineering plan

**Date:** 2026-11-27
**Status:** LOCAL SCAFFOLDING ONLY — hosted CI has not run, no environment is protected, no deploy command is enabled, no staging/production target exists and no rollback has been rehearsed.
**Hard rule:** do not enable production deployment without explicit written approval naming the commit, migration set, approver and rollback owner.

## Legend

- **Verified fact** — observed in repository or Git state.
- **Recommendation** — proposed action; not implemented.
- **Unresolved assumption** — needs owner/provider evidence.
- **Classification:** `OpenCode`, `User`, `Professional`, `Participant`, `Paid provider`.

## 1. Verified current state

| Item | Verified fact | Evidence |
|---|---|---|
| Local Git | One root commit `985b5fd7f0a2f56c013798ec40641f980ff2067d`; clean tree at audit start; branch `main`; no remotes. | `git log`, `git status`, `git remote -v` |
| CI definition | `.github/workflows/ci.yml` runs server tests/Prisma validate+generate/audit, client Vitest/build/audit and Gitleaks on push/PR/manual dispatch. | `ci.yml:3-66` |
| Deploy definition | Manual `workflow_dispatch` with `action`, `release_ref` and `dry_run` defaulting to true; `verify` job gates staging/production/rollback. | `deploy.yml:7-61` |
| Fail-closed provider steps | With `dry_run:false`, staging, production and rollback placeholder steps print an error and `exit 1`. | `deploy.yml:73-78,98-103,116-121` |
| Environment declarations | `staging` and `production` environments are named, but reviewers/secrets are not configured in the files; the workflow itself creates no human approval. | `deploy.yml:64-66,90-92,110-112`, `docs/ci-cd-and-ops-readiness.md` |
| Smoke script | Checks `/api/health`, `/api/csrf`, `/`, private-path 404 and two headers only; tracked mode fixed locally to `100755`. Hosted run still required. | `ops/scripts/smoke-test.sh:20-35`, Git index |
| Migration handling | CI validates/generates Prisma but does not run `prisma migrate deploy/status` against a staging-like database; deploy workflow has no migration step or pre-deploy backup gate. | `ci.yml:27-35`, `deploy.yml:31-57`, `docs/deployment-and-rollback.md:36` |
| Artifact provenance | `release_ref` is used only as checkout ref; no artifact hash/provenance check. | `deploy.yml:18-20,35-37` |
| Hosted behaviour unproven | `embedded-postgres` platform binaries and `allowScripts` (non-standard npm config, no `.npmrc`) may behave differently on Ubuntu. | `server/package.json:35,42-49`, `ci.yml:15-35` |
| Deployment pack | `docs/deployment-and-rollback.md` is `UNVALIDATED`; `ops/deploy-rollback-rehearsal.md` outcomes are `NOT EXECUTED`. | `docs/deployment-and-rollback.md:3,73`, `ops/deploy-rollback-rehearsal.md:1-3` |

## 2. Functional vs scaffolding

| Component | Functional now | Scaffolding / missing |
|---|---|---|
| Local automated evidence | Yes — 66 server tests, 24 client tests, build, audits 0, Prisma validate/generate/migrate status, isolated restore (Phase 9) | Not rerun on hosted runner or production-like infrastructure |
| Hosted CI | Definition present | Never executed; no branch protection; no artifact upload; no browser/a11y; no `test:restore`; no migration dry-run |
| Staging deploy | None | Provider command absent; environment secrets/reviewers absent; smoke script not runnable as invoked |
| Production deploy | None | Provider step intentionally fails closed; no approval evidence; no backup gate |
| Rollback | Documented policy only | Provider command absent; rehearsal blank; no decision owner |
| Release evidence | Blank templates | No named release, commit, migration set, approver or smoke result |

## 3. Completion plan

### 3.1 Hosted CI foundation

| Step | Classification | Acceptance evidence |
|---|---|---|
| User creates/chooses hosted repository and enables CI | User + Paid provider | Hosted repo exists; no production deploy enabled |
| Configure branch protection on `main` | User | Required checks and review rule recorded |
| Run CI on the pinned Phase 10 commit | User + OpenCode support | Successful hosted run URL and commit hash |
| Verify Ubuntu install behaviour (`embedded-postgres`, install scripts) | OpenCode + User | Logs show `npm ci` and tests pass on runner |
| Add migration dry-run against disposable PostgreSQL | OpenCode after approval | `prisma migrate status` and deploy dry-run evidence |
| Add artifact hash/provenance record | OpenCode after approval | Build artifact hash recorded against commit |
| Decide whether to add browser/a11y and restore checks to CI | User + OpenCode | Documented decision; checks added or residual risk accepted |

### 3.2 Protected environments and secrets

- `staging`: exact URL variable, secret names for DB/JWT/bootstrap, required reviewers, no production data.
- `production`: named approvers, separate secrets, deployment window, backup verification gate and rollback owner.
- Secrets never in repository, logs, artifacts or UAT evidence. No secret values in this plan.

### 3.3 Staging deployment

1. Provision staging using `docs/phase10-production-plan.md` topology with synthetic data only.
2. Apply migrations with `prisma migrate deploy`; verify `prisma migrate status`.
3. Serve static client and API on one origin; run smoke tests.
4. Execute `docs/phase10-uat-plan.md` on the pinned build.
5. Record staging URL, commit, migration set, smoke result and UAT evidence.

### 3.4 Production deployment gate

All must be true before `dry_run:false` is considered:

- [ ] Explicit written approval naming commit/tag and migration set
- [ ] Hosted CI green on that exact commit
- [ ] Legal/commercial, privacy and fee decisions signed (`docs/phase10-legal-approval-register.md`)
- [ ] Manual UAT executed; critical/high defects closed and retested
- [ ] Production infrastructure, TLS, private DB, secrets and storage provisioned
- [ ] Automated encrypted backups and isolated restore verified
- [ ] Monitoring, alerts, on-call matrix and escalation tested
- [ ] Staging deploy and smoke passed
- [ ] Deploy/rollback rehearsal passed with timed evidence
- [ ] Named release approver and rollback decision owner recorded

### 3.5 Migration safety

- Migrations are versioned and applied with `prisma migrate deploy`; never edit applied migrations.
- Before deployment: take and verify a database backup; record migration status.
- Deploy code and migrations using the approved order; run `prisma migrate status` after.
- Keep application changes backward compatible with the previous migration where possible; prefer forward fixes over destructive rollback.
- No restore over live data without a separate incident decision and verified backup.

### 3.6 Rollback

**Recommendation:** prefer application-code rollback and forward fixes. Database rollback means restore into an isolated environment for verification; restoring over live data requires explicit incident approval.

| Step | Evidence |
|---|---|
| Rehearse in staging with a named operator | Timed rehearsal record |
| Identify last known good commit/artifact hash | Release log |
| Confirm backup ID and hash before any destructive action | Backup manifest |
| Decide rollback vs forward fix | Signed decision note |
| Execute approved command (currently absent) | Provider log |
| Run smoke and data-integrity checks | Smoke evidence |
| Notify owners via tested non-sensitive alert route | Alert log |

### 3.7 Smoke test completion

Current smoke checks are a minimum. Before launch, add or verify:

- migration status endpoint/check or CI evidence for the deployed commit
- role login checks using synthetic accounts only
- SPA deep link (`/homeowner`, `/admin`, `/contractor`)
- CSRF-enabled mutating request in staging
- private proof direct path 404 and authorized proof access
- exact production origin/CORS and security headers
- no-store on authenticated responses
- backup age signal from monitoring

Fix invocation: make `ops/scripts/smoke-test.sh` executable or call it with `bash` from `deploy.yml`.

## 4. Release evidence register

| Field | Required value | Current state |
|---|---|---|
| Release ID | assigned by user | NOT ASSIGNED |
| Commit / artifact hash | exact pinned hash | NOT ASSIGNED |
| Migration set | list of migration directories | NOT ASSIGNED |
| CI run URL | hosted run | NOT EXECUTED |
| Staging URL / smoke result | staging evidence | NOT EXECUTED |
| UAT register link | completed register | NOT EXECUTED |
| Legal/approval refs | signed decisions | NOT OBTAINED |
| Backup ID / hash | pre-deploy verified dump | NOT ASSIGNED |
| On-call / approver | named people | NOT ASSIGNED |
| Rollback rehearsal | timed evidence | NOT EXECUTED |
| Final release approval | signed note | NOT OBTAINED |

## 5. Classification summary

| Action | Classification |
|---|---|
| Draft workflows, scripts, checklists and evidence schema | OpenCode after approval |
| Create hosted repo, branch protection, environments and secrets | User + Paid provider |
| Approve deploy command, release ref and production window | User |
| Execute UAT and sign results | Participant + coordinator |
| Review legal/privacy/commercial gates | Professional |
| Run hosted CI, staging deploy, smoke and rehearsal | User with OpenCode support |

## 6. Unresolved assumptions

- The chosen hosted provider supports the required persistent upload volume and private database.
- GitHub-hosted runners can run the embedded PostgreSQL test harness on Ubuntu.
- Free hosted CI minutes are sufficient for the pilot.
- Provider environment approvals can be configured to require the named humans.
- A staging deployment can be reset between UAT sessions without touching real data.

No hosted CI execution, staging deployment, production deployment or rollback is claimed. Release readiness remains `UNVALIDATED`.
