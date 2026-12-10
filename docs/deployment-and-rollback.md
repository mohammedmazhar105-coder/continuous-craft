# Deployment and rollback pack (design only)

**Status:** NOT DEPLOYED. No host, domain, certificate, database, secret store, monitoring account or production data was provisioned, purchased or modified. This pack is a checklist for a separately approved release.

## Release approval gates

All boxes must be checked by the named owner before any production change. This document does not grant that approval.

- [ ] Explicit written approval to deploy a specific build/commit and migration set
- [ ] Six high `npm audit` findings resolved or formally accepted by an authorized security owner
- [ ] Legal/CA/commercial sign-off on 5% homeowner and 10% contractor fees
- [ ] Privacy notice, retention/deletion rules and grievance contact approved
- [ ] Production TLS, proxy, private DB, secret manager and upload volumes provisioned
- [ ] Automated encrypted backups, retention and PITR tested in the target environment
- [ ] Monitoring, alerts, escalation contacts and on-call rota active with no private data in third parties
- [ ] Manual UAT programmes executed by real homeowners, contractors and admins
- [ ] Final client tests, server tests, build, restore test and smoke test rerun against the release artifact

## Artifacts

| Artifact | Source | Verification |
|---|---|---|
| Static client | `client/dist` from `npm run build` | Hash and file count recorded at release time |
| Server source | workspace snapshot | Hash manifest; no Git repository exists, so commit pinning is unavailable |
| Prisma migrations | `server/prisma/migrations` | `prisma migrate status` before and after deploy |
| Environment | platform secret store | Variable names in `docs/production-infrastructure.md`; values never in logs or tickets |
| Backup | pre-release logical dump | SHA-256, magic header, `pg_restore --list`, isolated restore |

## Deploy procedure (to be executed only after approval)

1. Freeze changes and record the exact source manifest/build hashes.
2. Take and verify a pre-release database dump; store it in approved encrypted storage.
3. Verify upload directories are backed up; confirm no private proof is publicly reachable.
4. Deploy static client build to the static host/proxy path.
5. Deploy server source with secrets injected from the secret manager.
6. Run `npx prisma migrate deploy`, then `npx prisma generate`.
7. Start the API on the private port; never expose it directly to the internet.
8. Verify `/api/health`, `/api/csrf`, security headers, login throttle and a single synthetic mutation if allowed by the release owner.
9. Run browser smoke checks from a clean browser context with no real user data.
10. Monitor error rate, latency, DB connections and disk for at least one observation window defined by the owner.
11. Record deploy time, operator, artifact hashes and verification results.

## Rollback triggers

| Trigger | Action |
|---|---|
| SEV-1 security or privacy exposure | Immediate traffic pause/rollback; preserve evidence; notify named security/legal contact |
| 5xx rate or p95 latency beyond agreed critical threshold | Rollback if not mitigated within the owner-defined window |
| Migration failure or schema/data corruption | Stop writes, restore last known-good backup in isolation, then follow incident procedure |
| CSRF/session failure blocking all mutations | Rollback client/API pair together |
| Private proof URL publicly reachable | Immediate containment and SEV-1 process |

## Rollback procedure

1. Record decision time, approver and reason.
2. Pause new traffic at the proxy/load balancer if available; do not delete data.
3. Restore the previously approved static client artifact.
4. Restore the previous server artifact and environment version.
5. Database rollback is deliberately conservative: prefer forward-compatible fixes. If schema rollback is unavoidable, restore the pre-release dump into an isolated database, verify it, then arrange an explicitly approved restore to production. Never restore over live data without that approval.
6. Re-run health, CSRF, role-login and public-profile smoke checks.
7. Preserve logs and the failed release artifacts for RCA.
8. Update the incident record and launch scorecard.

## Data safety rules

- No rollback step may delete or rewrite user records unless an approved incident decision explicitly requires it.
- Append-only audit/status history must not be edited to “clean up” a failed deploy.
- Funding, release, fee and refund entries are appended to the ledger; the Continuous Craft team records them manually and no payment gateway or automatic movement is connected.
- No private identity-proof path may appear in a public URL, third-party monitor, analytics payload or screenshot shared outside the authorized team.

## Current gap

No rehearsal of this procedure has been performed because there is no deployment target and no explicit deployment approval. A blank evidence checklist is provided at `ops/deploy-rollback-rehearsal.md`; every outcome remains `NOT EXECUTED`. Rollback readiness is therefore **UNVALIDATED** and remains a launch blocker.
