# Phase 10A security environment contract

**Status:** local engineering implementation. Staging configuration is still required.
**Authority:** approved Phase 10A security decisions and rate-limit thresholds. This document does not approve production deployment.

## Required server variables

| Variable | Requirement | Notes |
|---|---|---|
| `DATABASE_URL` | Required | Existing PostgreSQL connection string. Must remain private. |
| `JWT_SECRET` | Required | Long, high-entropy random value; minimum 32 characters and sufficient entropy. Never commit. |
| `RATE_LIMIT_HMAC_SECRET` | Required | Separate long, high-entropy random value. Must not equal `JWT_SECRET`. Used only to HMAC throttle subjects. |
| `TRUST_PROXY` | Optional; default `false` | Set explicitly to a hop count (`1`), `true`, or a known IP/CIDR list. Literal `true` is rejected unless `TRUST_PROXY_TRUE_CONFIRMED=true`. Never leave permissive proxy trust on a direct-internet process. |
| `TRUST_PROXY_TRUE_CONFIRMED` | Optional; default false | Set only when an owner explicitly accepts literal `TRUST_PROXY=true`. It does not select a final staging value and must not be used to bypass topology evidence. |
| `CSRF_ENABLED` | Optional; default `true` | Do not disable in staging or production. Tests use `false` only for isolated business-workflow suites. |
| `CLIENT_ORIGIN` | Recommended | Exact browser origin; no wildcard. |

## Local notes

- The real `server/.env` is ignored by Git and must never be pasted into tickets, logs or documentation.
- The tracked `server/.env.example` now includes `RATE_LIMIT_HMAC_SECRET=replace-with-a-different-long-random-value` and `TRUST_PROXY=` (empty when directly exposed). These are placeholders only; no real secret value is committed. The test runner and local verification are unaffected.
- Add `RATE_LIMIT_HMAC_SECRET` to the local `server/.env` before starting `npm start`; the test runner injects its own isolated value. Generate a distinct value without printing it:
  ```powershell
  node -e "const fs=require('fs'),crypto=require('crypto');const p='server/.env';const t=fs.readFileSync(p,'utf8');if(!/^RATE_LIMIT_HMAC_SECRET=/m.test(t))fs.appendFileSync(p,'\nRATE_LIMIT_HMAC_SECRET='+crypto.randomBytes(48).toString('hex')+'\n')"
  ```
- Rotating `RATE_LIMIT_HMAC_SECRET` changes every throttle subject hash. Existing counters are then ignored, so rotation resets effective login counters. Record rotations in the operational log.
- Rotating `JWT_SECRET` invalidates all existing JWTs and sessions immediately.
- `TRUST_PROXY` must match the real deployment topology. With a single known reverse proxy, use `1` or that proxy's exact CIDR. If the API is directly exposed, leave it unset. Literal `true` requires the separate explicit confirmation `TRUST_PROXY_TRUE_CONFIRMED=true`; it remains unsuitable for a directly exposed API.

## Approved throttle policy

| Scope | Failures | Window | Block | Success clears? |
|---|---:|---:|---:|---|
| `ip+email` | 5 | 15 min | 15 min | Yes |
| `ip` | 30 | 15 min | 15 min | No — NAT-aware protection remains |
| `email` | 10 | 15 min | 15 min | Yes |

Malformed login payloads are counted; they keep the existing `400 Invalid request` validation response, which does not depend on whether an account exists. Unrecognised/inactive credentials return generic `401 Invalid credentials`. A blocked response is `429` with `Retry-After`. If the shared store cannot be checked or updated, login returns `503 Authentication temporarily unavailable.` and no token is issued.
