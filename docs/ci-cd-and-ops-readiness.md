# CI/CD and operations scaffolding status

**Date:** 2026-11-27  
**Status:** LOCAL SCAFFOLDING ONLY — no provider, account, secret, domain, certificate, database, monitoring stack or production change has been provisioned.

This document records what was added under the explicitly approved local-files-only gate. It does **not** prove that CI/CD, backup automation, alerting, incident response or deploy/rollback is operational.

## Local files added

| Path | Purpose | Operational state |
|---|---|---|
| `.github/workflows/ci.yml` | Server tests, Prisma validation/generation, client tests/build, high-severity dependency audit and secret scanning | Local definition only; not executed on GitHub |
| `.github/workflows/deploy.yml` | Approval-gated staging, production and rollback scaffold with dry-run default | Provider steps intentionally fail closed; no deploy command enabled |
| `ops/scripts/backup-postgres.sh` | Encrypted logical backup template with hash recording and retention pruning | Template; requires approved storage and GPG recipient |
| `ops/scripts/restore-postgres.sh` | Decrypt, hash-check and restore into an isolated `restore*` database | Template; no production restore permitted |
| `ops/scripts/smoke-test.sh` | Non-sensitive health/CSRF/static/security-header checks | Template; requires a provisioned target URL |
| `ops/alert-rules.example.yml` | Example thresholds and forbidden alert data | Not deployed |
| `ops/on-call-matrix.template.md` | Blank ownership matrix | `NOT ASSIGNED` |
| `ops/deploy-rollback-rehearsal.md` | Blank rehearsal evidence checklist | `NOT EXECUTED` |
| `ops/README.md` | Scope and preconditions | Informational |

## CI/CD gate coverage

The local workflow definitions cover the required pipeline stages:

1. server `npm ci`, Prisma validation/generation, `npm test`, `npm audit --audit-level=high`;
2. client `npm ci`, Vitest, build, `npm audit --audit-level=high`;
3. secret scanning with Gitleaks;
4. manual, approval-gated workflow dispatch for staging, production and rollback;
5. dry-run default with explicit `release_ref`;
6. provider deploy and rollback steps that fail closed until written approval and configuration exist.

## Still required before launch

- create the repository/hosting environment and configure protected `staging` and `production` environments;
- supply approved secrets through the platform secret store, never through repository files;
- provision TLS, reverse proxy, private PostgreSQL, encrypted persistent volumes and validated static serving;
- replace provider placeholders only after written infrastructure approval;
- name and test every on-call owner in `ops/on-call-matrix.template.md`;
- deploy and test alert routing with non-sensitive aggregate signals only;
- configure encrypted backup scheduling, retention enforcement, PITR and provider DR rehearsal;
- complete `ops/deploy-rollback-rehearsal.md` in an isolated environment;
- obtain explicit release approval for any production action.

No value in this document should be read as completion of those external gates.
