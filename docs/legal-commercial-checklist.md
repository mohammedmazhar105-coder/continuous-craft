# Legal, tax and commercial review checklist

**Status:** OPEN — for qualified professional review. Nothing here is legal, tax or accounting advice, and no conclusion has been reached.

## Commercial fee model

| Item | Current implementation | Review required |
|---|---|---|
| Homeowner fee | Proposed 5%, recorded against accepted agreement snapshot | Confirm commercial acceptance, disclosure wording, calculation base, display timing and whether consent is explicit enough |
| Contractor fee | Proposed 10%, recorded against accepted agreement snapshot | Confirm commercial acceptance, GST/income-tax treatment, invoice/statement obligations and whether deduction/collection mechanics are lawful |
| Fee acknowledgement | `feeAcknowledged: true` recorded when payment is recorded | Confirm this is sufficient consent evidence and that users can access the terms later |
| Fee reports | Distinguish proposed, recorded, confirmed-collected and unconfirmed amounts | Confirm accounting treatment; never present unconfirmed recorded amounts as verified revenue |
| Money handling | Homeowner pays Continuous Craft for each milestone before work starts; the Continuous Craft team records funding, release, fee and refund entries. No payment gateway is connected. | Confirm which licences, if any, apply to company-collected milestone payments |

**Hard wording rule:** no UI, API response, document or marketing copy may promise a guarantee or describe automatic money movement. Payments are recorded manually by the Continuous Craft team and no payment gateway is connected.

**Launch blocker:** both 5%/10% fees require commercial sign-off and CA/legal validation before any live user is charged or shown final terms.

## Privacy and data protection

- [ ] Identify applicable regime and obtain privacy counsel review (for example India DPDP Act if users are in India).
- [ ] Publish notice at collection: purpose, legal basis/consent, retention, deletion, sharing, grievance contact.
- [ ] Define lawful retention for identity proofs, project photos, messages, reviews, payment references and audit logs.
- [ ] Define deletion/anonymisation workflow; append-only audit tables need a legally reviewed approach.
- [ ] Confirm public contractor profile exposes only approved snapshot fields.
- [ ] Confirm private ID proofs and milestone proofs are access-controlled and excluded from public URLs/backups shared outside the platform.
- [ ] Confirm cookie consent/analytics policy; no analytics or third-party monitoring is currently configured.
- [ ] Complete data breach notification decision tree and name the responsible contact.

## Contractor onboarding

- [ ] Verification checklist and evidence standard approved.
- [ ] Udyam/UPI/identity proof collection purpose and retention approved.
- [ ] Approval, rejection and re-verification communication templates approved.
- [ ] Contractor agreement terms, dispute process and fee acknowledgement approved.

## Homeowner terms

- [ ] Terms for briefs, quotes, agreement acceptance, scope changes, milestone approval and company-collected milestone payments approved.
- [ ] Clarify that approval/payment records are evidentiary, not a guarantee of work quality.
- [ ] Complaint/refund/dispute process defined; how recorded refunds and cancellation settlements are handled is documented.

## Reviews and moderation

- [ ] Review publication rules, defamation/ fairness considerations and moderation SLA approved.
- [ ] Immutable published reviews reconciled with any legal takedown/rectification process.

## Tax and accounting

- [ ] CA confirmation on GST applicability, place of supply, invoice issuer, TDS and books-of-accounts treatment for 5%/10% fees.
- [ ] Define GST/invoice fields if required; none are implemented.
- [ ] Confirm reporting exports are sufficient for reconciliation without exposing private user data.

## Evidence status

No professional review has been obtained. All boxes remain unchecked. This is a launch blocker, not a passed checklist.
