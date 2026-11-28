# Zodo Prospecting foundation release

## Scope

This release adds business targeting context, a dedicated encrypted BetterContact credential, a read-only account connection check, prospecting campaign drafts, a candidate review queue, and a conversational campaign-draft flow in Zodo AI Agent. Discovery, enrichment, lead import, email sending, calls, and WhatsApp are disabled. No OpenOutreach process or second CRM database is installed.

## API and access

- `GET /api/v1/copilot/business-context`: `settings.view`.
- `PUT /api/v1/copilot/business-context`: `settings.update`.
- `GET /api/v1/prospecting/status`, `GET /campaigns`, `GET /campaigns/:id`: `automation.view`.
- `PUT /api/v1/prospecting/provider`, `POST /provider/test`: `settings.update`.
- `POST /api/v1/prospecting/campaigns`: `automation.create`.
- `PATCH /api/v1/prospecting/campaigns/:id`, `POST /campaigns/:id/archive`: `automation.update`.
- `POST /api/v1/prospecting/campaigns/:id/candidates/:candidateId/review`: `leads.import`. A review choice does not create a lead.
- `POST /api/v1/prospecting/campaigns/:id/discover` and `/send`: always denied.
- Every prospecting route also requires enabled `automation` and `ai-assistant` tenant modules. Chat drafts require `sales_assistant.view` and `automation.create`.

## Test matrix

### Business context and provider

- Complete context survives reload; missing services, ideal customer, or service area leaves readiness false.
- Oversized/unknown context fields are rejected.
- Provider key is encrypted in its dedicated table, never returned in API responses, and a rotated key resets verification.
- Connection check uses read-only account endpoint; invalid key and outage preserve unverified status and do not submit discovery or enrichment.
- A workspace cannot view or test another workspace's credential; a viewer cannot update it.

### Campaign drafts and review

- Valid draft stores tenant, owner, targeting, business-context snapshot, candidate count, paid lookup count, and provider-credit cap.
- Invalid region, count, credit cap, key, or lookup count is rejected.
- Repeated request with the same idempotency key returns one draft; changed payload under that key conflicts; concurrent inserts resolve to one draft.
- Draft edit and archive are tenant-scoped and permission checked. Archived drafts cannot be edited or reviewed.
- Candidate review transitions once from pending to approved, rejected, or duplicate; it does not create a CRM lead.
- Direct discovery and send requests are denied, even for administrators.

### Chat and UI

- Chat asks for campaign name, region, candidate count, and provider-credit cap one at a time; it previews and saves only after confirmation.
- Invalid values do not advance; cancel and expiry save nothing; a second confirmation does not create a second draft.
- A revoked grant or disabled module blocks a pending workflow; workspace session state is isolated.
- Prospecting UI shows readiness, masked provider state, draft budgets, campaigns, review queue, errors, and disabled discovery/sending.
- Restricted users do not see create or provider controls.

### Database and regression

- Apply migration to a disposable database built from the previous schema. Verify tenant foreign keys, cross-tenant candidate rejection, budget check constraint, and unique idempotency key.
- Run Prisma validation/generation, backend build, focused API/chat/permission tests, frontend TypeScript check, focused UI tests, and production build.
- Verify existing lead creation and permission tests still pass.

## Production rollout gate

1. Back up the Sales database and record the current backend/frontend release paths.
2. Apply the migration with `prisma migrate deploy` before starting the new backend.
3. Deploy backend and frontend as a matched pair. Keep discovery/send disabled.
4. Use an authorized test workspace to save context, create/edit/archive a draft by form and chat, test permission denial, then inspect audit and database rows.
5. Test the provider account check only after its key is supplied. Never use a paid search for this check.
6. Roll back the application binaries if verification fails; leave the additive database tables in place until a reviewed data rollback is prepared.

## Provider pricing note

BetterContact's current Quickstart lists a charge of 0.1 credit per returned Lead Finder result. The OpenOutFind documentation describes search as free. Treat pricing as provider-account dependent and verify the actual account terms before Release 2 enables discovery. This release enforces zero provider spending.
