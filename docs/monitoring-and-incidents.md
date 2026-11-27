# Monitoring and incident readiness

**Status:** procedure only. No production monitoring, alerting or on-call system has been configured or validated. A blank ownership template is provided at `ops/on-call-matrix.template.md`; every role remains `NOT ASSIGNED`.

## Data-minimisation rule

Monitoring must never send personal data to a third party. Do **not** transmit names, emails, phone numbers, UPI IDs/references, Udyam numbers, identity-proof paths or URLs, message bodies, review text, brief/quote/project content, JWTs or cookies. Use aggregate counters and opaque request IDs only.

Recommended non-sensitive signals:

- HTTP status class by route family (not full URLs with IDs)
- request duration percentiles by route family
- process CPU, RSS, event-loop lag, active connections
- PostgreSQL connections, active queries, slow-query count, replication lag (if used)
- disk used/free for database and upload volumes
- backup success, age, size and restore-test result
- count of 401/403/429/5xx responses without actor identifiers in third-party systems

Internal application logs may use actor IDs and entity IDs when access-controlled; never log secrets, tokens, passwords, payment references or private file paths.

## Health endpoints

- `GET /api/health` — public liveness signal, currently returns `{ "ok": true }`.
- `GET /api/csrf` — issues a double-submit CSRF cookie/token for browser clients.

A production readiness probe should additionally verify a `SELECT 1` database query and return a non-disclosing status. Readiness/liveness endpoints must not expose version, environment, dependency versions, connection strings, user counts or error details.

## Alert thresholds (proposed, to be tuned in staging)

| Signal | Warning | Critical |
|---|---|---|
| 5xx rate | >1% for 5 minutes | >5% for 2 minutes |
| p95 latency | >500 ms for 10 minutes | >1 s for 5 minutes |
| DB connections | >70% of pool for 10 minutes | >90% for 5 minutes |
| Disk used | >75% | >90% |
| Backup age | >26 hours | >48 hours |
| Failed login throttle (429) | unusual sustained rise | sustained account-targeting pattern |
| Upload failures/error rate | >2% | >10% |

These thresholds are unvalidated starting points based on the local benchmark; they are not production capacity guarantees.

## Incident severity

| Severity | Meaning | Example | Target response |
|---|---|---|---|
| SEV-1 | Critical/high security or data loss exposure | Auth bypass, private proof leak, confirmed unauthorized data change, backup unusable | Immediate, launch blocker |
| SEV-2 | Major function unavailable | Login, quote acceptance, payment record or approval unavailable for all users | Same working day |
| SEV-3 | Partial degradation | One role/flow affected with a workaround | Next business day |
| SEV-4 | Minor/cosmetic | Non-blocking UI issue | Backlog |

Any critical/high OWASP finding blocks launch until fixed and retested. Any confirmed unauthorized access to identity proofs, UPI references or account data must be treated as SEV-1.

## Response procedure

1. Record detection time, reporter, affected service and severity.
2. Preserve evidence: timestamped logs, request IDs, database snapshot if safe; do not alter or delete source records.
3. Contain: revoke/replace exposed secrets, block offending IP/range at the reverse proxy, suspend affected accounts through the existing admin status control, or pause the affected route.
4. Diagnose using append-only audit log and status history; do not edit immutable records directly.
5. Recover using the documented restore procedure only in an isolated environment first.
6. Fix with a reproducer test where possible, rerun the full server/client suites, then deploy only with explicit approval.
7. Write an RCA: root cause, impact, detection gap, fix, verification, prevention action and owner.

## Escalation matrix (to be filled before launch)

| Role | Responsible person | Contact | Authority |
|---|---|---|---|
| Technical on-call | NOT ASSIGNED | NOT ASSIGNED | Initial containment |
| Database owner | NOT ASSIGNED | NOT ASSIGNED | Restore approval |
| Security reviewer | NOT ASSIGNED | NOT ASSIGNED | Severity classification |
| Legal/privacy contact | NOT ASSIGNED | NOT ASSIGNED | Breach notification decision |
| Product owner | NOT ASSIGNED | NOT ASSIGNED | Launch/rollback decision |

No escalation contact has been supplied or validated. This is a launch blocker.
