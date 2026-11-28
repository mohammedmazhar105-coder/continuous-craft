# Phase 10B backup and restore runbook plan

**Date:** 2026-11-28
**Status:** PLANNING ONLY — no backup, restore, migration, database connection, encryption operation or storage change was executed in Phase 10B.
**Boundary:** This document does not generate or print secrets, contact providers, purchase storage, modify scripts, restore data or touch production. Procedures below are owner-gated future actions.

## 1. A–E work classification

| Code | Class | Use in this runbook |
|---|---|---|
| **A** | OpenCode | Prepares runbook and evidence schema only. |
| **B** | User | Approves schedule, retention, RTO/RPO, encryption ownership, restore window and risk acceptance. |
| **C** | Professional | Reviews retention/deletion of personal proofs and third-party data flows. |
| **D** | Participant | Not involved in backup/restore engineering. |
| **E** | Paid provider | Supplies database, encrypted object storage, scheduler, PITR/WAL and monitoring where selected. |

## 2. Current verified baseline

| Item | Evidence |
|---|---|
| Phase 10A pre-migration local dump: `C:\Users\fa479\AppData\Local\Temp\opencode\cc-phase10a-pre-migration-20261127-212717.dump` | `docs/phase10-security-implementation-report.md:13-16` |
| SHA-256: `a8ab2157fe19bd7512dc5de1233aafef04b6720f46d0f13fcfc11672b4248c6a` | Verified before the local migration. |
| Size: 106,438 bytes; `PGDMP` header; 259 TOC lines. | `pg_restore --list` verification previously recorded. |
| Local schema: 6 migrations applied and up to date. | `docs/phase10-security-test-evidence.md:18` |
| `ops/scripts/backup-postgres.sh` and `restore-postgres.sh` are templates only. | `docs/ci-cd-and-ops-readiness.md`, `ops/README.md` |
| No automated schedule, offsite destination, retention enforcement, PITR, upload backup or approved RTO/RPO exists. | `docs/phase10-disaster-recovery-plan.md`, `docs/phase10-blocker-register.md` |
| Known template defects: restore script path resolves incorrectly; smoke script is non-executable in Git. | `docs/phase10-blocker-register.md:62,66` |

The local dump is evidence of a development safety step. It is not a staging or production backup program.

## 3. Decisions required before using this runbook

| ID | Required decision | Owner class | Status |
|---|---|---|---|
| BR-01 | Backup destination, encryption recipient/key ownership and access list. | B + E | UNDECIDED |
| BR-02 | Schedule and backup frequency tied to the approved RPO. | B + E | UNDECIDED |
| BR-03 | Retention period, versioning and immutability/object-lock behavior. | B + E, C review | UNDECIDED |
| BR-04 | RTO and RPO with a timed rehearsal target. | B | UNDECIDED |
| BR-05 | PITR/WAL availability and tested restore-to-point procedure. | B + E | UNDECIDED |
| BR-06 | Upload/public-file and private-proof backup scope, location and retention. | B + E, C review | UNDECIDED |
| BR-07 | Authority to run backup/restore, approve a restore and declare incident closure. | B | UNDECIDED |
| BR-08 | Fix owner for known script defects before operational use. | B + A after approval | UNDECIDED |

## 4. Backup procedure — future owner execution only

The following is a planning procedure. It was not run in Phase 10B.

1. **Precondition:** Confirm the environment, database identifier, backup reason and approval. Do not log `DATABASE_URL` or secret values.
2. **Pre-change gate:** Before migrations, deployments, data resets or destructive operations, create a fresh backup and verify it. Do not proceed on an unverified backup.
3. **Logical dump:** Use the project's approved custom-format `pg_dump` procedure (`--format=custom --no-owner --no-privileges`) into a temporary workspace accessible only to the operator.
4. **Integrity checks:** Record UTC timestamp, environment name, size, SHA-256, `PGDMP` magic header and `pg_restore --list` TOC count.
5. **Encryption:** Encrypt the dump to the owner-approved recipient/key. Do not paste passphrases, private keys or secret values into tickets, logs or documentation.
6. **Offsite copy:** Copy ciphertext and manifest to the approved encrypted destination. Verify object presence and hash after upload.
7. **Manifest:** Record backup ID, database identifier without credentials, size, plaintext SHA-256, ciphertext location, encryption recipient identifier, TOC count, operator and retention class.
8. **Retention:** Apply the owner-approved policy. Where supported, enable versioning/immutability so recent backups cannot be silently deleted.
9. **Monitoring:** Alert on backup age beyond target, size deviation, hash mismatch, decrypt failure and missing offsite copy. Alert payloads must contain aggregate/non-sensitive data only.
10. **Cadence:** Decide schedule from RPO. Daily logical backup alone cannot promise sub-daily recovery. PITR/WAL must be enabled and tested if a short RPO is required.

## 5. Isolated restore drill — future owner execution only

**Safety rule:** Never restore over a live/staging shared database. Restore only into a clearly isolated database whose name contains `restore` or `restore_test`.

1. **Select backup:** Choose a ciphertext backup and read the expected SHA-256 from its manifest.
2. **Preflight:** Confirm the target connection string points to an isolated restore database. Refuse if the target name does not satisfy the owner-approved restore naming rule.
3. **Decrypt:** Decrypt into a temporary workspace with restricted permissions. Do not print plaintext or secret values.
4. **Verify:** Check SHA-256 against the manifest, verify `PGDMP` magic header and inspect `pg_restore --list` TOC count.
5. **Restore:** Restore into the isolated database using the approved procedure. No production or shared staging data may be overwritten.
6. **Migrations:** Run `prisma migrate status` in the restored context and confirm the expected migration set is up to date.
7. **Data checks:** Verify base table count, active admin count and synthetic business-record counts against the manifest or expected baseline.
8. **Application smoke:** If the owner approves, point a temporary API instance at the restored database and run non-sensitive health/CSRF/read checks. Do not expose it publicly.
9. **Upload restore:** Restore public and private upload files to an isolated location; verify file count and hashes without opening private documents unnecessarily.
10. **Timing:** Record elapsed time for decrypt, database restore, migration check, application smoke and upload restore. Compare with RTO.
11. **Cleanup:** Remove temporary plaintext, revoke temporary access and record cleanup. Retain only the evidence manifest.
12. **Decision:** Record PASS/FAIL, issues and retest owner. A failed drill is an open blocker, not a completed backup program.

## 6. Known template limitations to resolve before operational use

| Finding | Impact | Required future action | Class |
|---|---|---|---|
| `restore-postgres.sh` formerly changed to `ops/../server` (`ops/server`); the path is now fixed locally to `ops/../../server`. | The former path could fail or use the wrong context. | Rerun an isolated drill with the fixed script before operational use. | A fixed; B/E to drill |
| `deploy.yml` invokes `ops/scripts/smoke-test.sh`; the former non-executable mode is fixed locally to `100755`. | The former mode could fail with permission denied. | Run the hosted smoke step after staging exists. | A fixed; B/E to verify |
| Backup template does not verify ciphertext upload or sync offsite by itself. | A local dump can be mistaken for offsite backup. | Add owner-approved offsite sync and post-upload verification before use. | B/E |
| Upload backup is not implemented. | Database restore alone will not recover photos/proofs. | Add encrypted file/volume backup and restore drill. | B/E, C review |
| No RTO/RPO is approved. | Success criteria are undefined. | Sign RTO/RPO and rehearse against them. | B |

## 7. Failure handling

- If a backup fails verification, treat it as nonexistent and stop the dependent change.
- If a restore target cannot be proven isolated, stop immediately.
- If plaintext dump material is exposed, follow the owner's incident procedure and rotate affected credentials as decided by B/E.
- If an alert contains personal data, suppress it and redesign the signal before further use.
- If a restore takes longer than RTO, record the miss and treat DR as unresolved.

## 8. Evidence template

| Field | Required value |
|---|---|
| Backup/restore ID | Opaque identifier. |
| Environment | Staging or owner-approved target; never production in Phase 10B. |
| UTC timestamp | Start and end. |
| Source/target identifiers | Non-secret identifiers only. |
| Size and SHA-256 | Recorded and compared. |
| `PGDMP` and TOC count | Recorded. |
| Ciphertext location | Owner-approved encrypted destination. |
| Operator and approver | Named roles. |
| Restore isolation proof | Target database name/context. |
| Migration status | Expected result. |
| Upload verification | File counts/hashes without exposing private content. |
| Duration vs RTO | Measured and compared. |
| Outcome | PASS/FAIL with issue ID and retest reference. |

## 9. Runbook conclusion

This runbook defines how backup and DR evidence must be produced. It does not prove that backups, PITR, offsite storage, retention or restore capability exist.

**Backup/DR plan status: PLANNING ONLY — OWNER DECISIONS REQUIRED — NOT OPERATIONAL.**
