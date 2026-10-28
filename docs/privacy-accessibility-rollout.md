# ZODO privacy, consent and accessibility implementation

Date: October 8, 2026

Operator: **Yoursoft Digital Inc.**, registered in Canada (as provided by the owner).
Privacy, deletion, cookie and accessibility contact: **privacy@yoursoftdigital.ca** (confirmed by the owner).
General messaging help remains support@zodo.ca.

## Sites and routes

| Site | Source | Public routes |
| --- | --- | --- |
| zodo.ca / www.zodo.ca | Roofing repository's `corporate-site` | `/privacy-policy`, `/cookie-policy`, `/accessibility` |
| roofing.zodo.ca | Roofing repository's `frontend` | Same routes, with Roofing-specific content |
| sales.zodo.ca | `/Users/lucifer/Yoursoft-digital-Sales-CRM` | Same routes, with Sales-specific content |

Existing privacy pages were found, but their generic collection/tracking statements did not describe the inspected implementation closely enough. The new renderer supplies current policy content. Static reference HTML and older unreferenced page components are not the source of the published policy content.

Initial implementation and verification were completed locally. The scoped release is tracked in the privacy-release GitHub workflow. Sales deployment must publish both its frontend and corporate public-site output and regenerate its public route configuration using the existing deployment process. Its public route map now includes cookie and accessibility routes. The Roofing/Corporate Nginx allowlist also includes both routes and the /legal/ asset directory; the hardening helper installs a dedicated asset location with revalidation. Corporate consent assets use content-versioned URLs. The Roofing workflow now runs npm run build so generated policy data is refreshed before bundling.

## Content and maintenance

`corporate-site/legal-content.mjs` is the policy source in each repository. `generate-legal-data.mjs` generates the frontend JSON and runs before the frontend production build. The corporate build renders the same source into its static pages. Update both repositories when shared company practices change. Each renderer selects its own site/product, scope and storage inventory.

Policies describe collection, purpose, service-provider sharing, no sale of personal information, retention criteria, access/correction/deletion requests, optional messaging, browser storage and safeguards. We have not invented a fixed deletion deadline, office address, retention schedule, privacy certification or Canadian-only hosting guarantee. Existing email, messaging, external-font and other integration dependencies mean Canadian-only processing cannot be promised from this source audit.

Before treating the policy as a complete operational statement, the business should confirm its actual retention and backup schedules, service-provider list/processing locations, privacy request handling and province-specific obligations. The province was requested but not supplied. The implementation uses the confirmed Canadian company identity without guessing a province.

## Consent implementation

`frontend/public/legal/privacy-controls.js` and `legal.css` provide the reusable browser controls. They are also copied into each static site's assets during its build.

- Essential/requested service storage remains available.
- Optional analytics and advertising default to off. The source scan found no active analytics/pixel loader on the audited public pages; integration catalog listings are not active trackers.
- Accept and reject use equivalent controls; category-specific saving is available.
- Policy/footer links reopen the settings without a persistent floating button. CRM routes without a public footer receive an inline Cookie settings link.
- Accept, reject, save, Close and Escape dismiss the notice and settings dialog. Closing before a choice keeps optional categories off; closing existing settings preserves the saved choice.
- Choices are origin-specific (including subdomains), expire after 180 days, synchronize across tabs and tolerate denied browser storage.
- Dialogs use native modal keyboard/focus handling and Escape cancellation.
- A skip link, visible focus treatment and reduced-motion overrides are included. The skip link prioritizes the main landmark over its React root ancestor.
- Cookie settings restore focus to their opener, or to page content when the original banner trigger disappears, without scrolling. A failing provider cleanup does not prevent other providers from receiving withdrawal cleanup or stop the consent UI from completing.
- The optional CRM job-site Google Maps iframe is absent until Load Google map is selected after a disclosure. Unload map removes it, and an address change resets the choice. This per-feature permission is separate from analytics/advertising consent.

Future optional integrations must use `window.ZodoPrivacy.register(id, category, start)` with category `analytics` or `marketing`. `start` must return a synchronous cleanup callback that stops collection and clears that provider's optional storage. Do not put a live tracker script, iframe, pixel, preconnect or request in page markup and expect this API to intercept it; this is explicit load gating, not a network firewall. Update the inventory, banner and consent version when adding a provider or changing purposes, and test real provider network requests and withdrawal cleanup. Essential provider calls are not classified as optional analytics merely because they are external.

## Accessibility scope

Added domain-specific accessibility statements, accessible policy structure, table headers/captions, keyboard-scrollable tables, visible focus, zoom/mobile layouts and accessible consent controls. Fixed detected public-page contrast failures, contact-topic label association and Sales sign-in password-toggle target size.

Automated tests cover the nine policy pages and three consent dialogs, Corporate home/contact/demo, Roofing home/sign-in and Sales home/sign-in. Screenshots cover 320, 390 and 1440 px policy layouts. This is not a full audit of authenticated CRM workflows, uploaded documents, third-party features, every viewport, or manual screen-reader operation; it does not certify WCAG or legal compliance.

## Validation

- Corporate and Sales static build integrity checks.
- Roofing and Sales production frontend builds.
- Sales full TypeScript check.
- Roofing full TypeScript check reports existing errors in unrelated CRM code (for example AddBookingDialog's `value_disabled`, InvoiceForm's `next/navigation` import, and attendance fixture types). No diagnostics reference the new policy page, generated policy data, route changes or consent implementation.
- `corporate-site/test-privacy.mjs`: routes, ownership/domain content, footer navigation, consent defaults/accept/reject/withdrawal/category settings, expiry, origin separation, blocked storage, dialog focus and mobile overflow; axe checks of policy pages/dialogs.
- `corporate-site/test-public-accessibility.mjs`: automated checks on the seven additional public routes listed above.
- Reports and screenshots: `output/privacy-audit/`.

To rerun browser checks, serve the Corporate static output on 127.0.0.1:8765, Roofing preview on :8766 and Sales preview on :8767. Run both scripts from the Roofing repository root with `PLAYWRIGHT_BROWSERS_PATH` pointing at `frontend/.playwright-browsers` if using the installed project browsers.

## Follow-up verification (October 8, 2026)

The follow-up caught and fixed production allowlist omissions that local preview servers did not enforce. Ten deployment routing/hardening unit tests cover policy routes, consent assets, preservation of unknown-route 404 handling, safe asset handling and idempotent upgrades of existing configurations. Native Nginx integration testing was unavailable on this workstation (no nginx binary or running Docker daemon).

`corporate-site/test-consent-resilience.mjs` exercises first-visit dialog focus, keyboard skip behaviour and provider cleanup error isolation against both runtime copies. The Sales `ConsentMapPreview.test.tsx` exercises no iframe before permission, removal on withdrawal/address changes and referrer protection; both products use the same component implementation.

`corporate-site/test-public-accessibility-expanded.mjs` covers 18 additional public routes and scrolls through animated sections before scanning. It also checks four mobile/form states. The final expanded report contains 22 states with zero reported axe violations; combined with the original seven public routes and nine policy pages, 34 distinct public routes were checked. These results are scoped automated checks, not certification. Findings fixed include static About placeholder links, pricing and public trust-page contrast, Sales signup/reset form labels and button target sizes, and the old Sales footer company name.

Read-only live HTTP checks still found the older public deployment: Corporate and Roofing cookie/accessibility routes returned 404, while Sales returned an existing app response without the new consent script. Local verification is not evidence of production rollout.

## Primary guidance consulted

- [Office of the Privacy Commissioner of Canada: meaningful consent](https://www.priv.gc.ca/en/privacy-topics/privacy-for-businesses/appropriate-handling-of-personal-information/collecting-personal-information-and-consent/consent/gl_omc_201805/)
- [OPC: PIPEDA self-assessment, including website cookies](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/pipeda-compliance-help/pipeda-compliance-and-training-tools/pipeda_sa_tool_200807/)
- [Ontario: accessible websites and applicability](https://www.ontario.ca/page/how-make-websites-accessible)

Requirements depend on jurisdiction, organization and audience. The supplied general statements about GDPR/ADA/EAA were not treated as universally applicable Canadian rules.

## Isolated Sales release verification

The Sales changes are prepared on `codex/privacy-accessibility`, based on `cb35f0307668155694b08941a6520bac050e96ff`, in `/Users/lucifer/.codex/worktrees/sales-privacy-accessibility`. The original Sales working tree is preserved. This release includes only the 26 privacy, consent, accessibility and documentation files; no backend changes, vendored `crm-develop` changes or unrelated user guides are included.

Checks rerun in the isolated checkout:

- Production frontend build, including generation of policy data, the static public build and static integrity checks (24 HTML files and 21 required outputs): passed.
- Full frontend TypeScript check: passed.
- ConsentMapPreview unit test: passed.
- Consent runtime resilience checks (focus restoration, keyboard skip and withdrawal cleanup isolation): passed.
- Sales-only browser privacy checks: all three policy pages, consent defaults/rejection/acceptance/withdrawal/category preferences/expiry, per-origin isolation, blocked storage and mobile overflow passed.
- Automated accessibility checks: three policy pages, consent dialog, five additional public routes and four mobile/form states passed with zero reported axe violations.

These checks used the production output served locally on port 8777. They do not prove production deployment or full accessibility conformance. No branch push or deployment was performed.

## Scoped static release

The isolated Sales release starts from the currently deployed `cb35f03`, excluding unrelated working-directory files. The dedicated privacy workflow publishes frontend/public files with persistent verified backups and automatic rollback, preserving backend, customer uploads and databases. All 17 publisher failure-injection tests pass; see `deployment/publish-privacy-README.md` for the exact scope and recovery instructions. The shared runtime clears legacy analytics visitor/session identifiers while preserving opt-out preferences.
