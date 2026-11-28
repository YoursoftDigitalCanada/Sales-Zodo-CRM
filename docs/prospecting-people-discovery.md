# People discovery after CSV prospecting

This change adds a permission-gated Apollo People Search source to the existing prospect review queue. It does not enable paid enrichment, email, WhatsApp, or calls.

## Flow

1. A workspace admin stores an Apollo API key with People Search endpoint access in Prospecting. The key is encrypted at rest and never returned to the browser.
2. A user with `automation.run` and `leads.import` previews up to 20 people for the campaign's first region, up to five target titles, and up to five industries. The preview calls only Apollo's zero-credit People Search endpoint. Requests are limited to ten per actor per hour and pages 1–5.
3. The preview is signed for the tenant, actor, campaign, query, and exact results for ten minutes. Confirming saves a tenant-scoped, idempotent run and review candidates. It makes no second provider request.
4. Reviewers approve or reject candidates using the existing review flow. Apollo search does not return email or phone. For an approved candidate, a reviewer supplies contact details they have verified; the API checks CRM lead rules and tenant-scoped duplicates. Lead creation remains a separate confirmation with a final duplicate check.

## Deployment and validation

Deploy foundation PR #6, then CSV/review PR #7, then this change. Existing provider credentials are one per tenant; selecting Apollo replaces a previously stored BetterContact key. No database migration is needed. Before enabling a workspace, use a real Apollo key to test People Search and check account terms, API access, and quota. The local tests use a mocked provider response; no live provider request was made.

The People Search endpoint returns names, roles, and organizations without verified contact details. Manual contact completion is the current no-enrichment path. Later paid enrichment needs a separate budget reservation and approval flow.
