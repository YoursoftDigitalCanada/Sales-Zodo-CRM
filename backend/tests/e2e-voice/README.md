# AI calls end-to-end run (Phase 2, task C7)

The real CRM backend talks over real HTTP to the real AI agent platform API, on this machine only.
Nothing outside is contacted: no Twilio, no OpenAI, no real call.

| Part | Real or mocked |
|---|---|
| CRM: Express app (`createApp`), JWT login, `/ai-rep` routes, worker tick and engine, public webhook route, calls API, recording route | real, in the Jest process, own database `zodo_p2_e2e_crm` |
| CRM models (product choice, email draft, call history) | local mock OpenAI server (`OPENAI_BASE_URL`) |
| CRM mailbox | recorded (`emailsService.sendEmail` and the mailbox lookup are replaced; rows are still stored) |
| Platform: NestJS API started as a child process by `ai-agent-platform/apps/api/test-support/crm-e2e-server.ts`, own database `zodo_p2_e2e_platform`, BullMQ on Redis db 11 | real |
| Platform telephony provider, summary model, object storage | mocked inside that launcher |
| Integration key and webhook secret | created at run time through the platform's own admin API (`POST /api/v1/integration-clients`), kept in memory only |
| Webhooks | the platform signs and posts them to the CRM's real public route |

Both sides block private addresses; the run uses only the non-production localhost allowance each side already has
(`NODE_ENV` is `development` for the CRM and `test` for the platform, never `production`). No guard is weakened.

## Run it

Needs local PostgreSQL on 5432 (with pgvector available) and Redis on 6379. From the CRM repository:

```
backend/tests/e2e-voice/ai-rep-p2-e2e-run.sh
```

The script creates the throwaway databases `zodo_p2_e2e_crm` and `zodo_p2_e2e_platform`, migrates the CRM database, pushes
the platform schema, runs Jest, then drops both databases and flushes only Redis db 11. `KEEP_DBS=1` keeps the databases.
Ports used: 4801 (platform API), 4802 (platform control, localhost only), 4803 (CRM), 4804 (mock OpenAI); override with
`AI_REP_P2_E2E_*_PORT`. The platform repository is found next to this one (`AI_REP_P2_E2E_PLATFORM_REPO` to override).
Without `AI_REP_P2_E2E=1` the tests are skipped, so the normal `npm test` is not affected.

The lead's timezone is chosen so that it is inside calling hours at the moment the test runs (the platform checks its
08:00-20:00 window on the real clock); the CRM clock is moved forward only through the `now` argument of the engine.

## Files

- `ai-rep-p2-e2e-harness.ts` boots the pieces and creates a fresh CRM tenant plus a fresh platform organisation per scenario.
- `ai-rep-p2-e2e-flow.test.ts` has scenarios 1 to 10 of the task and a block of contract probes.
- A test named `E2E-BUG-n` exposes a bug and is expected to fail until it is fixed.

## Not covered here

The second half of C7 (real calls to the owner's phone for each outcome) needs the owner and a live telephone number.
