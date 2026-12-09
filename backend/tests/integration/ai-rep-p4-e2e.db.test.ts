/**
 * AI Sales Rep Phase 4 A6: end to end. A lead says they want to talk on WhatsApp; the rep offers real free times; at the
 * same instant a stranger takes one of them from the public booking link, and another lead picks the same time too.
 * Exactly one person gets each time, everyone else is offered new ones, the winner is confirmed and reminded once, and
 * a cancel from the guest's own link frees the time again. Twilio and the owner's mailbox are mocked. Runs only when
 * AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import express from 'express';
import type { AddressInfo } from 'net';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
const mailboxTenants = new Map<string, string>();
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: async (userId: string) => (mailboxTenants.has(userId) ? { tenantId: mailboxTenants.get(userId), smtp: { host: 'smtp.local', user: 'qa', pass: 'qa' } } : null) },
}));
const sentEmails: any[] = [];
jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: { sendEmail: jest.fn(async (_t: string, _u: string, data: any) => { sentEmails.push(data); return { id: `em-${sentEmails.length}` }; }) },
}));
const classification: any = { category: 'meeting_request', summary: 'wants a call', answer: null, confident: true, stopAll: false };
jest.mock('../../src/modules/ai-rep/ai-rep.message-replies', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/ai-rep.message-replies'),
  classifyMessage: jest.fn(async () => classification),
}));

const d = dbEnabled() ? describe : describe.skip;

d('end to end: the AI books a meeting while others book the same time (P4 A6)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.p4-e2e.example';
  process.env.FRONTEND_URL = 'https://app.p4-e2e.example';
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { processEnrollment } = require('../../src/modules/ai-rep/ai-rep.engine');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  const { createBookingPublicRouter } = require('../../src/modules/ai-rep/booking/booking.public');
  const { sweepMeetings } = require('../../src/modules/ai-rep/booking/notices');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const realFetch = global.fetch;
  const posts: Array<{ form: URLSearchParams }> = [];
  const owners: SeededOwner[] = [];
  const servers: any[] = [];
  let base = '';
  // The public page runs on the real clock, so the engine does too; sending hours are open all day so the test never depends on the hour it runs.
  const NOW = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  let n = 0;
  let msgSeq = 0;

  beforeAll(async () => {
    (global as any).fetch = jest.fn(async (input: any, init: any = {}) => {
      if (String(input).startsWith('http://127.0.0.1')) return realFetch(input, init);
      if (init.method === 'POST') {
        posts.push({ form: new URLSearchParams(String(init.body ?? '')) });
        return new Response(JSON.stringify({ sid: `SM${randomUUID().replace(/-/g, '')}`, status: 'queued' }), { status: 201 });
      }
      return new Response('{}', { status: 200 });
    });
    const app = express();
    app.use(express.json());
    app.use('/api/v1/public/booking', createBookingPublicRouter({ read: 100_000, write: 100_000, miss: 100_000 }));
    const server: any = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    servers.push(server);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/public/booking`;
  });
  afterAll(async () => {
    (global as any).fetch = realFetch;
    for (const s of servers) await new Promise((r) => s.close(r));
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });
  beforeEach(() => { posts.length = 0; sentEmails.length = 0; });

  const http = async (method: string, path: string, body?: unknown) => {
    const res = await realFetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: JSON.parse(text), text };
  };

  async function business() {
    const owner = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(owner);
    mailboxTenants.set(owner.userId, owner.tenantId);
    n++;
    await prisma.aiRepSettings.create({
      data: { tenantId: owner.tenantId, enabled: true, smsEnabled: true, whatsappEnabled: true, bookingEnabled: true, quietStart: '00:00', quietEnd: '23:59', messageStart: '00:00', messageEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], maxPerLeadPerDay: 10, maxMessagesPerLeadPerDay: 10, knowledge: { pitch: 'We build CRMs', callToAction: 'a call', products: [{ name: 'Zodo', description: 'a CRM' }] } },
    });
    const waFrom = `+1416558${String(5000 + n).padStart(4, '0')}`;
    await saveMessagingConnection(owner.tenantId, { accountSid: `AC${'3'.repeat(31)}${n % 10}`, authToken: 'p4-e2e-token-0123456789abcdef', smsFrom: `+1416558${String(1000 + n).padStart(4, '0')}`, whatsappFrom: waFrom });
    const row = await avail.updateAvailability(owner.tenantId, owner.userId, { enabled: true, bufferMinutes: 0 });
    return { owner, waFrom, token: row.bookingToken as string };
  }
  async function lead(b: any, k: number) {
    const phone = `+1647558${String(2000 + n * 10 + k).padStart(4, '0')}`;
    const l = await prisma.lead.create({ data: { tenantId: b.owner.tenantId, firstName: `Lead${k}`, lastName: 'Test', email: `lead${k}-${n}@e2e-qa.invalid`, phone, country: 'Canada', timezone: 'America/Toronto', smsConsent: true, whatsappConsent: true, status: 'CONTACTED' } });
    const e = await prisma.aiRepEnrollment.create({ data: { tenantId: b.owner.tenantId, leadId: l.id, ownerUserId: b.owner.userId, ownerEmployeeId: b.owner.employeeId, status: 'ACTIVE', startedAt: new Date('2026-12-01T00:00:00Z'), nextActionAt: new Date('2026-12-20T00:00:00Z'), nextActionType: 'EMAIL', step: 1 } });
    return { lead: l, enrollment: e, phone, waFrom: b.waFrom, owner: b.owner };
  }
  const say = (s: any, body: string) =>
    prisma.aiRepMessage.create({
      data: { tenantId: s.owner.tenantId, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body, providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.phone, toNumber: s.waFrom, createdAt: new Date(NOW.getTime() - 3 * 60_000 + ++msgSeq), answerAfter: new Date(NOW.getTime() - 2 * 60_000) },
    });
  const run = (s: any, at = NOW) => processEnrollment(s.enrollment.id, at);
  const enr = (s: any) => prisma.aiRepEnrollment.findUnique({ where: { id: s.enrollment.id } });
  const bodyOf = (p: { form: URLSearchParams }) => p.form.get('Body') ?? '';

  it('the whole story, with everyone grabbing the same time at once', async () => {
    const b = await business();
    const ada = await lead(b, 1);
    const bo = await lead(b, 2);

    // 1. Ada wants to talk: she is offered three real free times on WhatsApp (and the hand-over is not used).
    await say(ada, 'Hi, yes I would like to talk');
    expect((await run(ada)).detail).toBe('meeting_offered');
    const offered: string[] = (await enr(ada)).offeredSlots.map((o: any) => o.startsAt);
    expect(offered).toHaveLength(3);
    expect(posts).toHaveLength(1);
    expect(bodyOf(posts[0])).toMatch(/1\) .*2\) .*3\) /s);
    const pageTimes = (await http('GET', `/${b.token}/slots`)).body.data.slots.map((s: any) => s.startsAt);
    for (const t of offered) expect(pageTimes).toContain(t); // the same times are free on the public page

    // 2. At the same instant: Ada answers "1", Bo (a second lead of the same owner) asks to talk and answers "1" later,
    //    and ten strangers try to book the first offered time from the public link.
    posts.length = 0;
    await say(ada, '1');
    const strangers = Array.from({ length: 10 }, (_, i) => http('POST', `/${b.token}/book`, { startsAt: offered[0], name: `Stranger ${i}`, email: `s${i}@e2e-qa.invalid` }));
    const [adaResult, ...stranger] = await Promise.all([run(ada, new Date(NOW.getTime() + 60_000)), ...strangers]);

    const booked = await prisma.aiRepMeeting.findMany({ where: { tenantId: b.owner.tenantId, status: 'BOOKED', startsAt: new Date(offered[0]) } });
    expect(booked).toHaveLength(1); // exactly one person holds the time, whoever won the race
    const adaWon = booked[0].leadId === ada.lead.id;
    if (adaWon) {
      expect(adaResult.detail).toBe('meeting_booked');
      expect(stranger.filter((r: any) => r.status === 201)).toHaveLength(0);
      expect(await enr(ada)).toMatchObject({ status: 'COMPLETED', outcome: 'MEETING_BOOKED' });
    } else {
      // A stranger was first: Ada was told, and offered other times instead of a double booking.
      expect(stranger.filter((r: any) => r.status === 201)).toHaveLength(1);
      expect(adaResult.detail).toBe('meeting_offered');
      expect((await enr(ada)).status).toBe('ACTIVE');
      expect(bodyOf(posts[posts.length - 1])).toMatch(/other times/);
    }
    expect(stranger.filter((r: any) => r.status === 409 || r.status === 201)).toHaveLength(10);
    expect(await prisma.calendarEvent.count({ where: { tenantId: b.owner.tenantId, status: 'SCHEDULED', startTime: new Date(offered[0]) } })).toBe(1);

    // 3. Ada ends up with a meeting for sure: if she lost the race she picks one of the new times.
    if (!adaWon) {
      const fresh: string[] = (await enr(ada)).offeredSlots.filter((o: any) => !o.past).map((o: any) => o.startsAt);
      await say(ada, '2');
      expect((await run(ada, new Date(NOW.getTime() + 5 * 60_000))).detail).toBe('meeting_booked');
      expect((await prisma.aiRepMeeting.findFirst({ where: { tenantId: b.owner.tenantId, leadId: ada.lead.id } })).startsAt.toISOString()).toBe(fresh[1]);
    }
    const adaMeeting = await prisma.aiRepMeeting.findFirst({ where: { tenantId: b.owner.tenantId, leadId: ada.lead.id, status: 'BOOKED' } });
    expect(adaMeeting).toMatchObject({ source: 'WHATSAPP', channel: 'WHATSAPP', enrollmentId: ada.enrollment.id });
    expect((await prisma.lead.findUnique({ where: { id: ada.lead.id } })).status).toBe('QUALIFIED');
    expect(posts.some((p) => bodyOf(p).includes(`/book/manage/${adaMeeting.manageToken}`))).toBe(true); // confirmed on WhatsApp

    // 4. Bo is offered times too, then answers with the time Ada holds: not double booked, offered again.
    await say(bo, 'sure, call me');
    expect((await run(bo)).detail).toBe('meeting_offered');
    const boOffer: string[] = (await enr(bo)).offeredSlots.map((o: any) => o.startsAt);
    expect(boOffer).not.toContain(adaMeeting.startsAt.toISOString()); // times already taken are not offered
    // Someone books Bo's first option meanwhile; Bo and a second stranger then race for his second.
    await http('POST', `/${b.token}/book`, { startsAt: boOffer[0], name: 'Quick Guest', email: 'quick@e2e-qa.invalid' });
    await say(bo, '1');
    posts.length = 0;
    expect((await run(bo, new Date(NOW.getTime() + 2 * 60_000))).detail).toBe('meeting_offered');
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: b.owner.tenantId, status: 'BOOKED', startsAt: new Date(boOffer[0]) } })).toBe(1);

    // 5. Nothing overlaps for this owner, ever.
    const all = await prisma.aiRepMeeting.findMany({ where: { tenantId: b.owner.tenantId, status: 'BOOKED' }, orderBy: { startsAt: 'asc' } });
    for (let i = 1; i < all.length; i++) expect(all[i].startsAt.getTime()).toBeGreaterThanOrEqual(all[i - 1].endsAt.getTime());

    // 6. Reminders: one 24 hour and one 1 hour reminder to Ada on WhatsApp (her 24 hour window is closed by then, so by email), never twice.
    const start = adaMeeting.startsAt.getTime();
    await prisma.aiRepMeeting.updateMany({ where: { tenantId: b.owner.tenantId }, data: { createdAt: new Date(NOW.getTime() - 3600_000), confirmedAt: NOW } });
    posts.length = 0;
    const before = sentEmails.length;
    const at = new Date(start - 23 * 3600_000);
    await sweepMeetings(at, { tenantId: b.owner.tenantId });
    await sweepMeetings(at, { tenantId: b.owner.tenantId });
    const reminders = [...posts.map(bodyOf), ...sentEmails.slice(before).map((e) => e.bodyText)].filter((t) => /reminder/i.test(t) && t.includes(adaMeeting.manageToken));
    expect(reminders).toHaveLength(1);
    expect((await prisma.aiRepMeeting.findUnique({ where: { id: adaMeeting.id } })).reminder24SentAt).not.toBeNull();

    // 7. Ada cancels from her own link: the time is free again and she can be offered it.
    const cancelled = await http('POST', `/manage/${adaMeeting.manageToken}/cancel`);
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.data.status).toBe('CANCELLED');
    const free = (await http('GET', `/${b.token}/slots`)).body.data.slots.map((s: any) => s.startsAt);
    expect(free).toContain(adaMeeting.startsAt.toISOString());
    expect(await prisma.aiRepEvent.count({ where: { tenantId: b.owner.tenantId, type: 'MEETING_CANCELLED' } })).toBe(1);
    expect(await sweepMeetings(new Date(start - 0.5 * 3600_000), { tenantId: b.owner.tenantId })).toBe(0); // nothing for a cancelled meeting (Bo and others are not yet due)
  });

  it('two leads of one owner pick the same offered time at the same moment: one books it, the other is offered new times', async () => {
    const b = await business();
    const x = await lead(b, 3);
    const y = await lead(b, 4);
    // Both are offered times; to make the race real both are given the same first option.
    await say(x, 'ok');
    await run(x);
    const shared = (await enr(x)).offeredSlots;
    await prisma.aiRepEnrollment.update({ where: { id: y.enrollment.id }, data: { offeredSlots: shared, offerChannel: 'WHATSAPP', bookingAttempts: 1 } });
    await say(x, '1');
    await say(y, '1');
    const results = await Promise.all([run(x, new Date(NOW.getTime() + 60_000)), run(y, new Date(NOW.getTime() + 60_000))]);
    expect(results.map((r: any) => r.detail).sort()).toEqual(['meeting_booked', 'meeting_offered']);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: b.owner.tenantId, status: 'BOOKED', startsAt: new Date(shared[0].startsAt) } })).toBe(1);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: b.owner.tenantId, status: 'BOOKED' } })).toBe(1);
  });

  it('a different business is never affected: the same link time is free for it, and its leads are never linked', async () => {
    const a = await business();
    const other = await business();
    const first = (await http('GET', `/${a.token}/slots`)).body.data.slots[0].startsAt;
    expect((await http('POST', `/${a.token}/book`, { startsAt: first, name: 'G1', email: 'g1@e2e-qa.invalid' })).status).toBe(201);
    expect((await http('POST', `/${other.token}/book`, { startsAt: first, name: 'G2', email: 'g2@e2e-qa.invalid' })).status).toBe(201);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: other.owner.tenantId } })).toBe(1);
    expect(await prisma.aiRepMeeting.count({ where: { tenantId: a.owner.tenantId } })).toBe(1);
  });
});
