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

`backend/src/modules/copilot/discovery-candidates.ts` provides `DiscoveryQuery`, `DiscoveryCandidate`, `DiscoverySource`, validation, a ten-result cap, website filtering, and same-run/CRM duplicate signals. Source adapters are separate and can be enabled per tenant after access is granted. Each adapter must declare permitted fields, storage duration, attribution, allowed use, quotas, and authentication method.

## Source access needed for Google and BBB review

Ask each provider for written authorization covering: automated search by geography/category; returning name, address, phone, website, and stable ID; displaying results in Zodo CRM; filtering by missing website; storing selected records as CRM leads; permitted caching/storage duration; attribution; quotas; and whether customers may run searches from their own tenant. Request sandbox/API access and technical docs. Until approved, keep the connector disabled. No browser scraping or credentials are needed to review this design.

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

The source-neutral contract is preparatory code. It is not wired into chat, CRM matching, import, or any live provider. Those integrations need source authorization plus end-to-end tests before deployment.
