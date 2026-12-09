/**
 * AI Sales Rep Phase 4 B2: the tools the AI uses during a live call, over HTTP against a real database.
 * Signature (missing, wrong, expired, other tenant), replay, per-call authorisation (other tenant, other lead, closed
 * call, unknown call), every tool's happy path and refusals, concurrent booking of one time, the follow-up event, and
 * the speed of each tool with 40,000 leads, enrollments and calls in the database.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import express from 'express';
import crypto, { randomUUID } from 'crypto';
import type { AddressInfo } from 'net';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;
const SECRET = 'whsec_calltools_test_secret_value';

d('AI call tools (P4 B2)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const { voiceEventsPublicRoutes } = require('../../src/modules/ai-rep/voice/voice-events.public-routes');
  const { signVoiceEvent, processVoiceEvent } = require('../../src/modules/ai-rep/voice/voice-webhook');
  const { saveConnection } = require('../../src/modules/ai-rep/voice/voice-connection');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const { setMeetingHooks } = require('../../src/modules/ai-rep/booking/booking.hooks');
  /* eslint-enable @typescript-eslint/no-var-requires */
  jest.setTimeout(180_000);

  const owners: SeededOwner[] = [];
  let server: any;
  let base = '';
  const booked = jest.fn();

  beforeAll(async () => {
    const app = express();
    app.use('/api/v1/public/ai-rep/voice-events', express.raw({ type: () => true, limit: '2mb' }));
    app.use('/api/v1/public', voiceEventsPublicRoutes);
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    app.use((err: any, _req: any, res: any, _next: any) => res.status(500).json({ success: false, message: err.message }));
    server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/public/ai-rep/voice-events`;
    setMeetingHooks({ booked: async (m: any) => { booked(m); } });
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    for (const o of owners) {
      await prisma.aiRepWebhookEvent.deleteMany({ where: { tenantId: o.tenantId } });
      await prisma.lead.deleteMany({ where: { tenantId: o.tenantId } }); // calls and enrollments go with the leads
    }
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  beforeEach(() => booked.mockClear());

  const KNOWLEDGE = {
    pitch: 'We keep websites fast.',
    products: [
      { name: 'Growth plan', description: 'Monthly site care for growing shops', price: '$49 per month', benefits: ['5 users', 'email support'] },
      { name: 'Starter <b>kit</b>', description: 'One-off setup', idealFor: 'New businesses' },
      { name: 'Enterprise Support', description: 'Round the clock help', price: '$499 per month' },
    ],
    callToAction: 'a 15-minute call',
  };

  async function world(o: { settings?: Record<string, unknown>; availability?: Record<string, unknown> | false; lead?: Record<string, unknown> } = {}) {
    const owner = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(owner);
    const t = owner.tenantId;
    await prisma.aiRepSettings.create({
      data: {
        tenantId: t, enabled: true, bookingEnabled: true, knowledge: KNOWLEDGE, callsEnabled: true, voiceAgentId: 'agent-1', updatedByUserId: owner.userId,
        quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], callStart: '00:00', callEnd: '23:59', callDays: [0, 1, 2, 3, 4, 5, 6],
        ...(o.settings ?? {}),
      },
    });
    await saveConnection(t, { baseUrl: 'https://voice.calltools.example', apiKey: 'zk_calltools_key_123456', webhookSecret: SECRET });
    if (o.availability !== false) {
      await avail.updateAvailability(t, owner.userId, { enabled: true, workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00', minNoticeHours: 1, bufferMinutes: 0, ...(o.availability ?? {}) });
    }
    return { owner, ...(await person(owner)) };
  }
  type W = Awaited<ReturnType<typeof world>>;

  /** One more lead of the same owner, with an enrollment and an open call. */
  async function person(owner: SeededOwner, over: Record<string, unknown> = {}) {
    const n = crypto.randomInt(1_000_000);
    const lead = await prisma.lead.create({
      data: { tenantId: owner.tenantId, firstName: 'Pri', lastName: `Shah${n}`, companyName: 'Shah Dental', email: `pri${n}@calltools-qa.invalid`, phone: `+1416555${String(n).padStart(4, '0').slice(-4)}`, status: 'CONTACTED', timezone: 'America/Toronto', country: 'Canada', ...over },
    });
    const enrollment = await prisma.aiRepEnrollment.create({
      data: { tenantId: owner.tenantId, leadId: lead.id, ownerUserId: owner.userId, ownerEmployeeId: owner.employeeId, status: 'ACTIVE', nextActionType: 'CALL', nextActionAt: new Date(Date.now() + 3_600_000), startedAt: new Date(Date.now() - 86_400_000) },
    });
    const call = await openCall(owner.tenantId, enrollment.id, lead.id);
    return { tenantId: owner.tenantId, lead, enrollment, call };
  }
  const openCall = (tenantId: string, enrollmentId: string, leadId: string, over: Record<string, unknown> = {}) =>
    prisma.aiRepCall.create({
      data: { tenantId, enrollmentId, leadId, attempt: 1, idempotencyKey: `k-${randomUUID()}`, platformCallId: `plat-${randomUUID().slice(0, 10)}`, toNumber: `+1416555${crypto.randomInt(1000, 9999)}`, status: 'DIALING', ...over },
    });

  interface Sent { status: number; body: any; text: string }
  /** A signed tool request exactly as the platform sends it. */
  async function tool(w: { tenantId: string; lead: any; call: any }, name: string, args: Record<string, unknown> = {}, over: { secret?: string; tenantInUrl?: string; callId?: string; leadId?: string; requestId?: string; ts?: number; headers?: Record<string, string>; rawBody?: string } = {}): Promise<Sent> {
    const requestId = over.requestId ?? randomUUID();
    const raw = over.rawBody ?? JSON.stringify({ tool: name, callId: over.callId ?? w.call.platformCallId, externalLeadId: over.leadId ?? w.lead.id, arguments: args, requestId, sentAt: new Date().toISOString() });
    const ts = over.ts ?? Math.floor(Date.now() / 1000);
    const res = await fetch(`${base}/${over.tenantInUrl ?? w.tenantId}/tools/${name}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-tool': name, 'x-agent-event-id': requestId, 'x-agent-signature': signVoiceEvent(over.secret ?? SECRET, ts, raw), ...(over.headers ?? {}) },
      body: raw,
    });
    const text = await res.text();
    let body: any = null;
    try { body = JSON.parse(text); } catch { body = text; }
    return { status: res.status, body, text };
  }
  const events = (w: { tenantId: string }, type?: string) => prisma.aiRepEvent.findMany({ where: { tenantId: w.tenantId, ...(type ? { type } : {}) }, orderBy: { createdAt: 'asc' } });
  const tasks = (w: { tenantId: string }) => prisma.task.findMany({ where: { tenantId: w.tenantId } });
  const NOT_THIS_CALL = 'I cannot do that for this call.';

  // ------------------------------------------------------------------------------------------------------------
  describe('signature, replay and the shape of an answer', () => {
    it('refuses a missing, wrong, expired or foreign signature before doing anything', async () => {
      const w = await world();
      const other = await world();
      const body = { tool: 'get_product_info', callId: w.call.platformCallId, externalLeadId: w.lead.id, arguments: { name: 'Growth' }, requestId: randomUUID() };
      const raw = JSON.stringify(body);
      const post = (headers: Record<string, string>) => fetch(`${base}/${w.tenantId}/tools/get_product_info`, { method: 'POST', headers: { 'x-agent-tool': 'get_product_info', 'x-agent-event-id': body.requestId, ...headers }, body: raw });
      expect((await post({})).status).toBe(401);
      expect((await post({ 'x-agent-signature': 't=1,v1=abc' })).status).toBe(401);
      expect((await tool(w, 'get_product_info', { name: 'Growth' }, { secret: 'whsec_not_the_secret_at_all_xx' })).status).toBe(401);
      expect((await tool(w, 'get_product_info', { name: 'Growth' }, { ts: Math.floor(Date.now() / 1000) - 400 })).status).toBe(401);
      // The signature of ANOTHER tenant's secret on this tenant's address.
      await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: other.tenantId } });
      await saveConnection(other.tenantId, { baseUrl: 'https://voice.calltools.example', apiKey: 'zk_calltools_key_123456', webhookSecret: 'whsec_the_other_tenants_secret_value' });
      expect((await tool(w, 'get_product_info', { name: 'Growth' }, { secret: 'whsec_the_other_tenants_secret_value' })).status).toBe(401);
      // A tenant without a connection (no secret) is the same 401, and an unknown tenant too.
      expect((await tool(w, 'get_product_info', { name: 'Growth' }, { tenantInUrl: randomUUID() })).status).toBe(401);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: w.tenantId } })).toBe(0);
    });

    it('a tampered body fails the signature (it covers the exact bytes)', async () => {
      const w = await world();
      const requestId = randomUUID();
      const raw = JSON.stringify({ tool: 'mark_do_not_call', callId: w.call.platformCallId, externalLeadId: w.lead.id, arguments: {}, requestId });
      const ts = Math.floor(Date.now() / 1000);
      const res = await fetch(`${base}/${w.tenantId}/tools/mark_do_not_call`, { method: 'POST', headers: { 'x-agent-tool': 'mark_do_not_call', 'x-agent-event-id': requestId, 'x-agent-signature': signVoiceEvent(SECRET, ts, raw) }, body: raw.replace('{}', '{ }') });
      expect(res.status).toBe(401);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId } })).toBe(0);
    });

    it('an unknown tool is 404; a body that does not match its headers or the address is 400', async () => {
      const w = await world();
      expect((await tool(w, 'delete_everything')).status).toBe(404);
      expect((await tool(w, 'get_product_info', { name: 'x' }, { headers: { 'x-agent-tool': 'book_meeting' } })).status).toBe(400);
      expect((await tool(w, 'get_product_info', { name: 'x' }, { headers: { 'x-agent-event-id': 'another-id' } })).status).toBe(400);
      expect((await tool(w, 'get_product_info', { name: 'x' }, { rawBody: JSON.stringify({ tool: 'book_meeting', callId: 'c', externalLeadId: 'l', requestId: 'r' }), requestId: 'r' })).status).toBe(400);
      expect((await tool(w, 'get_product_info', { name: 'x' }, { rawBody: 'not json' })).status).toBe(400);
      expect((await tool(w, 'get_product_info', { name: 'x' }, { rawBody: JSON.stringify({ tool: 'get_product_info' }) })).status).toBe(400);
    });

    it('a repeated request id is never run twice', async () => {
      const w = await world();
      const requestId = randomUUID();
      const first = await tool(w, 'request_callback', { time: 'tomorrow at 3pm' }, { requestId });
      expect(first.body.success).toBe(true);
      const again = await tool(w, 'request_callback', { time: 'tomorrow at 3pm' }, { requestId });
      expect(again.status).toBe(200);
      expect(again.body).toEqual({ success: false, message: 'That request was already handled.' });
      expect(await tasks(w)).toHaveLength(1);
      expect(await events(w, 'CALL_TOOL')).toHaveLength(1);
    });

    it('every answer is 200 JSON with success, a 1-240 character plain message and small flat data', async () => {
      const w = await world();
      const answers: Sent[] = [];
      answers.push(await tool(w, 'get_product_info', { name: 'Growth' }));
      answers.push(await tool(w, 'get_product_info', { name: 'nothing like it' }));
      answers.push(await tool(w, 'check_availability', {}));
      answers.push(await tool(w, 'book_meeting', { slot: 'whenever' }));
      answers.push(await tool(w, 'request_callback', { time: 'tomorrow at 3pm' }));
      answers.push(await tool(w, 'mark_do_not_call', {}));
      for (const a of answers) {
        expect(a.status).toBe(200);
        expect(typeof a.body.success).toBe('boolean');
        expect(a.body.message.length).toBeGreaterThanOrEqual(1);
        expect(a.body.message.length).toBeLessThanOrEqual(240);
        expect(a.text.length).toBeLessThan(16 * 1024);
        expect(a.body.message).not.toMatch(/[<>{}[\]`]/);
        if (a.body.data) expect(JSON.stringify(a.body.data).length).toBeLessThanOrEqual(2000);
      }
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('per-call authorisation: only an open call of this tenant for this lead gets anything', () => {
    it('another tenant, another lead, an unknown call and a closed call all get the same refusal and no data', async () => {
      const a = await world();
      const b = await world();
      const strangerLead = (await person(a.owner)).lead;
      const closed = await person(a.owner);
      await prisma.aiRepCall.update({ where: { id: closed.call.id }, data: { status: 'COMPLETED', endedAt: new Date(), resultHandledAt: new Date() } });
      const handledOnly = await person(a.owner);
      await prisma.aiRepCall.update({ where: { id: handledOnly.call.id }, data: { resultHandledAt: new Date() } });
      const ended = await person(a.owner);
      await prisma.aiRepCall.update({ where: { id: ended.call.id }, data: { endedAt: new Date() } });

      const attempts: Sent[] = [
        // tenant B's valid signature, tenant A's call and lead
        await tool({ tenantId: b.tenantId, lead: a.lead, call: a.call }, 'get_product_info', { name: 'Growth' }),
        // tenant A, the call of lead A but the id of another lead of the same tenant
        await tool(a, 'get_product_info', { name: 'Growth' }, { leadId: strangerLead.id }),
        // an unknown call id
        await tool(a, 'get_product_info', { name: 'Growth' }, { callId: 'plat-does-not-exist' }),
        // closed in the three ways a call can be closed
        await tool(closed, 'get_product_info', { name: 'Growth' }),
        await tool(handledOnly, 'get_product_info', { name: 'Growth' }),
        await tool(ended, 'get_product_info', { name: 'Growth' }),
        // the other tenant's lead id against this tenant's call
        await tool(a, 'check_availability', {}, { leadId: b.lead.id }),
      ];
      for (const r of attempts) {
        expect(r.status).toBe(200);
        expect(r.body).toEqual({ success: false, message: NOT_THIS_CALL });
        expect(r.text).not.toMatch(/Growth|\$49|calltools-qa/);
      }
      // Nothing was written for any of them.
      for (const t of [a, b]) expect(await events(t)).toHaveLength(0);
    });

    it('the state-changing tools refuse too: no meeting and no callback for a closed or foreign call; an opt-out is honoured for a closed call of this lead, never for a foreign one', async () => {
      const a = await world();
      const b = await world();
      const closed = await person(a.owner);
      await prisma.aiRepCall.update({ where: { id: closed.call.id }, data: { status: 'FAILED', endedAt: new Date(), resultHandledAt: new Date() } });
      for (const [name, args] of [['book_meeting', { slot: '2030-01-01T10:00:00-05:00' }], ['request_callback', { time: 'tomorrow at 3pm' }], ['mark_do_not_call', {}]] as const) {
        // An opt-out is never lost: a closed call of this tenant and lead still records it (round 3).
        if (name === 'mark_do_not_call') expect((await tool(closed, name, args as any)).body).toMatchObject({ success: true });
        else expect((await tool(closed, name, args as any)).body).toEqual({ success: false, message: NOT_THIS_CALL });
        expect((await tool({ tenantId: b.tenantId, lead: a.lead, call: a.call }, name, args as any)).body).toEqual({ success: false, message: NOT_THIS_CALL });
      }
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.tenantId } })).toBe(1);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: b.tenantId } })).toBe(0);
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: { in: [a.tenantId, b.tenantId] } } })).toBe(0);
      expect(await tasks(a)).toHaveLength(0);
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('get_product_info', () => {
    it('answers from the tenant knowledge: the details, the price and what is included', async () => {
      const w = await world();
      const r = await tool(w, 'get_product_info', { name: 'growth plan' });
      expect(r.body.success).toBe(true);
      expect(r.body.message).toContain('$49 per month');
      expect(r.body.data).toEqual({ name: 'Growth plan', description: 'Monthly site care for growing shops', price: '$49 per month', includes: ['5 users', 'email support'] });
      expect((await tool(w, 'get_product_info', { name: 'Growth' })).body.data.name).toBe('Growth plan'); // part of the name
      expect((await tool(w, 'get_product_info', { name: 'the enterprise support package' })).body.data.name).toBe('Enterprise Support'); // shared words
      const ev = await events(w, 'CALL_TOOL');
      expect(ev).toHaveLength(3);
      expect(ev[0].metadata).toMatchObject({ tool: 'get_product_info', success: true, callId: w.call.id });
      expect(ev[0].channel).toBe('CALL');
    });

    it('an unknown product, a product with no price, and markup in a name', async () => {
      const w = await world();
      expect((await tool(w, 'get_product_info', { name: 'Quantum toaster' })).body).toEqual({ success: false, message: 'I do not have that product.' });
      const noPrice = await tool(w, 'get_product_info', { name: 'Starter kit' });
      expect(noPrice.body.success).toBe(true);
      expect(noPrice.body.message).toContain('no price on file');
      expect(noPrice.body.data.price).toBeUndefined();
      expect(noPrice.text).not.toMatch(/[<>]/); // the "<b>" in the stored name is cleaned
      expect(noPrice.body.data.name).toBe('Starter b kit /b');
    });

    it('bad arguments are a refusal, not an error', async () => {
      const w = await world();
      for (const args of [{}, { name: '' }, { name: 'x'.repeat(121) }, { name: 5 }]) {
        expect((await tool(w, 'get_product_info', args as any)).body).toEqual({ success: false, message: 'I did not understand that request.' });
      }
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('check_availability and book_meeting', () => {
    it('offers up to three free times in the lead timezone, with an offset the AI sends back unchanged', async () => {
      const w = await world();
      const r = await tool(w, 'check_availability', {});
      expect(r.body.success).toBe(true);
      expect(r.body.data.timezone).toBe('America/Toronto');
      const slots = r.body.data.slots;
      expect(slots.length).toBeGreaterThanOrEqual(1);
      expect(slots.length).toBeLessThanOrEqual(3);
      for (const s of slots) {
        expect(s.slot).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-0[45]:00$/);
        expect(s.label).toMatch(/ at \d{1,2}:\d{2} (AM|PM)$/);
        expect(new Date(s.slot).getTime()).toBeGreaterThan(Date.now());
      }
      const stored = (await prisma.aiRepCall.findUnique({ where: { id: w.call.id } })).offeredSlots;
      expect(stored.map((o: any) => new Date(o.startsAt).getTime()).sort()).toEqual(slots.map((s: any) => new Date(s.slot).getTime()).sort());
    });

    it('a named day gives that day; a day with nothing free falls back to the next openings', async () => {
      const w = await world({ availability: { workingDays: [1, 2, 3, 4, 5] } });
      // The next Saturday: the owner does not work, so it falls back.
      const sat = new Date(Date.now() + ((6 - new Date().getUTCDay() + 7) % 7 || 7) * 86_400_000).toISOString().slice(0, 10);
      const r = await tool(w, 'check_availability', { day: sat });
      expect(r.body.success).toBe(true);
      expect(r.body.message).toContain('Nothing is free that day');
      const tomorrowOrLater = await tool(w, 'check_availability', { day: 'next Tuesday' });
      expect(tomorrowOrLater.body.success).toBe(true);
    });

    it('says plainly when booking is not set up or there is no time', async () => {
      const off = await world({ settings: { bookingEnabled: false } });
      expect((await tool(off, 'check_availability', {})).body.success).toBe(false);
      expect((await tool(off, 'book_meeting', { slot: '2030-01-01T10:00:00-05:00' })).body.message).toMatch(/Booking is not set up/);
      const noAvail = await world({ availability: false });
      expect((await tool(noAvail, 'check_availability', {})).body.success).toBe(false);
      const full = await world({ availability: { maxDaysAhead: 1, startTime: '00:00', endTime: '00:30', meetingMinutes: 30, minNoticeHours: 336 } });
      expect((await tool(full, 'check_availability', {})).body.message).toMatch(/no free times/);
    });

    it('books a time this call was offered: a meeting, the confirmation hook, the enrollment, the timeline', async () => {
      const w = await world();
      const offer = (await tool(w, 'check_availability', {})).body.data.slots[0];
      const r = await tool(w, 'book_meeting', { slot: offer.slot });
      expect(r.body.success).toBe(true);
      expect(r.body.message).toContain('Booked for');
      expect(r.body.data).toEqual({ when: offer.slot });
      const meeting = await prisma.aiRepMeeting.findFirst({ where: { tenantId: w.tenantId } });
      expect(meeting).toMatchObject({ status: 'BOOKED', source: 'CALL', leadId: w.lead.id, ownerUserId: w.owner.userId, channel: 'EMAIL', guestEmail: w.lead.email });
      expect(meeting.startsAt.toISOString()).toBe(new Date(offer.slot).toISOString());
      expect(await prisma.calendarEvent.count({ where: { id: meeting.calendarEventId } })).toBe(1);
      expect(booked).toHaveBeenCalledTimes(1); // the existing confirmation path
      expect(booked.mock.calls[0][0].id).toBe(meeting.id);
      const enrollment = await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } });
      expect(enrollment).toMatchObject({ status: 'COMPLETED', outcome: 'MEETING_BOOKED' });
      expect(await events(w, 'MEETING_BOOKED')).toHaveLength(1);
      expect((await prisma.lead.findUnique({ where: { id: w.lead.id } })).temperature).toBe('HOT');
      // The booked time is no longer on the call's list.
      const left = (await prisma.aiRepCall.findUnique({ where: { id: w.call.id } })).offeredSlots;
      expect(left.map((o: any) => o.startsAt)).not.toContain(new Date(offer.slot).toISOString());
      // Asking again (a new request id) is not a second meeting.
      const again = await tool(w, 'book_meeting', { slot: offer.slot });
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: w.tenantId } })).toBe(1);
      expect(again.body.success).toBe(false); // no longer offered
    });

    it('refuses a time that was never offered on this call, a bad value, and another call\'s offer', async () => {
      const w = await world();
      const free = (await tool(w, 'check_availability', {})).body.data.slots;
      const other = await person(w.owner);
      const otherOffer = (await tool({ tenantId: w.tenantId, lead: other.lead, call: other.call }, 'check_availability', {})).body.data.slots;
      // A free time the AI made up (an hour after an offered one), a time offered to somebody else's call, text and a wrong format.
      const madeUp = new Date(new Date(free[0].slot).getTime() + 5 * 3_600_000).toISOString();
      const notOffered = otherOffer.find((s: any) => !free.some((f: any) => f.slot === s.slot));
      for (const slot of [madeUp, '2030-01-01T10:00:00-05:00', 'tomorrow at 3pm', '2026-12-14T10:00', 'x'.repeat(81), ...(notOffered ? [notOffered.slot] : [])]) {
        const r = await tool(w, 'book_meeting', { slot });
        expect(r.status).toBe(200);
        expect(r.body.success).toBe(false);
      }
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: w.tenantId } })).toBe(0);
    });

    it('a time taken in the meantime is "taken" with new options, and is not double booked', async () => {
      const w = await world();
      const free = (await tool(w, 'check_availability', {})).body.data.slots;
      const rival = await person(w.owner);
      // The owner books the first offered time through the booking service before the lead decides.
      const { bookMeeting } = require('../../src/modules/ai-rep/booking/booking.service');
      const taken = await bookMeeting({ tenantId: w.tenantId, ownerUserId: w.owner.userId, startsAt: new Date(free[0].slot), guest: { name: 'Someone', email: 'x@calltools-qa.invalid' }, source: 'OWNER', leadId: rival.lead.id });
      expect(taken.status).toBe('booked');
      const r = await tool(w, 'book_meeting', { slot: free[0].slot });
      expect(r.body.success).toBe(false);
      expect(r.body.message).toBe('That slot was just taken.');
      expect(r.body.data.slots.length).toBeGreaterThanOrEqual(1);
      expect(r.body.data.slots.map((s: any) => s.slot)).not.toContain(free[0].slot);
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: w.tenantId, status: 'BOOKED' } })).toBe(1);
      // The new options can be booked on the same call.
      const next = await tool(w, 'book_meeting', { slot: r.body.data.slots[0].slot });
      expect(next.body.success).toBe(true);
    });

    it('two calls booking the same offered time at once: exactly one wins, the other gets new options', async () => {
      const w = await world();
      const second = await person(w.owner);
      const s2 = { tenantId: w.tenantId, lead: second.lead, call: second.call };
      const offer1 = (await tool(w, 'check_availability', {})).body.data.slots;
      const offer2 = (await tool(s2, 'check_availability', {})).body.data.slots;
      expect(offer1[0].slot).toBe(offer2[0].slot); // the same first free time
      const results = await Promise.all([tool(w, 'book_meeting', { slot: offer1[0].slot }), tool(s2, 'book_meeting', { slot: offer1[0].slot })]);
      expect(results.filter((r) => r.body.success)).toHaveLength(1);
      const loser = results.find((r) => !r.body.success)!;
      expect(loser.body.message).toBe('That slot was just taken.');
      expect(loser.body.data.slots.length).toBeGreaterThanOrEqual(1);
      expect(await prisma.aiRepMeeting.count({ where: { tenantId: w.tenantId, status: 'BOOKED' } })).toBe(1);
    });

    it('a lead with no email is still booked (someone confirms), a repeat of the same request id books once', async () => {
      const w = await world();
      const noEmail = await person(w.owner, { email: null });
      const c = { tenantId: w.tenantId, lead: noEmail.lead, call: noEmail.call };
      const offer = (await tool(c, 'check_availability', {})).body.data.slots[0];
      const requestId = randomUUID();
      const [a, b] = await Promise.all([tool(c, 'book_meeting', { slot: offer.slot }, { requestId }), tool(c, 'book_meeting', { slot: offer.slot }, { requestId })]);
      expect([a.body.success, b.body.success].sort()).toEqual([false, true]);
      const rows = await prisma.aiRepMeeting.findMany({ where: { tenantId: w.tenantId, leadId: noEmail.lead.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0].channel).toBeNull();
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('request_callback', () => {
    it('schedules the callback in the lead timezone, pauses the AI until then and tells the owner with a task', async () => {
      const w = await world();
      const r = await tool(w, 'request_callback', { time: 'tomorrow at 3pm' });
      expect(r.body.success).toBe(true);
      expect(r.body.message).toMatch(/^A callback is scheduled for .* at 3:00 PM\./);
      const call = await prisma.aiRepCall.findUnique({ where: { id: w.call.id } });
      const enrollment = await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } });
      expect(call.callbackAt).toBeTruthy();
      expect(enrollment.nextActionType).toBe('CALL');
      expect(enrollment.nextActionAt.toISOString()).toBe(call.callbackAt.toISOString());
      expect(new Date(r.body.data.when).toISOString()).toBe(call.callbackAt.toISOString());
      expect(r.body.data.when).toMatch(/T15:00:00-0[45]:00$/);
      const t = await tasks(w);
      expect(t).toHaveLength(1);
      expect(t[0].title).toBe('Call back Pri Shah' + w.lead.lastName.replace('Shah', ''));
      expect(t[0].leadId).toBe(w.lead.id);
      expect(new Date(t[0].dueDate).toISOString()).toBe(call.callbackAt.toISOString());
    });

    it('a time it cannot read is a plain refusal that changes nothing; asking twice for the same time makes one task', async () => {
      const w = await world();
      const before = await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } });
      for (const time of ['whenever you like', 'yesterday', '25:99']) {
        const r = await tool(w, 'request_callback', { time });
        expect(r.body.success).toBe(false);
        expect(r.body.message).toMatch(/could not understand that time/);
      }
      const after = await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } });
      expect(after.nextActionAt?.toISOString()).toBe(before.nextActionAt?.toISOString());
      expect(await tasks(w)).toHaveLength(0);
      await tool(w, 'request_callback', { time: 'tomorrow at 3pm' });
      await tool(w, 'request_callback', { time: 'Tomorrow 3 PM' });
      expect(await tasks(w)).toHaveLength(1);
    });

    it('a time outside the calling hours moves to the next opening and says so', async () => {
      const w = await world({ settings: { callStart: '09:00', callEnd: '17:00' } });
      const r = await tool(w, 'request_callback', { time: 'tomorrow at 11pm' });
      expect(r.body.success).toBe(true);
      expect(r.body.message).toContain('That is the next time we call.');
      expect(r.body.data.when).toMatch(/T09:00:00-0[45]:00$/);
    });

    it('a stopped enrollment keeps its state (the task is still made)', async () => {
      const w = await world();
      await prisma.aiRepEnrollment.update({ where: { id: w.enrollment.id }, data: { status: 'STOPPED', nextActionAt: null, nextActionType: null } });
      const r = await tool(w, 'request_callback', { time: 'tomorrow at 3pm' });
      expect(r.body.success).toBe(true);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } })).status).toBe('STOPPED');
      expect(await tasks(w)).toHaveLength(1);
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('mark_do_not_call', () => {
    it('blocks the number for calls, once, whatever the AI sent as arguments; emails are not stopped', async () => {
      const w = await world();
      const first = await tool(w, 'mark_do_not_call', {});
      expect(first.body).toEqual({ success: true, message: 'Noted. You will not be called again.' });
      const rows = await prisma.aiRepSuppression.findMany({ where: { tenantId: w.tenantId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ channel: 'PHONE', value: w.call.toNumber, reason: 'DO_NOT_CALL', source: 'ai-rep-call-tool' });
      expect(rows[0].platformNotifiedAt).toBeTruthy(); // the platform wrote its own list first: it is not told again
      await tool(w, 'mark_do_not_call', { anything: 'else', callId: 'x' }); // a second request, extra fields ignored
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId } })).toBe(1);
      expect(await events(w, 'DO_NOT_CALL')).toHaveLength(1);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } })).status).toBe('ACTIVE');
      // The plan's call step is now skipped by the call guard.
      const { checkCall } = require('../../src/modules/ai-rep/ai-rep.guard');
      const { getSettings } = require('../../src/modules/ai-rep/ai-rep.settings');
      const settings = await getSettings(w.tenantId);
      const verdict = await checkCall({ ...settings, enabled: true }, { ...(await prisma.aiRepEnrollment.findUnique({ where: { id: w.enrollment.id } })) }, { ...w.lead, phone: w.call.toNumber, country: 'Canada', timezone: 'America/Toronto' }, new Date());
      expect(JSON.stringify(verdict)).toMatch(/do-not-call/);
    });

    it('is idempotent with a number that was already blocked by hand (the row is kept as it was)', async () => {
      const w = await world();
      await prisma.aiRepSuppression.create({ data: { tenantId: w.tenantId, channel: 'PHONE', value: w.call.toNumber, reason: 'MANUAL', source: 'user' } });
      expect((await tool(w, 'mark_do_not_call', {})).body.success).toBe(true);
      const rows = await prisma.aiRepSuppression.findMany({ where: { tenantId: w.tenantId } });
      expect(rows).toHaveLength(1);
      expect(rows[0].reason).toBe('MANUAL');
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('call.follow_up_needed', () => {
    const followUp = (w: W, tool_: string, over: Record<string, unknown> = {}) => ({
      id: `evt_${randomUUID()}`, type: 'call.follow_up_needed', callId: w.call.platformCallId, externalLeadId: w.lead.id, status: 'IN_PROGRESS', followUp: { tool: tool_, reason: 'TIMEOUT' }, ...over,
    });
    const hook = async (tenantId: string, event: Record<string, unknown>, secret = SECRET) => {
      const raw = JSON.stringify(event);
      const res = await fetch(`${base}/${tenantId}`, { method: 'POST', headers: { 'x-agent-signature': signVoiceEvent(secret, Math.floor(Date.now() / 1000), raw) }, body: raw });
      return { status: res.status, body: await res.json() };
    };
    const settle = () => new Promise((r) => setTimeout(r, 400)); // the webhook answers first and works after

    it('creates one task for the owner per call and tool, and one timeline event', async () => {
      const w = await world();
      expect((await hook(w.tenantId, followUp(w, 'check_availability'))).status).toBe(200);
      await settle();
      let t = await tasks(w);
      expect(t).toHaveLength(1);
      expect(t[0].title).toContain('Confirm a meeting time');
      expect(t[0].leadId).toBe(w.lead.id);
      const ev = await events(w, 'CALL_FOLLOW_UP');
      expect(ev).toHaveLength(1);
      expect(ev[0].metadata).toMatchObject({ tool: 'check_availability', reason: 'TIMEOUT' });
      // The same event again (a retry) and the same tool again (a new event id): nothing more.
      const dup = followUp(w, 'check_availability');
      await hook(w.tenantId, dup);
      await hook(w.tenantId, dup);
      await settle();
      expect(await tasks(w)).toHaveLength(1);
      // Another tool of the same call is its own follow-up.
      await hook(w.tenantId, followUp(w, 'get_product_info', { followUp: { tool: 'get_product_info', reason: 'ERROR' } }));
      await settle();
      t = await tasks(w);
      expect(t).toHaveLength(2);
      expect((await events(w, 'CALL_FOLLOW_UP'))).toHaveLength(2);
    });

    it('an opt-out that could not reach the CRM is recorded by the follow-up', async () => {
      const w = await world();
      await processVoiceEvent(w.tenantId, followUp(w, 'mark_do_not_call'));
      const rows = await prisma.aiRepSuppression.findMany({ where: { tenantId: w.tenantId } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ value: w.call.toNumber, reason: 'DO_NOT_CALL' });
      await processVoiceEvent(w.tenantId, followUp(w, 'mark_do_not_call'));
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: w.tenantId } })).toBe(1);
      expect(await tasks(w)).toHaveLength(1);
    });

    it('works after the call has ended, and ignores an unknown call, an unknown tool, another tenant and a bad signature', async () => {
      const w = await world();
      const other = await world();
      await prisma.aiRepCall.update({ where: { id: w.call.id }, data: { status: 'COMPLETED', endedAt: new Date(), resultHandledAt: new Date() } });
      expect((await processVoiceEvent(w.tenantId, followUp(w, 'request_callback'))).handled).toBe(true);
      expect((await processVoiceEvent(w.tenantId, followUp(w, 'request_callback', { callId: 'plat-nope' }))).handled).toBe(false);
      expect((await processVoiceEvent(w.tenantId, followUp(w, 'nuke_everything'))).handled).toBe(false);
      expect((await processVoiceEvent(other.tenantId, followUp(w, 'book_meeting'))).handled).toBe(false); // call of another tenant
      expect((await hook(w.tenantId, followUp(w, 'book_meeting'), 'whsec_wrong_secret_value_xx')).status).toBe(401);
      expect(await tasks(w)).toHaveLength(1);
      expect(await tasks(other)).toHaveLength(0);
    });
  });

  // ------------------------------------------------------------------------------------------------------------
  describe('speed with 40,000 leads, enrollments and calls in the database', () => {
    it('every tool answers in well under a second', async () => {
      const w = await world();
      const t = w.tenantId;
      const N = 40_000;
      const chunk = 5_000;
      const rows = Array.from({ length: N }, (_, i) => ({ id: randomUUID(), i }));
      for (let from = 0; from < N; from += chunk) {
        const part = rows.slice(from, from + chunk);
        await prisma.lead.createMany({ data: part.map((r) => ({ id: r.id, tenantId: t, firstName: `Bulk${r.i}`, lastName: 'Lead', email: `bulk${r.i}@calltools-bulk.invalid`, status: 'CONTACTED', timezone: 'America/Toronto' })) });
        const enrollmentIds = part.map(() => randomUUID());
        await prisma.aiRepEnrollment.createMany({ data: part.map((r, k) => ({ id: enrollmentIds[k], tenantId: t, leadId: r.id, ownerUserId: w.owner.userId, status: 'COMPLETED', outcome: 'NO_RESPONSE' })) });
        await prisma.aiRepCall.createMany({
          data: part.map((r, k) => ({ tenantId: t, enrollmentId: enrollmentIds[k], leadId: r.id, idempotencyKey: `bulk-${r.id}`, platformCallId: `bulk-${r.id}`, toNumber: '+14165550000', status: 'COMPLETED', resultHandledAt: new Date(), endedAt: new Date() })),
        });
      }
      await prisma.$executeRawUnsafe('ANALYZE "AiRepCall"');
      expect(await prisma.aiRepCall.count({ where: { tenantId: t } })).toBeGreaterThanOrEqual(N);

      const timed = async (name: string, args: Record<string, unknown>, requestId?: string) => {
        const started = process.hrtime.bigint();
        const r = await tool(w, name, args, requestId ? { requestId } : {});
        return { ms: Number(process.hrtime.bigint() - started) / 1e6, r };
      };
      const results: Record<string, number> = {};
      let x = await timed('get_product_info', { name: 'Growth' });
      results.get_product_info = x.ms;
      expect(x.r.body.success).toBe(true);
      x = await timed('check_availability', {});
      results.check_availability = x.ms;
      expect(x.r.body.success).toBe(true);
      x = await timed('book_meeting', { slot: x.r.body.data.slots[0].slot });
      results.book_meeting = x.ms;
      expect(x.r.body.success).toBe(true);
      x = await timed('request_callback', { time: 'tomorrow at 3pm' });
      results.request_callback = x.ms;
      expect(x.r.body.success).toBe(true);
      x = await timed('mark_do_not_call', {});
      results.mark_do_not_call = x.ms;
      expect(x.r.body.success).toBe(true);
      // A refused request (unknown call) is the cheapest path: it must not scan the table either.
      const refused = await tool(w, 'get_product_info', { name: 'Growth' }, { callId: 'bulk-missing' });
      expect(refused.body.success).toBe(false);
      // eslint-disable-next-line no-console
      console.log('tool timings with 40,000 calls (ms):', JSON.stringify(Object.fromEntries(Object.entries(results).map(([k, v]) => [k, Math.round(v)]))));
      for (const [name, ms] of Object.entries(results)) expect({ name, fast: ms < 1000 }).toEqual({ name, fast: true });
    });
  });
});
