# Prospecting Release 2 implementation

This branch adds a zero-credit CSV prospect source to the foundation in PR #6. It keeps provider discovery, paid enrichment, email, WhatsApp, and calls disabled.

## User path

1. Create a campaign with the business context and target region in Prospecting.
2. Select a UTF-8 CSV with `firstName,lastName,companyName,email,phone,region` headers. `industry,jobTitle,website` are optional.
   A downloadable template is available on the campaign page.
3. Preview accepted and rejected rows. The preview token is bound to the tenant, employee, campaign, file hash, and a 10-minute expiry. Preview writes no candidate records.
4. Confirm import. The server limits files to 256 KB and 200 rows, checks campaign capacity under a campaign row lock, and writes a run and candidates in one transaction. Retrying the same idempotency key returns the same run.
5. Review candidates individually or in batches of up to 50. The server flags exact lead, contact, and client matches in this tenant. An owner or admin can reopen a rejected/duplicate review with a reason.
6. Create a CRM lead from an approved candidate after an explicit UI confirmation. The server checks duplicates again and links the candidate to the new lead inside the lead creation transaction. Repeating the action returns the existing lead.

The Zodo AI Agent recognizes an import request, checks its own view grant plus import permissions, and links the user to the CSV preview and confirmation flow. The chat endpoint does not accept file attachments.

## Access and audit

- Campaign read: `automation.view`; candidate PII additionally requires `leads.view`.
- CSV preview/import: `automation.run` and `leads.import`.
- Review: `leads.import`; reopen additionally requires `automation.update` and a system Owner/Admin role.
- Lead creation: `leads.create` and `leads.import`.
- All routes require enabled `automation` and `ai-assistant` modules and tenant-scoped records. Imports, reviews, reopenings, and created leads are audit logged.

## Deployment

Deploy the foundation first. Apply `20261129180000_prospecting_csv_review` only after its earlier migration, then deploy this backend and frontend together. Verify an authorized test workspace with a synthetic CSV, a duplicate lead/contact/client, an invalid row, and a permission-denied user. Confirm that no paid provider call or outbound message occurs.

CSV runs are intentionally bounded and processed within the request. The background worker, in-chat file upload, CSV column mapping, provider discovery, and paid-budget reservations from the broader plan are not part of this branch. They need separate implementation and verification before enabling those paths. There is no BetterContact key requirement for this release.
