# Phase 3 — WhatsApp and SMS

Status: **plan only, not started.** Part of the [AI Sales Rep plan](README.md).
Read [`AGENT_GUIDE.md`](AGENT_GUIDE.md) first. Phase 1 must be live. Phase 2 is
not required: this phase can be built before it.

Repository: Sales CRM only.

## Goal

The AI sends and receives WhatsApp and SMS messages, answers replies from the
business knowledge, and respects "STOP". The lead's page shows one conversation
across email, calls and messages.

## Before any code: gates

1. **WhatsApp:** the owner's WhatsApp Business sender is approved in Twilio,
   and at least the three message templates below are approved by Meta. Without
   this, build and ship SMS only and leave WhatsApp switched off.
2. **SMS:** a Twilio number (or messaging service) that can send to the target
   countries. Note for India: promotional SMS needs DLT registration and
   approved templates; treat SMS to Indian numbers as off unless the owner
   confirms registration.
3. The owner has decided the consent rule (see "Consent" below).

## What exists today (checked 9 December 2026)

| Piece | Where | State |
|---|---|---|
| SMS sending | `backend/src/common/services/sms.service.ts` (`smsService.sendSmsDetailed`, `normalizeSmsPhone`) | Works through Twilio; used only for notifications and proposals |
| Twilio settings | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_MESSAGING_SERVICE_SID` | In the server environment |
| Receiving messages | none | **No inbound route, and no code that checks Twilio's request signature** |
| WhatsApp | `frontend/src/features/whatsapp/whatsapp-store.ts`, `use-whatsapp-integration.ts` | **Screen mock-up only**, kept in the browser's local storage |
| Chat page | `frontend/src/pages/Chat.tsx` | Existing page |
| Message history table | `CommunicationLog` (types include `SMS`) | Exists |
| Lead's preferred channel | `Lead.preferredContactMethod` | Exists |

## Design

### WhatsApp's rules (they shape everything)

- **The 24-hour window.** A business may send free-form WhatsApp messages only
  within 24 hours of the lead's last message. Outside that window it may only
  send a **pre-approved template**.
- So the first WhatsApp message to a lead is always a template. If the lead
  answers, the AI can talk freely for 24 hours after each of their messages.
- Templates have numbered variables (`{{1}}`, `{{2}}`). In Twilio each approved
  template has a Content SID.

Templates to get approved first:

| Purpose | Example text |
|---|---|
| `INTRO` | "Hi {{1}}, this is {{2}} from {{3}}. I sent you an email about {{4}}. Is it OK if I share a few details here? Reply STOP to opt out." |
| `MISSED_CALL` | "Hi {{1}}, {{2}} from {{3}} here. I tried calling about {{4}}. When is a good time to talk? Reply STOP to opt out." |
| `FOLLOW_UP` | "Hi {{1}}, just checking whether you had a chance to look at {{4}}. Happy to answer any questions. Reply STOP to opt out." |

### Consent

Per-lead, per-channel:

- `Lead.smsConsent` and `Lead.whatsappConsent` (true/false, default false),
  each with a date and a source ("web form", "said on call", "added by owner").
- Setting `requireMessagingConsent` (default **on**): the AI messages a lead on
  a channel only when that consent is true.
- The demo-leads webhook already carries a `whatsappConsent` flag; map it.
- With the setting off, the owner accepts responsibility for messaging leads
  without recorded consent. The settings screen says so in plain words.

### Opt-out

- Inbound text that is exactly one of `STOP`, `STOPALL`, `UNSUBSCRIBE`,
  `CANCEL`, `END`, `QUIT`, `ARRET`, `ARRÊT` (any case, surrounding spaces and
  punctuation ignored) → add the number to `AiRepSuppression` for that channel,
  send one confirmation ("You're unsubscribed and won't get more messages from
  us."), log it. No AI reply.
- `START` or `UNSTOP` on SMS removes the SMS suppression.
- A free-text refusal ("please don't message me") is classified by the model
  as `unsubscribe` and treated the same way.
- "Stop" on one channel does not stop the others, unless the message clearly
  asks to stop all contact, in which case set `Lead.doNotContact`.

### Data

| Table | Purpose |
|---|---|
| `AiRepMessagingConnection` | Per tenant: `smsFrom`, `whatsappFrom`, `messagingServiceSid`, `smsEnabled`, `whatsappEnabled`. Credentials stay in the server environment in this phase (one Twilio account); per-tenant credentials are a later change. |
| `AiRepWhatsAppTemplate` | Per tenant: `purpose`, `name`, `contentSid`, `language`, `variables` (which fact fills each number), `active` |
| `AiRepMessage` | Every message: `tenantId`, `leadId`, `enrollmentId?`, `channel`, `direction`, `body`, `templateId?`, `providerSid` unique, `status` (QUEUED, SENT, DELIVERED, READ, FAILED, RECEIVED), `errorCode?`, `fromNumber`, `toNumber`, timestamps |
| `AiRepSuppression` | From Phase 2 (create it here if Phase 3 is built first) |

Also write each message to `CommunicationLog` so existing reports include it.

### Inbound routes (public, signed by Twilio)

- `POST /api/v1/public/twilio/messaging/inbound` — a lead's message.
- `POST /api/v1/public/twilio/messaging/status` — delivery updates.

Both **must verify `X-Twilio-Signature`** (HMAC-SHA1 of the full public URL
plus the sorted form fields, with the auth token) and reject anything else with
403. The URL used in the check is the public one Twilio called, built from the
configured public API origin, not from the request's host header.

Finding the lead for an inbound message: the tenant is the one whose connection
has the `To` number; the lead is the one in that tenant whose `phone` or
`mobileNo` normalises to the `From` number. No match → store the message
unlinked and notify the tenant's admins; never guess. Two matches → the one
with an active enrollment, else the most recently updated.

Twilio retries inbound webhooks: de-duplicate on `MessageSid`.

### How messages fit the engine

- New plan channels `WHATSAPP` and `SMS`. Default plan when both calls and
  messaging are on:

  | Day | Step |
  |---|---|
  | 0 | Email |
  | 1 | Call |
  | 1 | WhatsApp `MISSED_CALL` (only if that call was not answered); SMS if WhatsApp is not possible |
  | 3 | Email |
  | 5 | Call |
  | 7 | WhatsApp `FOLLOW_UP` |
  | 12 | Email (final) |

- A conditional step (`onlyIf: 'LAST_CALL_UNANSWERED'`) is skipped when its
  condition is false.
- **Choosing the channel:** WhatsApp when the lead has WhatsApp consent, a
  template for the purpose exists, and WhatsApp is enabled; otherwise SMS when
  SMS is possible; otherwise skip.
- **Inbound message:** handled like an email reply in Phase 1, with the same
  categories and actions. Differences:
  - Answers are short: WhatsApp at most 600 characters, SMS at most 300, plain
    text, no markdown, no links except the booking link.
  - A WhatsApp answer is sent free-form only inside the 24-hour window (it
    always is, since it answers a message just received).
  - An answer is delayed 20–90 seconds so it does not look instant, and several
    messages arriving within 60 seconds are answered once, together.
  - The cap of automatic answers is 4 per conversation day; after that,
    handover.
- **Guard additions:** consent, suppression, messaging hours (default
  09:00–19:00 lead time, every day for replies; plan steps only on send days),
  per-lead maximum of 2 outbound messages a day not counting direct answers,
  tenant daily maximum (default 200), SMS length limit of 300 characters.
- SMS bodies for first contact end with "Reply STOP to opt out."

### Screens

- **Settings → Messaging:** connection status, on/off for SMS and WhatsApp,
  sender numbers, the consent rule, hours, limits, and the template list (add a
  template by pasting its Content SID, choosing its purpose, and mapping its
  variables; a "send test to my number" button).
- **Replace the WhatsApp mock-up:** `whatsapp-store.ts` reads from the new API
  instead of local storage. Keep the page, route and component names.
- **Lead page:** a single conversation view mixing emails, calls and messages
  in time order, with the channel shown on each item. A person can type a
  manual WhatsApp or SMS reply there; sending one pauses the AI on that lead
  until resumed (the person has taken the conversation).
- **Lead page:** consent toggles and per-channel "do not message" controls.
- **AI Sales Rep overview:** message counts and delivery failures.

## Tasks

### M1 — Schema

Tables and the `Lead` consent columns above; `AiRepSettings` messaging fields.
**Check:** as Phase 1 task 1.

### M2 — Twilio messaging service

- `backend/src/modules/ai-rep/messaging/twilio-messaging.ts`: `sendSms`,
  `sendWhatsAppTemplate` (Content SID + variables), `sendWhatsAppText`, each
  with a status callback URL, returning the provider SID. Reuse the Twilio
  client set-up from `sms.service.ts`; do not change that file's existing
  behaviour.
- `verifyTwilioSignature(url, params, signature)` with constant-time compare.
- **Check:** unit tests with Twilio mocked; signature tests using a known
  example.

### M3 — Inbound and status routes

As designed, with signature check, de-duplication, tenant and lead matching,
STOP handling, and storage. **Check:** tests for a bad signature, a duplicate,
no lead match, two lead matches, each STOP word, `START`.

### M4 — Guard and channel choice

`checkMessage` and `chooseMessageChannel`. **Check:** tests for every rule and
the WhatsApp → SMS → skip order.

### M5 — Engine steps and replies

Plan channels, conditional steps, template variable filling from the lead and
knowledge, inbound handling with batching and the answer delay.
**Check:** engine tests for each step, the 24-hour window rule (a free-form
send outside the window must be refused by the service, with a test), batching,
and the answer cap.

### M6 — API and screens

As designed. **Check:** type check, tests, build; the old local-storage data is
not shown anywhere; every state has a clear screen.

### M7 — End-to-end

- Local run with Twilio mocked: the whole plan, each reply type on each
  channel, STOP on each channel, delivery failure.
- Then real messages **to the owner's own phone only**: a template, a
  free-form answer, STOP, START.
- Full suites.

## Rollout

1. Deploy with SMS and WhatsApp off. Set the Twilio webhook URLs.
2. SMS on for the owner's test leads; then WhatsApp once templates are
   approved.
3. A small group of consenting leads, low daily maximum.
4. Raise gradually; watch delivery failures and opt-out rate. A WhatsApp
   quality rating drop means slowing down.

## Done when

- A consenting lead gets the right template or SMS at the planned step.
- A lead's reply is answered from the knowledge or handed over.
- STOP on a channel ends messages on that channel for good.
- No free-form WhatsApp is sent outside the 24-hour window.
- Unsigned or tampered webhook requests are rejected.
- The lead page shows one conversation across channels, and a person can take
  over by replying.
- With messaging off, Phases 1 and 2 behave as before.

## Risks

| Risk | Mitigation |
|---|---|
| Meta rejects templates or approval is slow | Start approval during Phase 1; ship SMS first |
| WhatsApp number gets a low quality rating or is blocked | Consent required, low volume, clear opt-out, stop on first refusal |
| Messages to the wrong person (shared or recycled numbers) | First message names the business and reason; WRONG_NUMBER handling; opt-out |
| SMS rules differ by country (India DLT, US 10DLC, Canada CASL) | Per-country switch; off by default for countries not confirmed by the owner |
| Message costs | Daily maximums, per-lead caps, counts on the dashboard |
| Forged webhook calls | Signature check on every inbound route |

## Progress

- [x] M1 - [x] M2 - [x] M3 - [x] M4 - [ ] M5 - [ ] M6 - [ ] M7
