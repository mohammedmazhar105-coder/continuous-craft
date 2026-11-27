#!/usr/bin/env bash
# Template only. Requires approved encrypted storage and a GPG recipient.
# Never log DATABASE_URL, GPG passphrases or private payloads.
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL must be supplied by the secret store}"
: "${BACKUP_DIR:?BACKUP_DIR must be an approved encrypted storage path}"
: "${BACKUP_GPG_RECIPIENT:?BACKUP_GPG_RECIPIENT must be configured}"
: "${RETENTION_DAYS:=30}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK_DIR="$(mktemp -d)"
DUMP="$WORK_DIR/continuous_craft-$STAMP.custom.dump"
CIPHER="$BACKUP_DIR/continuous_craft-$STAMP.custom.dump.gpg"
META="$BACKUP_DIR/continuous_craft-$STAMP.json"

cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

mkdir -p "$BACKUP_DIR"

pg_dump --format=custom --no-owner --no-privileges --file="$DUMP" "$DATABASE_URL"

HASH="$(sha256sum "$DUMP" | awk '{print $1}')"
MAGIC="$(head -c 5 "$DUMP")"
if [[ "$MAGIC" != "PGDMP" ]]; then
  echo "ERROR: dump magic header verification failed" >&2
  exit 1
fi

gpg --batch --yes --trust-model always --encrypt --recipient "$BACKUP_GPG_RECIPIENT" \
  --output "$CIPHER" "$DUMP"

cat >"$META" <<EOF
{
  "createdAt": "$STAMP",
  "format": "custom",
  "encryptedPath": "$CIPHER",
  "sha256OfPlaintextDump": "$HASH",
  "magicHeader": "$MAGIC",
  "retentionDays": "$RETENTION_DAYS",
  "secretsExposed": false
}
EOF

# Prune only expired files; log the action without logging secret values.
find "$BACKUP_DIR" -maxdepth 1 -type f \( -name '*.custom.dump.gpg' -o -name '*.json' \) \
  -mtime "+$RETENTION_DAYS" -print -delete

echo "Backup created: $CIPHER"
echo "Plaintext dump SHA-256: $HASH"
