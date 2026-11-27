# Admin manual UAT programme

**Role:** Admin  
**Environment:** isolated staging with synthetic admin, homeowner and contractor accounts  
**Execution status:** not started  
**Result policy:** leave every Actual / Status / Evidence / Severity / Resolution cell blank until a real tester executes the test.

| Test ID | Scenario | Steps | Expected result | Actual result | Status | Evidence | Severity | Resolution |
|---|---|---|---|---|---|---|---|---|
| CC-UAT-A-01 | Login and dashboard | Log in with a synthetic admin account; open admin dashboard; log out and retry without cookie | Dashboard loads DB-derived counts; unauthenticated request redirects/rejects; no private data in browser storage | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-02 | Create and edit contractor | Create a synthetic contractor profile and package; edit business details | Required fields validate; approved snapshot is preserved when editing; audit/history records changes | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-03 | Approval lifecycle | Submit, approve, pause, resume and reject a synthetic profile/photo/package | Public visibility follows approval + active + level; private fields never leak; decisions record actor/time/reason | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-04 | Verification queue | Open pending verification profile with ID proof; approve level 1/2/3; reject another with no note | Private identity fields appear only to admin; reject without note is blocked; decision history is complete | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-05 | User status control | Suspend an active synthetic user with an already-issued session; retry protected request; restore | Existing token is rejected while suspended; restore re-enables access; action is audited | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-06 | Project detail | Open an active project detail with milestone proof, agreement snapshot and financial records | Private proof paths are omitted; agreement/fee snapshots are readable; no other project's data appears | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-07 | Issue assignment and decision | Assign an issue; record `fix_recheck`, `part_payment` and `cancel_stage` decisions on separate synthetic issues | Reasons are mandatory; affected work freezes/unfreezes correctly; Payment/Fee rows are never mutated; audit and notifications are written | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-08 | Payment and fee reports | Filter payments/fees by status and date; compare proposal, recorded and confirmed-collected figures | Reports are append-only views; unconfirmed recorded amounts are labelled; contractor confirmation changes only confirmation state | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-09 | Review moderation | Approve, reject and publish synthetic homeowner reviews | Pending queue is admin-only; published review is immutable; public list shows only published items | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-10 | Settings allowlist | Change supported settings; attempt an unsupported key | Allowlisted values persist with before/after audit; unsupported key is rejected; secrets/environment are never exposed | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-11 | Audit and history | Inspect audit log and status history for actions from A-02 to A-10 | Entries are append-only, actor/time/entity recorded; attempts to update/delete via API are rejected | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-12 | Role boundary | Use homeowner/contractor cookies on admin routes; use admin cookie on homeowner-only routes | Admin routes require admin; role-specific routes reject wrong roles without leaking data | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-13 | Fee/commercial disclosure | Review public profile, quote, agreement and admin reports for 5%/10% wording | Wording is consistently "proposed"; no escrow or money-holding claim; commercial/CA approval status is separately recorded | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-A-14 | Responsive and accessibility pass | Repeat key screens at desktop, tablet and mobile widths; keyboard-navigate tables, filters and modals | Labels, focus order, contrast, empty/error states and table scroll are usable | ______ | NOT EXECUTED | ______ | ______ | ______ |

## Sign-off

- Tester name: ______
- Date: ______
- Environment/build: ______
- Total executed: ______ / 14
- Passed: ______
- Failed: ______
- Blocked: ______
- Critical/high defects raised: ______
- Launch recommendation: ______
