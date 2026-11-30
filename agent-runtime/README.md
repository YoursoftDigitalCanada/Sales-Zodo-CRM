# Agents SDK lead pilot

This package is deliberately separate from `backend`: the CRM uses Zod 3 and the Agents SDK uses Zod 4. Run `npm ci` here on Node 22 when deploying the backend. The backend process must run with `backend` as its working directory and `agent-runtime` as its sibling directory.

`COPILOT_SDK_TENANTS` is a comma-separated allowlist of tenant UUIDs. It is empty by default. Lead read requests, lead creation starts, task creation starts, and task reassignment starts for those tenants reach this runtime; all other requests use the current Copilot path. `OPENAI_API_KEY` must be set in the backend process environment. `COPILOT_SDK_MODEL` optionally overrides `gpt-4.1-mini`.

The backend owns all CRM reads, access checks, tool limits, and the 15-second deadline. The child process cannot write CRM data. Its `begin_lead_create` tool only starts the existing CRM dialogue; the backend gathers fields, checks duplicates, previews, requires confirmation, and performs the authorized write. The `begin_task_create` tool starts a CRM-owned task dialogue that resolves the assignee within the tenant and requires confirmation before calling the task service. The `begin_task_reassign` tool starts a separate CRM dialogue that resolves an accessible task and active employee, previews the change, and confirms before a compare-and-swap assignment. Its IPC tool protocol is internal to the backend process. If the SDK path fails, the controller uses the existing Copilot path.

Do not enable the flag until the package is installed and a live smoke test of an authorized and unauthorized lead passes. No UI change is required.
