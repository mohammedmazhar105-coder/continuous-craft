# Homeowner manual UAT programme

**Role:** Homeowner  
**Environment:** isolated staging with synthetic homeowner, contractor and admin accounts  
**Execution status:** not started  
**Result policy:** leave every Actual / Status / Evidence / Severity / Resolution cell blank until a real tester executes the test.

| Test ID | Scenario | Steps | Expected result | Actual result | Status | Evidence | Severity | Resolution |
|---|---|---|---|---|---|---|---|---|
| CC-UAT-H-01 | Register and log in | Register a synthetic homeowner; log out; log in again; open `/homeowner` dashboard | Registration succeeds; session cookie is HttpOnly; dashboard shows only this account's data | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-02 | Public contractor discovery | Open public contractor list and an approved contractor detail page | Only approved/active public fields appear; private phone/UPI/ID proof/UDYAM/admin notes are absent; 5%/10% fee disclosure is visible | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-03 | Create and submit a brief | Create a brief with valid measurements; save a draft; reopen; submit | Draft persists; submission creates a versioned brief; empty/invalid fields show clear errors and no fake data | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-04 | Scope check handoff | After admin records scope check, open the brief and note the ready version number | Ready version is visible; only the ready version can be quoted; older versions are not presented as active | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-05 | Compare quotes | View invited contractor quotes; request clarification on one; confirm a rival quote is not visible to that contractor | Quotes are scoped to this brief; submitted versions are immutable; clarification is recorded and visible to the right party | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-06 | Accept agreement and fee disclosure | Select a quote; review agreed amount, timeline, scope snapshot and proposed 5%/10% fees; accept | Agreement version is accepted only with explicit acknowledgement; exact snapshot remains readable; no unsafe payment wording appears | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-07 | Project tracker and proof review | Open an active project; wait for contractor proof; review and approve the milestone | Progress reflects stored project data; proof is viewable only through authorized route; approval writes history and audit | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-08 | Record company-collected milestone payment | After approval, admin records funding received and then records release; confirm the contractor net amount and refund path | Funding, release, fee and refund are append-only ledger entries; release equals the milestone amount minus the snapshotted contractor fee; no automatic collection is claimed | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-09 | Payments and fees disclosure | Open homeowner payments and fees pages before and after contractor confirmation | Proposed, recorded, confirmed-collected and unconfirmed amounts are distinguishable; nothing is shown as verified revenue without confirmation | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-10 | Saved contractors | Save an eligible contractor, list saved contractors, remove the save, list again | Save is idempotent; list is public-safe and scoped to this homeowner; delete removes only this homeowner's save | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-11 | Messages and internal notifications | Start a thread using a public contractor profile id; reply; mark read; change notification preferences | Thread is scoped to the parties; contractor profile id is resolved server-side to the user; notifications are in-app only | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-12 | Review eligibility and submission | Complete a project; open eligible reviews; submit rating/comment; attempt to edit after publication | Only eligible completed projects appear; submission is pending moderation; published review is immutable | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-13 | Raise an issue | Raise an issue on an active project while a milestone is pending approval | Issue is visible to project parties and admin; affected milestone is frozen until admin decision | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-14 | Permission boundary | Try to open another homeowner's project, quote, payment, thread, review and notification by ID | Each attempt returns a non-disclosing response (typically 404/403) and no private data appears | ______ | NOT EXECUTED | ______ | ______ | ______ |
| CC-UAT-H-15 | Responsive and accessibility pass | Repeat key screens at desktop, tablet and mobile widths; keyboard-navigate forms and modals | Labels, focus order, contrast, errors and empty states are usable; no control relies on placeholder-only labelling | ______ | NOT EXECUTED | ______ | ______ | ______ |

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
