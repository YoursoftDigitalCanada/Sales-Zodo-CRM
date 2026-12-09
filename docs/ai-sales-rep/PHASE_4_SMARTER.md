# Phase 4 — Smarter

Status: **plan only, not started.** Part of the [AI Sales Rep plan](README.md).
Read [`AGENT_GUIDE.md`](AGENT_GUIDE.md) first. Needs Phase 1, and Phase 2 or 3
(or both) live. Each part below can be built and shipped on its own, in the
order given.

Repositories: Sales CRM for all parts; the platform for part B.

## Goal

Turn interested leads into booked meetings without a person in the middle, let
the AI look things up during a call, and show the owner what works.

---

## Part A — Meeting booking

### What exists (checked 9 December 2026)

- `CalendarEvent` has a timezone, and `/engagement/meetings` can create
  meetings (`backend/src/modules/engagement/`, `backend/src/modules/meetings/`,
  `backend/src/modules/calendar/`).
- A `bookings` module exists (`backend/src/modules/bookings/`) but its routes
  are **commented out** in `backend/src/routes/index.ts` (lines ~49 and ~211),
  and `frontend/src/pages/BookingPages.tsx` uses mock data.
- No sync with Google or Outlook calendars was found.

**First step: read the `bookings` module and decide with the user** whether to
finish it or build a small new availability service. Do not switch the
commented routes back on without reading what they do and testing them.

### Design

- **Availability settings** per user who takes meetings: working days and
  hours, meeting length (default 15 or 30 minutes), buffer between meetings
  (default 15 minutes), earliest notice (default 4 hours), how far ahead
  (default 14 days), timezone.
- **Free slots** = working hours minus existing `CalendarEvent` rows for that
  user, minus buffers.
- **Double-booking protection:** booking a slot checks it is still free inside
  a database transaction; a taken slot returns "that time was just taken" with
  three new options.
- **Public booking link** per user: a signed, unguessable URL that shows free
  slots and books one. It can carry a lead reference so the meeting is linked.
- **How the AI uses it:**
  - Email, WhatsApp, SMS: when a lead is interested or asks to meet, the AI
    offers three slots in the lead's timezone plus the booking link. A reply
    choosing one ("Thursday 2 pm works") is booked by the AI and confirmed.
  - Calls: see Part B.
- **After booking:** a `CalendarEvent` for the owner, a confirmation to the
  lead on the channel they used (with an `.ics` file by email), the enrollment
  moves to `COMPLETED` with outcome `MEETING_BOOKED`, the lead's status becomes
  `QUALIFIED`, a notification to the owner, and a reminder to the lead 24 hours
  and 1 hour before (email, plus message if consented).
- **Reschedule and cancel** links in the confirmation.
- With booking on, "interested" no longer means an immediate handover: the AI
  first tries to book. Two failed attempts to agree a time → handover.

### A1 finding (read on 9 December 2026) and the approach taken

- `backend/src/modules/bookings/` is plain CRUD on the `Booking` model (a client's
  service appointment: title, start, end, status, client, assignee). It has no
  availability, no slot list, no public link, no reminders, and **no conflict
  check at all**: two requests for the same time both succeed. Its routes stay
  commented out and the module is left as it is; nothing in it was switched on.
  `BookingPages.tsx` is not routed and shows made-up event types, views and
  bookings.
- **Approach (the simplest safe one):** a new small module
  `backend/src/modules/ai-rep/booking/` with two new tables, `AiRepAvailability`
  (one row per user who takes meetings, off by default, with an unguessable link
  token) and `AiRepMeeting` (one row per booked meeting). A booked meeting also
  writes a `CalendarEvent` (type MEETING, linked to the lead) so it shows on the
  owner's calendar. `BookingPages.tsx` is rewritten on real data and routed.
- **Double booking:** a Postgres exclusion constraint on `AiRepMeeting` (same
  tenant, same owner, overlapping time, status BOOKED) is the guarantee; an
  advisory lock per owner and an overlap check against buffers and calendar
  events run first, so the loser gets "that time was just taken" and new options
  instead of a database error.
- **Choices where the design left room:** one set of working hours for all
  working days (not per-day hours); the grid of slots is every `meetingMinutes`
  from the start of the day, a slot is free when nothing (a meeting or a
  calendar event) touches it or its buffer; the slot list only knows the CRM
  calendar. **Open question for the owner:** if the owner also keeps meetings in
  Google or Outlook, those are invisible here, so the working hours must be set to
  hours that are really free (calendar sync would be its own task, see Risks).
- The booking switch is `AiRepSettings.bookingEnabled` (default off). Without it,
  and without an enabled availability for the lead's owner, "interested" is
  handed over exactly as before.

### Tasks

- **A1** Read the bookings module; write a short finding and agree the approach.
- **A2** Availability settings and the free-slot service, with tests for
  timezones, daylight-saving changes, buffers and notice.
- **A3** Booking with double-booking protection; public link; reschedule and
  cancel; `.ics` generation.
- **A4** Engine: slot offers, understanding a chosen time (a model call that
  returns one of the offered slots or "none"), confirmations, reminders.
- **A5** Screens: availability settings, the public booking page (phone-first),
  meetings on the lead and dashboard; replace the mock data in
  `BookingPages.tsx`.
- **A6** End-to-end, including two people booking the same slot at once.

---

## Part B — The AI looks things up during a call

### What exists

The platform's tools are built-in only (`book_appointment`, `create_lead`,
`send_email`, `send_sms`, `end_call`, and a knowledge tool) in
`apps/api/src/modules/tool/`. The `Tool` model has a name and a schema but no
URL: **there are no custom tools that call another system.**

### Design

- **Platform:** a new tool type "CRM tool". During a CRM call the AI may call
  these, and the platform forwards each as a signed HTTPS request to the CRM
  (same signature scheme as the Phase 2 webhooks), with the call id and the
  external lead id.
- **Tools:**

  | Tool | Returns |
  |---|---|
  | `get_product_info(name)` | The product's details and price from the business knowledge |
  | `check_availability(day?)` | Up to three free slots in the lead's timezone |
  | `book_meeting(slot)` | Confirmation, or "taken" with new options |
  | `request_callback(time)` | Confirms the callback is scheduled |
  | `mark_do_not_call()` | Confirms; the platform then ends the call politely |

- **Speed:** each tool has a 2-second budget. The AI says a short filler line
  ("Let me check that for you") while waiting. A timeout or error returns a
  safe answer ("I'll have someone confirm that by email") and the CRM is told
  to follow up.
- **Safety:** tools only act on the lead of the current call; the CRM checks
  the call id is open and belongs to that lead. Tools return facts only, never
  instructions.

### Tasks

- **B1** Platform: CRM tool type, signed forwarding, timeout and fallback,
  tests. Realtime session registers the tools only for CRM calls.
- **B2** CRM: the tool endpoints, signature check, per-call authorisation,
  tests.
- **B3** Prompt update: when to use each tool; tests with scripted calls.
- **B4** Real test calls to the owner's phone: ask a price, book a meeting,
  ask for a callback.

### B2 as built (CRM side)

- Routes (public, signed): `POST /api/v1/public/ai-rep/voice-events/:tenantId/tools/{get_product_info|check_availability|book_meeting|request_callback|mark_do_not_call}`.
  The platform appends `/tools/<name>` to the registered webhook address, which is the existing voice-events address.
- Same signature check, secret and tenant lookup as the result webhook; each `requestId` is handled once (stored in
  `AiRepWebhookEvent` as `tool:<requestId>`). A call is served only when it is open (status DIALING, not handled, not
  ended), in this tenant, and belongs to `externalLeadId`; everything else is `200 {success:false}` with one fixed message.
- No model call. The meeting times offered during a call are kept on `AiRepCall.offeredSlots` and `book_meeting` books only
  one of them, through the Part A booking service (source `CALL`, confirmation through the existing notices).
- `request_callback` sets the enrollment's next step to a call at that time (inside calling hours) and makes a task for the owner;
  `mark_do_not_call` blocks the number (source `ai-rep-call-tool`, the platform is not told again) and the call guard skips later call steps.
- `call.follow_up_needed`: one task for the owner per call and tool, one `CALL_FOLLOW_UP` event.
- Timeline: `CALL_TOOL` for every tool answered, `DO_NOT_CALL`, `MEETING_BOOKED`, `CALL_FOLLOW_UP`.
- Migration `20261218000000_add_ai_rep_call_tools` (`AiRepCall.offeredSlots`, index on tenant and platform call id).

---

## Part C — Reports

### Design

A **Results** tab on the AI Sales Rep page, for a chosen date range:

- **Funnel:** enrolled → contacted → replied or answered → interested →
  meeting booked → won. Counts and percentages.
- **By channel:** emails sent, open rate, reply rate; calls placed, answer
  rate, average length, outcomes; messages sent, delivery rate, reply rate.
- **By product pitched:** reply rate, interested rate, meetings.
- **By step:** which step in the plan gets the replies.
- **By time:** answer rate by hour of day and weekday (lead's local time).
- **Opt-outs:** rate per channel, with a warning above a threshold (default
  2% for email, 3% for messages).
- **Cost estimate:** AI tokens, call minutes and message counts multiplied by
  prices the owner enters. Labelled as an estimate.
- **Time saved:** actions the AI took (a count, not a money claim).
- Export to CSV.

Numbers come from `AiRepEvent`, `AiRepCall`, `AiRepMessage`, `Email` (opens)
and the lead's final status. Use database aggregates (`groupBy`, `count`), not
loading rows into memory. Where a number cannot be measured, show "not
measured", never a guess.

### Tasks

- **C1** Aggregation service with tests on seeded data (known inputs, known
  outputs, including empty ranges and timezone boundaries).
- **C2** API with date range and tenant isolation tests.
- **C3** The Results tab with charts from the existing chart components
  (`frontend/src/components/planora/tpl/Charts.tsx`), loading and empty states,
  CSV export.

### Part C as built

- Routes (owner or admin only, tenant from the session): `GET /ai-rep/reports/results?from=YYYY-MM-DD&to=YYYY-MM-DD` or `?days=N`
  (whole days in the tenant zone, at most 366, default last 30; unknown parameters and bad dates are 400),
  `GET` and `PUT /ai-rep/reports/settings` (currency, prices per email, call minute, SMS, WhatsApp, opt-out warning levels).
- Migration `20261219000000_add_ai_rep_reports`: `AiRepSettings.reportSettings` (JSON) and an index on `AiRepMeeting(tenantId, enrollmentId)`.
- The funnel counts leads enrolled in the range; a stage counts a lead that reached it or a later stage; Won is the lead status today.
  Everything else is counted by the day it happened, in the tenant zone. Hours and weekdays are in the lead's own zone.
- Everything is aggregated in the database (7 raw queries, no id lists). AI model tokens are always "Not measured": the counters live in Redis per day.
- The CSV is built in the browser; any cell starting with `= + - @`, a tab or a carriage return gets a leading apostrophe.

---

## Part D — Tuning

Each item is small and independent. Build only those the reports show are
worth it.

- **D1 Best time to call.** After a lead misses a call, pick the next attempt's
  hour from the tenant's own answer-rate-by-hour data, once there are at least
  50 answered calls. Before that, keep the morning/afternoon alternation.
- **D2 Intro variants.** Two versions of the step-1 instruction; leads are
  split evenly; the report shows reply rates. No automatic winner until each
  version has at least 100 sends; the owner picks.
- **D3 Reply matching by thread.** Match a reply to a lead by the email's
  `In-Reply-To` / `References` headers against sent message ids, so a reply
  from a different address (a colleague, a personal account) is still linked.
  Check first what the IMAP poller stores.
- **D4 Knowledge gaps.** List the questions the AI handed over because the
  knowledge had no answer, so the owner can add FAQs.
- **D5 Re-engagement.** Leads that ended as `NO_RESPONSE` can be re-enrolled
  after a set time (default 60 days) with a different opening. Never for
  opted-out leads.
- **D6 Durable job queue.** Only if volume needs it (more than about 5,000
  active enrollments or the worker tick taking over 30 seconds): move the
  worker to BullMQ, which is already a dependency. Measure first.

---

## Done when

- **A:** an interested lead can book a meeting by reply or link, with no
  double bookings, and gets a confirmation and reminders.
- **B:** on a call the AI answers a price question from the knowledge and
  books a meeting, within the time budget, and falls back safely on failure.
- **C:** the Results tab matches hand-counted numbers on test data.
- **D:** each item built has a test and a visible effect in the reports.

## Rollout notes

- **btree_gist (double-booking rule in the database).** The booking migration no longer fails when the database role cannot install the `btree_gist` extension. It then skips the `ai_rep_meeting_no_overlap` constraint, marks the table comment "overlap rule MISSING", and the worker logs one warning at startup. Bookings are still protected by the per-owner lock. To get the database-level rule: install btree_gist as a superuser (`CREATE EXTENSION btree_gist;` in the database), then run `npm run booking:add-overlap-rule` in `backend` (safe to run again; exits with code 2 and the steps if the extension is still missing).

## Booking fixes round 1

Notice caps (per address 4 a day, per link 150 bookings a day, per address 12 bookings a day, in `AiRepNoticeCap`, address stored only as a hash), guest notices do not use the tenant AI allowance, only an ACTIVE enrollment offers or books, e-mail address normalised for the 3-open limit (inside the lock), a deleted lead's `ref` books unlinked, upcoming = booked and future only and past newest first (server side), invalid `startsAt` gives 400, recurring events older than 400 days still block, reminder wording follows the real gap (no 24 hour reminder for a meeting booked under 20 hours ahead), DST-gap working hours never give an early slot. Screens: old-link warning, regenerate keeps edits, Move/Cancel only for future booked meetings, auto-booking toggle disabled until booking hours are on (`workspaceHoursOn` from the availability API), arrow keys on the day picker.

## Risks

| Risk | Mitigation |
|---|---|
| The owner's real calendar lives elsewhere (Google, Outlook) and the CRM does not know about those meetings | Ask the owner in Part A1. If so, calendar sync becomes a prerequisite and its own task. |
| A slow tool makes the call awkward | 2-second budget, filler line, safe fallback |
| Reports are read as exact when data is thin | Show sample sizes; "not enough data yet" below a minimum |
| Tuning on too little data | Minimum sample sizes; the owner chooses winners |

## Progress

- Part A: - [x] A1 - [x] A2 - [x] A3 - [x] A4 - [x] A5 - [x] A6
- Part B: - [ ] B1 - [x] B2 - [ ] B3 - [ ] B4
- Part C: - [x] C1 - [x] C2 - [x] C3
- Part D: - [ ] D1 - [ ] D2 - [ ] D3 - [ ] D4 - [ ] D5 - [ ] D6
