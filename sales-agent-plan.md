# Zodo AI Agent plan

## Goal

Turn the Sales CRM assistant into a permission-aware chat interface for CRM questions and actions. The first complete workflow is: request a new lead, provide details one by one, review, confirm, and open the saved lead. Expand to other modules only after each action passes its acceptance checks.

## Current state

- The Sales Assistant page calls `/api/v1/ai/sales-chat`, which answers questions but does not run lead creation.
- Repository `main` has a separate `/api/v1/copilot/ask` flow with lead creation, session state, permissions, and duplicate detection.
- The live backend exposes `/copilot/ask` but lacks the repository's lead-creation service. Compare live and repository code so existing live fixes are preserved.
- Cross-check frontend links, API paths, permissions, and response shapes against the deployed application.

## Rule for every milestone

Implement in an isolated checkout. Run every required check. If a check fails, record the failure, fix its cause, then rerun that check and every affected check. Repeat until all pass. Do not publish with an unresolved required failure. Repeat the critical browser journey after deployment; roll back, fix, and retest if production verification fails.

“100% complete” means every acceptance criterion and required check in this plan passes with evidence. It is not a claim that future defects are impossible.

## Architecture

1. **Access:** Authenticate each request; enforce workspace, role, module, and record permissions in backend tools.
2. **Conversation:** Store structured pending workflows per user and workspace. Support corrections, cancel, expiry, and retry without duplicate actions.
3. **Intent and tools:** Let the model propose supported actions; validate inputs and permissions in code before execution. Use an allowlisted action registry and existing CRM services.
4. **Knowledge:** Retrieve only approved, permission-filtered help and workspace documents. Query live CRM data for changing facts. Link answers to accessible sources or records.
5. **Responses and audit:** Return structured questions, drafts, confirmations, results, links, and errors. Log action IDs and outcomes without credentials or unnecessary personal data.

## Milestone 0 — Baseline

- Record repository commit, live frontend and backend versions, and a rollback point.
- Compare live backend with `main`; list live-only fixes to retain.
- Verify `/ai/sales-chat`, `/copilot/ask`, lead routes, browser routes, and permission data for admin and restricted test users.
- Define the chat request/response contract and route/permission matrix.
- Prepare a test workspace with disposable records.

**Gate:** Route matrix, permission rules, live differences, and rollback procedure are documented.

## Milestone 1 — Lead creation

- Integrate reviewed backend lead creation while retaining live fixes.
- Connect the current Sales Assistant UI to the action-capable endpoint without redesigning it.
- Ask for missing fields one at a time, also accept multiple fields in one message, and allow correction, cancellation, and resume.
- Validate with the normal lead schema; check duplicates before confirmation and before saving.
- Show the complete draft and require explicit confirmation. Consume confirmation once to prevent duplicate saves on retries.
- Create through the existing lead manager, return a valid `/leads/:id` link, and refresh lists and counts.
- Enforce assistant access, enabled AI module, `leads.create`, workspace isolation, and record access in the backend.

**Acceptance:** Authorized flow saves exactly one lead and opens it. Invalid input, duplicates, cancellation, expiry, retries, permission changes, and unauthorized direct API calls behave correctly. Workspaces cannot access one another's drafts or records. Existing CRM questions and deal-context links still work.

## Milestone 2 — Accurate CRM answers

- Use approved permission-filtered queries for leads, clients, contacts, tasks, deals, invoices, and payments.
- Keep live-record answers separate from document retrieval. Link supporting records and say when information is unavailable.
- Limit or paginate result sets. Verify every generated link against Sales frontend routes and domain.

**Gate:** Answers use only visible current records and working links; absent facts are not invented.

## Milestone 3 — More actions

Add, in order: create client, create contact, create task, update lead, create deal. Add finance actions only after defining their record-level access and confirmation rules. Each action needs a schema, permission check, questions, preview, confirmation, existing service call, idempotency, audit event, and tests.

**Gate per action:** Authorized success, unauthorized denial, invalid input, duplicate/retry, cancellation, cross-workspace isolation, and browser journey pass.

## Milestone 4 — Retrieval and quality

- Index approved help and workspace documents with source, workspace, access rules, and update time. Reindex changed items and remove deleted ones.
- Filter before retrieval and before showing sources. Treat retrieved text as evidence, never instructions to run actions.
- Add clear loading, error, resume, and confirmation states in the existing “Zodo AI Agent” UI.
- Measure answer accuracy, action completion, latency, and failures with anonymized CRM examples.

## Required test and fix loop

1. Run relevant lint, TypeScript, backend and frontend tests, builds, and route checks.
2. Run integration tests with a real test database and seeded roles/workspaces. Verify persisted data, not just chat text.
3. Run desktop and mobile browser journeys against the candidate.
4. On failure, save output, classify the cause, fix it, and rerun affected checks from step 1.
5. Review the diff for unintended UI, route, API, permission, or database changes.
6. Deploy in controlled order; run authenticated production smoke tests with disposable data and remove it afterward.
7. Monitor errors and results. Roll back, fix, and repeat the affected test cycle if verification fails.

## Completion checklist

- [ ] Live differences and rollback procedure recorded.
- [ ] Chat and action contract implemented.
- [ ] Lead creation passes end-to-end checks with confirmation and duplicate protection.
- [ ] Backend permissions and workspace/record isolation verified for every tool.
- [ ] CRM and document links point to accessible sources.
- [ ] All required automated, integration, and browser checks pass.
- [ ] Production smoke tests and post-release monitoring pass.
- [ ] No required failure remains unresolved.

## Implementation log — 27 November 2026

- Isolated branch: `codex/sales-ai-agent-m1` at repository baseline `931195e8a6e58dda97657bb70d7f534a851145a5`.
- Live frontend rollback point: `/var/www/sales-zodo-crm-releases/72b5f7e96dbb-frontend-20261126/frontend/dist`.
- Live backend is a separate deployment with many differences from repository `main`; use the isolated live-backend candidate and selective integration. Do not replace the entire backend from GitHub.
- Live backend currently has `/copilot/ask` but does not contain the lead creation and action registry files; repository `main` contains them.
- Current candidate contract: `POST /api/v1/copilot/ask` returns `answer` plus `workflow: {kind, status, nextField}`; `GET /api/v1/copilot/state` returns the pending lead workflow for the signed-in user and workspace. Both require `sales_assistant.view`; the state read also requires `leads.create`.
- The existing Sales Assistant UI remains in place. Lead requests use the action-capable copilot endpoint; other CRM questions still use `/api/v1/ai/sales-chat`.
- Focused tests currently cover permission denial, stepwise collection, validation, duplicate prevention, cancellation, expiry, confirmation once, correction, controller routing, and route permissions. Additional integration and browser acceptance checks remain before deployment.
- Milestone 1 backend candidate passed TypeScript build and 35 focused copilot tests. Copied-database integration verified preview, workspace separation, exactly one saved lead, and repeat-confirmation protection.
- Fixed the lead audit user mapping found in integration, so an employee ID is translated to the associated user ID for audit records.
- Deployed the isolated copilot files and lead audit fix to Sales backend on 27 November 2026. Frontend was published as `/var/www/sales-zodo-crm-releases/20261127-sales-agent-m1-frontend`; previous frontend target and backend archive are in `/home/zodo/sales-agent-backups/`.
- Production HTTP smoke: Sales API health 200, Sales login page 200, and unauthenticated copilot state 401. The user elected to perform the authenticated browser journey at the end; it has not been independently verified here.
