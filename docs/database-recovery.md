# Database backup, retention and restore procedure

## Current verified state

- Stage 1 recovery dump: `cc-phase8-backup-20261126-221634.custom.dump`, 106,449 bytes.
- Stage 1 SHA-256: `80c0f9b5c8df007e5ec697568cd0771780a65e63c1a39303f225f0fc645ce684`.
- Phase 9 pre-upgrade dump: `cc-phase9-dep-backup-20261127-131631/db/continuous_craft-20261127-131631.custom.dump`, 106,449 bytes.
- Phase 9 SHA-256: `19688847fda9c9391baa26ee16fe4f93c7b47d4b2f707d825383f7a9c280315c`.
- Both dumps were verified with `PGDMP` magic header and `pg_restore --list` (259 TOC lines). Stage 7 performed a real isolated restore of the Stage 1 dump; the Phase 9 upgrade stages reran `npm run test:restore` successfully.
- Restored database had 29 base tables, 1 active admin and 0 records in the other checked business tables.
- `prisma migrate status` reported 5 migrations applied at that historical restore point; the current Phase 10A schema has 6 migrations and reports up to date.

## Create a logical backup

```bash
pg_dump --format=custom --no-owner --no-privileges \
  --file="continuous_craft-YYYYMMDD-HHMMSS.custom.dump" \
  "$DATABASE_URL"
```

Then record: size, SHA-256, `PGDMP` header, `pg_restore --list` exit code and TOC line count, creation time, source host/database (redacted if shared), and the identity of the operator. Store the dump encrypted in access-controlled storage separate from the application host.

## Restore into an isolated database

```bash
createdb --host=<host> --port=<port> --username=<user> continuous_craft_restore_test
pg_restore --clean --if-exists --no-owner --no-privileges \
  --host=<host> --port=<port> --username=<user> \
  --dbname=continuous_craft_restore_test \
  continuous_craft-YYYYMMDD-HHMMSS.custom.dump
DATABASE_URL='postgresql://<user>@<host>:<port>/continuous_craft_restore_test?schema=public' \
  npx prisma migrate status
```

**Never restore over the live database without an explicit, separately approved incident decision.**

Local automated proof:

```bash
cd server
npm run test:restore
```

This script verifies the dump hash/header, restores into a temporary embedded PostgreSQL cluster, checks row counts and migration status, and confirms the development database is unchanged.

## Retention policy (proposed, not implemented)

| Backup | Retention | Storage |
|---|---|---|
| Daily logical dump | 30 days | Encrypted, access-controlled, offsite from app host |
| Weekly dump | 90 days | Encrypted, immutable/versioned |
| Monthly dump | 12 months | Encrypted, restricted |
| WAL archives / PITR | Provider-dependent | Encrypted, tested restore |

Deletion must be automated and logged, but never before the retention period expires. At least one retained copy must be isolated from credentials that could delete production data.

## PITR assessment

No PITR or WAL archiving is configured in the current local setup. A logical dump alone cannot restore to an arbitrary point between backups. If the production provider supports PITR, enable it on the production database, verify encryption and retention, and perform a separate point-in-time restore test into an isolated database before launch. Until then, RPO is bounded by the backup interval and RTO is unvalidated.

## Migration recovery

Migrations are additive and applied with `prisma migrate deploy`. Applied migration files must never be rewritten. After restore, `migrate status` must report up to date. If a migration fails midway, restore the last known-good backup into an isolated database, diagnose the failing SQL, then reapply migrations in order; do not hand-edit schema tables to bypass the failure.

## Restore verification checklist

- [ ] Dump hash matches the recorded value.
- [ ] `pg_restore --list` exits 0 and has a plausible TOC.
- [ ] Restore into an isolated database exits 0.
- [ ] Base table count and expected row counts match the source baseline.
- [ ] `prisma migrate status` reports up to date.
- [ ] Application smoke test passes against the restored database.
- [ ] No private user data appears in logs or third-party systems.
- [ ] Restore time and operator recorded.
- [ ] Live database untouched.

## Status

The checklist above passed for the Stage 1 dump in an isolated local cluster and was rerun successfully after the Phase 9 dependency changes. The Phase 9 pre-upgrade dump is also verified. Automated encrypted backups, retention enforcement, PITR, provider DR rehearsal and production storage remain OPEN; local templates are in `ops/scripts/`.
