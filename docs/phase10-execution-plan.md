# Phase 10 execution plan — real-world validation and production readiness

**Date:** 2026-11-27
**Phase:** 10 — read-only audit and planning; Phase 10A approved local security hardening.
**Current gate:** `PHASE 10A — ENGINEERING COMPLETE, STAGING VALIDATION REQUIRED.` The overall launch decision remains `NOT READY — blockers remain`.
**Authority:** local engineering assessment plus explicit user approval of the Phase 10A security decisions and thresholds. This plan does not grant deploy, purchase, publish, payment, legal/tax, infrastructure, production-data or Git-remote approval.

## Phase 10A implementation addendum

After explicit approval, the security design in §5 was implemented locally. Original audit findings below remain as the historical evidence that justified the work; they are reconciled with the current code in `docs/phase10-security-implementation-report.md`, `docs/phase10-security-test-evidence.md`, `docs/phase10-blocker-register.md` and `docs/security-review.md`.

Approved and implemented: shared PostgreSQL `LoginThrottle` with the three agreed scopes and thresholds, fail-closed login with generic 503, server-side `jti` session revocation, HS256 pinning, session-bound CSRF, secret and `TRUST_PROXY` policy, `no-store` API responses, restrictive CSP with self-hosted assets, and upload format/dimension/pixel hardening. The 8,000 px / 20,000,000 px caps are implementation parameters for the approved “pixel-bomb constrained” remediation in §5.7 item 10; they do not change the existing 5 MB limit or 1,600 px output.

Final local evidence is 120/120 server tests, 24/24 client tests and a successful client build. No staging, production or external action occurred. Security blockers are locally implemented but remain open for launch until staging evidence is recorded.

## Legend

- **Verified fact** — observed in the current repository, Git state, documents or evidence directory.
- **Recommendation** — proposed action; not implemented or approved.
- **Unresolved assumption** — needs evidence, real participant input or a human decision.
- **Classification:** `OpenCode` (can prepare locally after approval), `User` (owner action/decision), `Professional` (CA/legal/privacy/security), `Participant` (real homeowner/contractor/admin), `Paid provider` (account or paid service).

## 1. Objective and boundary

The objective is a safe, controlled first launch of a marketplace where homeowners and independent contractors work from written scopes, quotations, agreements and milestone evidence, with **milestone payments collected by Continuous Craft and recorded manually by the team**. There is no payment gateway and no automatic money movement.

Phase 10 must not become another development cycle. Only changes required to close a verified launch blocker should proceed, and each security-critical, irreversible or externally visible change requires explicit approval.

## 2. Read-only audit scope

Inspected:

- `docs/phase9-gate-report.md`, `docs/launch-readiness.md`, `docs/security-review.md`, `docs/ci-cd-and-ops-readiness.md`, `docs/production-infrastructure.md`, `docs/database-recovery.md`, `docs/deployment-and-rollback.md`, `docs/monitoring-and-incidents.md`, `docs/browser-and-accessibility.md`, `docs/legal-commercial-checklist.md`;
- all files under `docs/uat/` and `ops/`, plus `.github/workflows/ci.yml` and `.github/workflows/deploy.yml`;
- server authentication, session, CSRF, security-header, CORS, upload, private-proof, fee and payment code;
- client build setup, API wrapper, external asset references and robots policy;
- `package.json` files, `.gitignore`, Prisma migrations and evidence directories under `C:\Users\fa479\AppData\Local\Temp\opencode`;
- Git state at audit start: one clean local commit `985b5fd…`, branch `main`, **no remotes**. Phase 10 documents are uncommitted planning artifacts only.

No application code, provider, participant, production data, Git remote or deploy target was changed or contacted during this audit.

## 3. Current architecture assessment

| Area | Verified fact | Assessment |
|---|---|---|
| Stack | React/Vite static client; single Node/Express API; PostgreSQL via Prisma 7; 6 migrations including the Phase 10A security tables. | Suitable for a simple controlled launch; no rewrite required. |
| Same-origin design | Client calls relative `/api` and `/uploads`; cookies are host-only; CSRF uses readable double-submit cookie. | Preserve one browser origin in production. Cross-subdomain splitting would require code changes. |
| Auth/session | bcrypt cost 12; JWT in `HttpOnly`/`SameSite=Lax`/secure-in-prod cookie, 8h; DB revalidated every request; suspended users 403. | Good baseline; residual gaps in revocation, algorithm pinning and secret policy. |
| Business workflows | Briefs, scopes, quotes, dual-acceptance agreements, milestones, private proof, issues, company-collected payment recording, append-only fees/audits are implemented. | Feature-complete for a pilot; legal/commercial and manual acceptance still absent. |
| Uploads | JPG/PNG/WebP ≤5 MB, Sharp re-encode to WebP; private proofs served only through role-authorized routes. | Local filesystem needs persistent encrypted volume and backup; direct-path tests required on real host. |
| Operations | CI/deploy/ops files are local scaffolding; infrastructure, monitoring, on-call, backups/PITR and rehearsal are not operational. | Operations layer is the largest gap; engineering alone cannot close it. |
| Evidence | Phase 9 local tests/audits/restores are green; hosted CI, UAT, professional approvals and production evidence are missing. | Automated evidence is not sufficient for launch. |

Detailed production assessment: `docs/phase10-production-plan.md`.

## 4. Exact remaining blocker register

The authoritative list is `docs/phase10-blocker-register.md`. Summary by gate:

| Gate | Open blockers | Classification |
|---|---|---|
| Security | Multi-instance throttle; sticky/unbounded counters; enumeration timing/duplicate registration; proxy trust; session revocation/algorithm/secret policy; CSRF evidence and no-store/cache gaps; production CSP asset conflict | OpenCode design + User approval; staging verification |
| UAT | No participants, staging build, multi-party journey run sheets or executed results; Firefox/Safari/physical/screen-reader gaps | Participant + User + OpenCode preparation |
| Legal/commercial | 5%/10% fees, GST/invoicing, refunds/cancellations, privacy/retention, terms, disputes, liability, payment responsibilities | Professional + User |
| Infrastructure | No host, private DB, TLS, proxy, static serving, DNS, storage, secret manager, monitoring, alerts or on-call | User + Paid provider |
| Backup/DR | No automation, offsite encrypted storage, retention enforcement, PITR, upload backup, RTO/RPO or provider DR rehearsal; restore template path defect | User + Paid provider + OpenCode scripts |
| CI/CD/release | Hosted CI not run; no protected environments/secrets; deploy fail-closed; smoke script invocation defect; no migration dry-run, staging deploy or rollback rehearsal | User + Paid provider + OpenCode |
| Documentation | Stale Phase 8 statements in `launch-readiness.md`, `README.md`, `deployment-and-rollback.md`; security doc overstates CSRF coverage | OpenCode after approval |
| Product | Trust, milestone acceptance, fee realism, bypass risk, contractor retention unvalidated | User + Participant |

## 5. Security remediation plan — threat model before code changes

**No security-critical code will be changed until this threat model and plan are approved.**

### 5.1 Assets

- Homeowner, contractor and admin credentials and active sessions.
- `JWT_SECRET`, admin bootstrap credentials, database credentials and backup keys.
- PII: phone, UPI ID/reference, Udyam number, identity proofs, private milestone proofs.
- Briefs, scope versions, quotations, agreements, fee rows, payment references and audit history.
- Availability and integrity of approval, milestone, issue and payment-recording workflows.

### 5.2 Actors and trust boundaries

| Actor / boundary | Trust assumption | Threat |
|---|---|---|
| Anonymous internet → TLS proxy → Express | Proxy is correctly configured and trusted only for known hops | Credential stuffing, brute force, spraying, spoofed forwarded headers, oversized/malicious uploads |
| Authenticated homeowner/contractor → API | Role and ownership rechecked server-side | ID guessing, cross-account access, CSRF if session handling weak |
| Admin → API | Admin actions audited and non-elevating bootstrap | Privilege abuse, self-status change, private data exposure |
| Express → PostgreSQL / upload volumes | DB is private; private proofs are outside web root | SQL/Prisma errors leaking data, direct file access, unbacked storage loss |
| CI/CD → repo/artifacts | Secrets protected and approvals enforced | Secret leakage, unverified release, unrehearsed rollback |
| Shared store/proxy → app | Available and correctly configured | Limiter bypass or login outage during dependency failure |

### 5.3 Verified current controls

- bcrypt cost 12; uniform login error body; 5 failures/15 min throttle (`routes/auth.js:32-45`, `security.js:8-9`).
- JWT verified and identity/status re-read from DB on every request; suspended users get 403 (`middleware/auth.js:10-44`).
- Role checks are repeated in services, not only routers (`projectWork.js:40-61`, `phase67/access.js:7-21`).
- CSRF double-submit token, security headers, production CSP/HSTS (`security.js:12-65`).
- Public DTO allowlists; private proof routes require party/admin authorization (`serializers.js`, `routes/*Projects.js`).
- Admin bootstrap is create-only; self-status change blocked; sensitive actions audited (`bootstrapAdmin.js:10-36`, `phase67/admin.js:119-155`).
- Secrets from environment; `.env` and uploads ignored by Git (`config.js:8-29`, `.gitignore:5-11`).

### 5.4 Verified gaps

| Gap | Evidence | Risk |
|---|---|---|
| Throttle counters are a module-level `Map`, per process | `security.js:10`, `app.js:47` | N instances allow ~5N failures; restart clears counters; shared-store gap remains |
| Count never resets after window expiry; no eviction | `security.js:84-97` | One failure after expiry re-blocks; memory grows with unique keys |
| Key uses raw `req.ip` and email; `trust proxy` not set | `security.js:67-71`, `app.js:32-47` | Proxy collapse or header spoofing; collateral lockout |
| No per-IP or per-account global limit; registration unthrottled | `security.js:67-105`, `routes/auth.js:12-30` | Password spraying and registration abuse |
| Malformed login payloads not counted | `auth.js:34-44` | Bypass via malformed requests |
| bcrypt skipped for missing/inactive users; duplicate registration 409 | `auth.js:35-41`, `app.js:78-90` | Timing/content account enumeration |
| Logout only clears cookie; no jti/revocation; algorithm unpinned; no secret-strength check | `auth.js:19,51-54,75-89`, `config.js:21` | Stolen cookie usable up to 8h; weak secret accepted |
| No application `Cache-Control: no-store` on authenticated/private responses | `app.js`, proof routes, `docs/production-infrastructure.md:43` | Shared-cache/proxy caching of private data |
| Standard test suite disables CSRF | `tests/run.js:74` | Enabled-mode coverage limited to middleware unit test and prior browser check |
| External font/logo assets conflict with strict production CSP | `security.js:20-33`, `client/index.html`, `PublicApp.jsx:7` | Broken assets or pressure to weaken CSP |

### 5.5 Proposed remediation design (not implemented)

**Use the existing PostgreSQL database as the shared store; do not introduce Redis or a new service unless measured load justifies it.** Login already requires a DB lookup, so this adds no new infrastructure.

1. **New table via Prisma migration:** `LoginThrottle(scope, subject_hash, window_start, count, blocked_until, updated_at)`, unique on `(scope, subject_hash)`, indexed for cleanup. Store HMAC/hashes of normalized email/IP rather than raw values where practical.
2. **Three scopes:** `ip+email` (current behaviour), `ip` (spray/NAT-aware threshold), `email` (distributed attack on one account). Use atomic upsert so concurrent instances cannot race.
3. **Window semantics:** reset `count` when `window_start` is older than 15 minutes; return `Retry-After` on 429; prune old rows.
4. **Counting:** count before Zod parsing so malformed attempts are included; keep the generic 401 body; perform a dummy bcrypt comparison for missing/inactive users to reduce timing differences; decide and document duplicate-registration wording.
5. **Proxy trust:** set `trust proxy` explicitly to the known trusted hop/CIDR from the actual host; never trust arbitrary `X-Forwarded-For`. Edge/proxy rate limiting remains defence in depth, not the only limiter.
6. **Session hardening:** pin JWT algorithm to `HS256`; validate `JWT_SECRET` minimum entropy; decide whether jti/revocation is required for version 1; add `Cache-Control: no-store` to authenticated and private responses.
7. **CSRF hardening decision:** keep double-submit for the pilot, or bind/rotate tokens per session. If kept, document residual risk and ensure CSRF-enabled integration tests exist.
8. **CSP:** self-host external font/logo assets or make a deliberate allowlist decision; do not weaken CSP casually.

### 5.6 Failure behaviour of the shared store

| Option | Behaviour if store unavailable | Assessment |
|---|---|---|
| **Fail-closed (recommended for login)** | Return generic `503 Authentication temporarily unavailable`; no login bypass | Login already depends on PostgreSQL; prevents brute-force bypass during outage. Requires good DB availability and clear messaging. |
| Fail-open with bounded degradation | Allow login but enforce strict local per-process/IP cap; alert loudly | Preserves availability but reintroduces multi-instance bypass during outage. |
| Hybrid | Edge/IP throttle always active; shared account counter fail-closed after short grace; local fallback only temporarily | Best balance but needs a real edge/proxy and more operational complexity. |
| Redis + durable DB state | Fast counters with Postgres durability | Adds new dependency/failure domain; not justified for the first pilot. |

**Recommendation:** fail-closed for `/api/auth/login` with a generic message, plus edge/IP throttling once the proxy is provisioned. User must approve before implementation.

### 5.7 Required security tests before approval sign-off

1. Two-process/shared-store test: 3 failures on instance A + 2 on B → 6th blocked on either; restart preserves counters.
2. Window reset: after 15 minutes one failure produces count 1; old keys cleaned; table/memory bounded.
3. Concurrency: 50 parallel invalid logins produce exactly one blocked transition; no race bypass.
4. Store-outage matrix: chosen fail behaviour, `Retry-After`, alerting and no secret leakage.
5. Enumeration: nonexistent vs suspended vs wrong-password responses and timing bounds; duplicate registration policy; malformed attempts counted.
6. Spraying: one password across many emails from one IP blocked; one email from many IPs blocked; NAT false-positive policy recorded.
7. Session: suspended JWT immediately 403, restore re-enables; forged role claims rejected; logout/revocation behaviour matches design.
8. CSRF/CORS/headers with CSRF enabled: valid/invalid token, origin allow/deny, cookie flags, HSTS production-only, no-store on private responses.
9. Private files: unauthenticated 401, wrong role 403, other party 404, cross-milestone proof rejected, direct private path 404, no `storagePath` in JSON.
10. Uploads: SVG/HTML/polyglot/spoofed MIME rejected, >5 MB rejected, multi-file rejected, pixel-bomb constrained, output WebP.
11. Config/secrets: startup fails without required variables; weak secret rejected if policy added; no secret in logs; `.env` ignored.
12. Full existing 66-test server suite plus new tests green before sign-off.

### 5.8 Security classification

| Action | Classification |
|---|---|
| Threat model, RED tests, remediation code and docs | OpenCode after written approval |
| Approve fail-closed policy, revocation decision, CSRF decision, NAT thresholds | User |
| Review security design and residual risks | Professional |
| Validate in staging with real proxy/DB | User + OpenCode; Participant only for UAT, not security sign-off |

## 6. Manual UAT execution plan

See `docs/phase10-uat-plan.md`. Summary:

- Prepare per-participant run sheets and a multi-party journey map for 5 homeowners, 5 contractors and 1 admin; recruit and schedule by the user.
- Use isolated staging with synthetic accounts and no live payments unless the user and professionals explicitly change the rule.
- Preserve blank result fields; actual result, evidence, pass/fail, severity and issue reference are completed only by real testers.
- Existing programmes cover 15 homeowner, 15 contractor and 14 admin capability tests; map them to the requested journeys.
- Critical/high defects block launch until fixed and retested.

**Classification:** OpenCode prepares; User recruits/approves; Participants execute; Professional reviews consent/privacy if participant data is collected; Paid provider supplies staging.

## 7. Legal and commercial approval plan

See `docs/phase10-legal-approval-register.md`. Summary:

- 5% and 10% remain proposed agreement values, not approved charges.
- Live payment recording reads accepted agreement rates; a legacy helper still hardcodes rates and must be reconciled before approval evidence is cited.
- Required decisions: fee acceptance/calculation/disclosure/consent, GST/invoicing/TDS, refunds/cancellations, privacy/retention/breach, homeowner and contractor terms, dispute authority, liability limits, payment responsibilities, review moderation and approved payment wording.
- No fee activation, advertising, collection, payment integration or unapproved payment wording before signed professional approval.

**Classification:** OpenCode drafts question pack; User appoints reviewers and supplies business facts; Professional issues opinions and approved wording.

## 8. Production infrastructure recommendation

See `docs/phase10-production-plan.md`. Summary:

- **Recommended:** one small Linux VM with Caddy/Nginx TLS, static `client/dist` + SPA fallback, same-origin `/api` and `/uploads` proxy to a systemd-managed Express process, private managed PostgreSQL, encrypted persistent volumes and encrypted offsite backup storage.
- Avoid Kubernetes, microservices and separate auth/payment services.
- Preserve exact `CLIENT_ORIGIN`; no wildcard; no cross-subdomain cookie split.
- Fill named on-call matrix; aggregate non-sensitive monitoring only.
- Fix production CSP asset conflict, static health endpoint and script invocation defects before use.

**Classification:** User chooses/purchases; Paid provider supplies services; OpenCode prepares config/checklists; Professional reviews vendor/privacy data flows.

## 9. Backup and disaster recovery plan

See `docs/phase10-disaster-recovery-plan.md`. Summary:

- Verified: two manual dumps, `PGDMP`/hash checks and isolated restores.
- Not operational: scheduling, offsite encrypted copies, retention enforcement, PITR, upload backup, integrity alerts, RTO/RPO and provider rehearsal.
- Recommend RPO ≤24h with daily backups (≤5–15 min only with tested PITR) and RTO ≤4h for the pilot; user must approve.
- Fix `restore-postgres.sh` path bug before any drill; add offsite sync and ciphertext verification.
- Never claim operational backups until three consecutive scheduled runs and an isolated restore/upload-hash drill pass.

## 10. CI/CD completion plan

See `docs/phase10-release-plan.md`. Summary:

- Local CI definition is functional in principle but never hosted; deploy steps fail closed; no protected environments or secrets.
- Fix smoke script executable mode/invocation; verify hosted `embedded-postgres`; add migration dry-run and artifact provenance.
- Configure staging first; production deploy remains disabled until explicit approval.
- Release evidence register must name commit, migration set, CI run, UAT, approvals, backup, on-call and rollback rehearsal.

## 11. Browser and accessibility test plan

**Verified:** Chrome headless role journeys and Edge home-page smoke passed locally; mobile emulation at 390×844 showed no overflow; Lighthouse snapshot scores were 100; no Firefox, Safari, physical-device or screen-reader-user testing (`docs/browser-and-accessibility.md:9-17,43-74`).

**Recommended remaining plan:**

| Area | Plan | Classification | Current status |
|---|---|---|---|
| Chrome | Re-run role journeys on the pinned release artifact, not only dev server | OpenCode | Prior local PASS; revalidate |
| Edge | Re-run beyond home-page `--dump-dom`; include login and role routes | OpenCode | Partial |
| Firefox | Install/use an available environment and repeat core journeys | User/Paid provider | Not tested |
| Safari | Use a macOS/device environment or approved browser lab | User/Paid provider | Not available |
| Physical mobile | iOS and Android low-end/mid-range devices, portrait/landscape, touch, interruptions | Participant + Paid provider | Not tested |
| Keyboard | Full-page focus order, focus return, no traps, visible focus, form errors, modals, tables | OpenCode + Participant | Partial — first six Tab stops only |
| Screen reader | NVDA/JAWS/VoiceOver with real users on core booking and proof journeys | Participant | Not tested |
| Responsive | 320, 390, 768, 1024, 1440 widths; 200% zoom/reflow; no horizontal overflow | OpenCode | 390 only |
| WCAG | Expert audit of contrast, labels, roles, announcements and error identification | Professional | Not performed |
| Automation | Consider Lighthouse/axe checks on hosted CI for the static build | OpenCode + User decision | Absent |

No physical-device, Safari, Firefox or screen-reader result may be marked PASS without a real record.

## 12. Product and business validation

**Unresolved assumptions — not validated by automated tests:**

| Question | Why it matters | Evidence needed | Classification |
|---|---|---|---|
| Will homeowners trust independent contractors through this platform? | Approval is admin-controlled over submitted data; no guarantee of quality | Real homeowner interviews/UAT, trust objections, pilot conversion | Participant + User |
| Will contractors accept milestone-based work? | Homeowner approval controls progress; admin resolves disputes | Contractor UAT feedback and repeated usage | Participant |
| Is manual recording of company-collected payments sufficient for v1? | No gateway verification or automatic settlement exists | User comprehension, dispute cases, reconciliation evidence | Participant + Professional |
| Are 5%/10% realistic? | No market or collectability evidence | Commercial decision, willingness-to-pay evidence | User + Professional |
| What stops bypass? | Payments are recorded manually; no payment gateway is integrated | Value evidence: verification, scope record, proof, dispute support, fee disclosure | User + Participant |
| What drives contractor retention? | No incentive/retention mechanism exists beyond verification, saved contractors, payment confirmation and reviews | Repeat-use evidence and contractor interviews | Participant + User |
| What is the smallest viable controlled launch? | Operations and legal gates are unclosed | Written pilot scope: limited category/geography, small roster, manual reconciliation, no public marketing, no fee collection until approved | User |

**Recommendation:** if all gates are eventually closed, start invite-only with a small verified contractor roster and limited homeowner cohort, one origin, manual daily reconciliation, no public marketing and no automatic fee collection. This is a recommendation, not an approved launch plan.

## 13. Estimated execution time and external cost

Estimates only; not quotes or commitments.

| Workstream | OpenCode preparation | Human/external calendar time | External cost |
|---|---:|---:|---:|
| Security remediation | 1–2 days after approval | 0.5–1 day review | $0 unless professional review |
| UAT preparation | 0.5–1 day | 1–2 weeks recruitment/sessions | $0–$100 for devices/browser lab |
| Legal/CA/privacy | 0.5 day question pack | 1–3 weeks | ~$100–$2,000+ (₹8,000–₹1,60,000+) depending scope |
| Hosting/infrastructure | 1–2 days configs | 1–2 days after accounts | VM `$5–60/mo`; DB `$15–60/mo` (+`$20–100/mo` PITR); domain `$10–20/yr`; TLS `$0` |
| Backup/DR | 1–2 days scripts | 1–2 days rehearsal | Storage `$1–20/mo` |
| CI/CD/release | 1–2 days | 1–2 days | Hosted CI often free at low volume; verify limits |
| Browser/accessibility | 0.5–1 day | 2–5 days with testers | $0–$100+ |
| Documentation reconciliation/gate | 0.5 day | User review | $0 |

**Credible staging readiness:** ~1–2 engineering weeks after approvals/accounts.
**Launch-ready including UAT/legal:** ~3–6 calendar weeks, mainly waiting on people and professionals.
**Indicative running cost:** ~$30–150/month for a low-traffic one-VM + managed-DB pilot, excluding professional fees.

## 14. Dependencies and responsible human decisions

| Decision | Owner | Blocks |
|---|---|---|
| Approve security threat model, fail-closed policy and code change | User | Security closure |
| Nominate UAT coordinator and 11 participants | User | UAT |
| Approve staging environment/build and synthetic-only rule | User | UAT/CI |
| Appoint lawyer, CA and privacy reviewer; provide business facts | User | Legal/commercial |
| Decide pilot scope, fee disclosure and smallest viable launch | User | Product/launch |
| Choose provider, region, domain, DB, storage and budget | User + Paid provider | Infrastructure/DR |
| Fill on-call matrix and alert routing | User | Operations |
| Configure hosted repo, branch protection, environments and secrets | User + Paid provider | CI/CD |
| Approve exact release commit, migration set and rollback owner | User | Release |
| Issue professional opinions and approved copy | Professional | Legal/privacy/security acceptance |

## 15. Recommended execution order

1. **Security decision gate:** user reviews threat model and approves (or rejects) shared DB-backed limiter, fail-closed behaviour and associated tests. No code change before this.
2. **Documentation reconciliation:** correct stale Phase 8/security statements so gate reviewers see one source of truth.
3. **Hosted CI foundation:** create hosted repo/branch protection, run CI on a pinned commit, fix script defects.
4. **Infrastructure staging:** provision one-VM + private DB topology, TLS, same-origin proxy, secrets, monitoring and named on-call.
5. **Backup/DR:** configure encrypted scheduled backups, offsite copies, retention and isolated restore/upload drill.
6. **Security implementation and verification:** implement approved limiter and hardening; run full suite plus new concurrency/outage/enumeration tests.
7. **UAT preparation and execution:** seed staging, recruit 5H/5C/1A, run programmes and multi-party journeys, triage defects.
8. **Legal/CA/privacy approvals:** obtain signed decisions; reconcile fee wording and legacy helper.
9. **Browser/accessibility closure:** re-run available browsers; arrange Firefox/Safari/physical/screen-reader evidence.
10. **Staging deploy and rollback rehearsal:** smoke, migration safety, timed rollback, release evidence register.
11. **Final gate:** update Phase 10 gate report. Launch only if every blocker has real evidence and the user issues explicit release approval.

## 16. Classification matrix — task by task

| Task | OpenCode | User | Professional | Participant | Paid provider |
|---|:---:|:---:|:---:|:---:|:---:|
| Read-only audit and planning documents | ✓ | — | — | — | — |
| Security threat model and code after approval | ✓ | approve | review | — | — |
| UAT programmes, run sheets, blank register | ✓ | approve | consent wording | execute | staging |
| Legal question pack and code-evidence map | ✓ | appoint reviewers | decide | — | — |
| Production topology and config drafts | ✓ | choose | privacy review | — | provision |
| Backup/DR scripts and evidence schema | ✓ | approve objectives | retention review | — | storage |
| CI/CD workflow fixes and checklists | ✓ | approve release | — | — | hosted runner |
| Browser automation on available browsers | ✓ | provide access | WCAG audit if needed | real-user tests | device lab |
| Product pilot decision | ✓ prepares options | decides | — | feedback | — |
| Deploy/purchase/publish/remote/payment integration | — | explicit approval | as applicable | — | as applicable |

## 17. Explicitly not claimed

- No manual UAT has passed; no participant was contacted.
- No legal, CA, privacy or commercial approval exists.
- No production infrastructure, monitoring, on-call, backup automation, PITR or DR rehearsal is operational.
- No hosted CI run, staging deployment, production deployment or rollback rehearsal occurred.
- No Git remote, push, publish, purchase, provider contact or production-data change occurred.
- No fee is approved, advertised or collected; no automatic money-movement claim is made.
- No Safari, Firefox, physical-device or screen-reader-user testing passed.

## 18. Final gate statement

Every automated engineering gate that can be completed locally is green, including the approved Phase 10A security implementation. The launch is still blocked by staging security validation, real UAT, professional approvals, production operations, backup/DR and release evidence.

**Current overall launch decision: `NOT READY — blockers remain`.**
**Phase 10A decision: `PHASE 10A — ENGINEERING COMPLETE, STAGING VALIDATION REQUIRED.`**
