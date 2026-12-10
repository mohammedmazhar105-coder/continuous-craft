# Phase 10 legal and commercial approval register

**Date:** 2026-11-27
**Status:** OPEN — no legal, CA, tax, accounting, privacy or commercial approval has been obtained.
**Hard rule:** the proposed 5% homeowner fee and 10% contractor fee are **not approved charges**. Do not activate, advertise, invoice or collect them until the decisions below are signed. Never promise that money is guarded, pooled or moved automatically.

## Legend

- **Verified fact** — current code/document state.
- **Recommendation** — proposed decision or workflow; not approved.
- **Unresolved assumption** — requires professional or business evidence.
- **Classification:** `OpenCode`, `User`, `Professional`, `Participant`, `Paid provider`.

## 1. Verified implementation context

| Area | Verified fact | Evidence |
|---|---|---|
| Proposed fee rates | Agreement snapshots default to `0.05` homeowner / `0.10` contractor; disclosure text says “proposed … not legally approved or collected silently”. | `server/src/services/workflow.js:7-16,402-403` |
| Live payment recording | Uses the accepted agreement snapshot rates, requires matching milestone amount and explicit `feeAcknowledged: true`, writes two append-only fee rows in one transaction. | `server/src/services/projectWork.js:410-494`, `server/src/validation.js:360-366` |
| Legacy fee helper | A separate helper still hardcodes 5%/10%; it is referenced by tests, not the live project route. | `server/src/services/payments.js:4-5,34-49` |
| Admin display defaults | Admin settings display proposed defaults only; they do not rewrite agreements or fees. | `server/src/services/phase67/admin.js:307-319`, `README.md:61` |
| Reports | Distinguish proposed agreement amounts, recorded fees and contractor-confirmed amounts; recorded amounts are not presented as verified revenue. | `server/src/services/phase67/reports.js`, `README.md:59,164` |
| Payment model | Company-collected: the homeowner pays Continuous Craft for each milestone before work starts, and the team records funding, release, fee and refund entries. No payment gateway is connected and no automatic collection is claimed. | `server/src/services/workflow.js`, `README.md` payments wording |
| Agreement terms | Static payment/fee/cancellation/issue-resolution strings are copied into accepted snapshots. | `server/src/services/workflow.js:7-16,399-404` |
| Refund status | `PaymentStatus` includes `refunded`, but no refund workflow is implemented. | `server/prisma/schema.prisma:103-110` |
| GST/invoicing | No GST or invoice fields found in `Payment`/`Fee` models. | `server/prisma/schema.prisma:615-651` |
| Reviews | One review per completed project; `pending → published`; published reviews are immutable. | `server/src/services/phase67/reviews.js:41-147` |
| Existing checklist | All boxes are unchecked; no professional review obtained. | `docs/legal-commercial-checklist.md:3,19-56` |

## 2. Decisions requiring human professional approval

| ID | Decision | Professional / decision owner | Key inputs from code | Status | Approval artifact required |
|---|---|---|---|---|---|
| LEG-01 | Approve or reject the 5% homeowner fee: calculation base, display timing, wording and consent evidence. | Commercial owner + lawyer/CA | `workflow.js:10-11`, `projectWork.js:429-455`, `validation.js:360-366` | OPEN | Signed fee decision with example calculation and approved disclosure text |
| LEG-02 | Approve or reject the 10% contractor fee: collection/deduction mechanics, invoice/statement and tax treatment. | Commercial owner + CA/lawyer | `projectWork.js:443-455`, `payments.js:4-5` | OPEN | Signed fee decision; no collection mechanism without explicit approval |
| LEG-03 | GST applicability, place of supply, invoice issuer, TDS and books-of-accounts treatment. | CA | No GST/invoice fields in schema (`schema.prisma:615-651`) | OPEN | CA memo; schema/UI changes only if approved |
| LEG-04 | Whether manual funding, release and refund records are sufficient evidence and who verifies/disputes them. | Lawyer + CA + product owner | `paymentFlow.js`, `validation.payments.js`, `phase67/payments.js` | OPEN | Written payment-responsibility policy |
| LEG-05 | Confirm which licences, if any, apply to company-collected milestone payments. | Lawyer/CA | Company-collected payments recorded manually; no payment gateway connected | OPEN | Written legal/CA conclusion; hard wording rule remains |
| LEG-06 | Homeowner terms: briefs, quotes, agreement acceptance, scope changes, milestone approval and company-collected milestone payment. | Lawyer + product owner | `workflow.js`, `README.md` payments wording | OPEN | Approved homeowner terms |
| LEG-07 | Contractor terms: verification, scope discipline, proof duty, fee acknowledgement and payment acknowledgement. | Lawyer + product owner | `C-01…C-15`, `services/phase67/admin.js`, `projectWork.js` | OPEN | Approved contractor terms |
| LEG-08 | Refunds, cancellations and completed-work settlement: who bears completed work/materials costs and how append-only fee rows are treated. | Lawyer + CA | `schema.prisma`, `workflow.js` cancellation terms, `phase67/admin.js` | OPEN | Approved policy; no silent mutation of Payment/Fee rows |
| LEG-09 | Dispute authority and evidence standard for `fix_recheck` and `resolved`; fairness and escalation. | Lawyer + product owner | `validation.phase67.js`, `phase67/access.js`, `phase67/admin.js` | OPEN | Approved dispute process and admin decision matrix |
| LEG-10 | Platform liability limits, warranties and statement that milestone approval is evidentiary, not quality guarantee. | Lawyer | Terms strings only (`workflow.js:7-16`) | OPEN | Approved liability clause |
| LEG-11 | Privacy regime, notice at collection, legal basis, purpose, sharing, retention, deletion/anonymisation and grievance contact. | Privacy counsel + product owner | `constants.js:3-10`, `serializers.js:22-29`, `docs/monitoring-and-incidents.md:5-19` | OPEN | Approved privacy notice and data map |
| LEG-12 | Legally reviewed treatment of append-only audit/status-history tables and private proof/ID documents. | Privacy counsel + lawyer | `schema.prisma:615-651`, `README.md:164`, `services/upload.js` | OPEN | Approved retention/deletion procedure |
| LEG-13 | Breach notification decision tree and named responsible contact. | Privacy counsel + product owner | `docs/monitoring-and-incidents.md:63-73` (`NOT ASSIGNED`) | OPEN | Approved incident/breach playbook |
| LEG-14 | Review publication rules, moderation SLA, defamation/fairness and takedown/rectification vs immutability. | Lawyer + product owner | `phase67/reviews.js:41-147`, `client/src/public/PublicReviews.jsx:18` | OPEN | Approved moderation policy |
| LEG-15 | Fee wording consistency across UI, API, agreement snapshots, reports and any future marketing. | User + lawyer | `DashboardUI.jsx`, `Phase5Panels.jsx`, `PaymentsFees.jsx`, `AdminFinance.jsx`, `workflow.js:10-11` | OPEN | Approved copy pack and automated wording check |
| LEG-16 | Reconcile live agreement-rate path with legacy hardcoded helper before approval evidence is cited. | OpenCode after approval + User | `projectWork.js:429-455` vs `payments.js:4-5` | OPEN | Clarified/removed helper; tests reference approved path |

## 3. Required human decisions in plain language

1. Are the proposed percentages commercially acceptable, and on exactly what amount are they calculated?
2. Who should be told about them, when, and what counts as consent?
3. Are they charged, collected, recorded only, or deferred until after pilot validation?
4. What tax invoices, if any, must be issued and by whom?
5. What happens when work is cancelled, disputed, partially complete or already paid?
6. What evidence is required when a homeowner says a milestone should not be approved?
7. What can an administrator decide without legal authority to alter payment obligations?
8. Which privacy regime applies, how long is each data class kept, and who handles deletion and breach decisions?
9. What liability limits and disclaimers are shown before agreement acceptance?
10. Can published reviews be removed or corrected if legally required, despite current immutability?

## 4. Explicitly not approved

- No 5% or 10% fee is approved for activation, advertisement or collection.
- No GST/TDS/invoice treatment is approved.
- No refund/cancellation policy is approved.
- No privacy notice or retention schedule is approved.
- No liability limitation or dispute policy is approved.
- No payment gateway, automatic money movement or platform-held-balance feature is approved.
- No professional sign-off is represented as obtained.

## 5. Classification

| Action | Classification |
|---|---|
| Draft professional question pack and map decisions to code | OpenCode |
| Appoint lawyer, CA and privacy reviewer; provide business facts | User |
| Issue legal/CA/privacy opinions and approved wording | Professional |
| Confirm real participant understanding of proposed (not approved) fee wording | Participant, during UAT |
| Engage professional services or paid compliance tooling | Paid provider |

## 6. Unresolved assumptions

- The proposed rates are commercially realistic and collectable.
- Users will understand that fee rows are records of proposed terms, not automatically collected money.
- Manual recording of company-collected funding and release is acceptable evidence for a first controlled launch.
- The company-collected recording model has been reviewed for intermediary licensing obligations.
- Current append-only data design can satisfy lawful deletion/rectification requirements with a documented procedure.

Until these are answered by the appropriate human decision maker, the legal/commercial gate remains open.
