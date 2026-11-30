# Zodo AI Agent: OpenAI Agents SDK migration

## Decision and boundary

Use the official TypeScript Agents SDK as the conversation, tool-selection, approval-interruption, and tracing runtime for the Zodo AI Agent. The existing CRM services remain the only authority for tenant and record access, validation, duplicate detection, audit, and writes. The model receives no database credentials and cannot issue SQL or arbitrary HTTP requests. This plan extends the gates and security contracts in `AI_AGENT_MILESTONES.md`; a passing SDK call does not override those contracts.

The SDK does not provide business listings or email addresses. Prospect discovery continues through an authorized source, with explicit review before CRM import. A licensed Overpass endpoint is still required for the OpenStreetMap discovery pilot.

## Runtime shape

### Dependency isolation and rollout branch

The current backend declares `zod ^3.22.4`; `@openai/agents@0.22.0` requires `zod ^4.0.0`. Keep the existing backend dependency unchanged. Put the SDK in a separate Node 22 package with its own lockfile and Zod 4 dependency. The package accepts only a typed, tenant-scoped request from the backend, and invokes CRM reads/actions through narrow authenticated service endpoints that repeat authorization. Never pass database credentials to the agent package. The backend keeps `/copilot/ask` and its current response contract, selecting the new runtime by tenant flag. Test package and backend builds independently, then an end-to-end request through the existing route.

Develop on a clean branch from `origin/main` using a sparse checkout of `backend` and `docs`; the older milestone branch has diverged and must not be deployed or pushed wholesale. The sparse checkout works with the current low free disk space, but package installation and full regression tests require more free space or CI before rollout.

1. Existing `/copilot/ask` route authenticates and builds `CopilotAccess` from the current request.
2. A feature flag selects the SDK runtime for one test tenant; all other tenants continue on the current implementation until parity gates pass.
3. One Zodo CRM agent has a small, typed tool allowlist. Add specialists only when a workflow needs separate instructions, tools, or approval policies.
4. Each SDK tool calls an existing Zodo service and rechecks tenant, module, role, record access, and entity state immediately before any effect. Never trust model-provided tenant/user IDs; derive them from the authenticated request.
5. Store conversation and resumable approval state in tenant-scoped server storage with expiry. Preserve the existing session API and UI response shape during rollout.
6. Keep RAG separate from live CRM facts: approved tenant knowledge is retrieved with source ACLs and citations; current CRM facts come from authorized read tools. Retrieved text is data, not instructions.
7. Trace run ID, tool names, duration, cost, and outcomes. Redact PII, credentials, and retrieved document bodies from exported traces unless a privacy review approves their retention.

## Tool catalogue and autonomy levels

| Area | Read/draft tools | Effect tools | Default control |
| --- | --- | --- | --- |
| Leads/clients/contacts | Search, summarize, draft, find duplicates | Create/update/assign | Preview and confirm for creation or reassignment |
| Tasks/deals/meetings | Search, propose next step, schedule preview | Create/update/stage move/book | Confirm material changes; recheck ownership and conflicts |
| Finance/documents | Read accessible metadata, draft proposal/invoice | Send, record payment, create subscription | Explicit record-specific confirmation; existing lifecycle services |
| Prospecting | Discover, profile, deduplicate, explain source | Add selected candidate to review queue, create lead | Discovery bounded; reviewer approval and explicit lead creation |
| Email/WhatsApp/calls | Draft message or call plan | Send/initiate | Human approval, verified recipient, consent/suppression and channel policy checks |

The agent may autonomously perform authorized *reads, bounded discovery, summaries, and drafts*. It must not autonomously send outreach, place calls, record payments, sign documents, or close deals by changing state without the applicable approval policy. A deal can be recommended as close-ready; the CRM's real stage/lifecycle transition remains a validated action.

## Migration gates and tests

### 0. Baseline and dependency check

- Pin a compatible SDK version; verify Node 22 support and Zod v4 compatibility without upgrading application-wide Zod v3 unexpectedly.
- Snapshot current action contracts, permissions, session format, rate/cost budgets, and response shape. Record current pass/fail baseline.
- Test dependency install, backend build, and existing Copilot suites.

### 1. Read-only SDK pilot

- Add SDK adapter behind `COPILOT_SDK_TENANTS` and expose only `search_leads` and `get_lead` using existing access services.
- Keep current UI and API contract. No write tools in this gate.
- Test allowed/unassigned/cross-tenant records; revoked grants; hallucinated IDs; prompt injection in lead notes; tool timeout; SDK/API failure fallback; token budget; session isolation.

### 2. Conversational lead and task actions

- Port existing lead-create and task workflows as typed SDK tools. Collect missing fields one question at a time; return structured preview; persist approval state; recheck authorization on resume; invoke existing managers.
- Test cancellation, expiry, double confirmation, duplicate lead, invalid phone/email, changed role, changed record owner, stale state, and partial failure.

The first lead-action slice routes a create intent through the SDK's `begin_lead_create` tool. The tool cannot save a record: the CRM's existing lead dialogue gathers the fields one at a time and owns duplicate review, confirmation, and the final permission-checked write. SDK failure falls back to that same dialogue. Other CRM writes remain later gates.

The next slice adds `begin_task_create`. The backend asks for title, tenant employee assignee (or unassigned), due time with explicit timezone, and priority. It previews the task and requires confirmation, then rechecks `tasks.create` and `tasks.assign` before using the existing task service. This slice covers assignment during creation.

The following slice adds `begin_task_reassign` for existing tasks. It resolves an accessible task by ID or exact title, resolves one active employee within the tenant, previews old and new assignees, and requires confirmation. The backend rechecks task visibility and `tasks.assign`, consumes a single-use draft, and atomically changes assignment only if the old assignee still matches the preview. It records the actor and both assignee IDs in task activity.

### 3. Remaining CRM parity

- Port account/contact, deal, meeting, proposal, contract, invoice, payment, subscription, and knowledge capabilities gate by gate from `AI_AGENT_MILESTONES.md`.
- Compare old and SDK responses/actions on a fixed scenario corpus. SDK rollout requires equal or stronger permission, idempotency, and audit behavior. Keep finance and sending behind explicit approvals.

### 4. Prospecting and follow-up automation

- Connect an authorized discovery provider to the existing preview/review queue. Add a background worker with tenant budgets, queue state, cancellation, and idempotency; make searches resumable.
- Add lead follow-up recommendations and draft messages. A scheduled job may prepare drafts and tasks within policy, but outbound delivery requires channel policy and approval gates.
- Test duplicate discoveries, provider 406/429/timeout, source attribution, capacity, retries, tenant isolation, opt-outs, quiet hours, recipient verification, and no-send on uncertain provider outcomes.

### 5. Production rollout

- Deploy migrations and backend/frontend in dependency order to one internal tenant. Verify read, create, permission denial, approval resume, audit, trace privacy, costs, and rollback in production.
- Expand tenant flags only after each gate passes. Remove the old orchestration code only after scenario parity and production observation; retain the underlying CRM services.

## Release rule

No gate is complete until focused tests, relevant regression suites, backend/frontend builds, and a live smoke test pass. A failing test is fixed and rerun before the next gate. For any external provider, a mocked test alone does not prove live access. This document is a migration plan, not a claim that the SDK runtime or autonomous outreach is deployed.
