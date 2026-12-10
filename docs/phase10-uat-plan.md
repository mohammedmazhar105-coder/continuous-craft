# Phase 10 manual UAT execution plan

**Date:** 2026-11-27
**Status:** PLAN ONLY — no participant has been contacted, no session has been scheduled and no manual test has been executed.
**Launch gate:** UAT remains `NOT EXECUTED`.

## Legend

- **Verified fact** — observed in the repository or current evidence.
- **Recommendation** — proposed plan; not executed.
- **Unresolved assumption** — requires evidence from real participants or a human decision.
- **Classification:** `OpenCode`, `User`, `Participant`, `Professional`, `Paid provider`.

## 1. Verified starting point

| Fact | Evidence |
|---|---|
| Three role programmes exist: 15 homeowner tests (`CC-UAT-H-01…H-15`), 15 contractor tests (`CC-UAT-C-01…C-15`), 14 admin tests (`CC-UAT-A-01…A-14`). | `docs/uat/homeowner.md:8-24`, `contractor.md:8-24`, `admin.md:8-23` |
| All programmes are templates; execution status is `not started`; actual/evidence/severity/resolution cells are blank. | `docs/uat/README.md:3`, each programme `:5-6`, sign-off blocks |
| Consolidated register has 14 capability items and is explicitly `BLANK — no manual UAT has been executed`. | `docs/uat/evidence-register.md:3,18-33` |
| Current rules require isolated staging, synthetic accounts/data, no real UPI references or live payments. | `docs/uat/README.md:12-14`, `evidence-register.md:8-14` |
| Automated/synthetic API journeys passed in earlier phases but are explicitly not manual UAT. | `README.md:177`, `docs/phase9-gate-report.md:80-86` |

**Important:** the existing synthetic-only rule means recruiting real people to test with real identities or real payments would require an explicit user decision and professional/privacy clearance. This plan keeps UAT synthetic by default.

## 2. Recruitment targets — targets only, not existing users

| Role | Target | Participant codes | Purpose |
|---|---:|---|---|
| Homeowner | 5 | `HH-01`…`HH-05` | Independent end-to-end homeowner journeys and usability feedback |
| Contractor | 5 | `CON-01`…`CON-05` | Independent contractor/proof/payment-confirmation journeys |
| Administrator | 1 | `ADM-01` | Verification, scope, quote approval, issue decisions, moderation and permission checks |

**Unresolved assumption:** these people have not been identified, consented or scheduled. OpenCode must not contact them. The user must nominate a coordinator and participants.

## 3. Prerequisites before any session

| Prerequisite | Classification | Evidence required |
|---|---|---|
| Isolated staging URL with reset procedure | User + Paid provider | Environment record, no production data |
| Exact commit/build hash for every session | OpenCode + User | Pinned release ref recorded on each run sheet |
| Synthetic accounts for 5H/5C/1A with pseudonymous participant codes | User/OpenCode support | Participant table with opaque account IDs |
| Seed data: approved/pending/paused contractors, briefs, scopes, quotes, agreements, projects, issues, reviews | OpenCode plan + User execution | Seed manifest and reset log |
| Consent/privacy notice for participants | Professional + User | Approved short notice; no real ID/payment data by default |
| Evidence store with restricted access | User/Paid provider | Evidence ID scheme and chain-of-custody note |
| Defect triage owner and severity rule | User | Named owner; critical/high defects block launch |

## 4. Programme mapping to requested journeys

### 4.1 Homeowner journey → existing programme

| Requested step | Existing test IDs | Coverage note |
|---|---|---|
| Registration and login | `H-01` | Includes logout/login and own-data scoping |
| Discover contractors | `H-02` | Public directory/detail and private-field absence |
| Review contractor information | `H-02`, `H-10` | Public fields, save/unsave |
| Create a project brief | `H-03`, `H-04` | Draft/submit and scope handoff |
| Receive and compare quotations | `H-05` | Clarification and rival-quote isolation |
| Resolve quote clarifications | `H-05` | Clarification recorded and visible to correct party |
| Review written agreement | `H-06` | Snapshot, fee disclosure, acceptance |
| Follow project milestones | `H-07` | Tracker and stored project data |
| Review evidence | `H-07` | Authorized proof route only |
| Approve or raise an issue | `H-07`, `H-13` | Approval/history and issue freeze |
| Record company-collected payment details | `H-08`, `H-09` | Funding and release records, fee snapshot, report labels |
| Submit a review when eligible | `H-12` | Eligibility, pending moderation, immutability after publication |
| Cross-cutting | `H-11`, `H-14`, `H-15` | Messaging/notifications, permission boundary, responsive/keyboard pass |

### 4.2 Contractor journey → existing programme

| Requested step | Existing test IDs | Coverage note |
|---|---|---|
| Registration and profile setup | `C-01`, `C-02` | Account visibility follows active/approval state |
| Verification workflow | `C-02`, `C-04`; admin `A-04` | Admin decision and private document access |
| Review homeowner briefs | `C-03`, `C-04` | Invitation and ready-scope binding |
| Submit quotations | `C-03` | Draft/submitted versions immutable |
| Respond to clarifications | `C-05` | Actor/time history and party isolation |
| Agree on written scope | `C-04`, `C-06` | Scope version binding and agreement acceptance |
| Update project milestones | `C-07`, `C-09` | Start/submit and project scoping |
| Upload progress evidence | `C-08` | Invalid file rejection, private WebP, no public URL |
| Receive homeowner approvals | `C-09`, `C-10` | Status transition and notification |
| Record payment acknowledgement | `C-10` | Additive confirmation; Payment/Fee rows unchanged |
| Respond to issues | `C-11` | Issue creation and milestone freeze |
| Cross-cutting | `C-12`, `C-13`, `C-14`, `C-15` | Notifications, permission boundary, fee wording, accessibility |

### 4.3 Administrator journey → existing programme

| Requested step | Existing test IDs | Coverage note |
|---|---|---|
| Review users | `A-01`, `A-05` | Dashboard counts and suspend/restore |
| Verify contractors | `A-03`, `A-04` | Approval lifecycle and verification levels |
| Manage reported issues | `A-07` | Assignment and reasoned decisions |
| Review project activity | `A-06`, `A-11` | Project detail, audit and status history |
| Inspect payment and fee records | `A-08` | Proposed/recorded/confirmed-collected labels |
| Review moderation and audit logs | `A-09`, `A-11` | Review publication and append-only logs |
| Confirm permission boundaries | `A-12`, `A-13` | Wrong-role denial and proposed-fee wording |

**Gap to close before execution:** the current programmes are capability-based. A separate **multi-party journey run sheet** is needed so one brief is followed through scope → invitations → competing quotes → dual acceptance → proof → approval → company-collected funding record → issue/review across all 11 participants. See section 6.

## 5. Practical UAT register schema

All result fields remain blank until a real tester performs the test.

### 5.1 Run table

| Field | Example / rule |
|---|---|
| Run ID | `RUN-2026-12-01-A` |
| Programme / release | `Phase 10 UAT` / pinned commit hash |
| Environment | staging URL and data class (`synthetic` by default) |
| Coordinator | real name or code, assigned by user |
| Start/end timestamp | blank until session |
| Participant roster codes | `HH-01…HH-05`, `CON-01…CON-05`, `ADM-01` |
| Approval refs | staging approval, privacy/consent approval, build approval |
| Reset ID | fixture reset reference before/after run |

### 5.2 Participant table

| Field | Rule |
|---|---|
| Participant code | `HH-01`…`HH-05`, `CON-01`…`CON-05`, `ADM-01` |
| Role | homeowner / contractor / admin |
| Opaque account ID | staging account ID; no real identity in the register |
| Device/browser | actual browser and OS used |
| Consent status | `NOT CAPTURED` until real consent is recorded |
| Recruitment source | recorded by coordinator; no fabricated source |

### 5.3 Execution row (one per test × participant)

| Test ID | Participant type | Scenario | Expected result | Actual result | Evidence | Pass/fail | Issue reference |
|---|---|---|---|---|---|---|---|
| Required by user | Required by user | From programme | From programme | **blank until executed** | **blank until captured** | `NOT EXECUTED` → `PASS`/`FAIL`/`BLOCKED` | blank until raised |

Additional required columns: `Execution ID`, `Participant code`, `Journey ID/step`, `Timestamp`, `Deviation from steps`, `Severity`, `Owner`, `Retest of`, `Tester sign-off`.

### 5.4 Supporting tables

- **Journey:** ordered handoffs with actor, action, state precondition/postcondition and linked execution IDs.
- **Evidence:** evidence ID, type, capture time, storage reference, PII flag, redaction and chain of custody.
- **Defect:** linked executions, severity, reproduction, fix commit, retest ID and closure approver.

## 6. Execution sequence

1. **OpenCode prepares** blank run sheets, journey maps, seed manifest and evidence schema. No results are filled in.
2. **User approves** staging environment, pinned build, participant list and consent wording.
3. **Coordinator schedules** five homeowner, five contractor and one admin sessions; uses participant codes.
4. **Synthetic dry run** by coordinator to verify environment/reset; not counted as participant UAT.
5. **Real sessions**: participants execute assigned tests and record actual results immediately.
6. **Defect triage**: critical/high severity blocks launch; owner, fix commit and retest ID recorded.
7. **Sign-off**: each tester and coordinator signs their own execution record; no proxy sign-off.
8. **Gate update**: Phase 10 gate report links completed register and defect closure evidence.

## 7. Classification summary

| Action | Classification |
|---|---|
| Prepare programmes, journey maps, blank register and seed manifest | OpenCode |
| Nominate coordinator/participants, approve synthetic-only scope or amend it, approve build/environment | User |
| Execute sessions and record actual observations | Participant |
| Privacy/consent wording if participant data is collected | Professional + User |
| Staging host, evidence storage, device/browser access | Paid provider/account |
| Re-test fixed critical/high defects | Participant + OpenCode support |

## 8. Unresolved assumptions

- Real homeowners will trust admin-verified independent contractors without a guarantee of work quality.
- Contractors will accept milestone-based approval and admin dispute decisions.
- Manual recording of company-collected funding and release is sufficient evidence for version 1.
- Participants will agree to synthetic-only data and no live payments.
- Five per role plus one admin is sufficient for a controlled first pilot; this needs a user decision and observed defect saturation.

No market claim in this plan is validated by the UAT programme until actual participants provide evidence.
