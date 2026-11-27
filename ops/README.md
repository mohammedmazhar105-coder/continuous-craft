# Operations scaffolding

**Status:** local templates only. No provider, account, secret, domain, certificate, database, monitoring stack or production change has been provisioned.

These files support the separately approved launch gates. They are not evidence that any gate has been completed.

| File | Purpose |
|---|---|
| `scripts/backup-postgres.sh` | Encrypted logical backup template with hash recording and retention pruning |
| `scripts/restore-postgres.sh` | Isolated restore template; refuses to target a non-test database name |
| `scripts/smoke-test.sh` | Non-sensitive post-deploy smoke checks |
| `alert-rules.example.yml` | Example thresholds from `docs/monitoring-and-incidents.md` |
| `on-call-matrix.template.md` | Blank ownership matrix |
| `deploy-rollback-rehearsal.md` | Blank rehearsal evidence checklist |

## Required before use

1. Name the responsible people for every on-call role.
2. Provision the target database, encrypted object storage, GPG recipient/key and retention policy.
3. Configure the reverse proxy, TLS and private networking from `docs/production-infrastructure.md`.
4. Connect alerting to non-sensitive aggregate signals only.
5. Rehearse backup restore and deploy/rollback in an isolated environment.
6. Obtain explicit written approval for each production action.

No script in this directory should be run against production data without that approval.
