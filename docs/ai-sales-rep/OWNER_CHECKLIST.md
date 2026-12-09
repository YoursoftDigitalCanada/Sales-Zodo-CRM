# Owner's checklist — what only you can arrange or decide

Part of the [AI Sales Rep plan](README.md). The build can start on Phase 1
without any of this, but each later phase waits on the items listed for it.
Tick items as they are done.

## Do now (these take time)

- [ ] **Change the secrets that were exposed on the server on 6 December.**
  The other app's deploy command showed them in the server's process list:
  the `zodo` server password (also the sudo password), the Twilio auth token,
  and the demo-leads signing key. This matters more now, because the same
  Twilio account will place calls and send messages.
- [ ] **Start WhatsApp Business approval** in Twilio (Meta approves the
  business and each message template; it takes days). Needed for Phase 3.
- [ ] **Ask a lawyer about your calling and messaging rules** (see "Legal").
  Needed before Phases 2 and 3 contact real leads.
- [ ] **Decide the server plan** (see "Servers"). Needed for Phase 2.

## Decisions

| Decision | Options | Recommendation |
|---|---|---|
| **Autonomy mode** | "Approve first message" or "Autopilot" | Start with "approve first message"; move to autopilot after a week of reading what it sends |
| **Who the AI emails as** | The lead's assigned owner's mailbox | Keep; make sure each owner's mailbox is connected |
| **Personal email addresses** (gmail and similar) | Skip (today's rule for cold sequences) or allow | Allow only for leads who contacted you first |
| **New leads assigned automatically?** | All new leads, by rule (e.g. by source), or by hand | By hand at first, then by rule |
| **Countries to call and message** | Canada, India, others | Start with one country |
| **Does the AI say it is an AI on calls?** | Yes / no | **Yes.** It is honest, and several places require it |
| **Voicemail** | Hang up, or leave a short message | Hang up at first |
| **Messaging without recorded consent** | Not allowed (default) or allowed | Not allowed |
| **Phase order** | Calls then messaging, or messaging then calls | Whichever channel your leads answer more |

## Phase 1 — email autopilot

- [ ] Fill in the **business knowledge**: a 2–3 sentence pitch; each product
  with what it is, who it is for and its price or price range; current offers;
  the 10–20 questions leads ask most, with your answers; common objections and
  your answers; what you want leads to do next (for example "a 15-minute
  call"); topics the AI must never discuss (discounts, contracts, legal).
- [ ] Make sure every lead owner's **mailbox is connected** in the CRM and can
  send and receive.
- [ ] Give each lead a **timezone** where it differs from yours.
- [ ] Have a **database backup** taken before the deploy (this release changes
  the database).
- [ ] Add a few **test leads with your own email addresses** and act as the
  lead: reply interested, ask a question, say no, unsubscribe.

## Phase 2 — AI calls

- [ ] **One successful live test call** on the agent platform as it is today.
  Listen for voice quality and delay. If it is not good enough, calls wait.
- [ ] A **server for the agent platform** with a public HTTPS address.
- [ ] A **Twilio phone number** that can call your target country, with your
  business name registered where the country requires it (caller ID
  registration reduces "spam likely" labels).
- [ ] An **OpenAI account with Realtime API access** and a spending limit.
- [ ] Storage for recordings (S3-compatible). Decide **how long recordings are
  kept** (for example 90 days).
- [ ] Choose the AI's **voice, language and opening line**.
- [ ] **Listen to every recording** in the first week.

## Phase 3 — WhatsApp and SMS

- [ ] WhatsApp sender **approved**, and the three templates (intro, missed
  call, follow-up) **approved by Meta**.
- [ ] A Twilio number or messaging service for **SMS** in your target country.
  India: DLT registration and approved templates. United States: 10DLC
  registration.
- [ ] Decide how you record **consent** (web form tick box, said on a call,
  written request).
- [ ] Test on your own phone: template, a reply, STOP, START.

## Phase 4 — smarter

- [ ] Your **working hours and meeting length** for bookings.
- [ ] Tell us **where your real calendar lives**. If it is Google or Outlook
  and not the CRM, syncing it becomes part of the work.
- [ ] The **prices you pay** (per call minute, per message, per AI usage) for
  the cost estimate.

## Legal (not legal advice: confirm with a lawyer)

The rules depend on the country of the person you contact.

| Topic | Canada | India |
|---|---|---|
| Email | CASL: consent (express or implied, for example an existing business relationship or a published business address used for a relevant message), sender identity, and a working unsubscribe that is honoured within 10 business days | No single anti-spam law like CASL; follow good practice and honour opt-outs |
| Calls | The National Do Not Call List and telemarketing rules apply to unsolicited calls; calls using automated voices have stricter rules; calling hours are limited | TRAI rules: the DND registry, and commercial calls must come from registered numbers |
| SMS / WhatsApp | CASL applies to commercial electronic messages | TRAI DLT registration and approved templates for commercial SMS; WhatsApp needs opt-in under Meta's policy |
| Recording calls | Tell the person the call is recorded | Tell the person the call is recorded |

Questions to take to the lawyer:

1. Do my leads count as having consented, for each channel? (Leads who filled
   in my form are different from leads I found myself.)
2. Can an AI voice call business numbers I found publicly, in each country?
3. What must the AI say at the start of a call?
4. How long may I keep recordings and transcripts?

Whatever the answers, the system always: identifies the business, honours
opt-outs on every channel, stays inside calling hours, and keeps a record of
every contact.

## Running costs (you will pay these directly)

| Item | Charged by | Driven by |
|---|---|---|
| AI writing and reply handling | OpenAI | Number of emails and replies (small) |
| AI voice | OpenAI Realtime | Minutes on calls (the largest AI cost) |
| Phone calls | Twilio | Minutes, destination country |
| Phone number | Twilio | Monthly |
| SMS | Twilio | Per message segment, destination country |
| WhatsApp | Twilio + Meta | Per conversation or template, by country |
| Recording storage | Storage provider | Hours of audio kept |
| Server for the agent platform | Hosting provider | Monthly |

Prices change, so no figures are given here. Before each phase goes live, set a
daily maximum in the settings and a spending limit in each provider's account.

## Servers

- The current server has 3.8 GB of memory and runs four products. On
  6 December it ran out of memory during a deploy, and earlier that day the
  disk was full.
- The AI agent platform is **stopped** there for now (files and code are kept).
- For Phase 1 the current server is enough: the engine's background work is
  light.
- For Phase 2 the agent platform needs to run reliably during calls. Options:
  a separate server for it, or a larger shared server (8 GB or more). Live
  voice should not share a machine that sometimes runs out of memory.
- Building the apps on GitHub instead of on the server would stop deploys from
  using the server's memory. This is a separate improvement worth doing.

## Go-live checks (each phase)

- [ ] All automated tests pass; the end-to-end check in the phase document was
  done and its result written down.
- [ ] Database backup taken (when the phase changes the database).
- [ ] Deployed with the new feature **off**.
- [ ] Switched on for your own test leads first.
- [ ] Daily limits set low.
- [ ] You know where the **pause everything** switch is.
- [ ] After a week: limits raised only if the emails, calls and messages you
  reviewed were good and the opt-out rate is low.
