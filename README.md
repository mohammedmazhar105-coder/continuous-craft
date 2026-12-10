# Continuous Craft

React/Vite client and Node/Express API for a milestone-based interior marketplace. The only database is PostgreSQL, accessed with Prisma and versioned SQL migrations.

## Current phase

### Core platform

- PostgreSQL schema and versioned migrations: contractors, packages, portfolio items, briefs, quotes, projects, milestones, payments, fees, issues, reviews, status history and audit logs.
- Server-enforced admin, contractor and homeowner permissions. Private fields (`phone`, UPI ID, Udyam number, ID proof, references, admin notes) never appear in public responses.
- Approval workflow: `draft`, `pending`, `approved`, `rejected`, `paused`. Every status change records the actor, time and reason.
- Approved snapshots: an edit goes back to `pending`, but the previously approved version stays live until the edit is approved.
- Photo uploads: JPG/PNG/WebP, ≤5 MB, resized to 1600px WebP, stored in the file system. Only the URL/link, owner and approval status are stored in PostgreSQL. ID proof is private and has no public URL.
- Admin UI for contractor entry, packages, photos, login creation and the approval queue. Contractor login UI for self-service submissions.
- Public React pages: home, approved contractor directory and contractor detail, backed only by `/api/public/*`. Empty states replace missing data instead of showing sample content.
- No demo content, invented names, photos, prices, ratings, awards, counts or verified claims.

### Phase 4 — briefs, scope checks, quotations and written agreements

- Homeowners register with a password, submit a project brief with private reference photos, and can save a draft before submitting.
- Admin records a scope check as append-only `BriefScope` versions (`incomplete`, `under_review`, `ready`). Measurements, room-wise requirements, inclusions, exclusions and material expectations are stored per version.
- Admin invites 1–3 eligible contractors. Eligibility (approved profile, active status, verification level, approved scope version, brief still open) is enforced on the server.
- Contractors write quotations against the invited scope version. Drafts and rejected quotes are editable; every save writes an immutable `QuoteVersion` snapshot. Homeowners can request clarifications.
- Quotations enter the existing approval queue. Homeowners only see approved quotations with an approved snapshot; competing quotes are never exposed to each other.
- Homeowners compare quotes side by side, ask questions, and select or decline one. Only one quote per brief can be selected.
- Selecting a quote generates a written agreement containing snapshots of the scope, quote, package and stage plan. Statuses: `draft`, `awaiting_homeowner`, `awaiting_contractor`, `accepted`, `cancelled`.
- The project and its milestones are created only when **both** parties accept. Accepted agreements are immutable (application logic plus a PostgreSQL trigger). Amendments create a new version that requires both acceptances again.
- Platform fee rates live in one shared setting. The current defaults are 0% for homeowners and 10% for contractors; every accepted agreement snapshots both rates. Homeowner-facing fee text is hidden while the homeowner rate is 0.
- Milestone payments are collected by Continuous Craft and recorded by an admin. There is no payment gateway, no automatic money movement and no third-party fund-holding provider; see **Payments wording** below.
- Multi-record changes use Prisma transactions; sensitive actions write audit and status-history entries.

### Phase 5 — project delivery, proof, issues and company-collected funding

- Accepting an agreement creates the project and milestones. The homeowner, contractor and admin consoles now expose project delivery views.
- Milestone states: `awaiting_payment`, `funded`, `in_progress`, `completed_pending_approval`, `needs_staff_review`, `disputed`, `approved`, `released`, `refunded`, `partially_settled`. Work cannot start until an admin records the homeowner's payment to Continuous Craft as `funded`.
- Contractors start and submit stages with private proof. After submission the homeowner has 3 days to approve or raise an issue. When the window expires the milestone moves to `needs_staff_review`; the system never auto-approves.
- Contractor proof images are uploaded as private WebP files, are never stored in the public `/uploads` directory and are delivered only through role-authorized project-party endpoints. DTOs never expose storage paths or public proof URLs.
- Either project party can raise an issue against a project or milestone. Only an admin can change issue status, and resolutions require written notes; transitions are audited. An open issue freezes the affected milestone.
- Only an admin records money events: funding received, release to the contractor (amount minus the snapshotted contractor fee), refund, or cancellation settlement. The homeowner and contractor see the resulting status and ledger; they never record or confirm payments themselves.
- Funding, release, fee and refund entries are append-only in `payment_ledger_entries`. Amount, reference and timestamps are recorded once and are never updated or deleted. Legacy `Payment`/`Fee` rows from the earlier direct-UPI flow stay readable and are not rewritten.

### Phase 6 — Customer Dashboard

- The homeowner workspace now has a real overview derived from database records: account information, active projects, items awaiting homeowner action, quotes awaiting a decision, upcoming milestone actions, recent activity, unread in-app notifications and support access. No counts, ratings or activity items are invented.
- `My projects` lists the project reference, contractor, status, agreed amount, progress, next milestone, payment status and last activity. Project detail shows the accepted scope/agreement snapshot, milestones, history, payments, fees, issues, reviews and message threads, scoped to the project owner.
- The project tracker reuses Phase 5 workflow APIs for proof review, milestone approval, issue creation/resolution, payment records and remaining stages. It does not duplicate or bypass milestone rules.
- Homeowners can save and unsave publicly eligible contractors, review saved quotation information where available, compare approved quotes and inspect agreement history. Competing contractor quotes remain private.
- In-app messages and notifications support project-related threads, history, read/unread state, notification links and basic notification preferences. No email, SMS or WhatsApp delivery is configured or claimed.
- Payment views show the milestone status, amount, what the homeowner must pay and when, the recorded funding reference, proof review, approval or issue state, release/refund status and the contractor's net amount after the snapshotted fee.
- Eligible homeowners can submit one rating and written review per completed project. Reviews start `pending`, may be edited only while `pending` or `rejected`, and only `published` reviews appear publicly.
- Support uses the existing issue infrastructure: project-related requests, issue status visibility, support history and guidance for contacting the Continuous Craft team.

### Phase 7 — Admin Dashboard

- The admin operations overview is derived from real records: users by role, pending contractor verification, active projects, projects needing attention, open issues, pending milestone approvals, funding/release queues and fee snapshots.
- Contractor verification supports a queue, profile and document review, L1/L2/L3 decisions, checklists, notes, history, and account pause/restore. Private identity data is restricted to authorized admin views.
- User management supports search, role/status filters, account detail, activity counts and audited suspend/restore actions. Role changes are deliberately not exposed as a privileged shortcut.
- Project management supports search/status filters, homeowner and contractor associations, accepted agreement inspection, milestones, proof metadata, history and intervention flags. Accepted agreements remain immutable and amendments follow the existing process.
- Finance management supports the awaiting-payment queue, staff-review queue, dispute decisions, release/refund queue, cancellation split preview and settlement, ledger history and per-project fee snapshots. Legacy direct-UPI records remain readable. Reports distinguish agreement amounts, recorded money events and confirmed-collected amounts; recorded fees are never presented as collected revenue.
- Issue management shows the project, milestone, raiser, contractor proof, relevant scope/evidence, status, assigned admin and decision history. Authorized decisions (`fix_recheck`, `part_payment`, `cancel_stage`) require a reason. An open or in-progress issue freezes the affected milestone until resolution.
- Administrative settings cover supported operational rules only, with allowlisted keys and audited before/after values. Proposed fee defaults are display-only and never rewrite an existing agreement or fee record. Environment configuration is never exposed.
- Audit logs expose actor, action, target, timestamp and safe before/after data with filters. Audit and status-history tables are append-only at the database level.
- Reports use real Prisma aggregates for onboarding/verification, project status/completion, open issues, payments, fees, user activity and operational bottlenecks.

## System diagram

![Continuous Craft system architecture](.archify/architecture-continuous-craft-20261125-121158/system-architecture.svg)

![Phase 5 milestone and payment lifecycle](.archify/lifecycle-milestone-payment-20261125-122034/milestone-lifecycle.svg)

The [interactive architecture diagram](.archify/architecture-continuous-craft-20261125-121158/system-architecture.html), [architecture source evidence](.archify/architecture-continuous-craft-20261125-121158/source-evidence.md), [interactive lifecycle diagram](.archify/lifecycle-milestone-payment-20261125-122034/milestone-lifecycle.html) and [lifecycle source evidence](.archify/lifecycle-milestone-payment-20261125-122034/source-evidence.md) show the frontend, backend, database, API/auth boundaries, Phase 4/5 workflows, milestone/payment states, integrations, module dependencies and the no-`.git` verification limitation.

Phase 8 operational documents: [launch readiness scorecard](docs/launch-readiness.md), [security review](docs/security-review.md), [manual UAT programmes](docs/uat/README.md), [database recovery](docs/database-recovery.md), [monitoring and incidents](docs/monitoring-and-incidents.md), [production infrastructure](docs/production-infrastructure.md), [deployment and rollback](docs/deployment-and-rollback.md), [browser and accessibility](docs/browser-and-accessibility.md) and [legal/commercial checklist](docs/legal-commercial-checklist.md). These are review/readiness documents; they do not represent deployment, professional legal advice or completed manual testing.

## Run locally

1. Install Node.js 20+ and PostgreSQL.
2. In `server`, copy `.env.example` to `.env` and set the required names: `DATABASE_URL`, `JWT_SECRET`, `RATE_LIMIT_HMAC_SECRET`. Also read from `server/.env`: `PORT`, `TRUST_PROXY`, `CLIENT_ORIGIN`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME`, `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR`, `CSRF_ENABLED`.
3. In `server`, run `npm install`, `npm run prisma:generate` and `npm run migrate:deploy`.
4. In `client`, run `npm install`.
5. Double-click `start-continuous-craft.bat` in the project root. It starts the local PostgreSQL Windows service if needed, opens one server window and one client window, waits for `http://127.0.0.1:5173/`, then opens the site in the default browser.
6. To close only the two windows started by the launcher, double-click `stop-continuous-craft.bat`.

Both launchers use `%~dp0`, so they work from any location, including a Desktop shortcut. If a window fails, it stays open with the error.

## Server setup

```bash
cd server
cp .env.example .env
# edit .env: set DATABASE_URL, JWT_SECRET, RATE_LIMIT_HMAC_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm install
npm run prisma:generate
npm run migrate:deploy
npm run dev
```

All Phase 4, Phase 5 and Phase 6/7 migrations are included in `server/prisma/migrations`; `migrate:deploy` applies them in order. Phase 5 added the private `milestone_proofs` table. The Phase 6/7 migration is additive: saved contractors, internal message threads/messages, notifications, verification reviews, platform settings, payment confirmations, issue/review metadata and reporting indexes. It does not alter accepted agreements, overwrite payment/fee records, or remove existing SQL constraints and triggers. It also makes audit logs and status history append-only. For local schema changes, use `npm run migrate:dev -- --name describe_change` instead.

`DATABASE_URL` is a PostgreSQL connection string, for example:

```text
postgresql://postgres:postgres@localhost:5432/continuous_craft?schema=public
```

Secrets and the connection string stay in `server/.env`. Nothing database-related or secret is bundled into browser code. Optional absolute paths `UPLOAD_DIR` and `PRIVATE_UPLOAD_DIR` override the default `server/uploads` and `server/private-uploads` storage locations; the server test runner always sets both to temporary directories so test uploads never touch real storage. The admin account is bootstrapped only from `ADMIN_EMAIL`, `ADMIN_PASSWORD` and optional `ADMIN_NAME`; no admin credentials are committed to the repository. Homeowner accounts use `POST /api/auth/register` and the existing local JWT-cookie login.

## Client setup

```bash
cd client
npm install
npm run dev
```

The Vite dev server proxies `/api` and `/uploads` to the Express server.

Routes:

- `/` — home overview, approved contractor preview and company-collected milestone payment flow.
- `/contractors` — public approved contractor directory with DB-derived area, speciality and name filters.
- `/contractors/:id` — public approved contractor profile with published packages and photos.
- `/homeowner` — homeowner workspace: registration/sign-in, brief submission, private photos, scope versions, quote comparison, clarifications, agreements, **Projects** (milestone status, funding, proof, approval/issue, release/refund and net amount), plus **Dashboard**, project detail/tracker, saved contractors, messages, notifications, reviews, payments/fees, agreement PDF download and support.
- `/admin` — console: Contractors, Packages, Photos, Approvals, **Briefs & quotes**, **Projects & issues**, **Finance** (awaiting payment, staff review, disputes, release/refund, cancellation split), plus **Overview**, verification, user management, project management, issue decisions, settings, audit logs and reports.
- `/contractor` — console: Profile, Packages, Photos, **Quotes & agreements**, **Projects**, one-time platform terms acceptance, and read-only payment records with release status.

`/contractors` (plural) stays public; `/contractor` (singular) is the authenticated contractor console.

The client pins Rollup to its WebAssembly build (`npm:@rollup/wasm-node`) because this machine's application-control policy blocks the unsigned native Rollup `.node` binary. This is a build-tool-only workaround and does not affect browser output.

## Workflow (manual walkthrough)

1. As an admin, create and approve at least one contractor profile and create its login from the Contractors tab. The contractor must be `active`, `approved` and have verification level ≥ the brief's requirement.
2. At `/homeowner`, register and submit a brief. Optionally upload a reference photo; it stays private with the brief.
3. At `/admin`, open **Briefs & quotes → Scope check**, record the scope check and save a `Ready for quotation` version. Note its version number.
4. Open **Invitations**, select that ready version and invite 1–3 eligible contractors.
5. At `/contractor`, open **Quotes & agreements → Quote requests**, review the brief and approved scope, then submit a quotation (or save a draft first). Add stage amounts that add up to labour + materials.
6. At `/admin`, approve the submitted quote in the Approvals tab (type `quote`). Homeowners see only approved versions.
7. At `/homeowner`, open **Quotes**, compare the approved quotes, optionally ask a clarification, and select one. This creates an agreement in `awaiting_homeowner`.
8. The homeowner accepts; the agreement moves to `awaiting_contractor`. The contractor accepts from **Quotes & agreements → Agreements**. Only then are the project and milestones created.
9. Either party can propose an amendment. A new version is created and must be accepted by both parties. Accepted versions cannot be edited or cancelled.
10. At `/admin → Finance`, record the homeowner's payment to Continuous Craft for the first milestone (amount and reference). The milestone becomes `funded`; work cannot start before this.
11. At `/contractor → Projects`, start the funded milestone, upload a private proof image and submit it for approval.
12. At `/homeowner → Projects`, view the proof and approve, or raise an issue within 3 days. After 3 days the milestone moves to `needs_staff_review` for an admin decision; it is never auto-approved.
13. At `/admin → Finance`, release the milestone to the contractor. The release equals the milestone amount minus the contractor fee snapshotted in the accepted agreement. Refunds and cancellation settlements are also recorded here.
14. Either party can raise an issue from its Projects tab. At `/admin → Projects & issues`, review the issue queue, record a written resolution and adjust project status if needed; the affected milestone is frozen until then.
15. The ledger is append-only: funding, release, fee and refund entries are visible per project, and legacy direct-UPI records remain readable.

## API surface

- Homeowner: `POST /api/auth/register`; `GET|POST /api/homeowner/briefs`; `POST /api/homeowner/briefs/:id/submit|close|photos`; `GET /api/homeowner/briefs/:id/scopes|photos|quotes`; `GET /api/homeowner/quotes/:id|versions`; `POST /api/homeowner/quotes/:id/clarifications|select|reject`; `GET /api/homeowner/agreements`; `POST /api/homeowner/agreements/:id/accept|cancel|amend`.
- Admin: `GET /api/admin/briefs`; `POST /api/admin/briefs/:id/scopes|invitations`; `GET /api/admin/quotes`; `GET /api/admin/quotes/:id/history`; `GET /api/admin/agreements`; `POST /api/admin/agreements/:id/cancel|amend`. Quote review uses the existing `POST /api/admin/approvals/quote/:id` route.
- Contractor: `GET /api/contractor/invitations`; `POST /api/contractor/invitations/:id/quote`; `GET|PUT /api/contractor/quotes/:id`; `GET /api/contractor/quotes/:id/history`; `POST /api/contractor/clarifications/:id/respond`; `GET /api/contractor/agreements`; `POST /api/contractor/agreements/:id/accept|cancel|amend`.
- Phase 5 homeowner: `GET /api/homeowner/projects|issues`; `GET /api/homeowner/projects/:id`; `GET /api/homeowner/projects/:id/ledger`; `POST /api/homeowner/milestones/:id/approve`; `POST /api/homeowner/projects/:id/issues`; `GET /api/homeowner/milestones/:id/proof/:proofId`.
- Phase 5 contractor: `GET /api/contractor/projects|issues`; `GET /api/contractor/projects/:id`; `POST /api/contractor/milestones/:id/start|submit|proof`; `POST /api/contractor/projects/:id/issues`; `GET /api/contractor/milestones/:id/proof/:proofId`.
- Phase 5 admin: `GET /api/admin/projects|issues|fees`; `GET /api/admin/projects/:id`; `POST /api/admin/projects/:id/status`; `POST /api/admin/issues/:id/resolve`; `POST /api/admin/fees/:id/correct`; `GET /api/admin/milestones/:id/proof/:proofId`; `GET /api/admin/payments/queues`; `GET /api/admin/projects/:id/ledger`; `POST /api/admin/milestones/:id/fund|release|refund|decision`; `POST /api/admin/projects/:id/cancellation/preview|settle`.
- Phase 6 homeowner: `GET /api/homeowner/dashboard`; `GET /api/homeowner/projects/:id/detail`; `GET /api/homeowner/payments|fees`; `GET|POST|DELETE /api/homeowner/saved-contractors/:contractorId`; `GET|POST /api/homeowner/messages`; `GET|POST /api/homeowner/messages/:threadId`; `POST /api/homeowner/messages/:threadId/read`; `GET /api/homeowner/notifications`; `POST /api/homeowner/notifications/:id/read`; `POST /api/homeowner/notifications/read-all`; `GET|PUT /api/homeowner/notifications/preferences`; `GET /api/homeowner/reviews/eligible`; `GET|POST /api/homeowner/reviews`; `PUT /api/homeowner/reviews/:id`.
- Phase 6 public/contractor: `GET /api/public/contractors/:id/reviews`; `GET /api/contractor/payments` (read-only; legacy direct-UPI rows remain readable).
- Phase 7 admin: `GET /api/admin/dashboard`; `GET /api/admin/users`; `GET /api/admin/users/:id`; `POST /api/admin/users/:id/status`; `GET /api/admin/verification/contractors`; `POST /api/admin/verification/contractors/:id`; `GET /api/admin/verification/:contractorId/history`; `GET /api/admin/projects/:id/detail`; `GET /api/admin/payments`; `GET /api/admin/fees`; `POST /api/admin/issues/:id/assign`; `POST /api/admin/issues/:id/decision`; `GET|PUT /api/admin/settings`; `GET /api/admin/audit-logs`; `GET /api/admin/reports`.

## Permissions and data rules

- Homeowners can read only their own briefs, quotes and agreements. Contractors can read only briefs they were invited to and their own quotes/agreements. Admin-only routes reject non-admin tokens.
- Public API responses never include phone numbers, UPI IDs, private documents, ID proof or internal admin notes. Brief reference photos are private to the brief owner and admin.
- All Phase 4 inputs are validated server-side with Zod. Multi-record changes are wrapped in transactions; status history and audit logs record sensitive actions.
- A brief can have only one selected quote. A quote invitation produces one quote. Submitted quote versions and accepted agreements are append-only.
- Public visibility requires an approved snapshot, contractor `status = active` and `verificationLevel >= 1`. Paused items are hidden.
- Legacy `Payment.upiRef` values stay unique and legacy payment/fee rows stay append-only. The company-collected flow writes append-only `payment_ledger_entries`: funding, release, fee, refund and settlement events are new rows, never updates or deletes.
- Funding, release, refund and cancellation settlement each run in one Prisma `$transaction` with the matching milestone status change. Duplicate funding or release attempts are rejected.
- Phase 5 project reads are owner-scoped; other homeowners/contractors receive 404 rather than a distinguishable authorization response. Only the assigned contractor can start or submit a funded milestone, only the homeowner can approve or raise an issue, and only an admin can fund, release, refund, settle, resolve issues, change project status or correct fees.
- A milestone cannot start, be submitted or be approved without recorded funding. Approval still requires proof. After submission the homeowner has 3 days; expiry moves the milestone to `needs_staff_review`, never to `approved`. Release equals the milestone amount minus the contractor fee snapshotted in the accepted agreement.
- Milestone proof is stored in `private-uploads`, has no public URL, and is served only through authorized project-party download routes. Proof DTOs omit storage paths.
- JWT identity is revalidated against the user record on every authenticated request; suspending an account invalidates existing sessions. Admin routes require an active admin token, and admin actions that can affect money, identity documents or account status are audited.
- Phase 6 reads are owner- or participant-scoped: another homeowner's project, payment, fee, notification, message thread or review is not visible. Public reviews expose only `published` rows and derived counts.
- Contractor payment views are read-only. They never update the append-only ledger or legacy records, move money, or enable third-party fund movement.
- An open or in-progress issue freezes the affected milestone: submission, approval and release are rejected until an admin records a resolution/decision.
- Audit logs and status history are append-only through database triggers. Reports distinguish agreement amounts, recorded money events and confirmed-collected amounts; fee totals are never represented as verified revenue without confirmation.

## Tests

```bash
cd server && npm test           # applies migrations, regenerates Prisma client, runs all server suites
cd server && npm run test:coverage # same suite with Node's built-in coverage report
cd server && npm run perf       # isolated local API benchmark, writes a JSON report
cd server && npm run test:restore # isolated restore of the Stage 1 dump
cd client && npm run build      # production build
cd client && npm test -- --run  # client component tests, when the test framework is installed
```

The server test runner starts a temporary embedded PostgreSQL cluster, applies the real migrations with `prisma migrate deploy`, regenerates the Prisma client, then runs the Node test files serially. No Docker daemon or separately installed PostgreSQL server is required. The Phase 4 suite covers permissions, brief isolation, scope versioning, invitations, quote versioning and privacy, clarifications, quote selection, agreement immutability and amendment rules. The Phase 5 suite covers project isolation, milestone transitions, blocked-before-funding, private proof delivery, issue ownership and admin resolution, the 3-day review deadline, funding/release with the agreement fee snapshot, duplicate funding/release rejection, ledger append-only rules and audit/history records. The Phase 6/7 suite covers homeowner isolation, admin/contractor permissions, suspension, saved contractors, messaging, notifications, review eligibility/moderation, issue decisions and milestone freeze, fee-report distinctions, audit protection and private-data exposure. The functional-state regression suite covers public empty/invalid/missing states, login validation, unauthenticated and wrong-role denials, and homeowner empty-state data. The upload-isolation suite verifies that tests write only to temporary upload directories. The isolated E2E journey suite exercises synthetic homeowner, contractor and admin workflows through the real API; it is not real-world or manual UAT evidence and all fixtures are created and removed inside the test database.

`npm run perf` starts its own temporary embedded PostgreSQL cluster, applies migrations, seeds synthetic records, and measures API latency, throughput, HTTP errors, process CPU/memory and representative database query times. It refuses to run unless the resolved `DATABASE_URL` matches its temporary database. Results are local microbenchmark evidence only: they are not k6 results, not production/staging measurements, and not a substitute for capacity planning on deployment infrastructure.

## Migration and rollback

Apply all migrations with:

```bash
cd server
npx prisma migrate deploy
npx prisma generate
```

The Phase 6/7 migration is `20261125140000_phase67`. It only adds tables, columns, indexes, foreign keys and append-only triggers; it does not drop, rewrite or overwrite any existing record. Rolling back application code is safe because earlier code ignores the new tables. To reverse the database change in a non-production environment, restore the restricted pre-change database backup or drop the added tables/columns/triggers in reverse dependency order and delete the migration directory. Never reverse a migration on a database containing live Phase 6/7 data without a verified backup.

## Limitations

- Authentication is password-based with local JWT cookies; there is no OTP or external identity provider.
- There is no payment gateway, third-party fund-holding provider or automatic release API. Money movement is manual: an admin records funding received, release to the contractor, refunds and cancellation settlements in the append-only ledger. Webhooks, automatic reconciliation, contractor KYC and tax invoicing are not implemented.
- Notifications are internal to the application only. No email, SMS, WhatsApp, push provider or OTP login is configured. Fee defaults are 0% for homeowners and 10% for contractors, both configurable in one shared setting and snapshotted per accepted agreement. Commercial and legal validation is still required before any fee can be treated as an approved charge.
- Uploaded files use the local filesystem; configure a persistent volume for any real deployment.
- This repository is source code only. No deployment, production infrastructure or payment provider has been configured or enabled.

## Payments wording

Milestone payments are collected by Continuous Craft and recorded by an admin; there is no payment gateway connected to the application. The homeowner pays the next unpaid milestone, an admin records the funding, and release to the contractor equals the milestone amount minus the contractor fee snapshotted in the accepted agreement. The homeowner and contractor can see status, amounts, proof, approval or issue state, release/refund state and the contractor's net amount, but they cannot record money themselves. An issue freezes the milestone; expiry of the 3-day approval window sends it to staff review and never auto-approves it. Legacy direct-UPI records remain readable.
