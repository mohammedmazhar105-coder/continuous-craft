# Source evidence for `milestone-lifecycle.html`

Verification date: 2026-11-25. Evidence is from the current working tree.

`C:\Users\fa479\continuous-craft` has no `.git` directory, so no commit hash or remote could be pinned. The diagram was finalized without `--repo-root`; no `meta.repository` or node `sources` are claimed.

| Diagram claim | Working-tree evidence | Result |
|---|---|---|
| Milestone states are `pending`, `in_progress`, `submitted`, `approved`, `paid` | `server/prisma/schema.prisma:96-102` | Verified |
| Only the assigned contractor can start a `pending` milestone | `server/src/services/projectWork.js:38-59,141-169` | Verified |
| Submission requires `in_progress` status and at least one proof | `server/src/services/projectWork.js:171-199` | Verified |
| Approval requires `submitted` status, proof, and the homeowner party check | `server/src/services/projectWork.js:234-263` | Verified |
| Recording UPI requires the homeowner role, explicit `feeAcknowledged: true`, an `approved` milestone and an exact amount match | `server/src/validation.js:354-360`; `server/src/services/projectWork.js:368-376` | Verified |
| Accepted agreement snapshot supplies homeowner/contractor fee rates | `server/src/services/projectWork.js:382-389`; `server/src/serializers.js:455-464` | Verified |
| Payment, two fee rows, milestone status, history and audit are written in one transaction | `server/src/services/projectWork.js:378-444` | Verified |
| Payment status is separate from milestone status; fees are append-only with corrections as new rows | `server/prisma/schema.prisma:104-116`; `server/src/services/projectWork.js:447-482`; `server/prisma/migrations/20261121080000_init/migration.sql:426-449` | Verified |
| Duplicate UPI references are rejected and roll back the milestone change | `server/prisma/schema.prisma:602-615`; `server/tests/phase5.test.js:486-500` | Verified |

Automated artifact, provenance, browser and readability gates passed. Perceptual review of screenshots was not possible in this harness.
