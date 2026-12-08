# AI Sales Rep — plan overview

Status: **plan only, nothing built yet.** Written 9 December 2026.

The AI Sales Rep is a feature of the Zodo Sales CRM. The owner adds a lead, and
the AI works that lead by email, phone call, WhatsApp and SMS until the lead is
interested, says no, or stops answering.

## Documents in this folder

| File | What it covers |
|---|---|
| `README.md` (this file) | The idea, how the pieces fit, the lead's journey, the four phases in short |
| [`AGENT_GUIDE.md`](AGENT_GUIDE.md) | **For the agent doing the build: read first.** Rules, commands, where each kind of code goes, how to test |
| [`PHASE_1_FOUNDATION_EMAIL.md`](PHASE_1_FOUNDATION_EMAIL.md) | The engine, business knowledge, safety rules, dashboard, email autopilot |
| [`PHASE_2_AI_CALLS.md`](PHASE_2_AI_CALLS.md) | Connecting the AI agent platform so the AI phones leads |
| [`PHASE_3_WHATSAPP_SMS.md`](PHASE_3_WHATSAPP_SMS.md) | Two-way WhatsApp and SMS |
| [`PHASE_4_SMARTER.md`](PHASE_4_SMARTER.md) | Meeting booking, live CRM lookups in calls, reports, tuning |
| [`OWNER_CHECKLIST.md`](OWNER_CHECKLIST.md) | What only the owner can arrange, decisions to make, costs, legal, go-live checks |

## The two systems

| System | Repository | Role |
|---|---|---|
| **Sales CRM** | `YoursoftDigitalCanada/Sales-Zodo-CRM` | The **brain**. Holds the leads, the business knowledge, the plan for each lead, the consent rules and the full history. Sends email, WhatsApp and SMS itself. |
| **AI agent platform** | `YoursoftDigitalCanada/ai-agent-platform` | The **voice**. Places the phone call, runs the live AI conversation, records it, writes the transcript and summary. It does what the CRM tells it and reports back. |

The CRM decides *what* happens to a lead and *when*. The platform is only used
for the phone call itself. This keeps one place in charge, so a lead never gets
an email and a call that contradict each other.

```
                       ┌──────────────────────────── Sales CRM ────────────────────────────┐
 Owner adds a lead ──▶ │  AI Sales Rep engine                                              │
                       │   • one plan per lead (product, step, next action, attempts)      │
                       │   • business knowledge (products, prices, FAQs, objections)       │
                       │   • safety rules (opt-outs, quiet hours, daily limits)            │
                       │   • timeline + dashboard                                          │
                       └───┬───────────────┬──────────────────┬────────────────────────────┘
                           │ email         │ WhatsApp / SMS   │ "call this lead" (signed request)
                           ▼               ▼                  ▼
                     user's mailbox     Twilio          AI agent platform ──▶ Twilio voice ──▶ lead's phone
                     (SMTP + IMAP)    Messaging               │
                           │               │                  │ result: outcome, summary,
                           └── replies ────┴── replies ───────┘ transcript, recording
                                         back into the CRM
```

## A lead's journey (once all phases are live)

1. **Assigned.** The owner switches on "AI Sales Rep" for a lead, or an
   automation rule does it when the lead is created.
2. **Checked.** The engine checks the lead can be contacted: it has an email or
   phone number, it is not on a do-not-contact list, and it is not already won
   or lost.
3. **Product chosen.** The AI reads the lead's record and the business
   knowledge and picks the product to pitch.
4. **First contact.** Intro email. In "approve first message" mode the owner
   sees it and approves it; in autopilot it goes out by itself.
5. **Call** (Phase 2). During the lead's working hours the AI phones, pitches
   and tries to book a meeting. No answer leads to a retry at another time.
6. **Message** (Phase 3). A short WhatsApp or SMS after a missed call.
7. **Follow-ups.** More emails, and one or two more calls, spread over about
   two weeks. Each one knows what already happened.
8. **Any reply or answered call** changes the plan:

   | The lead says | The AI does |
   |---|---|
   | Interested / wants a meeting | Hands over to the owner (notification and a high-priority task); books the meeting itself from Phase 4 |
   | Asks a question | Answers from the business knowledge; hands over if it does not know |
   | "Call me Friday" | Schedules that call |
   | Out of office | Waits and tries again later |
   | Not interested | Stops, records the reason |
   | "Stop" / unsubscribe | Stops and blocks that channel for good |

9. **End.** The plan ends as *interested*, *not interested*, *no response* or
   *opted out*. Everything is on the lead's timeline.

## The four phases in short

| Phase | Adds | Owner gets | Needs from the owner |
|---|---|---|---|
| **1. Foundation and email autopilot** | Engine, knowledge page, safety rules, dashboard, reply handling | AI works leads by email and hands over interested ones | Fill in the knowledge page; choose the autonomy mode |
| **2. AI calls** | Link to the agent platform, sales call script, results on the lead, retries and callbacks | AI phones leads; every call has a recording and summary | Twilio number, bigger or separate server, one successful test call |
| **3. WhatsApp and SMS** | Two-way messaging, AI replies, STOP handling | One conversation across all channels | WhatsApp Business approval and message templates |
| **4. Smarter** | Meeting booking, CRM lookups during calls, reports, tuning | Leads arrive as booked meetings; numbers show what works | Calendar and working hours |

Phase 1 comes first because every later phase uses its engine. Phases 2 and 3
can be swapped. Each phase is tested and deployed before the next one starts.

## Rules that apply to every phase

- **The AI only says what the business knowledge says.** No invented prices,
  results, clients or promises. If it does not know, it hands over to a person.
- **Opt-outs are permanent and per channel.** An unsubscribe, a "STOP" or a "do
  not call" is stored and checked before every send or call.
- **Quiet hours.** Nothing is sent or dialled outside the allowed hours in the
  lead's timezone.
- **Limits.** A cap per lead per day, per tenant per day, and a total number of
  attempts per lead.
- **A person can always step in.** Pause, resume, stop or "I'll take over" on
  any lead, and one switch to pause everything.
- **Everything is logged** on the lead's timeline and in the audit log, marked
  as done by the AI.
- **No secrets in commands or code.** Keys live in the server's protected
  environment files.

## Words used in these documents

| Word | Meaning |
|---|---|
| **Engine** | The background job in the CRM that decides and carries out each lead's next step |
| **Enrollment** | One lead's plan: its status, chosen product, current step and next action |
| **Business knowledge** | What the owner tells the AI about the business: products, prices, offers, FAQs, objection answers |
| **Handover** | The AI stops acting on a lead and asks a person to continue |
| **Autonomy mode** | "Approve first message" (a person approves the first email) or "autopilot" (the AI acts alone) |
| **Suppression** | A stored opt-out that blocks a channel for an address or number |
