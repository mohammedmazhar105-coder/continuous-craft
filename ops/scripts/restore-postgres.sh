#!/usr/bin/env bash
# Template only. Restores into an isolated database; never restores over live data.
set -euo pipefail

: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL must point to an isolated restore database}"
: "${BACKUP_CIPHER:?BACKUP_CIPHER must be an encrypted backup path}"
: "${EXPECTED_SHA256:?EXPECTED_SHA256 must be supplied from the backup manifest}"

DB_NAME="$(node -e 'const u=new URL(process.argv[1]);process.stdout.write(u.pathname.replace(/^\//,""))' "$RESTORE_DATABASE_URL")"
case "$DB_NAME" in
  *restore_test*|*restore*) ;;
  *) echo "ERROR: refuse to restore into non-restore database: $DB_NAME" >&2; exit 1 ;;
esac

WORK_DIR="$(mktemp -d)"
cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

gpg --batch --yes --decrypt --output "$WORK_DIR/backup.custom.dump" "$BACKUP_CIPHER"

ACTUAL_SHA256="$(sha256sum "$WORK_DIR/backup.custom.dump" | awk '{print $1}')"
if [[ "$ACTUAL_SHA256" != "$EXPECTED_SHA256" ]]; then
  echo "ERROR: decrypted dump hash does not match the manifest" >&2
  exit 1
fi

if [[ "$(head -c 5 "$WORK_DIR/backup.custom.dump")" != "PGDMP" ]]; then
  echo "ERROR: dump magic header verification failed" >&2
  exit 1
fi

pg_restore --clean --if-exists --no-owner --no-privileges \
  --dbname="$RESTORE_DATABASE_URL" "$WORK_DIR/backup.custom.dump"

(
  cd "$(dirname "$0")/../../server"
  DATABASE_URL="$RESTORE_DATABASE_URL" npx prisma migrate status
)

echo "Isolated restore completed for database: $DB_NAME"
