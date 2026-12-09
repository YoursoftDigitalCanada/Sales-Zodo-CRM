# Phase 2 — AI calls

Status: **plan only, not started.** Part of the [AI Sales Rep plan](README.md).
Read [`AGENT_GUIDE.md`](AGENT_GUIDE.md) first. Phase 1 must be finished and
deployed before this phase starts.

Repositories: **both.** The AI agent platform gets a connection for the CRM;
the Sales CRM gets a call step in the engine.

## Goal

The AI phones leads. The CRM decides who to call, when, and what to pitch. The
platform places the call, holds the conversation, and reports the result. Every
call lands on the lead with its recording, transcript, summary and outcome.

## Before any code: three gates

Do not start the tasks until all three are true. If one is not, tell the user.

1. **One real test call has worked** on the platform as it is today (a person
   answers a call placed from the platform's own screen and talks to the AI),
   and the voice quality and delay are acceptable. The platform's own
   `launch-readiness-report.md` says no live call has been completed yet.
2. **The platform has a server that can run it.** It is currently stopped on
   the shared server to save memory. Live calls need a stable machine with a
   public HTTPS address (`VOICE_WEBHOOK_BASE_URL`), PostgreSQL with pgvector
   and Redis.
3. **A Twilio number that is allowed to call the target countries**, and the
   owner's go-ahead on the calling rules (see [`OWNER_CHECKLIST.md`](OWNER_CHECKLIST.md)).

## What the platform has today (checked 9 December 2026)

Paths are inside `apps/api/src/` of the platform repository.

| Area | Where | State |
|---|---|---|
| Place one outbound call | `modules/outbound-call/outbound-call.service.ts` (`create`), `twilio-outbound-call.provider.ts`, `modules/twilio/twilio.service.ts` (`startOutboundCall`) | Works in code; takes `customerProfileId`, `agentId`, `reasonType`, `reasonDescription` |
| Call request shape | `modules/outbound-call/dto/outbound-call.dto.ts` (`CreateOutboundCallDto`) | No custom context, no external id, no idempotency key |
| What the AI knows in a call | `modules/realtime/realtime-agent-context.service.ts` | Organisation, agent prompt, lead/contact fields, `reasonDescription`; campaign fields only for campaign calls |
| Live voice | `modules/media-stream/`, `modules/realtime/` | Twilio media stream to the OpenAI Realtime API |
| Recording, transcript | `modules/recording/`, `modules/transcription/` | Queue workers |
| Call summary | `modules/call-summary/call-summary.service.ts` | JSON with `summary`, `intent`, `sentiment`, `outcome`, `nextAction`, `followUpRequired`, `confidenceScore`. Outcomes are appointment-oriented. |
| Call status | `OutboundCall.status`: PENDING, SCHEDULED, DIALING, RINGING, IN_PROGRESS, COMPLETED, FAILED, BUSY, NO_ANSWER, VOICEMAIL, CANCELLED | |
| Sign-in | `common/guards/jwt-auth.guard.ts` | User login only. **No API keys.** |
| Telling another system about results | none | **No outbound webhooks.** |
| Calling hours, do-not-call, re-dial | none | **Not enforced.** |
| Voicemail detection | Off unless `TWILIO_ENABLE_SYNC_AMD=true`; then hangs up | |

## Design

### Division of work

| Decision | Made by |
|---|---|
| Whether and when to call a lead, how many attempts, retry timing | **CRM** |
| Calling hours and do-not-call | **CRM**, and checked again by the platform as a second barrier |
| What to pitch and what is already known about the lead | **CRM** sends it with each call |
| The conversation itself, recording, transcript, summary | **Platform** |
| What happens after the call (follow-up email, handover, callback) | **CRM** |

### The connection

```
CRM ── POST /api/v1/integrations/crm/calls ──────────▶ Platform   (API key)
CRM ◀─ POST {crm}/api/v1/public/ai-rep/voice-events ── Platform   (signed webhook)
CRM ── GET  /api/v1/integrations/crm/calls/:id ──────▶ Platform   (fallback poll)
CRM ── GET  …/calls/:id/recording ───────────────────▶ Platform   (stream audio)
CRM ── POST …/calls/:id/cancel ──────────────────────▶ Platform
CRM ── PUT  …/do-not-call ───────────────────────────▶ Platform
```

- **API key:** `Authorization: Bearer <key>`. The platform stores only a
  SHA-256 hash and a short prefix; the full key is shown once when created.
  A key belongs to one platform organisation.
- **Webhook signature:** header `X-Agent-Signature: t=<unix seconds>,v1=<hex>`
  where `v1 = HMAC-SHA256(secret, t + "." + rawBody)`. The CRM rejects a
  timestamp more than 5 minutes off and compares in constant time. Each event
  has a unique `id`; the CRM ignores an `id` it has already handled.
- **Retries:** the platform retries a failed webhook 5 times with growing gaps
  (1 min, 5 min, 15 min, 1 h, 6 h). The CRM also polls any call that has had no
  final event 30 minutes after it started.

### Start-call request

```json
{
  "idempotencyKey": "enrollmentId:attempt-2",
  "externalLeadId": "crm lead id",
  "to": "+14165550123",
  "lead": { "name": "Priya Shah", "company": "Shah Dental", "email": "…", "timezone": "America/Toronto", "language": "en-US" },
  "agentId": "platform agent id",
  "context": {
    "product": "Website redesign",
    "productDetails": "…",
    "pitch": "…",
    "offers": ["…"],
    "faqs": [{ "question": "…", "answer": "…" }],
    "objections": [{ "objection": "…", "answer": "…" }],
    "callToAction": "a 15-minute call with Rakesh",
    "history": "Emailed on 3 Dec about a website redesign; no reply.",
    "neverSay": ["discounts", "contract terms"],
    "callerName": "Rakesh from Yoursoft Digital"
  }
}
```

Response: `{ "callId": "…", "status": "DIALING" }`. The same `idempotencyKey`
returns the same call, never a second one. Errors the CRM must handle:
`409 DO_NOT_CALL`, `422 OUTSIDE_CALLING_HOURS`, `429 BUSY` (the organisation is
already on a call: try again in a few minutes), `402` usage limit,
`400 DESTINATION_NOT_ALLOWED` (Twilio will not call this destination from this
account: geographic permission, blocked or unverified trial number),
`400 INVALID_DESTINATION` (not a valid number), `400 CALL_REJECTED` (any other
refusal of this call; one-line message), `409 CALL_UNCONFIRMED_PENDING` (an
earlier start to the same number was not confirmed: repeat that request with its
idempotency key), `503 CALL_UNCONFIRMED` (the start may still be placed: repeat
with the same key, never a new one). Error bodies are
`{ statusCode, code, message, ... }`.

### Result event (webhook)

```json
{
  "id": "evt_…",
  "type": "call.finished",
  "callId": "…",
  "externalLeadId": "…",
  "idempotencyKey": "…",
  "status": "COMPLETED | NO_ANSWER | BUSY | VOICEMAIL | FAILED | CANCELLED",
  "durationSeconds": 143,
  "salesOutcome": "INTERESTED | MEETING_REQUESTED | CALLBACK_REQUESTED | NOT_INTERESTED | WRONG_NUMBER | DO_NOT_CALL | UNCLEAR | null",
  "callbackAt": "2026-12-18T15:00:00-05:00 | null",
  "summary": "…",
  "nextAction": "…",
  "sentiment": "…",
  "transcript": [{ "speaker": "agent | lead", "text": "…", "at": 12.4 }],
  "hasRecording": true
}
```

Two events can arrive for one call: `call.finished` as soon as the call ends
(status and duration only, for no-answer cases), and `call.summarized` when the
transcript and summary are ready (answered calls). The CRM acts on outcome only
from `call.summarized`, or from `call.finished` when the status is not
`COMPLETED`.

### What the CRM does with each result

| Result | CRM action |
|---|---|
| `INTERESTED`, `MEETING_REQUESTED` | Handover as in Phase 1 (status `WAITING_HUMAN`, outcome `INTERESTED`, HOT, notification, HIGH task with the summary) |
| `CALLBACK_REQUESTED` with a time | Next action = a call at that time (moved into calling hours if needed); log `RESCHEDULED` |
| `CALLBACK_REQUESTED`, no time | Next call in 2 working days |
| `NOT_INTERESTED` | Stop, outcome `NOT_INTERESTED` |
| `DO_NOT_CALL` | Add the number to the phone suppression list, tell the platform, stop calls; emails continue only if the lead did not ask to stop everything |
| `WRONG_NUMBER` | Mark the number bad (no more calls), continue by email, note on the lead |
| `UNCLEAR` | Handover with the summary |
| `NO_ANSWER`, `BUSY`, `VOICEMAIL` | Count the attempt. Under the maximum: retry on the next working day at the other half of the day (morning ↔ afternoon). At the maximum: no more calls; continue the plan's other steps. |
| `FAILED` | Retry once after 30 minutes; a second failure counts as an attempt |

A follow-up email after a call mentions it in one line ("I tried calling
earlier today" or "Thanks for your time on the phone").

### The plan becomes multi-channel

Phase 1 stored `emailSteps` and `stepGapDays`. Phase 2 adds a `plan` to
`AiRepSettings`:

```json
[
  { "channel": "EMAIL", "day": 0 },
  { "channel": "CALL",  "day": 1 },
  { "channel": "EMAIL", "day": 3 },
  { "channel": "CALL",  "day": 5 },
  { "channel": "EMAIL", "day": 7 },
  { "channel": "EMAIL", "day": 12 }
]
```

When `plan` is null the engine builds it from `emailSteps` / `stepGapDays`, so
existing tenants keep working. A step whose channel is not possible for a lead
(no phone, number suppressed, calls switched off) is skipped, not failed.

### Calling rules (CRM settings, with defaults)

| Setting | Default |
|---|---|
| `callsEnabled` | off |
| Calling hours, lead's local time | 09:30–17:30 |
| Calling days | Monday–Friday |
| Maximum call attempts per lead | 3 |
| Maximum calls per tenant per day | 50 |
| Minimum gap between calls to one lead | 1 working day |
| Voicemail | Hang up, no message |
| Require the lead to have a timezone or a country | on (a call without a known local time is skipped) |
| Opening line says it is an AI assistant | on |

The platform refuses a call outside 08:00–20:00 in the lead's timezone
whatever the CRM asks, and refuses any number on its do-not-call list.

---

## Tasks — platform repository

Work in a branch `feature/crm-integration`. Use the platform's own patterns
(NestJS modules, class-validator DTOs, Prisma, BullMQ). Before task 1, read the
files in the table above and confirm they still match; if they have moved,
note the new paths at the bottom of this document and continue.

### P1 — API keys

- Prisma: `IntegrationClient` (id, organizationId, name, keyPrefix, keyHash
  unique, webhookUrl, webhookSecretEncrypted, active, lastUsedAt, timestamps).
  Encrypt the webhook secret with the platform's existing encryption helper
  (the one used for `PORTING_ENCRYPTION_KEY`); if there is no reusable helper,
  stop and ask.
- A guard `IntegrationKeyGuard` that reads the bearer key, looks it up by hash,
  checks `active`, and sets the same tenant context the JWT guard sets.
- Admin screen and endpoints (JWT, organisation admin) to create, list and
  revoke keys and set the webhook URL. The full key is returned once.
- **Check:** unit tests: valid key, wrong key, revoked key, a key cannot reach
  another organisation's data. Existing tests pass.

### P2 — Integration call endpoints

- New module `modules/integration-crm/` with the six routes in "The
  connection", all behind `IntegrationKeyGuard`.
- `POST /calls`: validate (E.164 number, sizes: each context text ≤ 2,000
  characters, ≤ 20 FAQs, ≤ 10 objections), find or create the Contact and
  CustomerProfile by phone inside the organisation, store the request context
  in `OutboundCall.metadata.crm`, store `externalLeadId` and `idempotencyKey`
  (new nullable columns, unique on `organizationId + idempotencyKey`), then
  place the call through the existing `OutboundCallService`.
- Enforce: do-not-call (P5), the 08:00–20:00 hard window, one live call per
  organisation (return `429 BUSY`; this matches the existing campaign rule),
  and the usage gate.
- **Check:** tests for idempotency (two identical requests, one call), each
  error code, and tenant isolation.

### P3 — Sales context in the call

- In `realtime-agent-context.service.ts`, read `metadata.crm` into new context
  fields. Find where the context is turned into the session prompt (search for
  `campaignOffer` to locate it) and add a "Sales call" block built from the CRM
  context: who is calling, the product, the pitch, FAQs, objections, the call
  to action, what has already happened, and the never-say list.
- The block's rules for the AI: say at the start that it is an AI assistant
  calling on behalf of the business; use only the facts given; if asked
  something not covered, offer to have a person follow up; if asked to stop
  calling, apologise, confirm, and end the call; keep answers short; aim for
  the call to action; never read out the internal notes.
- **Check:** unit test that the prompt contains the block for a CRM call and
  is unchanged for other calls.

### P4 — Sales outcomes

- Extend the summary step in `call-summary.service.ts` for calls that have
  `metadata.crm`: also return `salesOutcome` (the values in the result event)
  and `callbackAt` (ISO time with offset, or null), resolving phrases like
  "Friday at 3" against the lead's timezone and the call date.
- Store them (new nullable columns on `CallSummary`). Do not change the
  existing `outcome` values or their behaviour.
- **Check:** tests with fixed transcripts for each outcome, including "stop
  calling me" → `DO_NOT_CALL` and a callback phrase → the right time.

### P5 — Do-not-call list

- Prisma: `DoNotCall` (organizationId, phone E.164, reason, source, createdAt;
  unique on organisation + phone).
- `PUT /do-not-call` adds numbers; a `DO_NOT_CALL` outcome adds the number
  automatically. Every outbound path (integration, campaigns, automations,
  manual) checks the list before dialling.
- **Check:** tests that each path refuses a listed number.

### P6 — Result webhooks

- BullMQ queue `integration-webhooks` and a `WebhookDelivery` table (event id,
  client, type, payload, attempts, last status, next attempt).
- Emit `call.finished` from the terminal status handling in
  `outbound-call.service.ts` and `call.summarized` after the summary is saved,
  only for calls with `metadata.crm`.
- Sign as described. Retry schedule as described. Never log the secret or the
  full payload.
- `GET /calls/:id` returns the same body as the latest event, for polling.
- `GET /calls/:id/recording` streams the audio from storage (or redirects to a
  short-lived signed URL).
- **Check:** tests for the signature, the retry schedule, and that a non-CRM
  call sends nothing.

### P7 — Platform end-to-end

- With Twilio test credentials or a mocked provider: place a call through the
  integration endpoint, simulate each terminal status, and confirm the events.
- Run the platform's full test, lint and type-check commands.

## Tasks — Sales CRM

### C1 — Schema

- `AiRepSettings`: add `plan Json?`, `callsEnabled Boolean @default(false)`,
  `callStart`, `callEnd`, `callDays`, `maxCallAttempts`, `maxCallsPerDay`,
  `voiceAgentId String?`.
- `AiRepVoiceConnection` (tenantId unique, baseUrl, apiKeyEncrypted,
  webhookSecretEncrypted, enabled, lastOkAt). Use the CRM's existing way of
  storing mailbox secrets (see how `MailAccount` stores SMTP passwords in
  `backend/src/modules/emails/mailbox.repository.ts`); if those are not
  encrypted, stop and ask before storing a key.
- `AiRepCall` (id, tenantId, enrollmentId, leadId, attempt, idempotencyKey
  unique, platformCallId, toNumber, status, salesOutcome, callbackAt,
  durationSeconds, summary, nextAction, transcript Json, hasRecording,
  startedAt, endedAt, timestamps).
- `AiRepSuppression` (tenantId, channel `PHONE | SMS | WHATSAPP`, value,
  reason, source; unique on tenant + channel + value).
- `AiRepWebhookEvent` (id = the platform's event id, tenantId, receivedAt) for
  de-duplication.
- `AiRepEnrollment`: add `callAttempts Int @default(0)`, `phoneBad Boolean
  @default(false)`.
- **Check:** as Phase 1 task 1.

### C2 — Voice client

- `backend/src/modules/ai-rep/voice/voice-client.ts`: `startCall`, `getCall`,
  `cancelCall`, `addDoNotCall`, `streamRecording`, with a 15-second timeout,
  one retry on network errors only, and typed errors for 409, 422, 429, 402.
- Phone numbers are normalised to E.164 with the lead's country; a number that
  cannot be normalised makes the step skip with a reason.
- **Check:** unit tests with the HTTP layer mocked.

### C3 — Call guard

- Extend `ai-rep.guard.ts` with `checkCall`: calls enabled and connection
  healthy; lead has a usable phone (`phone`, then `mobileNo`); not suppressed;
  not `phoneBad`; a known timezone (lead's, or one derived from the lead's
  country when the country has a single timezone); inside calling hours and
  days; under the per-lead attempts and the per-tenant daily maximum; minimum
  gap since the last call.
- **Check:** tests for every rule, in two timezones.

### C4 — Call step in the engine

- The engine reads the plan and handles `nextActionType: 'CALL'`: build the
  context from the knowledge and the history (a 2–3 sentence history summary
  written by the model, from the emails and earlier calls), create the
  `AiRepCall`, call `startCall`, log `CALL_STARTED`.
- While a call is open the enrollment takes no other action. A call with no
  final event after 30 minutes is polled; after 60 minutes it is marked
  `FAILED`.
- **Check:** engine tests for the plan order, skipping impossible steps, and
  the open-call lock.

### C5 — Webhook receiver and result handling

- Public route `POST /api/v1/public/ai-rep/voice-events/:tenantId`, registered
  next to the other public routes (see how `unsubscribePublicRoutes` is
  mounted). It needs the raw body for the signature: follow the pattern of the
  existing signed webhook in `backend/src/modules/integrations/` (demo leads).
- Verify the signature and timestamp, de-duplicate on the event id, update the
  `AiRepCall`, then apply the result table. Also write a `SalesCall` row and a
  `CommunicationLog` row (type `PHONE_CALL`, outbound) so the call appears on
  the existing Calls page and in reports.
- Respond 200 quickly; do the work after the response is sent or in the next
  worker tick.
- **Check:** tests for a bad signature, an old timestamp, a duplicate event,
  and one test per row of the result table.

### C6 — API and screens

- Settings tab gets a **Calls** section: connection (base URL, key, test
  button that calls a platform health route), on/off, hours, days, attempts,
  daily maximum, and the plan editor (ordered steps with channel and day).
- Lead page: the AI card lists calls with outcome, duration, summary, a
  transcript drawer and an audio player. The audio comes from a CRM route that
  streams from the platform, so the browser never sees the platform key.
- Calls page (`frontend/src/pages/Calls.tsx`): AI calls are shown with an "AI"
  chip, and open the same transcript drawer.
- Lead page: a "Do not call" control (writes `AiRepSuppression`, tells the
  platform).
- **Check:** type check, tests, build; every state (no connection, calls off,
  no calls yet, call in progress) has a clear screen.

### C7 — End-to-end

- With a local platform instance and a mocked telephony provider: enrol a lead,
  see the call placed at the planned time, deliver each result, and confirm the
  CRM action and the screens.
- Then, with the owner present, **one real call to the owner's own phone** per
  outcome that can be acted out: interested, not interested, "call me back
  tomorrow at 10", "stop calling me", and no answer.
- Full suites in both repositories.

## Rollout

1. Deploy the platform changes; create the API key; set the CRM connection.
2. Deploy the CRM with `callsEnabled` off.
3. Calls on for the owner's test leads only (their own numbers).
4. Calls on for a small group of real leads, `maxCallsPerDay` 10. The owner
   listens to every recording for the first week.
5. Raise the limit gradually.

## Done when

- A lead with a phone number gets a call at the planned time, inside calling
  hours, with the right product pitched.
- Each result produces the action in the result table.
- A do-not-call number is never dialled again by either system.
- Each call shows on the lead and the Calls page with summary, transcript and
  playable recording.
- A lost webhook is recovered by polling.
- With calls off, Phase 1 behaves exactly as before.

## Risks

| Risk | Mitigation |
|---|---|
| Voice delay or quality is poor on real calls | Gate 1; the owner reviews early recordings; calls can be switched off without affecting email |
| The AI says something wrong on a call | Knowledge-only prompt, never-say list, AI disclosure, handover offer, recordings reviewed |
| Calling people who must not be called | Suppression on both sides, calling-hours limits on both sides, the legal check in the owner's checklist |
| One call at a time limits volume | Accepted for now (about 50 calls a day); parallel calling is a later platform change |
| The platform is down | The step is retried later; three failures pause calls for the tenant and notify the owner; email continues |
| Cost surprises | Daily maximum, per-lead attempts, usage shown on the dashboard (Phase 4) |

## Progress

Platform: - [x] P1 - [x] P2 - [x] P3 - [x] P4 - [x] P5 - [x] P6 - [x] P7

CRM: - [x] C1 - [x] C2 - [x] C3 - [x] C4 - [x] C5 - [x] C6 - [x] C7

C7: mocked end-to-end passed; real calls to the owner's phone still to do.
