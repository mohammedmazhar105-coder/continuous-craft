# Phase 10B staging risk, dependency and blocker register

**Date:** 2026-11-28
**Status:** PLANNING ONLY — all items are open unless explicitly marked as a completed Phase 10B planning action.
**Boundary:** This register does not change code, config, secrets, databases, DNS, TLS, proxy, CI/CD or production systems. No provider was contacted and no staging/production readiness is claimed.

## 1. A–E work classification

| Code | Class | Meaning |
|---|---|---|
| **A** | OpenCode | Prepared documents/plans only; no external execution in Phase 10B. |
| **B** | User | Owner decision, approval and risk acceptance. |
| **C** | Professional | Legal/privacy/security/CA review. |
| **D** | Participant | Real UAT observation only. |
| **E** | Paid provider | Hosting/DB/storage/monitoring/CI services after approval. |

## 2. Phase 10B completed planning actions

| ID | Action | Evidence | Status |
|---|---|---|---|
| P10B-PLAN-01 | Create staging architecture, checklist, owner decision register, test plan, backup/restore runbook and this risk register. | The six `docs/phase10b-*.md` files. | COMPLETE |
| P10B-PLAN-02 | Preserve Phase 10A approvals and do not weaken CSRF or other controls. | This register and planning docs. | COMPLETE |
| P10B-PLAN-03 | Record need for at least two independent API processes sharing one PostgreSQL database. | `docs/phase10b-staging-architecture.md`, `docs/phase10b-staging-test-plan.md`. | COMPLETE |
| P10B-PLAN-04 | Identify owner decisions rather than selecting provider/domain/topology/`TRUST_PROXY`/budget. | `docs/phase10b-owner-decisions.md`. | COMPLETE |

## 3. Risk and blocker register

| ID | Category | Risk / dependency | Impact | Mitigation or required action | Owner class | Evidence to close | Status |
|---|---|---|---|---|---|---|---|
| R-01 | Governance | No hosting provider, region or budget selected. | Staging cannot be provisioned or tested. | Record OD-01 before any external action. | B + E | Written decision. | OPEN / BLOCKER |
| R-02 | Architecture | Final staging topology and process count undecided. | Same-origin, proxy and multi-process validation cannot be designed conclusively. | Record OD-02–OD-05. | B + E | Approved topology diagram. | OPEN / BLOCKER |
| R-03 | Architecture | Final domain/origin undecided. | CORS, cookie scope, CSRF and certificate tests cannot be signed off. | Exact `CLIENT_ORIGIN`; no wildcard/cross-subdomain cookie split. | B | Origin record and browser evidence. | OPEN / BLOCKER |
| R-04 | Proxy security | `TRUST_PROXY` value not selected. Literal `true` now requires `TRUST_PROXY_TRUE_CONFIRMED=true`; hop count/CIDR remain valid forms. | Wrong value can allow forwarded-header spoofing and throttle bypass. | Choose from real hop count/CIDR; do not use permissive `true` on a direct API. Test spoofing. | B + E | Chosen value plus spoofing result. | OPEN / HIGH |
| R-05 | Proxy security | API may be exposed directly if topology is wrong. | Bypasses proxy controls and trusted IP derivation. | Decide exposure boundary; verify direct route is unavailable where proxy-only is chosen. | B + E | Network/proxy evidence. | OPEN / HIGH |
| R-06 | Rate limiting | Local eight-request test used two Express instances in one Node process. | Does not prove independent-process/host behavior. | Run MP-01–MP-09 in staging with at least two independent processes sharing PostgreSQL. | B + E, A test plan | Cross-process HTTP/DB evidence. | OPEN / HIGH |
| R-07 | CSRF | Standard business suites disable CSRF; only dedicated tests cover enabled mode. | Staging sign-off could inherit a false confidence gap. | Keep CSRF enabled; execute CS-01–CS-14. Never disable to pass. | A plan + B execute | Enabled-mode evidence. | OPEN / HIGH |
| R-08 | CSRF/throttle | CSRF middleware runs before login throttle; malformed requests without valid CSRF may be rejected before counting. | Incorrect conclusion about malformed-payload throttling. | Local enabled-mode test proves counting with a valid CSRF token; staging must still test malformed bodies and document the missing-CSRF limitation. | A local test added; B staging evidence | Test note and HTTP evidence. | LOCAL TEST / STAGING OPEN |
| R-09 | Fail-closed | Local outage tests use injected seams, not a real PostgreSQL outage. | Real dependency failure behavior is unproven. | Conduct bounded staging store-outage test with rollback plan. | B + E | 503 evidence and alert record. | OPEN / HIGH |
| R-10 | Secrets | `RATE_LIMIT_HMAC_SECRET` remains an owner action in the ignored local `.env`; the `server/.env.example` placeholders are now committed. | Local `npm start` or future staging config may still fail or reuse secrets until the owner sets a distinct real value. | Complete the local ignored-file step via OD-13; no secret printed. | B | Git/template evidence without values. | TEMPLATE FIXED / LOCAL ENV OPEN |
| R-11 | Secrets | No secret manager, owners or rotation procedure. | Secrets can be leaked, lost or rotated unsafely. | Decide store/owners; record that JWT rotation invalidates sessions and HMAC rotation resets counters. | B + E | Inventory and rotation runbook. | OPEN / HIGH |
| R-12 | DR | No approved RTO/RPO, schedule, retention, PITR or offsite storage. | Data-loss and recovery targets are undefined. | Complete BR-01–BR-08 and rehearse. | B + E | Policy and timed drill. | OPEN / BLOCKER |
| R-13 | DR | Restore path and smoke script executable-bit defects were corrected locally. | Templates are fixed but isolated restore/smoke drills remain unproven. | Rerun isolated restore and hosted smoke after staging exists. | A fixed; B/E to drill | Fixed diff plus successful drill. | LOCAL FIX / DRILL OPEN |
| R-14 | Uploads | Local-filesystem upload persistence and private-proof storage boundary depend on host decisions. | Photos/proofs can be lost or publicly exposed. | Decide volume/permissions/backups; verify direct private path 404. | B + E, C review | Storage and negative-path evidence. | OPEN / HIGH |
| R-15 | Privacy | Upload retention/deletion and participant document handling lack professional approval. | Personal documents may be retained or shared improperly. | Use synthetic documents by default; obtain C approval for retention and data flows. | C + B | Approved retention/privacy record. | OPEN / HIGH |
| R-16 | Browser | Firefox, Safari, physical mobile and screen-reader-user testing remain untested. | Accessibility/compatibility defects may be found late. | Provide lab/devices or sign accepted residual gap. | B + E/D/C | Actual results or signed gap. | OPEN / MEDIUM |
| R-17 | Browser/CSP | CSP still allows `style-src 'self' 'unsafe-inline'`; dev mode allows inline script. | Residual CSP weakness or false production-like result if dev mode is tested. | Record residual; test production-like build and headers. | A note + B accept | Header/browser evidence. | OPEN / MEDIUM |
| R-18 | Cache | Proxy/cache behavior for private API responses is unvalidated. | Private JSON may be cached by browser/proxy/CDN. | Verify `no-store` through real proxy and cache inspection. | B + E, A verifies | Cache evidence. | OPEN / HIGH |
| R-19 | Monitoring | No stack, alerts, named on-call or escalation path. | Failures such as 503 fail-closed may go unnoticed. | Fill on-call matrix; test aggregate-only alert route. | B + E, C review | Alert delivery evidence. | OPEN / BLOCKER |
| R-20 | CI/CD | Hosted CI not run; deploy workflow intentionally fails closed; branch protection absent. | Release evidence and rollback are weak. | Complete OD-20/OD-21; do not enable in Phase 10B. | B + E | Hosted CI/deploy evidence. | OPEN / BLOCKER |
| R-21 | Release | No pinned staging build, release approval or rollback rehearsal. | Tests may not correspond to a reproducible artifact. | Pin commit/artifact; rehearse rollback; sign release record. | B | Release/rollback record. | OPEN / BLOCKER |
| R-22 | UAT | Real participants not recruited; all UAT result cells blank. | Functional and usability validation is absent. | Execute `docs/uat/` programmes after staging exists. | D + B | Completed evidence register. | OPEN / LAUNCH BLOCKER |
| R-23 | Legal/commercial | Fees, GST/TDS/invoicing, terms, privacy notice and grievance process unapproved. | Staging success does not close launch blockers. | Obtain C + B approvals. | C + B | Professional approvals. | OPEN / LAUNCH BLOCKER |
| R-24 | Documentation | Stale local `Map`, migration-count, Phase 8 dependency/Git and test-value wording were reconciled locally. | Gate reviewers must still use the authoritative Phase 10A/10B evidence until staging validation is complete. | Review the corrected diff at the gate; preserve authoritative-doc precedence. | A fixed; B review | Corrected docs and diff. | LOCAL FIX / REVIEW OPEN |
| R-25 | Scope | Phase 10B could be mistaken for staging readiness because a plan exists. | Premature deployment or false gate claim. | Keep every document marked planning only; end report with explicit decision line. | A + B | Final gate statement. | CONTROLLED IN PLAN |
| R-26 | Registration throttle | Registration throttling was not separately approved or implemented. | Adding it now would be an unapproved control change. | Record OD-24; no Phase 10B implementation. | B | Written decision. | OPEN / LOW |
| R-27 | Operations | `/api/health` is static; readiness, graceful shutdown and supervision are not configured. | Host may route traffic to an unready process. | Decide and implement in a later approved change; test in staging. | B + E; A later | Readiness/supervision evidence. | OPEN / MEDIUM |

## 4. Dependency order

```text
Owner decisions (B/E/C)
   -> staging host, proxy, DB, storage, secrets (E after B approval)
      -> pinned build and isolated synthetic data (B + A support)
         -> backup before migration/reset
            -> migrations and runtime verification
               -> CSRF-enabled auth tests
                  -> two-process shared rate-limit tests
                     -> proxy/cache/CSP/browser/upload tests
                        -> backup/restore and monitoring drills
                           -> UAT and professional gates
                              -> only then a launch decision
```

No arrow in this chain is complete in Phase 10B.

## 5. Gate rule

A risk is closed only when the acceptance evidence is produced in the target environment and linked from the gate report. A local template, synthetic test, planning statement or professional draft does not close an operational blocker.

**Risk-register status: PLANNING COMPLETE — ALL OPERATIONAL RISKS OPEN — OWNER DECISIONS REQUIRED.**
