# Zodo AI Agent: business discovery source proposal

## User workflow

User: “Toronto mein 10 roofing businesses dhoondo jinki website listed nahi hai.”

1. Agent parses industry, location, website filter, and result limit (1–10).
2. Backend checks tenant, AI module, `leads.view`, and configured source access.
3. A source connector searches only the requested geography and category. It returns a source ID, source URL, name, location, optional phone, and optional website.
4. Backend normalizes results, drops malformed and repeated records, and matches against this tenant's accessible CRM leads.
5. Agent shows at most 10 results with source attribution and a `website listed` / `website not listed` label. Blank source website is not proof that the business has no website.
6. User selects rows. Backend checks `leads.create`, current duplicate state, and source usage rights again; then shows an import preview.
7. An explicit confirmation creates leads, records provenance and the actor, and returns CRM links. No email, WhatsApp, or call is sent by this workflow.

## Source-neutral contract

`backend/src/modules/copilot/discovery-candidates.ts` provides `DiscoveryQuery`, `DiscoveryCandidate`, `DiscoverySource`, validation, a ten-result cap, website filtering, and same-run duplicate signals. Website state can be `listed`, `not_listed`, or `unknown`; an empty search result field remains `unknown` until a detail source was checked. `discovery-policy.ts` enforces default-off tenant/source flags, permission, Redis-backed per-user/per-tenant minute quotas, a per-tenant/source concurrency cap, 10-second timeout, cancellation, and trace logging. Source adapters are separate. Each adapter must declare permitted fields, storage duration, attribution, allowed use, quotas, and authentication method.

## Source access needed for Google and BBB review

The owner reports permission for limited collection from public Google Maps and BBB pages without API keys. No approval email or credential is required from the owner to continue source-independent development. Each page connector should be independently enabled, identify itself, use only publicly visible fields, honor the ten-result cap, stop on challenge/blocked responses, and record the source URL and collection time. Avoid login, CAPTCHA bypass, private endpoints, and background bulk harvesting. Provider-specific storage duration, attribution and quotas remain deployment configuration and validation items.

## Acceptance scenarios

- Search for 10 Toronto roofers; filter `website not listed`; show provenance.
- Search with no results or malformed rows; give a clear empty/error state.
- Same source ID, domain, phone, or business name+city appears twice; show once.
- Existing tenant lead matches candidate; mark duplicate and prevent blind import.
- User has view but no create permission; can preview, cannot import.
- Source times out, rate limits, or is disabled; fail without partial imports.
- Selection changes or another user creates a lead before confirmation; recheck.
- Cross-tenant records never participate in search or duplicate checks.
- Repeated import confirmation cannot create duplicate leads.

## Remaining implementation gates

The source-neutral contract and conservative chat request parser are preparatory code. They are not wired into chat, CRM matching, import, or any live provider. Those integrations need a working page connector and end-to-end tests before deployment.

## Public-page feasibility check (2026-12-02)

An unauthenticated BBB search page for roofing in Toronto returned HTTP 200 and exposed a short public results list with business names and phones. The tested BBB business profile returned HTTP 403, so the search page alone cannot reliably establish whether a business has a website. A Google Maps search page returned HTTP 200, but its initial HTML did not contain a stable business list or website fields. The source connectors must therefore fail closed when details are unavailable; they must not label a business as having no website based only on a missing search-page field.

## Phase B connector status (2026-12-02)

- BBB public search-page adapter extracts at most 10 distinct business listings from the rendered page state. It returns the public profile URL, business name, city, and first listed phone. It never infers website absence from a blank search listing. A read-only Toronto roofing smoke check returned 10 records.
- Google Maps adapter uses a separate headless Chrome process and a fresh browser context. It reads visible map listing links and card text, scrolls the results pane at most once, and returns at most 10 records. It does not call a private Maps endpoint. A read-only Toronto roofing smoke check returned 10 distinct records and visible website links for those listings.
- Both connectors reject changed or blocked pages instead of producing fabricated rows. The browser path must be set with `COPILOT_GOOGLE_MAPS_BROWSER_PATH`; without it, Google Maps fails closed. Neither connector is registered in the CRM chat flow or enabled for tenants yet.
- Search-listing pages do not establish that a business has no website. BBB leaves website status `unknown`. Google Maps marks a website `listed` only when a visible listing card contains a valid website link; missing card links remain `unknown`. Detail-page checks and the no-website filter remain a separate acceptance gate.

## Phase B acceptance update (2026-12-02)

A permissioned one-result health probe now runs through `DiscoveryPolicy`, so it inherits tenant/source flags, lead-view permission, Redis quotas, timeout, and source tracing. It distinguishes healthy, empty, disabled, blocked, changed-layout, timeout, and unavailable states. Fixture tests cover malformed and changed pages, missing phone or website, duplicate listings, redirects, 403/429/5xx, cancellation, timeout, and empty results.

Final read-only smoke checks returned 10 distinct Toronto roofing listings from BBB and 10 from Google Maps. Google Maps exposed website links for those 10; BBB search listings exposed no reliable website field, and a tested BBB profile returned HTTP 403. Accordingly, BBB website status remains `unknown`, and Google Maps absence of a visible website link also remains `unknown`. No connector claims `not_listed` until a successful detail source can prove that narrower state. The adapters remain unregistered in CRM chat and disabled by default; their live integration belongs to the next phase.
