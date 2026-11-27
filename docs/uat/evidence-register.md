# Manual UAT evidence register

**Status:** BLANK — no manual UAT has been executed.  
**Purpose:** consolidate the evidence required by the homeowner, contractor and administrator programmes in one register.

## Rules

1. Use an isolated staging environment with synthetic accounts and synthetic project data only.
2. Do not use real customer records, real UPI references, real identity proofs or live payments.
3. Leave every `Evidence`, `Observed result`, `Outcome`, `Severity`, `Owner` and `Date` cell blank until a real tester performs the test.
4. Attach an evidence reference only when evidence was actually captured (screenshot ID, screen recording ID, ticket ID or signed session note).
5. Do not copy an expected result into the observed result field.
6. Any critical or high defect blocks launch until fixed and retested.
7. This register is not legal, tax, CA or professional sign-off, and it does not record commercial fee approval.

## Consolidated evidence register

| Evidence ID | Capability | Role / programme | Source test IDs | Evidence reference | Observed result | Outcome | Severity | Owner | Date |
|---|---|---|---|---|---|---|---|---|---|
| EV-REG-01 | Registration and login | Homeowner / Contractor / Admin | H-01, C-01, A-01 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-DISC-01 | Public contractor discovery and profile privacy | Homeowner / Contractor / Admin | H-02, C-02, A-03 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-BRIEF-01 | Brief creation, draft persistence, submission and scope handoff | Homeowner / Admin | H-03, H-04, A-04 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-QUOTE-01 | Invitation, quote draft/submit, scope binding and clarification | Homeowner / Contractor | H-05, C-03, C-04, C-05 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-AGREE-01 | Agreement acceptance, snapshot immutability and proposed fee disclosure | Homeowner / Contractor / Admin | H-06, C-06, C-14, A-13 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-MILE-01 | Project tracker, milestone start, private proof upload and review | Homeowner / Contractor / Admin | H-07, C-07, C-08, C-09, A-06 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-PAY-01 | Direct UPI payment recording, duplicate rejection and contractor confirmation | Homeowner / Contractor / Admin | H-08, H-09, C-10, A-08 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-ISSUE-01 | Issue raise, milestone freeze, assignment and admin decision | Homeowner / Contractor / Admin | H-13, C-11, A-07 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-REVIEW-01 | Review eligibility, submission, moderation and publication | Homeowner / Admin | H-12, A-09 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-NOTIFY-01 | Messages and in-app notifications | Homeowner / Contractor | H-11, C-12 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-PERM-01 | Cross-role and cross-account permission boundaries | Homeowner / Contractor / Admin | H-14, C-13, A-12 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-ADMIN-01 | Admin CRUD, verification queue, user status and settings allowlist | Admin | A-02, A-03, A-04, A-05, A-10 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-AUDIT-01 | Audit log and status history completeness and append-only behaviour | Admin | A-11 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |
| EV-A11Y-01 | Responsive and keyboard/accessibility pass | Homeowner / Contractor / Admin | H-15, C-15, A-14 | ______ | ______ | NOT EXECUTED | ______ | ______ | ______ |

## Sign-off

| Field | Value |
|---|---|
| UAT coordinator | ______ |
| Environment / build | ______ |
| Total executed | ______ / 14 evidence items |
| Passed | ______ |
| Failed | ______ |
| Blocked | ______ |
| Critical/high defects raised | ______ |
| Overall recommendation | ______ |
| Date | ______ |

No value in this register has been supplied by the engineering agent. Every outcome remains `NOT EXECUTED` until real testers complete a controlled session.
