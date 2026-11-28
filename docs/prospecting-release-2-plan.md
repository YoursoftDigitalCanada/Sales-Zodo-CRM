# Zodo prospect discovery and lead review — Release 2 plan

## Objective and release boundary

Turn an approved prospecting campaign draft into a tenant-scoped review queue and allow a permitted user to convert approved candidates into CRM leads. Ship a complete workflow using **CSV import as the first prospect source**, with a provider adapter contract that can accept BetterContact or another provider later. A BetterContact key is not required for this release.

Release 2 does **not** send email, WhatsApp messages, or calls, scrape websites, automatically purchase contact data, or create leads without an explicit user approval. The current `/discover` and `/send` routes stay denied until the replacement workflow is ready and separately gated.

## Current foundation to build on

- `ProspectingCampaign` stores criteria, a business context snapshot, candidate count, paid lookup count, credit cap, tenant, and owner. Its current states are `DRAFT` and `ARCHIVED`.
- `ProspectingCandidate` already has `PENDING`, `APPROVED`, `REJECTED`, and `DUPLICATE` review states. The existing review endpoint only changes state; it does not create a lead.
- Business context, campaign draft form, Zodo AI Agent draft conversation, audit logging, module gates, and an optional BetterContact credential exist in PR #6.
- The Sales CRM lead create path uses `leadsManager.createLead`, which already handles duplicate checks, source metadata, notifications, and the lead activity trail. Reuse that path rather than writing directly to `Lead`.

## User workflow

1. An owner completes business context and creates a campaign with region, industry, title, exclusions, candidate limit, and a zero-cost budget for the CSV source.
2. A user with `automation.run` selects **Import prospects**, uploads a CSV, maps columns, and sees a preview of valid, invalid, excluded, and possible duplicate rows. Preview makes no database changes.
3. The user confirms the import. A background job processes the file within the campaign limit and saves candidates with source, original row reference, match reason, and duplicate flags. Repeating the confirmation with the same request key returns the same run.
4. Reviewers see the candidate, source evidence, why it matched, any existing CRM match, and the proposed lead fields. They can approve, reject, or mark duplicate individually or in a bounded batch.
5. Approval first records the review decision. A separate **Create lead** action creates exactly one CRM lead after a final duplicate check. The UI reports success, duplicate conflict, or validation error per candidate. The reviewer can open the created lead.
6. Campaign and candidate activity shows who imported, reviewed, and created each record, with timestamps. Export of the review queue includes only fields that the user's existing permissions allow.

The Zodo AI Agent can start an import, explain counts and errors, and prepare review decisions, but it must show a confirmation before import or lead creation. It must call the same backend services and permission checks as the form. It never treats a chat statement as permission to bypass review.

## Data and API design

### Schema migration

- Add `ProspectingRun`: tenant/campaign, source type, idempotency key, status (`QUEUED`, `RUNNING`, `COMPLETED`, `PARTIAL`, `FAILED`, `CANCELLED`), requested/accepted/rejected counts, budget reservation/spend, actor, start/end times, and a safe error summary. Unique `(tenantId, idempotencyKey)`.
- Extend candidate with `runId`, source type and source record key, normalized email/phone/domain, proposed lead fields, evidence URL or CSV row number, duplicate match IDs/reasons, confidence explanation, lead creation status, `createdLeadId`, and `createdById`. Keep provider raw payload out of user-facing responses. Add unique `(tenantId, campaignId, sourceType, sourceRecordKey)` and `(tenantId, createdLeadId)` where applicable.
- Introduce a durable review event table or append-only audit entries for decisions, reassignment, import, and lead creation. Preserve actor and prior/new state. Do not overwrite the original reviewer when a later action occurs.
- Add a campaign execution state such as `READY`, `IMPORTING`, `REVIEW`, `COMPLETE`, while retaining `ARCHIVED`. Define valid transitions in one service and migrate existing drafts safely.
- Add indexes on tenant, campaign, status, run, normalized email/domain, and created lead. Every new foreign key must preserve tenant isolation, including candidate-to-run and candidate-to-lead references where possible.

### Backend contracts

- `POST /prospecting/campaigns/:id/imports/preview`: multipart CSV preview with row/size limits, column mapping, no writes. Return counts, sample rows, warnings, and a short-lived preview token bound to tenant, actor, campaign, file hash, and mapping.
- `POST /prospecting/campaigns/:id/imports`: consume the preview token plus an idempotency key, queue one run, return run ID. Validate campaign state and limits again server side.
- `GET /prospecting/campaigns/:id/runs/:runId`: progress and bounded error samples; tenant scoped.
- `GET /prospecting/campaigns/:id/candidates`: cursor pagination and filters; return only safe, necessary fields. Do not cap total visibility at the foundation's current `take: 100`.
- `POST /prospecting/campaigns/:id/candidates/:candidateId/review`: conditional state transition with actor and audit. Define whether a mistaken review can be reopened by an owner; default to explicit owner-only reopen with reason.
- `POST /prospecting/campaigns/:id/candidates/:candidateId/create-lead`: explicit action, idempotency key, final duplicate check, existing lead service call, candidate-to-lead link, and audit. Return existing created lead on retry.
- `POST /prospecting/campaigns/:id/candidates/batch-review`: capped batch (for example 50), per-item results, no all-or-nothing silent failure.

Keep uploaded CSV files in the existing protected file storage long enough to complete processing, then delete or expire them under the CRM retention policy. Never log entire rows, provider payloads, credentials, or personal contact details.

### Source adapter

Define `ProspectSource` with `validateConfig`, `preview`, `startOrImport`, `normalize`, `costEstimate`, and `cancel` operations. Start with `csv_import`, which has no provider credits. A future provider adapter can use the same run, normalization, dedupe, and review pipeline. Provider credentials stay server side; a tenant may choose its source per run. No source may silently fall back to another paid source.

## Matching, duplicates, and lead creation

- Normalize email, phone, website/domain, name, and company using shared rules. Check exact email and phone first; use domain plus person/company as possible matches, never as an automatic merge.
- Search only within the current tenant. A candidate matching an existing lead, contact, or client is marked `POSSIBLE_DUPLICATE` with the match type and ID visible to authorized reviewers; no cross-tenant existence signal leaks.
- Enforce duplicate checks both during import and immediately before lead creation because CRM data may change while a candidate waits for review.
- Map candidate fields to the existing `CreateLeadDto` and call `leadsManager.createLead`. Set a distinct prospecting lead source, campaign/run/candidate attribution, creator, and assignment according to existing CRM rules. Never use `skipDuplicateCheck` for the normal path.
- Use a transaction or durable outbox/idempotency record so concurrent clicks and retries cannot create two leads. If the current lead service cannot participate in a transaction, adapt it before enabling this endpoint. Keep review and lead creation as separate, traceable states.

## Permissions and security

| Action | Minimum permission |
| --- | --- |
| View campaigns, runs, candidate summaries | `automation.view` |
| Create or edit a campaign | `automation.create` / `automation.update` |
| Preview and start CSV import | `automation.run` plus `leads.import` |
| Review candidates | `leads.import` |
| Create a lead from an approved candidate | `leads.create` plus `leads.import` |
| Change provider credentials | `settings.update` |

All endpoints also require enabled `automation` and `ai-assistant` modules and tenant-scoped queries. Recheck permissions at job execution and at lead creation, including assignment rights if an assignee is supplied. A revoked user's queued run should stop before any new write. CSV parsing must reject unsafe file types, formulas on export, oversized files/rows, invalid encoding, and malformed mappings. Rate limit previews, imports, reviews, and lead creation.

## Budget and job controls

- CSV runs cost zero provider credits, but enforce row, candidate, file size, and per-tenant concurrent-run limits.
- Store requested and actual counts. Never exceed `maxCandidates`; stop deterministically at the cap and show the skipped count.
- For any later paid provider, estimate cost and reserve budget **before** a request, enforce `maxPaidLookups` and `maxCredits` transactionally, reconcile actual cost, and stop at the cap. Disable the paid adapter until its billing behavior is verified with a real account.
- Use the existing worker/queue infrastructure, bounded retries with backoff, a dead-letter state, cancellation, and resumable progress. Avoid long-running HTTP requests.

## UI and chat changes

- Extend the existing Prospecting page with source selection, CSV mapping/preview, import confirmation, run progress, candidate filters, duplicate evidence, review actions, and an explicit Create lead action. Keep the current Sales CRM design system and navigation.
- Show the limits and any estimated cost before confirmation. Use clear status labels: imported candidate, reviewed candidate, and created CRM lead are distinct outcomes.
- Add role-sensitive controls and server error messages; hiding a button is not authorization.
- In chat, ask for missing import details one at a time, show the same preview, then require confirmation. For lead creation, show candidate and duplicate details and require a separate confirmation.

## Delivery sequence and acceptance gates

1. **Foundation live gate:** deploy PR #6 and verify business context, draft CRUD, permissions, audit, and no send/discovery paths in production. Do not start Release 2 rollout if this fails.
2. **Schema and services:** implement migrations, state machine, source adapter, normalizer, duplicate matcher, and run worker. Test with fixtures before UI integration.
3. **CSV import:** preview, mapping, idempotent job, progress, limits, and secure file cleanup. Verify an actual CSV through API and UI.
4. **Review and lead creation:** decision history, duplicate evidence, final duplicate recheck, idempotent lead creation through the existing service, correct source and assignment.
5. **Chat and UI:** connect the new backend services, permission-aware controls, confirmation steps, and accessible progress/error states. Preserve current UI styling.
6. **Staged rollout:** migrate a staging copy, import a small synthetic CSV, validate audit/lead source/assignment, then enable CSV import for one production workspace with a feature flag. Expand only after metrics and support checks are clean. Provider adapters remain off.

## Required test scenarios

- Preview accepts valid CSV and rejects bad encoding, missing required columns, duplicate headers, huge files, malformed rows, and spreadsheet formula values on export.
- Mapping and exclusions produce expected accepted/rejected counts. Repeated import key and concurrent requests produce exactly one run and no duplicate candidates.
- Worker retries after interruption without repeating rows; cancellation stops future writes; tenant and campaign caps hold under concurrency.
- Cross-tenant campaign, run, candidate, file, and lead IDs are inaccessible; role revocation prevents pending actions; admin UI and backend permission decisions match.
- Exact email/phone matches, possible company/domain matches, no match, and records created after import are handled correctly.
- Review is atomic; racing reviewers yield one decision; reopening requires owner rights and reason. Archived campaigns cannot import or create leads.
- Lead creation fails safely on validation or duplicate conflict, can retry after a transient error, creates one lead under concurrent confirmations, and retains accurate source, owner, assignee, activity, and audit history.
- Chat cancel, expiry, malformed answer, repeated confirmation, missing permission, and workspace switching create no unintended run or lead.
- Existing lead creation, task handoff, dashboard totals, and current Sales CRM routes remain correct. Run Prisma validation, backend/frontend builds, focused tests, full relevant suites, migration up/down strategy, and staging smoke tests; fix failures before enabling production.

## Definition of done

An authorized user can import a CSV into a campaign, see every accepted candidate and duplicate warning, review candidates, and create a single correctly attributed CRM lead per approved candidate. Every operation is tenant scoped, permission checked, auditable, retry safe, and within configured limits. An unauthorized user cannot trigger the same action by API or chat. No outbound message or paid lookup can occur in Release 2.
