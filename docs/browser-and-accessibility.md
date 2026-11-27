# Browser, device and accessibility verification

**Date:** 2026-11-27  
**Evidence:** `cc-phase8-stage9-20261126-221634` under the OpenCode temporary directory.  
**Scope:** local dev server plus an isolated temporary PostgreSQL database containing only synthetic fixtures. No production data, manual UAT or real device testing is claimed.

## Browsers actually available and tested

| Browser | Version | How tested | Result |
|---|---|---|---|
| Chrome | HeadlessChrome 158.0.0.0 (Windows NT 10.0 Win64) | Chrome DevTools Protocol: navigation, accessibility snapshots, role logins, permission-denied route, mobile emulation, keyboard traversal and Lighthouse | PASS for tested flows |
| Microsoft Edge | 158.0.4370.33 installed | Headless `--dump-dom` smoke test of the public home page | PASS — rendered hero and “Find a verified contractor” |
| Firefox | Not installed | Not tested | N/A |
| Safari | Not available on Windows | Not tested | N/A |
| Physical mobile devices | Not available | Not tested | N/A |

Mobile layout was emulated in Chrome at 390×844 with devicePixelRatio 2 and touch enabled. This is not physical-device validation.

## Functional browser checks (synthetic fixtures only)

| Check | Result |
|---|---|
| Public home page renders approved-profile content and no private fields | PASS |
| Public contractor directory renders one synthetic approved contractor | PASS |
| Homeowner login into isolated workspace | PASS — dashboard, empty states and role navigation rendered |
| Contractor login into isolated workspace | PASS — profile form and role navigation rendered |
| Admin login into isolated console | PASS — DB-derived counts and all admin panels rendered |
| Homeowner navigating to `/admin` | PASS — “Admin access required” with 403 API responses; no admin data shown |
| Browser POST login with CSRF enabled | PASS — client wrapper fetched `/api/csrf` and sent `x-csrf-token` |
| Empty-state messaging on new homeowner account | PASS — “No active projects”, “Nothing is awaiting your action” etc. |

Screenshots saved: `homeowner-desktop.png`, `contractor-desktop.png`, `admin-desktop.png`, `public-mobile-390x844.png`, `permission-denied-homeowner-admin.png`.

## Responsive and accessibility results

### Mobile viewport (390×844, touch)

- `document.documentElement.scrollWidth === clientWidth === 390`: no horizontal overflow.
- One `h1`: “Verified interior contractors”.
- 0 unlabeled buttons; 10 links; 3 form controls, all with accessible labels.
- Collapsed header navigation retained the Account button without exposing desktop links.

### Keyboard traversal

The first six Tab stops were the labelled primary navigation links (`Home`, `Projects & Milestones`, `Site Photo Proof`, `Verified Contractors`, `Homeowner Workspace`, `Contractor Payout Portal`). Each had a visible focus outline (`auto 1px`).

### Lighthouse

| Run | Accessibility | Best practices | SEO | Notes |
|---|---:|---:|---:|---|
| Initial mobile navigation | 100 | 96 | 83 | Failed console errors, icon label/name mismatch, robots.txt, meta description, llms.txt, ARD manifest |
| Final mobile snapshot | 100 | 100 | 100 | Only non-core “agentic browsing” checks remain (llms.txt, ARD manifest) |
| Initial desktop navigation | 95 | 96 | 66 | Four low-contrast labels in the home-page feature strip |
| Final desktop snapshot | 100 | 100 | 100 | Only non-core “agentic browsing” checks remain |

Final reports are in `lighthouse-mobile-final/` and `lighthouse-desktop-final/` inside the Stage 9 evidence directory.

## Fixes made from audit findings

1. Material icon glyphs were literal text nodes inside an Account button; they now render via CSS `::before` with `data-icon`, are `aria-hidden`, and no longer pollute accessible names.
2. Added a meta description and inline SVG favicon to `client/index.html`.
3. Added `client/public/robots.txt` with a valid disallow-all directive for this pre-launch application.
4. Replaced low-contrast `text-secondary-fixed-dim` feature-strip labels with `text-on-secondary`.

After these changes, client tests remained 24/24 green and the production build succeeded.

## Known console noise and limitations

- `net::ERR_INTERNET_DISCONNECTED` occurs because the sandbox has no internet access for Google Fonts and the public logo URL. This is environmental, not an application exception; offline font/icon rendering falls back.
- Unauthenticated `401` responses on first load are expected for session probing.
- The six `403` responses in the permission check are expected and confirm access control.
- Lighthouse navigation runs still report console errors for the reasons above; snapshot runs, which assess the rendered UI, score 100 for accessibility, best practices and SEO.
- Lighthouse “agentic browsing” checks for `llms.txt` and an ARD manifest are not launch criteria for this application and remain unimplemented.
- No screen-reader user testing, WCAG expert audit, Safari, Firefox or physical-device testing was performed. These remain manual/UAT tasks.
