# Phase 10B owner decision register

**Date:** 2026-11-28
**Status:** OPEN — all decisions below are undecided unless explicitly stated otherwise.
**Boundary:** Phase 10B does not choose a hosting provider, final domain/topology, `TRUST_PROXY` value, budget, commercial or infrastructure option. No provider was contacted, no purchase was made and no external system was changed.
**Output rule:** B must record the answer and attach evidence. A may prepare options but must not select for the owner.

## 1. A–E classification

| Code | Class | Decision authority |
|---|---|---|
| **A** | OpenCode | Prepares options, checklists and procedures only. No final choice. |
| **B** | User | Final owner decision, approval, risk acceptance and release authority. |
| **C** | Professional | Legal, privacy, security or CA approval where professional judgment is required. |
| **D** | Participant | Real UAT feedback only; no infrastructure/security sign-off. |
| **E** | Paid provider | Supplies and operates selected services after B approval. |

## 2. Decision register

| ID | Decision required | Why it blocks staging | Options / constraints to consider | Required artifact | Owner class | Status |
|---|---|---|---|---|---|---|
| OD-01 | Hosting provider, region and budget. | No target exists without an owner-selected account and spend approval. | Do not let A choose. Estimate ranges are not quotes. No Kubernetes/microservices assumption. | Written provider/region/budget decision. | B + E | UNDECIDED |
| OD-02 | Staging environment name and final HTTPS origin. | CORS, cookies, CSRF, TLS and browser tests need an exact origin. | Exact `CLIENT_ORIGIN`; no wildcard; avoid cross-subdomain cookie split. | Origin record and DNS/TLS plan. | B + E | UNDECIDED |
| OD-03 | Eventual production origin/domain, if different from staging. | Production-like verification needs to know whether staging and production share a registrable domain. | Do not reuse staging cookies across production by default. | Written domain layout. | B | UNDECIDED |
| OD-04 | Static client hosting method. | SPA fallback, cache rules and same-origin design depend on it. | Proxy-served `client/dist` or owner-approved static host. Vite dev proxy is not staging infrastructure. | Serving design and fallback evidence. | B + E, A prepares checks | UNDECIDED |
| OD-05 | Final staging topology and API process count. | Multi-process rate-limit validation needs at least two independent processes sharing one database. | Two processes may be required for validation even if final production count differs. | Topology diagram with process count. | B + E | UNDECIDED |
| OD-06 | Reverse proxy product and responsibilities. | TLS, headers, body limits, SPA fallback, `/uploads` and `/api` routing are proxy-owned. | TLS termination, HTTP→HTTPS, forwarded-header normalization, no private-response caching, owner-approved edge limits. | Proxy configuration evidence. | B + E | UNDECIDED |
| OD-07 | Final `TRUST_PROXY` value. | Wrong trust configuration can make derived client IPs spoofable. | No final value is selected here. Hop count or exact CIDR only after topology evidence. Do not use permissive trust on a directly exposed API. | Topology evidence plus chosen value and spoofing test. | B + E | UNDECIDED |
| OD-08 | API Internet exposure. | Determines whether proxy trust and network firewalls are correct. | Preferred planning boundary is proxy-only access, but final decision belongs to B/E. | Network exposure evidence. | B + E | UNDECIDED |
| OD-09 | TLS certificate source, renewal and HSTS behavior for staging. | Browser, cookie and header validation depend on real HTTPS. | Certificate details must not include secrets. Decide whether HSTS is enabled in staging. | TLS check and header decision. | B + E | UNDECIDED |
| OD-10 | PostgreSQL provider, private network, TLS mode and PITR. | Shared throttling, migration status and DR capabilities depend on the database. | No public listener; PITR capability must be confirmed or accepted as residual risk. | Provider setting evidence. | B + E | UNDECIDED |
| OD-11 | Secret storage and ownership. | Required secrets cannot be injected safely without an approved store. | Staging and production values separate; no values in Git, CI logs, tickets or documentation. | Secret inventory with names/owners only; rotation runbook. | B + E | UNDECIDED |
| OD-12 | Rotation policy and rehearsal. | Rotating `JWT_SECRET` invalidates sessions; rotating `RATE_LIMIT_HMAC_SECRET` resets throttle counters. | Decide change window and user-communication/rollback plan. | Rotation record or rehearsal result. | B + E | UNDECIDED |
| OD-13 | Complete local `.env` owner action. | Local `npm start` needs the dedicated HMAC secret. | The no-print template placeholders are committed in `server/.env.example`; Phase 10B does not edit the real `.env`. Existing guidance is in `docs/phase10-security-env.md`. | Git diff showing template additions and local ignored-file state; no secret printed. | B | TEMPLATE COMPLETE / LOCAL ENV OPEN |
| OD-14 | Backup schedule, retention, offsite destination and encryption recipient/key ownership. | Backup/DR cannot be operational without these. | Do not reuse local temp dumps as production backup. Decide versioning/immutability. | Approved policy and storage listing. | B + E | UNDECIDED |
| OD-15 | RTO and RPO. | Backup frequency, PITR and restore rehearsal targets cannot be evaluated. | Daily logical backup alone cannot satisfy a short RPO. | Signed RTO/RPO decision. | B | UNDECIDED |
| OD-16 | Upload persistence, permissions and backup. | Public/private files need durable encrypted storage and separate access boundaries. | Private proofs outside web root; no direct static URL. Decide volume/object storage and retention. | Storage design, permission evidence, file-restore drill. | B + E, C review | UNDECIDED |
| OD-17 | Upload retention/deletion and participant document policy. | Personal proofs may be retained longer than privacy review allows. | UAT should use synthetic documents by default. | Approved retention schedule. | C + B | UNDECIDED |
| OD-18 | Monitoring/alerting stack and data flows. | Incident evidence and alert testing need a selected route. | Aggregate/non-sensitive signals only; no personal data in third-party systems. | Alert samples and data-flow review. | B + E, C if third party | UNDECIDED |
| OD-19 | Named operational owners. | No one is currently authorized to approve restore, security classification, privacy decisions or rollback. | Fill every `NOT ASSIGNED` role in `ops/on-call-matrix.template.md` equivalent. | Completed matrix and tested contact route. | B | UNDECIDED |
| OD-20 | Hosted repository, branch protection, CI environments and deploy secrets. | Hosted CI/deploy is local scaffolding only and intentionally fails closed. | Phase 10B does not enable CI/CD or remotes. | Hosted run and environment protection evidence. | B + E | UNDECIDED |
| OD-21 | Approval to enable deploy workflow provider steps. | `deploy.yml` must remain fail-closed until explicit approval. | Any `dry_run: false` action is out of Phase 10B scope. | Written approval naming environment and commit. | B + E | UNDECIDED |
| OD-22 | Staging users, seed data and reset authority. | CSRF, auth, role and throttle tests need synthetic accounts. | Target UAT: 5 homeowners, 5 contractors, 1 administrator with pseudonymous codes. | Seed manifest and reset runbook. | B, A support | UNDECIDED |
| OD-23 | Browser/device lab. | Firefox, Safari, physical mobile and screen-reader gaps remain. | Owner may provide devices/services or accept documented residual gaps. | Test matrix or signed gap acceptance. | B + E/D/C | UNDECIDED |
| OD-24 | Registration throttling decision. | Registration throttle was not separately approved or implemented. | Do not add an unapproved control in Phase 10B. | Written decision; later approved change if required. | B | UNDECIDED |
| OD-25 | Staging evidence store and chain of custody. | Results must be reproducible and attributable without exposing personal data. | Restricted access; opaque evidence IDs; no secrets in artifacts. | Evidence index and access record. | B + E | UNDECIDED |
| OD-26 | Release and rollback decision owner. | No launch or rollback may occur without explicit human approval. | Must name commit, migration set and rollback criteria. | Signed release record. | B | UNDECIDED |
| OD-27 | Legal/commercial/privacy gates. | These remain launch blockers and are not closed by staging tests. | Fees, GST/TDS/invoicing, terms, privacy notice, grievance contact and breach decision tree require review. | Professional approvals. | C + B | UNDECIDED |

## 3. Decisions Phase 10B explicitly does not make

- It does not select a provider, region, VM/PaaS shape, database tier, storage product or monitoring vendor.
- It does not select a final domain, subdomain layout, certificate authority or DNS configuration.
- It does not select a final `TRUST_PROXY` value.
- It does not set a budget or make a purchase.
- It does not approve fees, tax treatment, privacy notice, terms or payment mechanics.
- It does not authorize deployment, migration, remote setup, push, publish or CI/CD enablement.
- It does not weaken CSRF, disable security controls or change code to make tests pass.

## 4. Decision completion rule

A decision is complete only when B records the answer, links evidence where applicable, and identifies the owner responsible for implementation. An option listed here is not an approval.

**Owner decision status: ALL OPEN — STAGING EXECUTION BLOCKED UNTIL RECORDED.**
