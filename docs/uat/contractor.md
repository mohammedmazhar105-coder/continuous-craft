# Contractor manual UAT programme

**Role:** Contractor  
**Environment:** isolated staging with synthetic contractor, homeowner and admin accounts  
**Execution status:** not started  
**Result policy:** leave every Actual / Status / Evidence / Severity / Resolution cell blank until a real tester executes the test.

| Test ID | Scenario | Steps | Expected result | Actual result | Status | Evidence | Severity | Resolution |
|---|---|---|---|---|---|---|---|---|
| CC-UAT-C-01 | Account setup and login | Admin creates a synthetic contractor user/profile; contractor logs in | Active contractor can log in; pending/inactive profile does not gain public visibility | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-02 | Public profile privacy | View own public profile before approval, after approval and after pause | Pending/paused profile is hidden; approved snapshot exposes only public fields; private phone/UPI/ID proof/UDYAM/admin notes never appear | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-03 | Invitation and quote draft | Open brief invitation; save a draft quote; reopen; submit; edit after submission | Draft is editable; submitted version is immutable; new versions are numbered and old snapshots remain readable | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-04 | Scope version binding | Attempt to quote against an incomplete scope, then against the ready scope | Incomplete scope is rejected; quote binds to the exact ready version; changing scope later does not silently change an accepted quote | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-05 | Clarification response | Homeowner requests clarification; contractor responds; review quote history | Clarification and response are recorded with actor/time and visible to the correct brief parties only | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-06 | Agreement acceptance | Review selected agreement; accept; attempt to alter accepted terms | Acceptance records actor/time and fee snapshot; accepted agreement cannot be silently changed; amendment creates a new version | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-07 | Project tracker | Open assigned project; review milestones, amounts and history | Only assigned project appears; no other contractor's data is exposed; proposed fees are not shown as collected revenue | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-08 | Milestone start and proof | Start a pending milestone; upload an over-size/invalid file; upload a valid proof | Invalid uploads are rejected; valid proof is converted to WebP, stored privately and has no public URL; proof DTO omits storage path | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-09 | Submit milestone | Submit without proof, then with proof | Submit without proof is rejected; valid submit changes status and writes history; homeowner can then approve | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-10 | Payment records | Admin records funding, release and refund; contractor opens payments and reviews status and net amount | Contractor view is read-only; release equals the milestone amount minus the snapshotted contractor fee; ledger rows are append-only | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-11 | Raise an issue | Raise an issue with and without a milestone reference | Issue is recorded and visible to project parties/admin; affected milestone freezes until an admin decision | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-12 | Internal notifications | Receive verification/issue/review notifications; open linked item | Notifications are in-app only, recipient-scoped and mark-as-read persists; no email/SMS/push is claimed | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-13 | Permission boundary | Try to open another contractor's quote, project, proof download, payment or issue by ID | Requests are rejected without leaking private data; proof download requires project-party authorization | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-14 | Fee disclosure acknowledgement | View public profile, quote and agreement; confirm stated proposed 5%/10% terms | Disclosure uses "proposed" language; no unsafe payment claim; acknowledgement is recorded where required | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-C-15 | Responsive and accessibility pass | Repeat key screens at desktop, tablet and mobile widths; keyboard-navigate forms and proof upload | Labels, focus order, contrast, error messages and empty states are usable; upload control is keyboard-accessible | ______ | NOT EXECUTED | ______ | ______ | ______ |

## Sign-off

- Tester name: ______
- Date: ______
- Environment/build: ______
- Total executed: ______ / 15
- Passed: ______
- Failed: ______
- Blocked: ______
- Critical/high defects raised: ______
- Launch recommendation: ______
