# Payment Flow Plan — Company-Collected Milestones

**Status:** design document for implementation.
**Scope:** move Continuous Craft from homeowner-recorded direct-UPI references to a
company-collected flow in which the homeowner pays the next unpaid milestone to
Continuous Craft, an administrator records the money event, and Continuous Craft
releases the milestone amount minus the snapshotted contractor fee to the
contractor. No real payment gateway is integrated; partner choice is still open.

**Hard constraints for this work**

- Never open, print or edit `.env` or any secret.
- Do not push, deploy, or change a remote.
- Do not integrate a real payment gateway.
- Database changes are additive, versioned SQL migrations. Existing migrations and
  existing rows are never edited or deleted. Financial records are append-only.
- No fake or hardcoded content in user-facing surfaces.
- Full server and client test suites run after each part; a failing suite stops the
  work and is reported before anything else is attempted.

The old direct-UPI flow is **not** deleted. It is left readable and is retired from
new use in Part 8. This keeps historical rows, tests and audit evidence valid.

---

## 1. Inventory — direct-UPI recording today

### 1.1 Data model and migrations

| Location | What it is |
| --- | --- |
| `server/prisma/schema.prisma:96-102` | `MilestoneStatus` enum: `pending`, `in_progress`, `submitted`, `approved`, `paid`. |
| `server/prisma/schema.prisma:104-111` | `PaymentStatus` enum: `pending`, `initiated`, `received`, `failed`, `refunded`. |
| `server/prisma/schema.prisma:667-683` | `Payment`: one row per milestone, `upiRef @unique`, `@@unique([milestoneId])`, append-only in intent. |
| `server/prisma/schema.prisma:685-702` | `Fee`: append-only fee rows tied to a `Payment`, with `correctsId` for compensating corrections. |
| `server/prisma/schema.prisma:704-719` | `PaymentConfirmation`: contractor acknowledgement of a homeowner-recorded UPI reference. Never moves money, never mutates `Payment`. |
| `server/prisma/migrations/20261121080000_init/migration.sql` | Creates `payments`, `fees`, `payments_upiRef_key`, and the `cc_reject_immutable_mutation()` trigger function plus `payments`/`fees` update/delete triggers. |
| `server/prisma/migrations/20261202000000_one_payment_per_milestone/migration.sql` | Adds unique index on `payments.milestoneId`; fails loudly on pre-existing duplicates. |
| `server/prisma/migrations/20261125140000_phase67/migration.sql:98,162-163` | Creates `payment_confirmations` and its foreign keys. |

### 1.2 Server routes

| Route | Handler | File |
| --- | --- | --- |
| `POST /api/homeowner/milestones/:id/payment` | `recordUpiPayment` | `server/src/routes/homeownerWork.js:53-65` |
| `POST /api/contractor/payments/:id/confirm` | `confirmPayment` | `server/src/routes/contractorPhase67.js` |
| `GET /api/contractor/payments` | `contractorPayments` | `server/src/routes/contractorPhase67.js` |
| `GET /api/homeowner/payments` | `homeownerPayments` | `server/src/routes/homeownerPhase67.js:34` |
| `GET /api/homeowner/fees` | `homeownerFees` | `server/src/routes/homeownerPhase67.js:34` |
| `GET /api/admin/payments` | `adminPayments` | `server/src/routes/adminPhase67.js:39` |
| `GET /api/admin/fees` | `listAdminFees` | `server/src/routes/adminProjects.js:63-72` |
| `POST /api/admin/fees/:id/correct` | `correctFee` | `server/src/routes/adminProjects.js:83-90` |
| `POST /api/homeowner/milestones/:id/approve` | `approveMilestone` | `server/src/routes/homeownerWork.js:44-51` |
| `POST /api/contractor/milestones/:id/start` | `startMilestone` | `server/src/routes/contractorProjects.js:46-53` |
| `POST /api/contractor/milestones/:id/submit` | `submitMilestone` | `server/src/routes/contractorProjects.js:55-62` |
| `POST /api/contractor/milestones/:id/proof` | `submitMilestoneProof` | `server/src/routes/contractorProjects.js:64-72` |

### 1.3 Services

| Service | Functions / behaviour |
| --- | --- |
| `server/src/services/projectWork.js` | `startMilestone`, `submitMilestone`, `submitMilestoneProof`, `approveMilestone`, `raiseIssue`, `resolveIssue`, `assertNoActiveIssue`, `recordUpiPayment` (creates `Payment` + two `Fee` rows from the accepted agreement snapshot and sets milestone `paid`). |
| `server/src/services/phase67/payments.js` | `paymentRows`, `homeownerPayments`, `contractorPayments`, `homeownerFees`, `adminPayments`, `confirmPayment`. |
| `server/src/services/phase67/admin.js` | `getPlatformFeeRates`, `listAdminFees`, `updateSettings`, `decideIssue` (`fix_recheck`, `part_payment`, `cancel_stage`). |
| `server/src/services/phase67/reports.js` | Fee/payment totals derived from agreement snapshot + `Fee` rows; labels proposed vs recorded vs contractor-confirmed. |
| `server/src/services/workflow.js` | Static agreement terms text that declares direct-to-contractor UPI payments and no platform-held funds; accepted snapshot is the fee source. |
| `server/src/services/payments.js` | Legacy helper that hardcodes 5% / 10%; referenced by tests, not the live route (tracked as P10-LEGAL-05). |
| `server/src/serializers.js` | `toPayment`, `toFee`, `toMilestone`, `toProject` (includes `feeSnapshot`). |
| `server/src/serializers.phase67.js` | `toPaymentExtended`, `toFeeExtended`, optional `contractorUpiId`. |
| `server/src/validation.js:196-202,496-509` | `paymentSchema`, `paymentRecordSchema`, `feeCorrectionSchema`, `issueCreateSchema`, `issueResolutionSchema`. |
| `server/src/validation.phase67.js:96-98,133-148` | `paymentConfirmationSchema`, `paymentQuerySchema`, `feeQuerySchema`, `issueDecisionSchema`. |
| `server/src/app.js:113-119` | Maps the unique `upiRef` violation to "This UPI reference has already been recorded". |
| `server/src/constants.js:5` | `upiId` is treated as a private field in responses. |

### 1.4 Client screens

| Screen / component | Old-flow behaviour |
| --- | --- |
| `client/src/homeowner/ProjectWorkspace.jsx` | Records a direct UPI reference after approval; shows/copies the contractor UPI ID; "Record UPI payment" form. |
| `client/src/homeowner/PaymentsFees.jsx` | "Direct UPI payments" records panel and fee list. |
| `client/src/console/ContractorPayments.jsx` | Lists direct UPI references and the contractor confirmation action. |
| `client/src/console/ContractorWork.jsx` | Milestone start/submit/proof and agreement surfaces. |
| `client/src/console/admin/AdminFinance.jsx` | Searches payments by UPI reference; fee correction UI. |
| `client/src/console/admin/AdminProjectsOps.jsx` | Admin project/milestone detail. |
| `client/src/phase5/Phase5Panels.jsx` | Legacy disclosed direct-UPI terms, record-payment form and admin project panels. |
| `client/src/console/ConsoleApp.jsx` | Navigation and role taglines ("Direct UPI payments, stage by stage"). |
| `client/src/homeowner/HomeownerApp.jsx` | Homeowner tagline and scoping copy. |
| `client/src/public/PublicApp.jsx`, `client/index.html` | Marketing copy: direct UPI, paid to contractor, no funds held. |
| `client/src/shared/DashboardUI.jsx` | `ProposedFeesNotice` copy. |
| `client/src/console/admin/AdminOverview.jsx` | Finance summary description. |
| `client/src/index.css:144-155` | Badge colours keyed by old status values. |

### 1.5 Messages and notifications

- `projectWork.js:498-504` — "Direct UPI payment recorded".
- `workflow.js:25` — "Payments are made directly to the contractor by UPI…".
- `phase67/reports.js:259` — report note that records are homeowner-recorded direct UPI references.
- `app.js:113-119` — duplicate UPI reference error text.
- `docs/legal-commercial-checklist.md`, `docs/launch-readiness.md`, `docs/phase10-*` docs — no-escrow and direct-UPI language.

### 1.6 Tests referencing the old flow

- `server/tests/database.test.js` — append-only `Payment`/`Fee`, duplicate UPI, corrections.
- `server/tests/phase5.test.js:543-680` — direct UPI recording, wrong role, duplicate reference, amount mismatch, race, fee correction.
- `server/tests/phase67.test.js:194-199,266-340,762-835,1012-1035,1168,1295-1311` — payment detail, contractor confirmation, admin filters, reports.
- `server/tests/fee-settings.test.js:183`, `server/tests/phase4.test.js:714`, `server/tests/e2e-journeys.test.js:221` — record payments through the old route.
- `server/tests/phone-validation.test.js` — UPI ID validation and privacy.
- `client/src/homeowner/ProjectWorkspace.test.jsx`, `ProjectWorkspace.fees.test.jsx`, `client/src/console/ContractorPayments.test.jsx`, `client/src/console/admin/AdminPanels.test.jsx`, `client/src/public/PublicApp.test.jsx` — old wording and UI.

### 1.7 Seed data

- There is no project seed script in the repository (only Prisma's bundled
  `pglite-seed.tar.gz` inside `node_modules`). No seed content must be changed.

---

## 2. Current milestone statuses and usage

| Status | Set by | Used for |
| --- | --- | --- |
| `pending` | Project creation / milestone creation | `startMilestone` only allows `pending`; proof is allowed for `in_progress`/`submitted`. |
| `in_progress` | `startMilestone` | `submitMilestone` only allows `in_progress`; proof upload allowed. |
| `submitted` | `submitMilestone` | `approveMilestone` only allows `submitted`; homeowner dashboards and admin queues count `submitted`. |
| `approved` | `approveMilestone` | `recordUpiPayment` only allows `approved`; homeowner "remaining" excludes approved/paid. |
| `paid` | `recordUpiPayment` | Terminal; a `Payment` row exists. |

The new flow must not silently reinterpret these values. Old rows stay as-is.
Serializers and UI map them for display (see §7) so historical projects remain
readable. New milestones start in the new state machine.

---

## 3. Target milestone state machine

New states (additive enum values; old values remain in the enum for legacy rows):

```
awaiting_payment
funded
in_progress
completed_pending_approval
needs_staff_review
disputed
approved
released
refunded
partially_settled
```

### 3.1 Transitions and guards

| From | To | Actor | Guard / rule |
| --- | --- | --- | --- |
| — | `awaiting_payment` | system | Milestone created from the accepted agreement. It is the next unpaid milestone or waits its turn. |
| `awaiting_payment` | `funded` | admin | Only the **next unpaid milestone** of the project may be funded. Amount must equal the milestone amount exactly. Only one funding ledger entry per milestone. Admin records the money event with a reference. |
| `funded` | `in_progress` | contractor | Blocked until funded. Only the milestone's contractor. |
| `in_progress` | `completed_pending_approval` | contractor | Completion ticket requires at least one proof photo and a note. Sets `completionSubmittedAt`. |
| `completed_pending_approval` | `approved` | homeowner | Within the 3-day approval window. |
| `completed_pending_approval` | `disputed` | homeowner | Raising an issue within the window freezes the milestone. |
| `completed_pending_approval` | `needs_staff_review` | system (compute-on-read) | 3 days pass with no approval or issue. **Never auto-approve.** |
| `disputed` | `approved` | admin | Decision "approve" measured against the written scope and reference photos. |
| `disputed` | `in_progress` | admin | Decision "redo"; contractor redoes the work. |
| `disputed` | `partially_settled` | admin | Partial decision with an approved gross completed-work value. |
| `needs_staff_review` | `approved` | admin | Decision "approve". |
| `needs_staff_review` | `in_progress` | admin | Decision "redo". |
| `needs_staff_review` | `partially_settled` | admin | Partial decision. |
| `approved` | `released` | admin | Admin marks ready for release. Release = milestone amount − snapshotted contractor fee. One release ledger entry. |
| any funded/active state | `refunded` | admin | Cancellation with zero completed-work value or explicit full refund. |
| any funded/active state | `partially_settled` | admin | Cancellation with an admin-recorded completed-work value. App computes and displays homeowner refund and contractor payout before saving. |

Terminal states: `released`, `refunded`, `partially_settled`. `approved` is not
terminal; it waits for an admin release. `disputed` and `needs_staff_review` freeze
money movement.

### 3.2 3-day approval timer

Chosen implementation: **compute-on-read**, not a scheduler.

- `completionSubmittedAt` is stored on the milestone when the contractor submits.
- A single service function `applyApprovalDeadline(tx, milestone, now)` runs:
  1. When a milestone is read through project/detail/list services.
  2. Before every milestone transition in the payment flow.
- If `status === 'completed_pending_approval'` and
  `now >= completionSubmittedAt + MILESTONE_APPROVAL_WINDOW_DAYS`, it atomically:
  - sets `status = 'needs_staff_review'`,
  - writes `status_history`,
  - writes an audit entry,
  - notifies the homeowner, contractor and admin queue.
- The window is a dedicated server constant/config of **3 days**
  (`MILESTONE_APPROVAL_WINDOW_DAYS`), not the display-only `approvalWindowDays`
  setting used for quotes. The deadline is shown in the UI from the stored
  `completionSubmittedAt`.

Why compute-on-read: no background worker, no missed cron on a single-process
deployment, idempotent, and an admin opening the queue is exactly when the state
needs to be correct. The trade-off is that the transition materializes on the first
read after the deadline; the UI must therefore also show the computed deadline so a
stale status is never misleading.

### 3.3 Cancellation settlement

For a project cancellation, the admin records the **completed-work value** (gross,
before contractor fee) for each funded/active milestone.

- Homeowner refund = funded amount − completed-work value.
- Contractor gross = completed-work value; contractor fee = round(gross × snapshotted
  `contractorFeeRate`); contractor payout = gross − fee.
- Both numbers are shown before saving, then persisted as append-only ledger entries.
- The milestone becomes `partially_settled` when both refund and payout are non-zero,
  `refunded` when the payout is zero, and `released` when the refund is zero.
- A partial dispute decision uses the same math with the admin's approved amount.

---

## 4. Append-only payment ledger

### 4.1 Table design

New model `PaymentLedgerEntry` / table `payment_ledger_entries`:

| Column | Type | Notes |
| --- | --- | --- |
| `id` | uuid | Primary key. |
| `projectId` | uuid | Non-null FK to `projects`, `ON DELETE RESTRICT`. |
| `milestoneId` | uuid nullable | FK to `milestones`, `ON DELETE RESTRICT`. Null only for project-level adjustments. |
| `type` | `PaymentLedgerEntryType` | See below. |
| `amount` | Decimal(14,2) | Positive; direction is encoded by `type`. |
| `reference` | text | Bank/UPI/UTR/cheque/receipt reference recorded by admin; empty allowed only where the provider does not supply one. |
| `note` | text | Admin note / decision context. |
| `recordedById` | uuid | FK to `users`, `ON DELETE RESTRICT`. Admin who recorded the event. |
| `createdAt` | timestamptz | Event time. |

`PaymentLedgerEntryType`:

| Value | Meaning | UI wording |
| --- | --- | --- |
| `homeowner_funding` | Homeowner paid the milestone amount to Continuous Craft. | "paid to Continuous Craft" |
| `contractor_release` | Continuous Craft released the net amount to the contractor. | "released to contractor" |
| `contractor_fee` | Contractor fee retained/deducted at release. | "contractor fee" |
| `homeowner_refund` | Continuous Craft refunded the homeowner. | "refunded to homeowner" |
| `adjustment` | Explicit compensating correction; never edits an earlier row. | "adjustment" |

Ledger invariants (enforced by service + DB where possible):

- One `homeowner_funding` row per milestone:
  `CREATE UNIQUE INDEX ... ON payment_ledger_entries(milestoneId) WHERE type = 'homeowner_funding'`.
- At most one `contractor_release`, one `contractor_fee` and one `homeowner_refund`
  per milestone (partial unique indexes), so a settlement or release cannot be
  recorded twice.
- For a released milestone: `homeowner_funding = contractor_release + contractor_fee`.
- For a partial settlement: `homeowner_funding = contractor_release + contractor_fee + homeowner_refund`.
- Amounts are derived from the accepted agreement snapshot (`contractorFeeRate`),
  never from live `PlatformSetting` values.
- Update and delete triggers reuse `cc_reject_immutable_mutation()`.
- The admin API rejects any client-supplied amount that does not equal the computed
  amount, and rejects duplicate funding/release/refund events.

### 4.2 Relationship to the legacy `Payment` / `Fee` tables

- `payments` and `fees` remain in the schema and keep their append-only triggers.
- New money events are written **only** to `payment_ledger_entries`.
- Old `payments`/`fees` rows stay readable. Reports and admin views label them as
  legacy direct-UPI records and keep them separate from company-collected totals.
- No migration rewrites old `Payment`/`Fee` rows.

### 4.3 Admin decision record

Decision context that is not a money event lives on the existing `Issue` row
(`decision`, `decisionReason`, `resolvedById`, `resolvedAt`) plus an audit entry and
a `status_history` row. The admin decision form accepts:

- decision: `approve` | `redo` | `partial`,
- completed-work value (for `partial`),
- a written reason,
- explicit acknowledgement that the decision was measured against the written scope
  and the submitted reference photos.

`redo` returns the milestone to `in_progress`. `approve` moves to `approved`.
`partial` writes the settlement entries and moves to `partially_settled`.

---

## 5. Rule placement — which rules live where

| Rule | Lives in |
| --- | --- |
| Milestone state names and legal transitions | `shared/paymentStates.js` (pure data, imported by server and client) and the transition service. |
| Funding only for the next unpaid milestone | `server/src/services/paymentFlow.js` transaction, using project milestone sequence. |
| Exact funding amount, one funding entry | `server/src/services/paymentFlow.js` + validation + partial unique index. |
| Contractor cannot start before funded | `startMilestone` guard reading milestone status `funded`. |
| Completion ticket requires proof photo | `submitMilestone` guard + `submitMilestoneProof` requirement. |
| 3-day timer → `needs_staff_review` | `applyApprovalDeadline` called on read and before transitions. |
| Issue freezes the milestone | `raiseIssue` sets `disputed`; `assertNoActiveIssue` blocks release. |
| Admin decision approve/redo/partial | `decideMilestone` in `paymentFlow.js`, reusing `decideIssue` audit/history patterns. |
| Release = amount − snapshotted fee | `releaseMilestone` in `paymentFlow.js`, reading the accepted agreement snapshot. |
| Cancellation split | `settleCancellation` in `paymentFlow.js`, computing refund and payout before write. |
| Only admins record money events | `requireAdmin` routes + service-level `assertRole(actor, 'admin')`. |
| Provider boundary | `server/src/services/paymentProvider.js` (interface) + `manualProvider` implementation. |
| All user-facing payment wording | `shared/paymentWording.js` + `client/src/shared/paymentWording.js` re-export. |
| Validation of money inputs | `server/src/validation.payments.js` (new), imported by routes. |
| Fee rate defaults and snapshots | Existing `PlatformSetting` keys and `Agreement` snapshot (already committed in `cb87d59`). |

### 5.1 Provider interface (Part 3)

A single interface:

```js
createManualProvider() => {
  id: 'manual',
  async recordFunding({ actor, milestone, amount, reference, note }),
  async recordRelease({ actor, milestone, amount, feeAmount, reference, note }),
  async recordRefund({ actor, milestone, amount, reference, note }),
}
```

The manual implementation writes the corresponding `PaymentLedgerEntry` row and is
the only implementation for now. A future gateway implementation must satisfy the
same interface and must not change milestone rules. The provider id is stored on the
ledger row (or in a `provider` column) so future reconciliation can tell manual
entries apart.

---

## 6. Legacy retirement (Part 8)

- New UI hides the old "Record UPI payment" form and the contractor UPI copy block.
- Old routes are disabled for new use with an explicit `410 Gone` style response or
  a redirect to the new flow; they are not deleted while old data exists.
- Old `Payment`/`Fee` rows remain readable in admin finance with a "Legacy direct UPI"
  label; they are excluded from company-collected totals.
- Existing server tests that exercise the old route are updated to assert the
  retirement response, while append-only and old-data-readability tests stay.
- New wording file replaces every direct-UPI payment statement with the approved
  company-collected wording. Marketing copy that says "paid to the contractor" is
  rewritten to "paid to Continuous Craft" / "released to contractor". The words
  "escrow", "guaranteed" and "payout" are not used in UI.

---

## 7. Readability mapping for legacy rows

| Legacy status | Displayed as | Notes |
| --- | --- | --- |
| `pending` | Awaiting payment (legacy) | Old row, never transitioned by new code. |
| `in_progress` | In progress | Same meaning. |
| `submitted` | Completed, awaiting approval (legacy) | Old submitted row; admin can still process it. |
| `approved` | Approved (legacy direct payment) | Old approved row; old payment path stays readable. |
| `paid` | Paid directly (legacy) | Old direct-UPI completed row. |

New code never writes `pending`/`submitted`/`paid`. A one-time compatibility helper
maps legacy values for serialization and reporting. No row is rewritten.

---

## 8. Test plan

Server tests (new `server/tests/payment-flow.test.js` plus updates):

1. Contractor cannot start a milestone before funding.
2. Funding must be exactly the milestone amount.
3. Duplicate funding is rejected (service and unique index).
4. Only the next unpaid milestone can be funded (out-of-order rejected).
5. 3-day timer moves `completed_pending_approval` → `needs_staff_review` on read,
   never to `approved`.
6. Raising an issue freezes the milestone and blocks release.
7. Release uses the snapshotted contractor fee, not current settings.
8. Cancellation split computes refund and contractor payout from completed-work value.
9. Old `Payment`/`Fee` rows remain readable and are not migrated.
10. Permissions: homeowner cannot record funding/release/refund; contractor cannot
    approve or settle; only admins record money events.
11. Approval, redo and partial admin decisions write the expected ledger and history.
12. Append-only triggers reject update/delete on ledger rows.

Client tests:

- Milestone status, amount, what/when to pay, proof, approve/raise issue, release
  status and contractor net after fee render from the new API shape.
- Admin queues render awaiting-funding, staff-review, dispute decision, release and
  refund, and cancellation settlement.
- Old direct-UPI panels are absent or clearly labelled legacy.
- Wording file is the only source of payment phrases.

---

## 9. Implementation order

1. **Part 2** — additive enum values, `completionSubmittedAt` etc., `payment_ledger_entries`, triggers, partial unique indexes.
2. **Part 3** — provider interface + manual provider.
3. **Part 4** — server rules, transitions, timer, freeze, release, cancellation, tests.
4. **Part 5** — admin screens.
5. **Part 6** — homeowner and contractor screens.
6. **Part 7** — agreement PDF download and one-time contractor terms acceptance.
7. **Part 8** — retire old direct-UPI screens/routes, wording centralization, final
   full-suite run.

## 10. Decisions still needed before connecting a partner

- Which payment partner (payment aggregator vs. nodal account vs. other) and
  whether Continuous Craft may hold customer funds at all.
- Legal/tax treatment of the contractor fee, GST, invoices and TDS.
- Refund/dispute authority limits and who bears completed-work cost.
- Retention and privacy policy for references, proofs and dispute evidence.
- Whether any gateway-specific state (authorization, settlement delay, chargeback)
  needs new milestone states or ledger types before integration.
