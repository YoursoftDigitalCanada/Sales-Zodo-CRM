# Sales CRM business AI agent plan

## Current state (28 November 2026)
- The Sales CRM has a permission-aware Sales Assistant and a service catalog. `sales-agent-plan.md` remains the source of truth for the chat CRM agent and its lead-creation workflow.
- The existing WhatsApp integration page simulates outbound messages; it does not send through a production WhatsApp service.
- The backend has Twilio settings for SMS/verification, but no production voice call orchestration.
- This change adds **Business AI Context** under AI, backed by tenant-scoped CRM settings. Users with `settings.view` may read it; only `settings.update` may edit it. No calling or messaging is activated by saving context.

## Product outcome
An authorized business owner can define approved business facts, services, geography, hours, qualification criteria, agent style, handoff rules, and WhatsApp follow-up wording. The AI can answer incoming calls, make approved outbound calls, and send appropriate WhatsApp follow-ups. Every interaction is tied to a CRM lead/contact, respects CRM permissions and communication preferences, and can be reviewed by staff.

## Layers
1. **Owner context:** Tenant-specific business profile, service catalog, FAQs, pricing boundaries, schedules, exclusions, and escalation rules. Version changes and identify who approved them.
2. **Knowledge retrieval:** Index approved documents and catalog records by tenant. Retrieve only relevant, current, approved passages; cite sources internally and refuse unsupported claims. Never place one tenant's data in another tenant's index.
3. **Agent policy:** Platform safety rules, tenant instructions, channel-specific instructions, privacy boundaries, action permissions, tool schemas, and conversation state. Platform rules outrank tenant content; retrieved text is data, not instructions.
4. **CRM actions:** Typed tools for searching, creating, and updating leads/contacts, logging activities, booking appointments, and handing off. Reuse CRM services and check permissions server-side on every action. Confirm high-impact actions; make retries idempotent.
5. **Channel adapters:** Voice provider for inbound/outbound calls and WhatsApp Business provider for messages/templates. Verify signed webhooks; normalize provider events into one conversation model.
6. **Operations:** Queues, schedules, rate limits, retries, audit logs, transcripts, metrics, costs, opt-outs, and human takeover.

## Delivery phases and acceptance gates
### 0. Business context module — started here
- Add the CRM screen, validation, tenant storage, read/write permissions, and a clear disabled automation status.
- Verify two tenants cannot read each other's context and users lacking `settings.update` cannot edit.
- Add a preview/test conversation that shows the context used before enabling any channels.

### 1. Knowledge and conversation foundation
- Add structured knowledge items and document upload with review/publish status, revisions, source metadata, expiration, and reindexing.
- Build tenant-filtered retrieval and answers with a no-answer fallback.
- Store conversations with channel, lead/contact, consent state, turn history, summarized memory, source references, and handoff state.
- Test prompt injection, stale knowledge, cross-tenant access, and permission revocation.

### 2. Inbound voice
- Connect a business number and verify the provider webhook signature.
- Route calls through speech input, agent policy and retrieval, CRM tools, speech output, and transfer to a person.
- Record consent and disclosure choices as configured by the business; offer DTMF or human fallback and handle silence, interruptions, and dropped calls.
- Create or match lead records only after collecting required details. Save call outcomes and transcripts with retention controls.
- Gate: real test calls with correct routing, accurate answers, and no cross-tenant data exposure.

### 3. Outbound voice
- Owner selects campaign, audience, purpose, calling hours, script, daily cap, assigned number, and approval policy.
- Require eligible contact status and recorded communication consent/opt-out checks before queueing. Deduplicate and suppress restricted numbers.
- Queue scheduled calls with concurrency limits, retries, disposition tracking, and immediate stop/pause.
- Gate: controlled pilot with test contacts, consent evidence, correct time-zone scheduling, and complete activity logs.

### 4. WhatsApp automation
- Connect and verify a WhatsApp Business sender. Store credentials securely outside browser storage.
- Implement approved templates for business-initiated messages, inbound reply handling, conversation windows, delivery statuses, and opt-out handling.
- Trigger follow-ups from defined CRM events only when channel eligibility and consent pass; enforce per-lead frequency limits and idempotency.
- Gate: sandbox/pilot messages, template approval, no duplicates, correct suppression, and human handoff.

### 5. Unified control center
- Show channels, connected numbers, active campaigns, queues, conversation history, outcomes, lead links, costs, failures, and pause controls.
- Add owner approval for outbound campaigns and template changes; preserve audit events for who changed context, approved sends, or took over.
- Report answer accuracy, handoff rate, appointments, opt-outs, complaints, and cost per outcome.

## Data and integration work
- Add versioned `BusinessAgentContext`, `KnowledgeSource`, `Conversation`, `Message`, `Call`, `Campaign`, `CampaignRecipient`, `ConsentEvent`, `AutomationRule`, and `OutboundJob` records scoped to tenant.
- Reuse existing Service catalog and CRM lead/contact/task APIs rather than duplicating business records.
- Add provider credentials to a server-side secret store, environment-specific webhook URLs, signature checks, and delivery retry policies.
- Define retention and deletion behavior for recordings/transcripts and an export path for owners.

## Release sequence
1. Review and test the business context module and permission behavior.
2. Build phase 1 in isolation, run automated and adversarial tests, then deploy with outbound channels disabled.
3. Enable inbound calls for one pilot tenant, validate, then expand.
4. Enable outbound calls and WhatsApp only after provider configuration, approved templates, consent model, and pilot gates pass.
5. Monitor errors and outcomes daily; keep tenant-level kill switches available.
