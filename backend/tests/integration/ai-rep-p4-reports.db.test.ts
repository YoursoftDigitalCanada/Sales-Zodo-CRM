/**
 * AI Sales Rep Phase 4 C1: the numbers behind the Results tab, on seeded data with known inputs and known outputs:
 * the funnel, products, steps, channels, time of day, opt-outs, meetings, call tools, cost and work counts; empty
 * ranges; the edges of a day in the tenant timezone; another tenant's data; settings; and 40,000 enrolled leads.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;
const at = (iso: string) => new Date(iso);

d('AI Sales Rep results (P4 C1)', () => {
  jest.setTimeout(240_000);
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const { getResults, resolveRange } = require('../../src/modules/ai-rep/reports/reports.service');
  const { getReportSettings, saveReportSettings, readReportSettings } = require('../../src/modules/ai-rep/reports/reports.settings');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const owners: SeededOwner[] = [];

  afterAll(async () => {
    for (const o of owners) {
      await prisma.email.deleteMany({ where: { tenantId: o.tenantId } });
      await prisma.lead.deleteMany({ where: { tenantId: o.tenantId } });
    }
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });

  // ---------------------------------------------------------------------------------------------
  /** One tenant in Toronto with a fixed set of rows (the expected numbers are worked out in the tests). */
  async function seedWorld() {
    const o = await seedOwner(prisma, { timezone: 'America/Toronto' });
    owners.push(o);
    const t = o.tenantId;
    let n = 0;
    const lead = (over: Record<string, unknown> = {}) => prisma.lead.create({ data: { tenantId: t, firstName: `L${++n}`, lastName: 'Lead', email: `l${n}-${randomUUID().slice(0, 6)}@rep-qa.invalid`, timezone: 'America/Toronto', status: 'CONTACTED', ...over } });
    const enroll = async (product: string | null, startedAt: string, over: Record<string, unknown> = {}, leadOver: Record<string, unknown> = {}) => {
      const l = await lead(leadOver);
      const e = await prisma.aiRepEnrollment.create({ data: { tenantId: t, leadId: l.id, ownerUserId: o.userId, status: 'COMPLETED', product, startedAt: at(startedAt), ...over } });
      return { l, e };
    };
    const ev = (x: { e: any; l: any }, type: string, when: string, extra: Record<string, unknown> = {}) =>
      prisma.aiRepEvent.create({ data: { tenantId: t, enrollmentId: x.e.id, leadId: x.l.id, type, summary: type, createdAt: at(when), ...extra } });
    const mail = (token: string | null, opened: string | null) =>
      prisma.email.create({ data: { tenantId: t, fromAddress: 'owner@rep-qa.invalid', toAddresses: [], subject: 's', openTrackingToken: token ? `${token}-${randomUUID().slice(0, 8)}` : null, firstOpenedAt: opened ? at(opened) : null } });
    const msg = (l: any, channel: string, direction: string, status: string, when: string) =>
      prisma.aiRepMessage.create({ data: { tenantId: t, leadId: l.id, channel, direction, sentBy: direction === 'INBOUND' ? 'LEAD' : 'AI', body: 'hi', status, fromNumber: '+14165550100', toNumber: '+14165550101', createdAt: at(when) } });
    const call = (x: { e: any; l: any }, status: string, started: string, extra: Record<string, unknown> = {}) =>
      prisma.aiRepCall.create({ data: { tenantId: t, enrollmentId: x.e.id, leadId: x.l.id, idempotencyKey: `k-${randomUUID()}`, toNumber: '+14165550102', status, startedAt: at(started), ...extra } });
    let slot = 0;
    const meeting = (over: Record<string, unknown>) => {
      const startsAt = new Date(at('2026-12-20T15:00:00Z').getTime() + ++slot * 3_600_000);
      return prisma.aiRepMeeting.create({ data: { tenantId: t, ownerUserId: o.userId, startsAt, endsAt: new Date(startsAt.getTime() + 1_800_000), guestName: 'G', manageToken: randomUUID().replace(/-/g, ''), source: 'LINK', ...over } });
    };

    // --- enrollments in the range 2026-12-01 .. 2026-12-07 (Toronto, UTC-5: 05:00Z on the 1st to 05:00Z on the 8th)
    const E1 = await enroll('Alpha', '2026-12-02T15:00:00Z', { outcome: 'MEETING_BOOKED' }, { status: 'WON' });
    const E2 = await enroll('Alpha', '2026-12-03T15:00:00Z', { outcome: 'INTERESTED' }, { status: 'QUALIFIED' });
    const E3 = await enroll('Beta', '2026-12-04T15:00:00Z', { outcome: 'NO_RESPONSE' });
    const E4 = await enroll('Beta', '2026-12-05T15:00:00Z');
    const E5 = await enroll(null, '2026-12-06T15:00:00Z');
    // --- the edges of the range in Toronto time
    const E6 = await enroll('Alpha', '2026-12-02T04:59:59Z'); // 1 Dec 23:59:59 local: in
    await enroll('Alpha', '2026-12-01T04:59:59Z'); // 30 Nov 23:59:59 local: out
    const E8 = await enroll('Alpha', '2026-12-08T04:59:59Z'); // 7 Dec 23:59:59 local: in
    await enroll('Alpha', '2026-12-08T05:00:00Z'); // 8 Dec 00:00:00 local: out
    void E6; void E8;
    const E10 = await enroll('Gamma', '2026-11-01T15:00:00Z'); // started long before: not in the funnel, but its messages count

    // --- email
    const m1 = await mail('tok-1', '2026-12-02T16:00:00Z'); // tracked and opened
    const m2 = await mail('tok-2', null); // tracked, not opened
    const m3 = await mail(null, null); // not tracked
    const m4 = await mail(null, null);
    const mOut = await mail('tok-3', '2026-12-09T10:00:00Z');
    await ev(E1, 'EMAIL_SENT', '2026-12-02T15:10:00Z', { channel: 'EMAIL', emailId: m1.id, metadata: { step: 1 } });
    await ev(E1, 'REPLY_RECEIVED', '2026-12-03T14:00:00Z', { channel: 'EMAIL' });
    await ev(E1, 'AUTO_REPLIED', '2026-12-03T14:05:00Z', { channel: 'EMAIL' });
    await ev(E1, 'MEETING_BOOKED', '2026-12-03T14:10:00Z');
    await ev(E1, 'EMAIL_SENT', '2026-12-09T15:00:00Z', { channel: 'EMAIL', emailId: mOut.id }); // after the range
    await ev(E2, 'EMAIL_SENT', '2026-12-03T15:10:00Z', { channel: 'EMAIL', emailId: m2.id });
    await ev(E2, 'EMAIL_SENT', '2026-12-05T15:00:00Z', { channel: 'EMAIL', emailId: m3.id });
    await ev(E2, 'REPLY_RECEIVED', '2026-12-05T16:00:00Z', { channel: 'EMAIL' });
    await ev(E3, 'EMAIL_SENT', '2026-12-04T15:10:00Z', { channel: 'EMAIL', emailId: m4.id });
    // --- messages
    await ev(E4, 'MESSAGE_SENT', '2026-12-05T15:30:00Z', { channel: 'WHATSAPP' });
    await ev(E4, 'MESSAGE_RECEIVED', '2026-12-05T16:30:00Z', { channel: 'WHATSAPP' });
    await ev(E4, 'OPT_OUT', '2026-12-05T17:00:00Z', { channel: 'WHATSAPP' });
    await ev(E10, 'MESSAGE_SENT', '2026-12-03T15:30:00Z', { channel: 'SMS' });
    const wa = [await lead(), await lead(), await lead(), await lead()];
    await msg(wa[0], 'WHATSAPP', 'OUTBOUND', 'DELIVERED', '2026-12-05T15:30:00Z');
    await msg(wa[1], 'WHATSAPP', 'OUTBOUND', 'READ', '2026-12-05T15:31:00Z');
    await msg(wa[2], 'WHATSAPP', 'OUTBOUND', 'FAILED', '2026-12-05T15:32:00Z');
    await msg(wa[3], 'WHATSAPP', 'OUTBOUND', 'SENT', '2026-12-05T15:33:00Z');
    await msg(wa[0], 'WHATSAPP', 'INBOUND', 'RECEIVED', '2026-12-05T16:30:00Z');
    await msg(wa[0], 'WHATSAPP', 'OUTBOUND', 'DELIVERED', '2026-12-09T15:30:00Z'); // after the range
    const sm = [await lead(), await lead()];
    await msg(sm[0], 'SMS', 'OUTBOUND', 'SENT', '2026-12-03T15:30:00Z');
    await msg(sm[1], 'SMS', 'OUTBOUND', 'SENT', '2026-12-03T15:31:00Z');
    // --- calls: 10:00 Thursday and 15:00 Friday in the lead's own zone
    await ev(E5, 'CALL_STARTED', '2026-12-03T15:00:00Z', { channel: 'CALL' });
    await ev(E5, 'CALL_FINISHED', '2026-12-03T15:03:00Z', { channel: 'CALL', metadata: { status: 'COMPLETED' } });
    await ev(E5, 'DO_NOT_CALL', '2026-12-03T15:04:00Z', { channel: 'CALL' });
    await call(E5, 'COMPLETED', '2026-12-03T15:00:00Z', { salesOutcome: 'INTERESTED', durationSeconds: 120 }); // Toronto 10:00 Thu
    const kolkata = await lead({ timezone: 'Asia/Kolkata' });
    await call({ e: E5.e, l: kolkata }, 'NO_ANSWER', '2026-12-03T04:30:00Z'); // Kolkata 10:00 Thu
    const odd = await lead({ timezone: 'Not/AZone' });
    await call({ e: E5.e, l: odd }, 'COMPLETED', '2026-12-04T20:00:00Z', { salesOutcome: 'NOT_INTERESTED', durationSeconds: 60 }); // unknown zone: tenant zone, 15:00 Fri
    await call(E5, 'VOICEMAIL', '2026-12-04T20:30:00Z'); // Toronto 15:30 Fri
    await call(E5, 'FAILED', '2026-12-04T21:00:00Z'); // not counted
    await call(E5, 'DIALING', '2026-12-07T10:00:00Z'); // still open: not counted
    await call(E5, 'COMPLETED', '2026-12-09T15:00:00Z', { durationSeconds: 600 }); // after the range
    // --- opt-outs
    await ev(E3, 'STOPPED', '2026-12-05T10:00:00Z', { metadata: { reason: 'The lead asked not to be emailed again', outcome: 'OPTED_OUT' } });
    await ev(E2, 'STOPPED', '2026-12-06T10:00:00Z', { metadata: { reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' } }); // not about email
    // --- meetings
    await meeting({ enrollmentId: E1.e.id, leadId: E1.l.id, source: 'EMAIL', createdAt: at('2026-12-03T14:10:00Z') });
    await meeting({ source: 'CALL', createdAt: at('2026-12-04T15:00:00Z') });
    await meeting({ enrollmentId: E2.e.id, leadId: E2.l.id, source: 'LINK', status: 'CANCELLED', createdAt: at('2026-12-04T16:00:00Z') });
    await meeting({ source: 'LINK', createdAt: at('2026-12-10T16:00:00Z') });
    // --- call tools
    await ev(E5, 'CALL_TOOL', '2026-12-03T15:01:00Z', { channel: 'CALL', metadata: { tool: 'get_product_info', success: true } });
    await ev(E5, 'CALL_TOOL', '2026-12-03T15:02:00Z', { channel: 'CALL', metadata: { tool: 'get_product_info', success: true } });
    await ev(E5, 'CALL_TOOL', '2026-12-03T15:02:30Z', { channel: 'CALL', metadata: { tool: 'book_meeting', success: false } });
    await ev(E5, 'CALL_TOOL', '2026-12-09T15:02:30Z', { channel: 'CALL', metadata: { tool: 'book_meeting', success: true } });
    await ev(E5, 'CALL_FOLLOW_UP', '2026-12-03T15:05:00Z', { channel: 'CALL' });
    return { o, t };
  }

  const RANGE = { from: '2026-12-01', to: '2026-12-07' };
  let world: Awaited<ReturnType<typeof seedWorld>>;
  let report: any;

  beforeAll(async () => {
    world = await seedWorld();
    await saveReportSettings(world.t, world.o.userId, { currency: 'cad', prices: { email: 0.01, callMinute: 0.1, sms: 0.05, whatsapp: 0.08 }, warn: { email: 0.02, message: 0.03 } });
    report = await getResults(world.t, RANGE, at('2026-12-09T15:00:00Z'));
  });

  describe('the range', () => {
    it('is whole days in the tenant timezone, both ends included', () => {
      expect(report.range).toEqual({ from: '2026-12-01', to: '2026-12-07', timezone: 'America/Toronto', days: 7 });
      const r = resolveRange('America/Toronto', RANGE);
      expect(r.fromUtc.toISOString()).toBe('2026-12-01T05:00:00.000Z');
      expect(r.toUtc.toISOString()).toBe('2026-12-08T05:00:00.000Z');
    });
    it('a day with a daylight saving change is 23 or 25 hours, not 24', () => {
      const spring = resolveRange('America/Toronto', { from: '2026-03-08', to: '2026-03-08' });
      expect(spring.toUtc.getTime() - spring.fromUtc.getTime()).toBe(23 * 3_600_000);
      const autumn = resolveRange('America/Toronto', { from: '2026-11-01', to: '2026-11-01' });
      expect(autumn.toUtc.getTime() - autumn.fromUtc.getTime()).toBe(25 * 3_600_000);
    });
    it('uses the zone of the tenant, not the server: the same days in Tokyo start at a different instant', () => {
      expect(resolveRange('Asia/Tokyo', RANGE).fromUtc.toISOString()).toBe('2026-11-30T15:00:00.000Z');
    });
    it('defaults to the last 30 days; days=N counts back from the end; bad input is refused', () => {
      const now = at('2026-12-09T03:00:00Z'); // still the 8th in Toronto
      const def = resolveRange('America/Toronto', {}, now);
      expect(def).toMatchObject({ to: '2026-12-08', from: '2026-11-09', days: 30 });
      expect(resolveRange('America/Toronto', { days: 7 }, now)).toMatchObject({ from: '2026-12-02', to: '2026-12-08', days: 7 });
      for (const bad of [{ from: '2026-12-09', to: '2026-12-01' }, { from: '2025-01-01', to: '2026-12-01' }, { from: '2026-13-01' }, { to: '2026-02-30' }, { from: 'yesterday' }, { days: 0 }, { days: 400 }]) {
        expect(() => resolveRange('America/Toronto', bad as never, now)).toThrow();
      }
      expect(resolveRange('America/Toronto', { from: '2026-01-01', to: '2026-12-31' }).days).toBe(365);
    });
  });

  describe('funnel and products (enrollments started in the range)', () => {
    it('counts each stage, with the edges of the day in the tenant timezone', () => {
      const s = Object.fromEntries(report.funnel.stages.map((x: any) => [x.key, x]));
      // 7 enrolled: E1-E5 plus the two that started at 23:59:59 on the first and last day; the two just outside are not
      expect(s.enrolled.count).toBe(7);
      expect(s.contacted.count).toBe(5);
      expect(s.replied.count).toBe(4); // E1, E2 (email reply), E4 (message), E5 (answered call)
      expect(s.interested.count).toBe(2);
      expect(s.meetingBooked.count).toBe(1); // the cancelled meeting of E2 does not count
      expect(s.won.count).toBe(1);
      expect(s.contacted.pctOfEnrolled).toBeCloseTo(5 / 7, 3);
      expect(s.contacted.pctOfPrevious).toBeCloseTo(5 / 7, 3);
      expect(s.replied.pctOfPrevious).toBeCloseTo(4 / 5, 3);
      expect(s.meetingBooked.pctOfPrevious).toBeCloseTo(1 / 2, 3);
      expect(s.enrolled.pctOfPrevious).toBeNull();
      expect(report.funnel.stages.map((x: any) => x.label)).toEqual(['Enrolled', 'Contacted', 'Replied or answered', 'Interested', 'Meeting booked', 'Won']);
    });
    it('only narrows: a later stage never counts more than an earlier one (except Won, counted on its own)', () => {
      const c = report.funnel.stages.map((x: any) => x.count);
      expect(c.slice(0, 5)).toEqual([...c.slice(0, 5)].sort((a, b) => b - a));
    });
    it('splits by the product pitched, biggest first', () => {
      expect(report.products).toEqual([
        { product: 'Alpha', enrolled: 4, contacted: 2, replied: 2, interested: 2, meetings: 1, replyRate: 1, interestedRate: 1 },
        { product: 'Beta', enrolled: 2, contacted: 2, replied: 1, interested: 0, meetings: 0, replyRate: 0.5, interestedRate: 0 },
        { product: null, enrolled: 1, contacted: 1, replied: 1, interested: 0, meetings: 0, replyRate: 1, interestedRate: 0 },
      ]);
    });
  });

  describe('channels (counted by the day each thing happened)', () => {
    it('email: sent, automatic replies, open rate on tracked emails only, reply rate', () => {
      expect(report.channels.email).toEqual({ sent: 4, autoReplies: 1, tracked: 2, opened: 1, openRate: 0.5, leadsEmailed: 3, leadsReplied: 2, replyRate: 0.6667 });
    });
    it('calls: only calls that reached a result count; average length of answered calls; outcomes', () => {
      expect(report.channels.calls).toEqual({ placed: 4, answered: 2, answerRate: 0.5, averageSeconds: 90, totalMinutes: 3, outcomes: { INTERESTED: 1, NOT_INTERESTED: 1 } });
    });
    it('messages: delivery rate needs the provider to report back, otherwise it is not measured', () => {
      expect(report.channels.whatsapp).toEqual({ sent: 4, delivered: 2, failed: 1, deliveryRate: 0.5, leadsMessaged: 4, leadsReplied: 1, replyRate: 0.25 });
      expect(report.channels.sms).toEqual({ sent: 2, delivered: 0, failed: 0, deliveryRate: null, leadsMessaged: 2, leadsReplied: 0, replyRate: 0 });
    });
  });

  describe('which step gets the replies', () => {
    it('credits each reply to the contact sent just before it', () => {
      expect(report.steps).toEqual([
        { channel: 'CALL', step: 1, sent: 1, replies: 1, replyRate: 1 },
        { channel: 'EMAIL', step: 1, sent: 3, replies: 1, replyRate: 0.3333 },
        { channel: 'EMAIL', step: 2, sent: 2, replies: 1, replyRate: 0.5 }, // steps follow each enrolled lead's whole sequence (E1's second email went out the day after the range)
        { channel: 'WHATSAPP', step: 1, sent: 1, replies: 1, replyRate: 1 },
      ]);
    });
  });

  describe('answer rate by hour and weekday in the lead local time', () => {
    it('uses the lead zone, and the tenant zone for a lead with no valid zone', () => {
      const hour = (h: number) => report.time.byHour[h];
      expect(report.time.byHour).toHaveLength(24);
      expect(hour(10)).toEqual({ hour: 10, placed: 2, answered: 1, answerRate: 0.5 }); // Toronto 10:00 and Kolkata 10:00 (04:30Z)
      expect(hour(15)).toEqual({ hour: 15, placed: 2, answered: 1, answerRate: 0.5 }); // an unknown zone counts as Toronto, plus 15:30
      expect(hour(4)).toEqual({ hour: 4, placed: 0, answered: 0, answerRate: null }); // not 04:30 UTC
      expect(report.time.byWeekday).toHaveLength(7);
      expect(report.time.byWeekday[4]).toEqual({ weekday: 4, placed: 2, answered: 1, answerRate: 0.5 }); // Thursday
      expect(report.time.byWeekday[5]).toEqual({ weekday: 5, placed: 2, answered: 1, answerRate: 0.5 }); // Friday
    });
  });

  describe('opt-outs with warnings', () => {
    it('rates per channel against the warning levels', () => {
      const by = Object.fromEntries(report.optOuts.map((o: any) => [o.channel, o]));
      expect(by.EMAIL).toEqual({ channel: 'EMAIL', contacted: 3, optedOut: 1, rate: 0.3333, threshold: 0.02, warning: true });
      expect(by.CALL).toEqual({ channel: 'CALL', contacted: 1, optedOut: 1, rate: 1, threshold: 0.03, warning: true });
      expect(by.WHATSAPP).toEqual({ channel: 'WHATSAPP', contacted: 1, optedOut: 1, rate: 1, threshold: 0.03, warning: true });
      expect(by.SMS).toEqual({ channel: 'SMS', contacted: 1, optedOut: 0, rate: 0, threshold: 0.03, warning: false });
    });
  });

  describe('meetings, call tools, cost and work counts', () => {
    it('meetings booked in the range, by source', () => {
      expect(report.meetings).toEqual({ booked: 2, cancelled: 1, bySource: { EMAIL: 1, CALL: 1 }, bookedOnCalls: 1 });
    });
    it('what the AI looked up during calls', () => {
      expect(report.callTools).toEqual({
        total: 3,
        succeeded: 2,
        byTool: [{ tool: 'get_product_info', count: 2, succeeded: 2 }, { tool: 'book_meeting', count: 1, succeeded: 0 }],
        followUps: 1,
      });
    });
    it('a cost estimate from the entered prices; tokens are said to be not measured', () => {
      expect(report.cost.estimate).toBe(true);
      expect(report.cost.currency).toBe('CAD');
      const line = (k: string) => report.cost.lines.find((l: any) => l.key === k);
      expect(line('email')).toMatchObject({ quantity: 5, price: 0.01, amount: 0.05 });
      expect(line('calls')).toMatchObject({ quantity: 3, price: 0.1, amount: 0.3 });
      expect(line('sms')).toMatchObject({ quantity: 2, amount: 0.1 });
      expect(line('whatsapp')).toMatchObject({ quantity: 4, amount: 0.32 });
      expect(line('tokens')).toEqual({ key: 'tokens', label: 'AI model tokens', quantity: null, unit: 'token', price: null, amount: null });
      expect(report.cost.total).toBe(0.77);
      expect(report.cost.tokens).toBeNull();
      expect(report.cost.note).toMatch(/estimate/i);
    });
    it('counts the actions the AI took', () => {
      // 4 emails + 1 automatic reply + 2 messages + 1 call + 1 meeting booked + 3 lookups
      expect(report.timeSaved.actions).toBe(12);
      expect(report.timeSaved.breakdown.find((b: any) => b.key === 'emails').count).toBe(4);
    });
  });

  describe('empty ranges, no prices, and other tenants', () => {
    it('a range with nothing in it: zeros, no division by zero, nothing invented', async () => {
      const r = await getResults(world.t, { from: '2026-01-01', to: '2026-01-31' });
      expect(r.funnel.stages.map((s: any) => s.count)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(r.funnel.stages.every((s: any) => s.pctOfEnrolled === null)).toBe(true);
      expect(r.products).toEqual([]);
      expect(r.steps).toEqual([]);
      expect(r.channels.email).toMatchObject({ sent: 0, openRate: null, replyRate: null });
      expect(r.channels.calls).toMatchObject({ placed: 0, answerRate: null, averageSeconds: null, totalMinutes: 0, outcomes: {} });
      expect(r.channels.sms.deliveryRate).toBeNull();
      expect(r.time.byHour.every((b: any) => b.placed === 0 && b.answerRate === null)).toBe(true);
      expect(r.optOuts.every((o: any) => o.contacted === 0 && o.rate === null && o.warning === false)).toBe(true);
      expect(r.meetings).toEqual({ booked: 0, cancelled: 0, bySource: {}, bookedOnCalls: 0 });
      expect(r.callTools).toEqual({ total: 0, succeeded: 0, byTool: [], followUps: 0 });
      expect(r.timeSaved.actions).toBe(0);
    });

    it('a tenant that never entered prices has no total; defaults are used for the warning levels', async () => {
      const other = await seedOwner(prisma, { timezone: 'UTC' });
      owners.push(other);
      const r = await getResults(other.tenantId, RANGE);
      expect(r.cost.total).toBeNull();
      expect(r.cost.lines.every((l: any) => l.amount === null)).toBe(true);
      expect(r.optOuts.find((o: any) => o.channel === 'EMAIL').threshold).toBe(0.02);
      expect(r.optOuts.find((o: any) => o.channel === 'SMS').threshold).toBe(0.03);
      expect(r.range.timezone).toBe('UTC');
    });

    it("another tenant's rows in the same range are never counted", async () => {
      const other = await seedWorld();
      const mine = await getResults(world.t, RANGE, at('2026-12-09T15:00:00Z'));
      const theirs = await getResults(other.t, RANGE, at('2026-12-09T15:00:00Z'));
      expect(mine.funnel.stages.map((s: any) => s.count)).toEqual(report.funnel.stages.map((s: any) => s.count));
      expect(theirs.funnel.stages.map((s: any) => s.count)).toEqual(report.funnel.stages.map((s: any) => s.count)); // the same world, counted once each
      expect(mine.channels.email.sent).toBe(4);
      expect(mine.timeSaved.actions).toBe(12);
      expect(mine.meetings.booked).toBe(2);
      // A tenant with one enrollment sees one enrollment.
      const tiny = await seedOwner(prisma, { timezone: 'America/Toronto' });
      owners.push(tiny);
      const l = await prisma.lead.create({ data: { tenantId: tiny.tenantId, firstName: 'Solo', lastName: 'Lead' } });
      await prisma.aiRepEnrollment.create({ data: { tenantId: tiny.tenantId, leadId: l.id, ownerUserId: tiny.userId, status: 'ACTIVE', startedAt: at('2026-12-03T15:00:00Z') } });
      const solo = await getResults(tiny.tenantId, RANGE);
      expect(solo.funnel.stages[0].count).toBe(1);
      expect(solo.timeSaved.actions).toBe(0);
      expect(solo.products).toEqual([{ product: null, enrolled: 1, contacted: 0, replied: 0, interested: 0, meetings: 0, replyRate: null, interestedRate: null }]);
    });
  });

  describe('report settings', () => {
    it('are validated, stored per tenant and read back; a damaged stored value falls back to the defaults', async () => {
      expect(await getReportSettings(world.t)).toEqual({ currency: 'CAD', prices: { email: 0.01, callMinute: 0.1, sms: 0.05, whatsapp: 0.08 }, warn: { email: 0.02, message: 0.03 } });
      for (const bad of [{}, { currency: 'DOLLARS', prices: { email: 1, callMinute: 1, sms: 1, whatsapp: 1 }, warn: { email: 0.02, message: 0.03 } }, { currency: 'USD', prices: { email: -1, callMinute: 1, sms: 1, whatsapp: 1 }, warn: { email: 0.02, message: 0.03 } }, { currency: 'USD', prices: { email: 1, callMinute: 1, sms: 1, whatsapp: 1 }, warn: { email: 5, message: 0.03 } }, { currency: 'USD', extra: 1, prices: { email: 1, callMinute: 1, sms: 1, whatsapp: 1 }, warn: { email: 0.02, message: 0.03 } }]) {
        await expect(saveReportSettings(world.t, world.o.userId, bad)).rejects.toThrow();
      }
      expect(readReportSettings({ currency: 12 }).currency).toBe('USD');
      expect(readReportSettings(null).prices.email).toBeNull();
    });
  });

  describe('40,000 enrolled leads', () => {
    it('the report is bounded: a handful of queries, none with a list of ids, and fast', async () => {
      const o = await seedOwner(prisma, { timezone: 'America/Toronto' });
      owners.push(o);
      const t = o.tenantId;
      const N = 40_000;
      const chunk = 5_000;
      const base = at('2026-12-02T15:00:00Z').getTime();
      for (let from = 0; from < N; from += chunk) {
        const part = Array.from({ length: chunk }, (_, i) => ({ lead: randomUUID(), enr: randomUUID(), i: from + i }));
        await prisma.lead.createMany({ data: part.map((p) => ({ id: p.lead, tenantId: t, firstName: `B${p.i}`, lastName: 'Bulk', status: p.i % 50 === 0 ? 'WON' : 'CONTACTED', timezone: p.i % 3 === 0 ? 'Asia/Kolkata' : 'America/Toronto' })) });
        await prisma.aiRepEnrollment.createMany({ data: part.map((p) => ({ id: p.enr, tenantId: t, leadId: p.lead, ownerUserId: o.userId, status: 'COMPLETED', product: `P${p.i % 5}`, outcome: p.i % 10 === 0 ? 'INTERESTED' : 'NO_RESPONSE', startedAt: new Date(base + (p.i % 6) * 86_400_000) })) });
        await prisma.aiRepEvent.createMany({
          data: part.flatMap((p) => [
            { tenantId: t, enrollmentId: p.enr, leadId: p.lead, type: 'EMAIL_SENT', channel: 'EMAIL', summary: 's', createdAt: new Date(base + (p.i % 6) * 86_400_000 + 60_000) },
            ...(p.i % 4 === 0 ? [{ tenantId: t, enrollmentId: p.enr, leadId: p.lead, type: 'REPLY_RECEIVED', channel: 'EMAIL', summary: 'r', createdAt: new Date(base + (p.i % 6) * 86_400_000 + 3_600_000) }] : []),
            ...(p.i % 8 === 0 ? [{ tenantId: t, enrollmentId: p.enr, leadId: p.lead, type: 'CALL_STARTED', channel: 'CALL', summary: 'c', createdAt: new Date(base + (p.i % 6) * 86_400_000 + 7_200_000) }] : []),
          ]),
        });
        await prisma.aiRepCall.createMany({
          data: part.filter((p) => p.i % 8 === 0).map((p) => ({ tenantId: t, enrollmentId: p.enr, leadId: p.lead, idempotencyKey: `k-${p.lead}`, toNumber: '+14165550000', status: p.i % 16 === 0 ? 'COMPLETED' : 'NO_ANSWER', durationSeconds: 90, startedAt: new Date(base + (p.i % 6) * 86_400_000 + 7_200_000) })),
        });
      }
      await prisma.$executeRawUnsafe('ANALYZE "AiRepEvent"');
      await prisma.$executeRawUnsafe('ANALYZE "AiRepEnrollment"');

      const sizes: number[] = [];
      const original = prisma.$queryRaw.bind(prisma);
      const spy = jest.spyOn(prisma, '$queryRaw').mockImplementation(((query: any, ...rest: any[]) => {
        sizes.push(Array.isArray(query?.values) ? query.values.length : rest.length);
        return original(query, ...rest);
      }) as never);
      const started = process.hrtime.bigint();
      const r = await getResults(t, { from: '2026-12-01', to: '2026-12-10' }, at('2026-12-11T00:00:00Z'));
      const ms = Number(process.hrtime.bigint() - started) / 1e6;
      spy.mockRestore();
      process.stderr.write(`results for ${N} enrolled leads: ${Math.round(ms)} ms, ${sizes.length} raw queries, at most ${Math.max(...sizes)} values in one\n`);

      expect(r.funnel.stages[0].count).toBe(N);
      expect(r.funnel.stages[1].count).toBe(N);
      expect(r.funnel.stages[2].count).toBe(N / 4 + N / 10 - N / 20); // replied (every 4th) or already interested (every 10th): reaching a later stage counts as reaching this one
      expect(r.funnel.stages[3].count).toBe(N / 10); // outcome INTERESTED on every 10th
      expect(r.funnel.stages[5].count).toBe(N / 50);
      expect(r.products).toHaveLength(5);
      expect(r.channels.email.sent).toBe(N);
      expect(r.channels.calls.placed).toBe(N / 8);
      expect(sizes.length).toBeLessThanOrEqual(12); // a handful of raw queries
      expect(Math.max(...sizes)).toBeLessThanOrEqual(12); // bind values only for the tenant, the dates and the zone: no ids
      expect(ms).toBeLessThan(15_000); // about 0.6 s on a quiet machine; the query count above is the real guard
    });
  });
});
