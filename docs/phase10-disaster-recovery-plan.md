# Phase 10 backup and disaster recovery plan

**Date:** 2026-11-27
**Status:** PLAN AND LOCAL TEMPLATES ONLY — no automated schedule, offsite storage, PITR, retention enforcement, upload backup or provider DR rehearsal is operational.
**Hard rule:** never claim a backup system is operational until it has been configured, scheduled and tested in the target environment.

## Legend

- **Verified fact** — observed in repository or evidence directory.
- **Recommendation** — proposed target; not implemented.
- **Unresolved assumption** — needs owner/provider evidence.
- **Classification:** `OpenCode`, `User`, `Professional`, `Paid provider`.

## 1. Verified current state

| Item | Verified fact | Evidence |
|---|---|---|
| Manual DB dumps | Two custom-format dumps exist; both 106,449 bytes with correct SHA-256; `PGDMP` header and 259-line `pg_restore --list` verified. | `docs/database-recovery.md:3-11`; read-only re-verification during Phase 10 audit |
| Isolated restores | Stage 7 and Phase 9 restore drills succeeded in temporary clusters: 29 tables, 1 active admin, 0 other business records, migrations up to date. | `docs/database-recovery.md:9-11`, `server/scripts/restore-test.mjs`, Phase 9 logs |
| Restore harness limits | Uses temporary embedded PostgreSQL with near-empty data and hardcoded Windows paths; not run in CI and not a production-volume or provider DR test. | `server/scripts/restore-test.mjs:14,16,37-144`, `.github/workflows/ci.yml` |
| Backup template | `ops/scripts/backup-postgres.sh` creates custom dump, checks hash/magic, GPG-encrypts, writes metadata and prunes by age. It is labelled template only. | `ops/scripts/backup-postgres.sh:1-2,6-50`, `ops/README.md:3` |
| Restore template | `ops/scripts/restore-postgres.sh` requires an isolated `restore*` database, decrypts, verifies hash/magic, restores and checks migration status. | `ops/scripts/restore-postgres.sh:5-33` |
| Template defect corrected locally | The restore template now changes to `ops/../../server`; the former `ops/../server` path would have resolved to `ops/server`. An isolated drill is still required. | `ops/scripts/restore-postgres.sh:35-37` |
| Uploads | Public and private files are local filesystem paths configured by env; Phase 9 confirmed 70 public and 45 private files match hashes. | `server/src/config.js:26-27`, `services/upload.js:53-56`, `docs/phase9-gate-report.md:86` |
| Not implemented | No schedule, GPG recipient/key management, offsite sync, ciphertext verification, upload backup, retention enforcement, PITR, backup-age alerting, immutable copies or RTO/RPO. | `ops/README.md:3`, `docs/database-recovery.md:46-59`, `docs/phase9-gate-report.md:114-116` |

## 2. Required capabilities and gap status

| Capability | Verified status | Recommendation | Classification | Acceptance evidence |
|---|---|---|---|---|
| Automated encrypted database backups | Not implemented; manual dumps only | Schedule `pg_dump -Fc` via cron/systemd/provider scheduler; GPG-encrypt to approved recipient; sync to offsite encrypted object storage; verify ciphertext upload and manifest | User + Paid provider + OpenCode scripts | Schedule config, 3 consecutive successful runs, manifests with sizes/hashes, offsite object listing |
| Backup retention | Template prunes local files by age only | Define approved retention (e.g., 30 daily + monthly copies), enforce on offsite storage with versioning/immutability where available | User + Paid provider | Retention policy and evidence that expired copies are removed while recent copies remain |
| Restore verification | Verified only for isolated local dumps | Monthly automated isolated restore: decrypt, hash, `pg_restore`, migration status, row-count sanity; alert on failure | OpenCode scripts + User | Restore log for the most recent backup with success/failure and elapsed time |
| Point-in-time recovery | Not implemented; provider capability unknown | Enable provider PITR/WAL if available; if not, record as residual risk and rely on more frequent logical backups | User + Paid provider | Provider setting evidence and tested restore-to-point in isolated DB |
| Upload backup strategy | No upload backup beyond local files | Back up public and private upload directories to encrypted storage with separate access controls; include private ID/milestone proofs in privacy/retention review | User + Paid provider + Professional | File-count/hash restore drill and retention/privacy approval |
| Backup integrity monitoring | Hash recorded manually; no alerting | Alert on backup age > target, size deviation, hash mismatch, decrypt failure, missing offsite copy | OpenCode design + User/Paid provider | Alert test with no private data in alert payloads |
| Recovery time objective | No approved RTO | Recommend RTO ≤4 hours for a controlled pilot; user must approve or change | User | Signed RTO decision and timed rehearsal |
| Recovery point objective | No approved RPO; unboundedly large today | Recommend RPO ≤24 hours with daily backups; ≤5–15 minutes only if PITR is enabled and tested | User + Paid provider | Signed RPO decision and evidence that schedule/PITR meets it |
| Disaster recovery rehearsal | Not performed | Rehearse DB + upload restore in an isolated environment, including DNS/app reconnect and application smoke checks | User + OpenCode support | Timed DR report with actual result, issues and sign-off |
| Secret recovery | No process | Store GPG private key/recovery material and DB credentials in approved secret manager with named owners and rotation procedure | User + Paid provider | Secret inventory and recovery drill without exposing values |

## 3. Recommended target state

```
Managed PostgreSQL (private, encrypted, PITR if available)
        |
        | daily pg_dump -Fc (encrypted, hashed)
        v
Encrypted offsite object storage (versioned, retention policy)
        ^                         |
        |                         | encrypted upload snapshots
Public/private upload volumes ----+

Scheduler:
  - verify dump magic + plaintext hash
  - encrypt with approved GPG recipient
  - upload ciphertext + metadata
  - prune expired copies
  - alert on failure/age/size/hash mismatch

Monthly isolated drill:
  - decrypt newest backup
  - verify hash
  - pg_restore into restore_test database
  - prisma migrate status
  - row-count sanity
  - restore upload files and compare hashes
  - run smoke checks
  - record elapsed time against RTO
```

## 4. Implementation sequence after approval

1. **OpenCode:** correct `restore-postgres.sh` path; add offsite sync/ciphertext verification; add upload backup/restore helper; add evidence schema. No external calls.
2. **User:** choose provider, storage bucket, GPG recipient/key custody, retention, RTO/RPO and who may authorize a restore.
3. **Paid provider:** provision encrypted object storage, scheduler and managed DB PITR if selected.
4. **OpenCode + User:** configure scheduler with non-secret environment references; run three consecutive backup cycles.
5. **OpenCode + User:** perform isolated restore and upload hash comparison; record elapsed time.
6. **Professional:** review retention/deletion of private proofs, ID documents and append-only audit data.
7. **User:** sign DR evidence and link it to the release gate.

## 5. Blank DR evidence register

| Drill ID | Date | Backup ID | Dump SHA-256 verified | Ciphertext verified | Restore target isolated | Migration status | Upload hashes | Elapsed time | RTO/RPO met | Outcome | Sign-off |
|---|---|---|---|---|---|---|---|---|---|---|---|
| DR-01 | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ | ______ | NOT EXECUTED | ______ |

Additional rows: one per scheduled backup cycle and one per quarterly/major rehearsal. Leave every field blank until performed.

## 6. Explicitly not claimed

- No automated backup is running.
- No offsite or immutable backup copy exists.
- No GPG recipient/key custody has been approved.
- No retention policy has been enforced.
- No PITR capability has been confirmed.
- No upload backup has been tested.
- No RTO/RPO has been approved or measured.
- No provider DR rehearsal has occurred.

Until these are closed, backup/DR remains a launch blocker.
