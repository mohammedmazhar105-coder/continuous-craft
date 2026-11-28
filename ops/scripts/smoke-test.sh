#!/usr/bin/env bash
# Template only. Checks non-sensitive production-visible behaviour.
set -euo pipefail

BASE_URL="${1:?Base URL is required}"
BASE_URL="${BASE_URL%/}"

check_status() {
  local path="$1"
  local expected="$2"
  local actual
  actual="$(curl -sS -o /dev/null -w '%{http_code}' "$BASE_URL$path")"
  if [[ "$actual" != "$expected" ]]; then
    echo "FAIL: $path returned $actual, expected $expected" >&2
    exit 1
  fi
  echo "PASS: $path returned $actual"
}

check_status "/api/health" "200"
check_status "/api/csrf" "200"
check_status "/" "200"
check_status "/uploads/private-proof-must-not-exist.webp" "404"

HEADERS="$(curl -sSI "$BASE_URL/api/health")"
for header in "x-content-type-options: nosniff" "x-frame-options: DENY"; do
  name="${header%%:*}"
  value="${header#*:}"
  value="${value# }"
  if ! grep -qi "^${name}:.*${value}" <<<"$HEADERS"; then
    echo "FAIL: missing security header $header" >&2
    exit 1
  fi
  echo "PASS: security header $header"
done

echo "Smoke checks passed. No private data was requested or logged."
