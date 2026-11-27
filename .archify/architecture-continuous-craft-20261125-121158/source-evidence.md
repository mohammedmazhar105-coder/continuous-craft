# Source evidence for `system-architecture.html`

Verification date: 2026-11-25. Evidence is from the current working tree.

`C:\Users\fa479\continuous-craft` has no `.git` directory. Archify therefore cannot pin a commit or remotely verify source anchors, and no `meta.repository` or node `sources` are claimed in `candidate.json`. The diagram was checked manually against the following working-tree locations.

| Diagram claim | Working-tree evidence | Result |
|---|---|---|
| Public, homeowner, contractor and admin routes select distinct client apps | `client/src/App.jsx:6-32`; `client/src/homeowner/HomeownerApp.jsx:705-714,835`; `client/src/console/ConsoleApp.jsx:468-484,831-842` | Verified |
| Client calls `/api` with cookies and Vite proxies `/api` and `/uploads` to port 4000 | `client/src/api.js:9-27`; `client/vite.config.js:4-14` | Verified |
| Express mounts auth, admin, contractor, homeowner and public routers additively and returns JSON errors | `server/src/app.js:7-16,19-45,47-60` | Verified |
| JWT cookie auth and role guards enforce admin/contractor/homeowner roles | `server/src/middleware/auth.js:4-56,58-70` | Verified |
| Server modules are layered as routers → services → DTO/validation, not a replacement stack | `server/src/app.js:7-16`; `server/src/routes/contractorProjects.js:63-96`; `server/src/routes/homeownerWork.js:83-91`; `server/src/serializers.js:22-48,445-465`; `server/src/validation.js:354-367` | Verified |
| Project party checks are server-side and return 404 for non-parties | `server/src/services/projectWork.js:38-59,84-106` | Verified |
| Phase 4 scope versions, quote selection and agreement acceptance create the project and milestones from the accepted snapshot | `server/src/services/workflow.js:130-163,477-523,542-615` | Verified |
| Phase 5 milestones start, require proof before submission/approval, and proofs are role-authorized | `server/src/services/projectWork.js:141-232,234-274`; `server/src/routes/contractorProjects.js:63-71,90-98`; `server/src/routes/homeownerWork.js:83-91` | Verified |
| Issues can be raised by either party and only resolved by an admin with written notes and audit/history entries | `server/src/services/projectWork.js:276-366` | Verified |
| Direct UPI recording is homeowner-only, requires explicit fee acknowledgement, checks the approved milestone amount, snapshots rates from the accepted agreement, and writes payment, fees, milestone status, history and audit in one transaction | `server/src/validation.js:354-360`; `server/src/services/projectWork.js:368-445` | Verified |
| Admin fee corrections append a `corrected` row instead of mutating the original | `server/src/services/projectWork.js:447-482` | Verified |
| Prisma models cover projects, milestones, private proofs, append-only payments and fees; the Phase 5 migration is additive | `server/prisma/schema.prisma:531-624`; `server/prisma/migrations/20261121080000_init/migration.sql:426-449`; `server/prisma/migrations/20261125000000_phase5/migration.sql:1-25` | Verified |
| Public DTOs read approved snapshots only and omit private contractor fields | `server/src/serializers.js:8-48`; `server/src/constants.js:3-31` | Verified |
| Uploads accept JPG/PNG/WebP up to 5 MB, resize to WebP, and write private files to a separate directory with no public URL | `server/src/services/upload.js:8-11,21-35,37-65`; `server/src/config.js:26-27` | Verified |
| Tests start embedded PostgreSQL, apply real migrations, and the Phase 5 suite exercises project isolation and payment/proof/fee rules | `server/tests/run.js:34-73`; `server/tests/phase5.test.js:164-174,486-520` | Verified |
| Engineering MCP integrations are configured locally with explicit URLs/commands and permissions | `.opencode/opencode.jsonc:3-32,33+` | Verified |
| Runtime shape: PostgreSQL is the only database; Phase 4 and Phase 5 routers are additive | `README.md:5-25`; `server/src/app.js:34-43`; `server/prisma/schema.prisma:531-624` | Verified |
| Payment terms: direct UPI references only, no escrow or automatic payout, proposed fees disclosed and acknowledged | `README.md` “Payments wording”; `server/src/validation.js:354-360`; `server/src/services/projectWork.js:368-445` | Verified |

## Verification limits

- No commit hash, remote URL or clean checkout exists for this project, so Archify's repository-evidence gate could not be used. The HTML was finalized without `--repo-root`; its automated artifact, provenance, browser and readability gates passed.
- Automated route-readability review still reported one resolved crossover and one detoured relationship. A bounded layout repair was attempted; the lower-crossing placement was retained. Perceptual review of the captured screenshots could not be performed in this harness, so visual quality is not claimed.
