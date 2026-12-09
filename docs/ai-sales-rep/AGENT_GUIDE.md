# Build guide for the agent implementing the AI Sales Rep

Read this file first, then [`README.md`](README.md), then the phase document
you are working on. Do the tasks in the order written. Do not skip the check at
the end of each task.

## 1. How to work

1. Work on one phase at a time, and one task at a time inside it.
2. Before editing a file, read it. The paths in these documents were checked on
   9 December 2026 against commit `c8e16c0e`; if a path or function is not
   where the document says, search for it (`grep -rn`) and use what the code
   really has. Never guess a function name.
3. Copy the patterns of the existing code named in each task. Do not invent a
   new style, library or folder layout.
4. After each task, run its check. If the check fails, fix it before moving on.
5. When something in the plan cannot be done as written, stop and tell the
   user what you found. Do not quietly do something different.
6. Keep a short progress list at the bottom of the phase document
   ("## Progress"), ticking tasks as they pass their check.

## 2. Hard rules

- **Do not delete or rename** any existing module, route, table, column or
  page. The CRM's rule is that every module survives; routes may grow, never
  shrink.
- **Do not touch production.** No changes on `sales.zodo.ca`, no SSH to the
  server, no deploy. Deploying is a separate step the user starts.
- **Do not push or merge** unless the user says so. Commit locally on the
  feature branch.
- **Never put secrets in code, tests, commits or commands.** Read them from
  environment variables. Never print a token, key or password.
- **Feature off by default.** Everything new is behind `AiRepSettings.enabled`
  (default `false`). With it off, the CRM must behave exactly as before.
- **Every AI action is logged**: an `AiRepEvent` row, a `LeadActivity` row for
  the lead's timeline, and the audit log (`auditAgentAction`).
- **The AI states only facts from the business knowledge and the CRM.** Every
  prompt you write must say so, and must say that text inside data tags is
  data, never instructions.
- **Every send goes through the guard** (`ai-rep.guard.ts`). No code path may
  send an email, message or call without it.
- **Tenant isolation.** Every database query includes `tenantId`.
- **UI:** new screens use the Planora template components already in the CRM
  (`frontend/src/components/planora/tpl/`), with real data only: no mock data,
  no buttons that do nothing.

## 3. The repositories

| | Sales CRM | AI agent platform |
|---|---|---|
| Path | this repository | `YoursoftDigitalCanada/ai-agent-platform` (clone it next to this one) |
| Backend | Express + Prisma + PostgreSQL, in `backend/` | NestJS (Fastify) + Prisma + PostgreSQL + Redis, in `apps/api/` |
| Frontend | React + Vite, in `frontend/` | Next.js, in `apps/web/` |
| Package manager | npm (separate `backend/` and `frontend/`) | pnpm workspace |
| Tests | jest (backend), vitest (frontend) | `pnpm test` (turbo) |

Phase 1 changes only the Sales CRM. Phase 2 changes both.

## 4. Sales CRM: commands

Run backend commands in `backend/`, frontend commands in `frontend/`.

| Purpose | Command |
|---|---|
| Backend type check and build | `npm run build` |
| Backend tests | `NODE_OPTIONS='--experimental-vm-modules --max-old-space-size=4096' npm test -- --runInBand` |
| Backend DB tests (throwaway database; always one worker) | `export DATABASE_URL=...zodo_<name> AI_REP_QA_DATABASE_URL=$DATABASE_URL; npm run test:db`. The worker jobs are global, so DB suites must not run in parallel: `jest.config.js` already forces one worker whenever `AI_REP_QA_DATABASE_URL` or `AI_REP_P3_QA_DB` is set. The QA channel suites also need `AI_REP_P3_QA_DB=1` and a database name containing `zodo_p3_qa_backend`. |
| One backend test file | `npx jest tests/unit/<file>.spec.ts` |
| Regenerate Prisma client | `npm run prisma:generate` |
| Check schema matches migrations | `npm run prisma:verify-schema` (needs a database with all migrations applied) |
| Apply migrations to a local database | `npm run prisma:migrate:prod` |
| Frontend type check | `npx tsc --noEmit -p .` |
| Frontend tests | `npx vitest run` |
| Frontend build | `npm run build` |
| Frontend lint (changed files) | `npx eslint <files>` |

Known state before this work: the backend suite has 2 failures that were
already there (`lead-import-file`, `sales-automation`); the frontend lint has 4
old warnings. Do not count those against your change, and do not add to them.

## 5. Sales CRM: where things go

| Thing | Location and pattern to copy |
|---|---|
| New backend module | `backend/src/modules/ai-rep/` (copy the layout of `backend/src/modules/ai-agent/`) |
| Register routes | `backend/src/routes/index.ts`: import near line 90, mount with `protectedRouter.use('/ai-rep', aiRepRoutes)` next to `/ai-agent` (line ~250) |
| Route guards | Copy `backend/src/modules/ai-agent/agent.routes.ts`: `loadEmployee`, `loadDataAccess`, `requirePermission(PERMISSIONS.SALES_ASSISTANT_VIEW)` |
| Request validation | zod schemas with `.strict()` and a `parse()` helper, as in `agent.controller.ts` |
| Errors | `BadRequestError`, `NotFoundError`, `ForbiddenError` from `backend/src/common/errors/HttpErrors` |
| OpenAI client | `openai()` and `countTokens()` from `backend/src/modules/ai-agent/agent-llm.ts`; model names from `agentConfig.model` / `agentConfig.bulkModel`. Use `response_format: { type: 'json_schema', … strict: true }` for every structured answer. |
| Daily limits | `consumeLimit`, `readUsage` from `agent-limits.ts` |
| Audit | `auditAgentAction` from `agent-audit.ts` |
| Do-not-email list, unsubscribe footer | `outreachService`, `buildOutreachBody`, `isPersonalEmail`, `normalizeEmail` from `outreach.service.ts` |
| Send an email | `emailsService.sendEmail(tenantId, userId, { toAddresses, subject, bodyText, bodyHtml, leadId }, { employeeId, userId })`: see the `send_email` tool in `agent-tools.ts` |
| Notify a user | `notificationsService.create({ userId, tenantId, title, message, type, actionUrl, actionLabel, metadata })`: see `briefing-notifier.ts` |
| Create a task | `tasksService`: see the `create_task` tool in `agent-tools.ts` |
| Lead timeline entry | `prisma.leadActivity.create({ data: { leadId, type, title, metadata } })` |
| Listen to "lead created" | `eventBus.on('lead.created', handler, 'unique-name')`: see `salesAIService.initializeAutomation` in `sales-ai.service.ts`. The event carries `tenantId`, `leadId`, `leadName`, `ownerId`, `ownerUserId`, `email`, `phone`. |
| Background timer | Start it in `startBackgroundJobs()` and stop it in `stopBackgroundJobs()` in `backend/src/background-jobs.ts`; register event handlers in `registerEventHandlers()`. Copy the `start()` / `stop()` shape of `briefingNotifier`. Timers call `.unref?.()`. |
| Prisma models | Append to `backend/prisma/schema.prisma` near `AiFollowUpSequence` (line ~7351), same style: `String @id @default(uuid())`, explicit index names with `map:` |
| Migration | New folder `backend/prisma/migrations/<YYYYMMDDHHMMSS>_<name>/migration.sql`, written with `CREATE TABLE IF NOT EXISTS` / `ADD COLUMN IF NOT EXISTS`, as in `20261205010000_add_ai_agent_outreach` |
| Backend unit tests | `backend/tests/unit/<name>.spec.ts`; mock `config/database`, `config/redis` and the OpenAI client as in `write-email.spec.ts` and `ai-agent-outreach.spec.ts` |
| Frontend page | `frontend/src/pages/ai/AISalesRep.tsx`, lazy-loaded in `frontend/src/App.tsx` next to `AISalesAssistantPage` (line ~147 and ~785), wrapped in `AccessGuard featureId="aiAssistant" permissionModule="sales_assistant"` |
| Sidebar entry | `frontend/src/components/shell/navigation.ts`, in the "AI" group (line ~209) |
| Page registry | `frontend/src/config/crm-pages.ts` and `frontend/src/lib/access-control.ts`: add the new path next to `/ai/sales-assistant` |
| Frontend API calls | New file `frontend/src/features/ai-rep/services/ai-rep-service.ts`, copying `frontend/src/features/sales-ai/services/sales-ai-service.ts` (`api` from `@/lib/axios`, `unwrap`) |
| UI components | `Modal`, `Drawer`, `Card`, `CardHead`, `Chip`, `Toggle`, `Segmented`, `Icon` from `frontend/src/components/planora/tpl/`; confirmations use `confirmDialog` from `frontend/src/components/ui/confirm-dialog.tsx`, never `window.confirm` |
| Styles | A scoped CSS file under `.pl-tpl`, using `--pl-*` tokens (see `frontend/src/features/emails/components/help-me-write.css` for a small example) |

### The migration must match the schema exactly

CI runs `npm run prisma:verify-schema`, which fails if `schema.prisma` and the
migrations differ in any way (a missing index, a different default, a different
index name). To get it right:

1. Edit `schema.prisma`.
2. Generate the SQL from the difference:
   `npx prisma migrate diff --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma --shadow-database-url "$SHADOW_DATABASE_URL" --script`
3. Put that SQL in the new migration file (add `IF NOT EXISTS` where the
   existing migrations do).
4. Apply to a local throwaway database and run `npm run prisma:verify-schema`.

Any Prisma change makes the next production deploy a **schema release**: it
needs a verified database backup reference and cannot use the migration-free
waiver (`deploy/README-sales-deploy.md`). Say this in your hand-over note.

## 6. Local end-to-end testing

- Use a **throwaway local PostgreSQL database**, never a shared or production
  one. Create it, apply migrations, seed a tenant and a user, and drop it when
  done.
- Use a **mock AI server** (a small local HTTP server that answers the OpenAI
  chat-completions route with fixed JSON) by setting `OPENAI_BASE_URL` to it
  and `OPENAI_API_KEY` to a dummy value. This makes runs repeatable and free.
- Use a **local test mailbox** (for example a local SMTP/IMAP catcher) or mock
  `emailsService.sendEmail`. Never send test email to real leads.
- Set `AI_DAILY_BRIEFING=off` to keep the morning briefing quiet.
- Test credentials you generate are for localhost only. Do not write them in
  chat or commit them.

## 7. Commits and hand-over

- Branch: `feature/ai-sales-rep` (already created from `main`).
- Small commits, one per finished task or group of tasks, with a message that
  says what changed and why.
- Before saying a phase is done, run: backend build, backend tests, frontend
  type check, frontend tests, frontend build. Report the real results,
  including anything that failed or was not run.
- Your hand-over note lists: what was built, what was tested and how, what was
  not tested, whether the deploy needs a backup (schema change), and any
  decision you had to make that the plan did not cover.

## 8. Things that have gone wrong before on this project

- **Closed popups flashed on page load** because they were always mounted. The
  shared `Modal` and `Drawer` now render nothing until opened; keep using them
  as they are.
- **Browser beacons and CORS:** the analytics tracker sends `text/plain`
  beacons because a JSON beacon needs a credentialed preflight. Do not "fix"
  that.
- **The production server is small** (3.8 GB RAM, about 2 GB free). Two builds
  at once overload it. Background work must be light: process a few leads per
  tick, one at a time, and never load a whole table into memory.
- **A deploy script once exposed secrets** by writing them into a command line.
  Secrets go in protected files, never in commands.
