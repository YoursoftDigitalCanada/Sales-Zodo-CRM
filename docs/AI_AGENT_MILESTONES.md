# Zodo AI Agent Delivery Milestones

The agent operates through the current Express services. It never receives database credentials or executes model-generated SQL. Every milestone follows: inspect the relevant module, define the action and security contract, implement behind a capability gate, run focused tests and a backend build, fix failures, then move on. Do not deploy an incomplete gate.

| Gate | Deliverable | Exit test |
| --- | --- | --- |
| 1. Data access foundation | Apply the CRM's record-level access rules to Copilot searches, detail context, and pending actions. Suppress tenant-wide metrics and finance documents for restricted users until their visibility policy is available. | Unauthorized and unassigned records never appear; permission changes block confirmation. **Passed locally.** |
| 2. Action contract | Typed allowlist for current agent actions with input schemas, permissions and confirmation policy. Route existing updates through CRM services instead of direct Prisma writes. | Unknown tools/fields and missing grants fail closed; lead status updates use the lifecycle service. **Passed locally.** |
| 3. Core lead creation | Collect the five fields required by the backend form (first name, last name, email, phone, company), check duplicates, preview, confirm, and call the existing lead manager. | Missing/invalid fields cannot write; duplicate/cancel/expiry/replay cannot create. **Passed locally.** |
| 4. Lead enrichment | Resolve lead source and assigned rep within permissions; collect status, budget, timeline and use case. Preserve qualified-lead automation when a non-NEW status is requested. | Source/rep ambiguity, assignment grants, qualified conversion and input validation pass. **Pending.** |
| 5. Account, contact, task | Add read/create/update through existing services with relationship validation and assignment rules. | Permissions, record visibility, duplicate checks, and linked-record tests pass. **Pending.** |
| 6. Deal and calendar workflows | Add deal creation/stage movement, follow-up tasks, and meetings. Preserve existing qualified-lead and pipeline automations. | Stage, owner, participant, timezone, and schedule-conflict tests pass. **Pending.** |
| 7. Proposals, contracts, finance | Add read/prepare actions after document-level visibility is shared with normal routes. Keep send, sign, invoice, payment, and subscription effects behind explicit confirmation and existing lifecycle services. | Cross-record access, document policy, idempotency, and billing lifecycle tests pass. **Pending.** |
| 8. Mail and multi-step execution | Draft first; send only after recipient/attachment review. Compose dependent actions into a previewed plan with transactional execution where possible and a truthful partial-failure result. | Wrong mailbox/recipient, duplicate send, retry, and partial-failure tests pass. **Pending.** |
| 9. Knowledge retrieval | Index approved tenant documents/help content, enforce source ACLs at retrieval time, and cite sources. Live CRM facts still use authorized tools. | Cross-tenant, revoked-source, prompt-injection, and citation tests pass. **Pending.** |
| 10. Product UI and rollout | Structured question/record picker/preview/confirm UI, audit trail, rate and cost limits, feature flags, and staged rollout. | End-to-end role matrix, accessibility, security, load, and production smoke tests pass. **Pending.** |

For each gate, record its tests and any open risks before proceeding. A passing unit test is not proof of production readiness; live rollout requires a separate deployment and smoke gate.

Local verification for gates 1-3: backend build passed; `NODE_OPTIONS=--experimental-vm-modules npm test -- --runInBand --silent` passed 212 suites and 1,708 tests (four existing todos). The Node flag is needed by the existing scanned-PDF import test under Jest. No deployment was performed.
