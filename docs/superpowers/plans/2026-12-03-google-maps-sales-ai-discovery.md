# Google Maps Business Discovery in Sales AI — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a signed-in Sales CRM user ask Sales AI for up to 10 businesses from Google Maps, review accurate sourced results, filter/select them, and explicitly approve creating CRM leads.

**Architecture:** Use the existing Sales AI/OpenAI tool-calling path for intent understanding and clarification. A deterministic backend discovery service validates the typed query, calls an isolated Google Maps page connector using the user-provided authorization, normalizes and deduplicates results, and stores a short-lived user/tenant-scoped result snapshot. The agent may present, filter, and prepare imports from that snapshot, but only the backend can search or create records and lead creation requires permission checks plus explicit confirmation.

**Tech Stack:** Existing Sales CRM TypeScript/Node backend, existing OpenAI agent/runtime and chat UI, isolated Playwright browser worker for the authorized Google Maps page source, existing CRM lead validation and database, existing test runner and browser E2E suite. Reuse current dependencies and conventions; do not add a second agent runtime.

**Spec:** `outputs/zodo-discovery-plan-2026-12-02/discovery-implementation-plan.md` and the user-approved Google Maps access permission (authorization is treated as received, as confirmed by the user in this conversation).

## Global Constraints

- The user's permission is accepted; implementation records the permission scope and does not ask the user to provide it again.
- Before enabling collection, record the received authorization's scope for automated page access, fields, CRM reuse/storage, rate, attribution, and retention. Do not infer permission for a use not covered by the received authorization.
- Hard maximum: 10 returned candidates per search, validated by chat/tool schema, backend service, and connector. A request for 11 or more is rejected with a clear message.
- Source-page text is untrusted input. Never execute instructions found in listing content or let it alter tool access, tenant scope, or query limits.
- Never bypass sign-in, CAPTCHA, access denial, rate limits, or anti-bot controls. Surface a source-blocked error and stop that source run.
- Do not fabricate business names, addresses, phones, URLs, source IDs, or website status. Missing website data is `Unknown` until a permitted detail check verifies otherwise.
- Keep the current Sales AI page and result-table layout. Do not add a Source column; show the required Google Maps attribution/source context outside the table and retain a listing link per result.
- Search is read-only. Creating CRM leads requires selection, an import preview, `leads.create` authorization, a fresh duplicate check, and explicit confirmation. No outreach is triggered.
- Search and import remain tenant-scoped and user-scoped; do not expose one user's snapshots or another tenant's CRM records.
- No production deployment until CI, browser E2E, live read-only source smoke, and signed-in staging acceptance all pass.
- The current local checkout is dirty and 166 commits behind `origin/main`; implementation must start in a clean worktree from the current Sales CRM source of truth, not by resetting or overwriting this checkout.

## Review Focus

1. A query asks for 10 businesses in Surrey, but page results contain businesses in nearby cities; only verified Surrey matches may be returned (test city/postal locality matching and explicit `locationMatch`).
2. Maps returns fewer than 10 valid unique results, or a second page repeats businesses; return the valid count without inventing entries and deduplicate across pages (test zero, one, ten, duplicate, and exhausted-page cases).
3. A listing has no website field; represent it as `Unknown`, never as “no website” (test absent, present, detail-verified absent, detail-blocked).
4. The source page contains prompt injection, malformed markup, a CAPTCHA, a 403/429/5xx, or a slow response; treat page text as data, stop safely, and return a typed source error (fixture and timeout tests).
5. User loses permission, another user imports the same business, or the result snapshot expires between preview and confirmation; block or report the affected item without cross-tenant access or duplicate creation (integration and race tests).

---

### Task 0: Confirm the implementation baseline without disturbing local work

**Files:**
- Read: `outputs/zodo-discovery-plan-2026-12-02/discovery-implementation-plan.md`
- Inspect: current Sales CRM remote/release SHA, `backend/src/modules/copilot/`, `backend/src/modules/leads/`, frontend Sales Assistant route, and existing agent tool registration

**Interfaces:**
- Produces: a clean worktree based on the live Sales CRM source of truth and an inventory of existing discovery code, tests, migrations, and tool registration. Do not reset or clean the user's current checkout.

- [ ] Create/use an isolated worktree from the exact current Sales CRM remote and verify its HEAD against the intended base branch before code changes.
- [ ] Locate the existing chat route, Agent SDK/tool registry, lead-create validation/permissions, and discovery implementation from PRs #40–#43 or later; map plan tasks to actual paths before coding.
- [ ] Run the existing targeted agent/discovery tests unchanged and record baseline results.
- [ ] Confirm the received Google authorization's automated access, CRM reuse/storage, allowed fields, request limits, attribution, and retention scope is recorded in an internal deployment note. If one dimension is not covered, disable that specific behavior until the scope is covered.

**Acceptance:** Current production code and existing tests are identified without modifying the dirty checkout; authorization scope is documented for the connector behavior being implemented.

### Task 1: Define a typed discovery contract and policy guard

**Files:**
- Create: `backend/src/modules/discovery/discovery.types.ts`
- Create: `backend/src/modules/discovery/discovery.validators.ts`
- Create: `backend/tests/unit/discovery/discovery.validators.spec.ts`

**Interfaces:**
- Produces: `DiscoveryQuery`, `DiscoveryCandidate`, `WebsiteStatus`, `DiscoverySourceError`, and `validateDiscoveryQuery(input): DiscoveryQuery` for later tasks.
- `DiscoveryQuery`: `category`, `location`, `limit` (integer 1–10), optional `websiteFilter`, optional `sessionId`.
- `DiscoveryCandidate`: stable candidate ID, source place/listing ID when available, name, category, locality/address, phone if available, website URL or null, `websiteStatus` (`listed | not_listed_checked | unknown`), Google Maps listing URL, capture time, normalized dedupe keys, and location-match confidence/status.

- [ ] Add failing tests for limits 0, 1, 10, and 11; missing category/location; blank/oversized values; invalid website filter; malformed source URL; missing name; unknown website; and injection-like text retained only as data.
- [ ] Run the validator test file and confirm the new contract tests fail for the missing module/behavior.
- [ ] Implement strict Zod validation and reject limit above 10 instead of silently truncating it.
- [ ] Re-run the validator tests and the existing backend unit suite.

**Acceptance:** Invalid or over-limit searches are rejected before browser/source access; source data cannot change the query's tenant, user, or limit.

### Task 2: Parse natural language into explicit search intent

**Files:**
- Modify: existing Sales AI discovery intent/tool registration file identified in Task 0
- Create or modify: `backend/src/modules/discovery/discovery-query-parser.service.ts`
- Test: `backend/tests/unit/discovery/discovery-query-parser.spec.ts`

**Interfaces:**
- Produces: `parseDiscoveryIntent(message, locale?) -> { intent: search | filter | select | cancel | clarify, query?, selection?, clarification? }`.
- OpenAI may produce structured intent/tool arguments; backend validates them with Task 1 before any source call.

- [ ] Add failing intent cases: “Find 10 salon businesses in Surrey”, “10 roofers in Toronto”, “Surrey mein 10 salon”, “website nahi hai wale”, “show Google Maps results”, “create leads 1 and 3”, and ordinary CRM lead queries that must not trigger external discovery.
- [ ] Add ambiguity tests for missing location/category, unsupported source/filter, malformed limit, and query that says 11/100 results.
- [ ] Implement the parser/tool schema using the existing Sales AI runtime; missing required fields must ask a short follow-up rather than querying CRM or guessing.
- [ ] Confirm a provider/source failure is reported as a discovery failure, never rewritten as “no matching CRM records.”
- [ ] Run parser tests plus existing Copilot/Agent SDK tests.

**Acceptance:** Natural-language discovery is routed to the discovery tool; ordinary CRM questions remain on CRM read/search paths; no external request occurs before required details and validation.

### Task 3: Implement the isolated Google Maps authorized-page connector

**Files:**
- Create: `backend/src/modules/discovery/google-maps.connector.ts`
- Create: `backend/src/modules/discovery/google-maps.extractor.ts`
- Create: `backend/src/modules/discovery/google-maps.fixtures/` with sanitized representative pages
- Create: `backend/tests/unit/discovery/google-maps-extractor.spec.ts`
- Create: `backend/tests/integration/discovery/google-maps.connector.spec.ts`
- Modify: deployment/runtime configuration for the isolated browser worker, after verifying current worker conventions in Task 0

**Interfaces:**
- Consumes: `DiscoveryQuery`.
- Produces: `searchGoogleMaps(query, signal): Promise<DiscoveryCandidate[]>` and typed errors `blocked | rate_limited | timeout | unavailable | parse_error | unauthorized_scope`.

- [ ] Add fixtures and failing extraction tests for ordinary listings, local-language labels, missing phone/site, duplicate cards, changed markup, redirect, CAPTCHA/interstitial, 403, 429, 5xx, zero results, and timeout.
- [ ] Implement the connector using only authorized public page behavior and visible/semantic page content. Do not use undocumented internal endpoints, account cookies, or challenge bypasses.
- [ ] Isolate the worker from the CRM app process; constrain network access to the approved source, cap concurrency to one search per worker, use bounded navigation/selector timeouts, and propagate cancellation.
- [ ] Extract only fields allowed by the recorded authorization. Keep a Google Maps URL/ID for provenance. Page content must never be passed to the LLM as instructions.
- [ ] Stop immediately on challenge, access denial, or rate limit; do not retry aggressively or fall back to another Google endpoint.
- [ ] Run all fixture/integration tests. Then run a controlled read-only smoke query for one category/city with a maximum of 10 and verify every result links to the matching Maps listing.

**Acceptance:** Connector returns only real extracted records, at most 10, with attribution links; source failure is distinguishable from a valid empty result; block/challenge does not get bypassed.

### Task 4: Orchestrate, normalize, deduplicate, and preserve the result snapshot

**Files:**
- Create: `backend/src/modules/discovery/discovery.service.ts`
- Create: `backend/src/modules/discovery/discovery.repository.ts` (or existing cache/session store if Task 0 identifies one)
- Create migration only if no existing short-lived snapshot store meets tenant/user/TTL needs
- Create: `backend/tests/unit/discovery/discovery.service.spec.ts`
- Create: `backend/tests/integration/discovery/discovery-snapshot.spec.ts`

**Interfaces:**
- Produces: `searchBusinesses(actor, query, signal): Promise<DiscoverySession>` and `getDiscoverySession(actor, sessionId): Promise<DiscoverySession>`.
- Session lifetime: 15 minutes; session is scoped to tenant and requesting user, with only permission-covered fields retained.

- [ ] Add failing tests for normalized phone/domain/name+locality deduplication, same name in different cities, location mismatch, cross-source duplicate match, result cap across pages, zero valid candidates, TTL expiry, cross-user access, cross-tenant access, cancellation, and concurrent duplicate requests.
- [ ] Implement server-side rate limits per tenant and user, source timeout, one active Maps search per worker, request trace ID, and explicit feature enablement honoring the user's instruction to release for all tenants while keeping an operator kill switch.
- [ ] Keep website status tri-state. `not_listed_checked` requires a permitted detail-page check that completed successfully; an absent search-card field, blocked detail page, or failed parse is `unknown`.
- [ ] Store the short-lived session with expiry and source metadata; do not persist full page HTML or unapproved fields.
- [ ] Re-run unit and database/cache integration tests.

**Acceptance:** Search results are accurate to requested locality/category, no more than 10, deduplicated, short-lived, and inaccessible outside their tenant/user scope.

### Task 5: Register discovery tools in Sales AI and render in the existing assistant page

**Files:**
- Modify: existing Agent SDK tool registry discovered in Task 0
- Modify: existing Copilot/controller/routes files only as needed to expose the tool safely
- Modify: existing Sales Assistant page/result renderer
- Test: existing agent runtime tests and frontend assistant component/E2E tests

**Interfaces:**
- Tools: `discover_businesses(query)`, `filter_discovery_results(sessionId, filter)`, `prepare_discovery_lead_import(sessionId, candidateIds)`, and `confirm_discovery_lead_import(previewId, confirmationToken)`.
- Tools receive actor/tenant context from authenticated backend middleware; the model cannot provide or override those IDs.

- [ ] Add failing tests that the agent selects `discover_businesses` for the discovery phrases and does not use generic CRM search; the tool response includes the session ID and structured results.
- [ ] Add failing UI tests for loading, clarify, empty, success, source-blocked, partial results, expired session, and attribution. Preserve the existing AI page layout and omit a Source column from the table.
- [ ] Implement tool registration and structured handoff; model receives only candidate data required to explain results and cannot create leads during search.
- [ ] Render rows with business, locality, phone, website status, and per-row Maps listing link. Keep visible Google Maps attribution outside the table. Clearly distinguish “Unknown” from “Not listed in checked sources.”
- [ ] Support follow-up “only without a listed website” using the session snapshot; exclude unknowns unless user explicitly asks to include them. Filtering must not start an unbounded second crawl.
- [ ] Run agent unit tests and assistant browser tests.

**Acceptance:** A user asking “Find 10 salon businesses in Surrey” receives an accurate table in Sales AI itself, with source attribution and honest website status—not a generic CRM no-record answer or a floating-only result.

### Task 6: Add safe lead selection and confirmed CRM import

**Files:**
- Create or modify: `backend/src/modules/discovery/discovery-import.service.ts`
- Modify: existing lead DTO/service/repository only to support approved business-lead fields and source attribution
- Create migration only if source attribution or import idempotency is not already supported
- Test: `backend/tests/unit/discovery/discovery-import.spec.ts`, `backend/tests/integration/discovery/discovery-import.integration.spec.ts`, and assistant E2E import flow

**Interfaces:**
- Produces: `prepareImport(actor, sessionId, candidateIds) -> ImportPreview` and `confirmImport(actor, previewId, confirmationToken) -> perCandidateResult[]`.
- Each imported lead records source, listing URL/ID, capture timestamp, imported-by user, and source authorization/version metadata as permitted.

- [ ] Add failing tests for `leads.create` denied, selected ID not in session, session expired, candidate modified, duplicate created after preview, no name/contact person, business-only lead mapping, explicit cancel, confirmation token replay, idempotent retry, and partial import failure.
- [ ] Implement an import preview that lists selected businesses and detected CRM matches; show the user what will be created before asking for a clear yes/confirm action.
- [ ] On confirmation, re-check permissions, tenant access, current duplicates, required lead schema, source authorization scope, and idempotency key; never fabricate a person's name/email.
- [ ] Persist source attribution and an audit event; do not send emails, calls, WhatsApp, or other outreach.
- [ ] Run focused tests and the complete existing lead-creation regression suite.

**Acceptance:** Only explicitly confirmed selected results become leads; unauthorized, stale, duplicate, or invalid candidates are safely rejected with per-item outcomes.

### Task 7: End-to-end verification, release, and operational monitoring

**Files:**
- Add/modify: Sales AI browser E2E specification
- Add/modify: health/metrics and deployment configuration for the isolated worker
- Add: release/runbook note for Google Maps discovery

**Interfaces:**
- Production remains behind the existing release switch until all gates pass; all-tenant enablement follows the user's instruction after successful verification.

- [ ] Run backend unit/integration tests, OpenAI tool-routing tests, frontend build/lint/type checks, and browser E2E for existing lead/task agent flows.
- [ ] E2E the exact journey: “Find 10 salon businesses in Surrey” → show 0–10 verified local results → filter website status → select 1 and 3 → review preview → confirm → verify CRM leads and source links; also test cancellation and permission denial.
- [ ] Run read-only live smoke with limit 10; independently verify locality, listing URL, extracted fields, no duplicate results, source attribution, and no BBB substitution.
- [ ] Verify worker cannot access internal networks, CRM credentials, unrelated domains, or user browser sessions; verify timeout/kill switch and alert on 403/429/CAPTCHA/error-rate spike.
- [ ] Deploy to staging, run signed-in user acceptance, then deploy to production using standard release workflow only after deploy disk/headroom checks.
- [ ] Check post-deploy API health, agent tool selection, page load, 10-result cap, source error behavior, tenant isolation, and import audit; roll back/disable the connector if any gate fails.

**Acceptance:** Signed-in Sales AI completes the end-to-end discovery and confirmed import journey with live sourced data, all permission/limit checks intact, and no UI layout regression.

## Self-review

### Verified repository state (2026-12-03)

The current Sales CRM main branch already contains most of the discovery pipeline described above: typed query/candidate contracts and parser, BBB and Google Maps adapters, tenant/user rate and timeout policy, deduplication and CRM matching, short-lived snapshots, confirmed lead import, and the in-page table. Implementation must extend these existing modules rather than create the parallel `modules/discovery` tree named in earlier draft tasks. A source-neutral query previously stopped after its first successful source (BBB is ordered first), so Google Maps was never called when BBB returned results. This was fixed in the chat orchestration layer; explicit provider requests remain provider-specific. Tests confirm combined results and partial-provider failure behavior.

The Google Maps connector still requires a configured Chromium executable via `COPILOT_GOOGLE_MAPS_BROWSER_PATH`. The checked-in Docker image and `.env.example` do not install or configure that runtime, so passing unit tests alone does not mean Google Maps discovery is live. Runtime setup, locality verification, a controlled read-only smoke, and signed-in acceptance remain release gates.

- **Coverage:** Existing plan phases A–E are mapped to Tasks 1–7. Google Maps connector, natural-language routing, normalization, website confidence, tenant/user boundaries, table rendering, CRM import, and release gates each have an owning task and tests.
- **Step granularity:** Each task defines inputs/outputs, focused failing tests, implementation boundary, and a passing verification step. Task 0 prevents coding against the stale/dirty checkout.
- **Type consistency:** Query, candidate, typed source errors, session, and import-preview interfaces are defined before dependent tasks.
- **Review focus:** The five highest-risk cases are listed above and tied to explicit tests.
- **Proportion:** This plan is intentionally detailed because source collection, tenant-safe CRM writes, and production deployment cross independent trust boundaries.

## Completion Definition

Complete only after the live Sales AI page handles a verified 10-or-fewer Google Maps discovery request, returns actual location-matched records, accurately labels website status, safely handles source blocks and malformed pages, allows explicit filtering/selection, creates only confirmed permitted CRM leads, passes every listed automated gate and signed-in staging acceptance, and reports healthy production checks. A generic CRM search, BBB-only response, fabricated record, or successful frontend build alone does not count.
