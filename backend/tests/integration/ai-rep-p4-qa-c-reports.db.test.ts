/**
 * QA (Phase 4 round 2, part C): the Results report. Known data is seeded and every number below was worked out by hand:
 * the funnel, per product, per channel, per step, call hours, opt-out warnings, meetings, call tools, the cost estimate.
 * Also: empty ranges, the day boundary in the business's zone (including daylight-saving days), the 366 day limit, bad
 * dates, tenant isolation, owner/admin only, no lead-level personal data, PUT /reports/settings validation, and speed with
 * 40,000 enrolled leads. Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import express from 'express';
import type { AddressInfo } from 'net';
import { cleanOwners, dbEnabled, seedOwner, SeededOwner } from './ai-rep-p4-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;

d('QA P4 C: the Results report (database)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const { getResults } = require('../../src/modules/ai-rep/reports/reports.service');
  const { reportsController } = require('../../src/modules/ai-rep/reports/reports.controller');
  const { getReportSettings, saveReportSettings, readReportSettings } = require('../../src/modules/ai-rep/reports/reports.settings');
  const avail = require('../../src/modules/ai-rep/booking/availability');
  /* eslint-enable @typescript-eslint/no-var-requires */
  jest.setTimeout(240_000);

  const owners: SeededOwner[] = [];
  const servers: any[] = [];
  const NOW = new Date('2026-12-09T15:00:00Z');
  const run = randomUUID().slice(0, 6);

  const listen = async (app: any) => {
    const server: any = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  };
  afterAll(async () => {
    for (const s of servers) await new Promise((r) => s.close(r));
    for (const o of owners) {
      await prisma.lead.deleteMany({ where: { tenantId: o.tenantId } });
      await prisma.aiRepNoticeCap.deleteMany({ where: { tenantId: o.tenantId } });
    }
    await cleanOwners(prisma, owners);
    await prisma.$disconnect();
  });

  async function tenant(timezone = 'America/Toronto', settings: Record<string, unknown> = {}) {
    const owner = await seedOwner(prisma, { timezone });
    owners.push(owner);
    await prisma.aiRepSettings.create({ data: { tenantId: owner.tenantId, enabled: true, ...settings } });
    return owner;
  }
  let seq = 0;
  async function enroll(o: SeededOwner, p: { product?: string | null; outcome?: string | null; startedAt: string; leadStatus?: string; lead?: Record<string, unknown> }) {
    seq++;
    const lead = await prisma.lead.create({ data: { tenantId: o.tenantId, firstName: `ZZFirst${run}${seq}`, lastName: `ZZLast${run}${seq}`, email: `zz${run}${seq}@p4c-qa.invalid`, phone: `+1416777${String(1000 + seq).slice(-4)}`, companyName: `ZZCompany${run}${seq}`, status: p.leadStatus ?? 'CONTACTED', ...(p.lead ?? {}) } });
    const enrollment = await prisma.aiRepEnrollment.create({
      data: { tenantId: o.tenantId, leadId: lead.id, ownerUserId: o.userId, ownerEmployeeId: o.employeeId, status: 'ACTIVE', product: p.product ?? null, outcome: p.outcome ?? null, startedAt: new Date(p.startedAt) },
    });
    return { lead, enrollment };
  }
  let tick = 0;
  const ev = (o: SeededOwner, e: { enrollment: any; lead: any }, type: string, at: string, channel: string | null = null, metadata: Record<string, unknown> | undefined = undefined) =>
    prisma.aiRepEvent.create({ data: { tenantId: o.tenantId, enrollmentId: e.enrollment.id, leadId: e.lead.id, type, channel, summary: `qa ${type}`, metadata, createdAt: new Date(new Date(at).getTime() + (++tick % 900) * 1000) } });
  const msg = (o: SeededOwner, e: { lead: any; enrollment: any }, over: Record<string, unknown>) =>
    prisma.aiRepMessage.create({ data: { tenantId: o.tenantId, leadId: e.lead.id, enrollmentId: e.enrollment.id, channel: 'SMS', direction: 'OUTBOUND', sentBy: 'AI', body: 'qa', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'SENT', fromNumber: '+14165550100', toNumber: '+14165550101', createdAt: new Date('2026-12-03T15:30:00Z'), ...over } });
  const call = (o: SeededOwner, e: { lead: any; enrollment: any }, over: Record<string, unknown>) =>
    prisma.aiRepCall.create({ data: { tenantId: o.tenantId, enrollmentId: e.enrollment.id, leadId: e.lead.id, attempt: 1, idempotencyKey: `qa-${randomUUID()}`, platformCallId: `qa-${randomUUID().slice(0, 8)}`, toNumber: '+14165550102', status: 'COMPLETED', startedAt: new Date('2026-12-03T16:00:00Z'), ...over } });
  const meeting = (o: SeededOwner, over: Record<string, unknown>) =>
    prisma.aiRepMeeting.create({ data: { tenantId: o.tenantId, ownerUserId: o.userId, startsAt: new Date('2026-12-20T15:00:00Z'), endsAt: new Date('2026-12-20T15:30:00Z'), source: 'LINK', guestName: 'ZZGuest', manageToken: avail.newManageToken(), createdAt: new Date('2026-12-03T17:00:00Z'), ...over } });

  // ============================================================================================================================
  describe('known data, every number checked by hand (Toronto, 1 to 7 December 2026)', () => {
    let A: SeededOwner;
    let other: SeededOwner;
    let report: any;
    const T = '2026-12-03T15:00:00Z';
    const E: Record<string, any> = {};

    beforeAll(async () => {
      A = await tenant('America/Toronto');
      other = await tenant('America/Toronto');
      // Ten enrollments started inside the range: six of "Zodo CRM", four of "Zodo Pro".
      const plan: Array<[string, string, string | null, string?]> = [
        ['E1', 'Zodo CRM', 'INTERESTED', 'WON'], ['E2', 'Zodo CRM', 'NO_RESPONSE'], ['E3', 'Zodo CRM', 'INTERESTED'], ['E4', 'Zodo CRM', null], ['E5', 'Zodo CRM', 'NOT_INTERESTED'], ['E6', 'Zodo CRM', null, 'WON'],
        ['E7', 'Zodo Pro', 'MEETING_BOOKED'], ['E8', 'Zodo Pro', 'OPTED_OUT'], ['E9', 'Zodo Pro', null], ['E10', 'Zodo Pro', null],
      ];
      for (const [key, product, outcome, leadStatus] of plan) E[key] = await enroll(A, { product, outcome, startedAt: '2026-12-02T14:00:00Z', leadStatus });
      // Outside the range (never counted anywhere): started on 30 November local, and on 8 December local.
      E.before = await enroll(A, { product: 'Zodo CRM', outcome: 'INTERESTED', startedAt: '2026-12-01T04:59:59Z' });
      E.after = await enroll(A, { product: 'Zodo CRM', outcome: 'INTERESTED', startedAt: '2026-12-08T05:00:00Z' });

      // E1: three emails, a reply after the second, a meeting.
      await ev(A, E.E1, 'EMAIL_SENT', T, 'EMAIL'); await ev(A, E.E1, 'EMAIL_SENT', '2026-12-03T16:00:00Z', 'EMAIL'); await ev(A, E.E1, 'REPLY_RECEIVED', '2026-12-03T17:00:00Z', 'EMAIL'); await ev(A, E.E1, 'EMAIL_SENT', '2026-12-03T18:00:00Z', 'EMAIL');
      await ev(A, E.E1, 'AUTO_REPLIED', '2026-12-03T17:30:00Z', 'EMAIL');
      // E2: two emails, nothing back.
      await ev(A, E.E2, 'EMAIL_SENT', T, 'EMAIL'); await ev(A, E.E2, 'EMAIL_SENT', '2026-12-03T16:00:00Z', 'EMAIL');
      // E3: an SMS, an answer.
      await ev(A, E.E3, 'MESSAGE_SENT', T, 'SMS'); await ev(A, E.E3, 'MESSAGE_RECEIVED', '2026-12-03T16:00:00Z', 'SMS');
      // E4: two WhatsApp messages, no answer.
      await ev(A, E.E4, 'MESSAGE_SENT', T, 'WHATSAPP'); await ev(A, E.E4, 'MESSAGE_SENT', '2026-12-03T16:00:00Z', 'WHATSAPP');
      // E5: two calls placed, the second answered.
      await ev(A, E.E5, 'CALL_STARTED', T, 'CALL'); await ev(A, E.E5, 'CALL_STARTED', '2026-12-03T16:00:00Z', 'CALL'); await ev(A, E.E5, 'CALL_FINISHED', '2026-12-03T16:10:00Z', 'CALL', { status: 'COMPLETED' });
      // E7: one email, a reply, a meeting; an automatic answer.
      await ev(A, E.E7, 'EMAIL_SENT', T, 'EMAIL'); await ev(A, E.E7, 'REPLY_RECEIVED', '2026-12-03T16:00:00Z', 'EMAIL'); await ev(A, E.E7, 'AUTO_REPLIED', '2026-12-03T16:30:00Z', 'EMAIL');
      // E8: one email, then asked not to be emailed.
      await ev(A, E.E8, 'EMAIL_SENT', T, 'EMAIL'); await ev(A, E.E8, 'STOPPED', '2026-12-03T16:00:00Z', null, { outcome: 'OPTED_OUT', reason: 'Lead asked not to be emailed again' });
      // E9: one SMS, then STOP.
      await ev(A, E.E9, 'MESSAGE_SENT', T, 'SMS'); await ev(A, E.E9, 'OPT_OUT', '2026-12-03T16:00:00Z', 'SMS');
      // E10: one call, then do-not-call.
      await ev(A, E.E10, 'CALL_STARTED', T, 'CALL'); await ev(A, E.E10, 'DO_NOT_CALL', '2026-12-03T16:00:00Z', 'CALL');
      // Events of the two enrollments outside the range, inside the range's dates, and an event before the range: counted in the channel totals only by their own date.
      await ev(A, E.before, 'EMAIL_SENT', '2026-12-01T03:00:00Z', 'EMAIL'); // the evening of 30 November local: outside
      await ev(A, E.after, 'EMAIL_SENT', '2026-12-08T05:00:00Z', 'EMAIL'); // 00:00:00 on 8 December local: outside

      // Meetings: E1's and E7's (linked), one booked on a call, one cancelled.
      await meeting(A, { enrollmentId: E.E1.enrollment.id, leadId: E.E1.lead.id, source: 'EMAIL' });
      await meeting(A, { enrollmentId: E.E7.enrollment.id, leadId: E.E7.lead.id, source: 'LINK', startsAt: new Date('2026-12-21T15:00:00Z'), endsAt: new Date('2026-12-21T15:30:00Z') });
      await meeting(A, { source: 'CALL', startsAt: new Date('2026-12-22T15:00:00Z'), endsAt: new Date('2026-12-22T15:30:00Z') });
      await meeting(A, { source: 'LINK', status: 'CANCELLED', startsAt: new Date('2026-12-23T15:00:00Z'), endsAt: new Date('2026-12-23T15:30:00Z') });

      // Calls (E5: answered 90 s, then no answer; E10: voicemail 20 s; one failed 30 s; one still open).
      await call(A, E.E5, { status: 'COMPLETED', salesOutcome: 'NOT_INTERESTED', durationSeconds: 90, startedAt: new Date('2026-12-03T16:00:00Z') });
      await call(A, E.E5, { status: 'NO_ANSWER', startedAt: new Date('2026-12-03T15:00:00Z') });
      await call(A, E.E10, { status: 'VOICEMAIL', durationSeconds: 20, startedAt: new Date('2026-12-03T15:00:00Z') });
      await call(A, E.E10, { status: 'FAILED', durationSeconds: 30, startedAt: new Date('2026-12-04T15:00:00Z') });
      await call(A, E.E10, { status: 'DIALING', startedAt: new Date('2026-12-05T15:00:00Z') });

      // Messages: SMS delivered (E3), failed (E9), queued (E3, not yet sent), one sent by a person; E3's answer. WhatsApp: sent and read (E4).
      await msg(A, E.E3, { channel: 'SMS', status: 'DELIVERED' });
      await msg(A, E.E9, { channel: 'SMS', status: 'FAILED' });
      await msg(A, E.E3, { channel: 'SMS', status: 'QUEUED' });
      await msg(A, E.E3, { channel: 'SMS', status: 'SENT', sentBy: 'USER' });
      await msg(A, E.E3, { channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', status: 'RECEIVED', createdAt: new Date('2026-12-03T16:30:00Z') });
      await msg(A, E.E4, { channel: 'WHATSAPP', status: 'SENT' });
      await msg(A, E.E4, { channel: 'WHATSAPP', status: 'READ' });

      // Call tools: product lookup twice (one answered), a booking, a callback that failed; two follow-ups.
      await ev(A, E.E5, 'CALL_TOOL', '2026-12-03T16:05:00Z', 'CALL', { tool: 'get_product_info', success: true });
      await ev(A, E.E5, 'CALL_TOOL', '2026-12-03T16:06:00Z', 'CALL', { tool: 'get_product_info', success: false });
      await ev(A, E.E5, 'CALL_TOOL', '2026-12-03T16:07:00Z', 'CALL', { tool: 'book_meeting', success: true });
      await ev(A, E.E5, 'CALL_TOOL', '2026-12-03T16:08:00Z', 'CALL', { tool: 'request_callback', success: false });
      await ev(A, E.E5, 'CALL_FOLLOW_UP', '2026-12-03T16:09:00Z', 'CALL', { tool: 'check_availability', reason: 'TIMEOUT' });
      await ev(A, E.E10, 'CALL_FOLLOW_UP', '2026-12-03T16:09:00Z', 'CALL', { tool: 'check_availability', reason: 'ERROR' });

      // Another business with its own busy data: nothing of it may appear in A's report.
      const x = await enroll(other, { product: 'ZZ-OTHER-PRODUCT', outcome: 'INTERESTED', startedAt: '2026-12-02T14:00:00Z', leadStatus: 'WON' });
      for (let i = 0; i < 5; i++) await ev(other, x, 'EMAIL_SENT', T, 'EMAIL');
      await call(other, x, { status: 'COMPLETED', durationSeconds: 600 });
      await msg(other, x, { channel: 'SMS', status: 'DELIVERED' });
      await meeting(other, { source: 'LINK' });

      await prisma.aiRepSettings.update({ where: { tenantId: A.tenantId }, data: { reportSettings: { currency: 'cad', prices: { email: 0.01, callMinute: 0.1, sms: 0.02, whatsapp: 0.03 }, warn: { email: 0.2, message: 0.5 } } } });
      report = await getResults(A.tenantId, { from: '2026-12-01', to: '2026-12-07' }, NOW);
    });

    it('the range is echoed as whole days in the business zone', () => {
      expect(report.range).toEqual({ from: '2026-12-01', to: '2026-12-07', timezone: 'America/Toronto', days: 7 });
    });
    it('funnel: enrolled 10, contacted 9, replied 4, interested 3, meeting 2, won 2, with the percentages', () => {
      const stages = Object.fromEntries(report.funnel.stages.map((s: any) => [s.key, s]));
      expect(report.funnel.stages.map((s: any) => s.count)).toEqual([10, 9, 4, 3, 2, 2]);
      expect(stages.enrolled).toMatchObject({ pctOfEnrolled: 1, pctOfPrevious: null });
      expect(stages.contacted).toMatchObject({ pctOfEnrolled: 0.9, pctOfPrevious: 0.9 });
      expect(stages.replied).toMatchObject({ pctOfEnrolled: 0.4, pctOfPrevious: 0.4444 });
      expect(stages.interested).toMatchObject({ pctOfEnrolled: 0.3, pctOfPrevious: 0.75 });
      expect(stages.meetingBooked).toMatchObject({ pctOfEnrolled: 0.2, pctOfPrevious: 0.6667 });
      expect(stages.won).toMatchObject({ pctOfEnrolled: 0.2, pctOfPrevious: 1 });
    });
    it('products: CRM 6 enrolled, 5 contacted, 3 replied, 2 interested, 1 meeting; Pro 4, 4, 1, 1, 1; the rates follow', () => {
      const byName = Object.fromEntries(report.products.map((p: any) => [p.product, p]));
      expect(byName['Zodo CRM']).toMatchObject({ enrolled: 6, contacted: 5, replied: 3, interested: 2, meetings: 1, replyRate: 0.6, interestedRate: 0.4 });
      expect(byName['Zodo Pro']).toMatchObject({ enrolled: 4, contacted: 4, replied: 1, interested: 1, meetings: 1, replyRate: 0.25, interestedRate: 0.25 });
      expect(report.products).toHaveLength(2);
    });
    it('email: 7 sent, 2 automatic replies, 4 leads emailed, 2 replied (0.5), no tracking so no open rate', () => {
      expect(report.channels.email).toEqual({ sent: 7, autoReplies: 2, tracked: 0, opened: 0, openRate: null, leadsEmailed: 4, leadsReplied: 2, replyRate: 0.5 });
    });
    it('calls: 3 placed (answered + no answer + voicemail), 1 answered (0.3333), 90 s average, 2.3 minutes in all (the failed and open ones are not "placed"), outcomes by name', () => {
      expect(report.channels.calls).toEqual({ placed: 3, answered: 1, answerRate: 0.3333, averageSeconds: 90, totalMinutes: 2.3, outcomes: { NOT_INTERESTED: 1 } });
    });
    it('SMS: 3 sent (delivered, failed and one by a person; the queued one is not sent), 1 delivered, 1 failed, delivery 0.3333; 2 leads messaged by the AI, 1 answered (0.5)', () => {
      expect(report.channels.sms).toEqual({ sent: 3, delivered: 1, failed: 1, deliveryRate: 0.3333, leadsMessaged: 2, leadsReplied: 1, replyRate: 0.5 });
    });
    it('WhatsApp: 2 sent, 1 read counts as delivered (0.5), 1 lead messaged, none answered (0)', () => {
      expect(report.channels.whatsapp).toEqual({ sent: 2, delivered: 1, failed: 0, deliveryRate: 0.5, leadsMessaged: 1, leadsReplied: 0, replyRate: 0 });
    });
    it('steps: each channel step with its sends and the replies credited to the contact just before them', () => {
      const rows = report.steps.map((s: any) => `${s.channel}#${s.step}: ${s.sent}/${s.replies}/${s.replyRate}`);
      expect(rows).toEqual([
        'CALL#1: 2/0/0', 'CALL#2: 1/1/1',
        'EMAIL#1: 4/1/0.25', 'EMAIL#2: 2/1/0.5', 'EMAIL#3: 1/0/0',
        'SMS#1: 2/1/0.5',
        'WHATSAPP#1: 1/0/0', 'WHATSAPP#2: 1/0/0',
      ]);
    });
    it('opt-outs: email 1 of 4 (0.25 over the 0.2 level: warning), call 1 of 2 (0.5 is not over 0.5), SMS 1 of 2 (no warning), WhatsApp 0 of 1', () => {
      expect(report.optOuts).toEqual([
        { channel: 'EMAIL', contacted: 4, optedOut: 1, rate: 0.25, threshold: 0.2, warning: true },
        { channel: 'CALL', contacted: 2, optedOut: 1, rate: 0.5, threshold: 0.5, warning: false },
        { channel: 'SMS', contacted: 2, optedOut: 1, rate: 0.5, threshold: 0.5, warning: false },
        { channel: 'WHATSAPP', contacted: 1, optedOut: 0, rate: 0, threshold: 0.5, warning: false },
      ]);
    });
    it('meetings: 3 booked (EMAIL, LINK, CALL), 1 cancelled, 1 booked on a call', () => {
      expect(report.meetings).toEqual({ booked: 3, cancelled: 1, bySource: { EMAIL: 1, LINK: 1, CALL: 1 }, bookedOnCalls: 1 });
    });
    it('call tools: 4 lookups, 2 succeeded, by tool, 2 follow-ups', () => {
      expect(report.callTools.total).toBe(4);
      expect(report.callTools.succeeded).toBe(2);
      expect(report.callTools.followUps).toBe(2);
      const by = Object.fromEntries(report.callTools.byTool.map((t: any) => [t.tool, [t.count, t.succeeded]]));
      expect(by).toEqual({ get_product_info: [2, 1], book_meeting: [1, 1], request_callback: [1, 0] });
    });
    it('cost estimate: 9 emails x 0.01 + 2.3 minutes x 0.10 + 3 SMS x 0.02 + 2 WhatsApp x 0.03 = 0.44 CAD; tokens are never guessed', () => {
      const lines = Object.fromEntries(report.cost.lines.map((l: any) => [l.key, l]));
      expect(report.cost.currency).toBe('CAD');
      expect(lines.email).toMatchObject({ quantity: 9, price: 0.01, amount: 0.09 });
      expect(lines.calls).toMatchObject({ quantity: 2.3, price: 0.1, amount: 0.23 });
      expect(lines.sms).toMatchObject({ quantity: 3, price: 0.02, amount: 0.06 });
      expect(lines.whatsapp).toMatchObject({ quantity: 2, price: 0.03, amount: 0.06 });
      expect(lines.tokens).toMatchObject({ quantity: null, price: null, amount: null });
      expect(report.cost.total).toBe(0.44);
      expect(report.cost.estimate).toBe(true);
      expect(report.cost.tokens).toBeNull();
    });
    it('time saved: 20 actions (7 emails, 2 automatic replies, 4 messages, 3 calls, 4 lookups)', () => {
      expect(report.timeSaved.actions).toBe(20);
      expect(Object.fromEntries(report.timeSaved.breakdown.map((b: any) => [b.key, b.count]))).toMatchObject({ emails: 7, autoReplies: 2, messages: 4, calls: 3, callLookups: 4, meetingOffers: 0, reminders: 0 });
    });
    it('a price that is not entered gives no amount for that line and is left out of the total', async () => {
      await prisma.aiRepSettings.update({ where: { tenantId: A.tenantId }, data: { reportSettings: { currency: 'CAD', prices: { email: null, callMinute: 0.1, sms: 0.02, whatsapp: null }, warn: { email: 0.2, message: 0.5 } } } });
      const r = await getResults(A.tenantId, { from: '2026-12-01', to: '2026-12-07' }, NOW);
      const lines = Object.fromEntries(r.cost.lines.map((l: any) => [l.key, l]));
      expect(lines.email.amount).toBeNull();
      expect(lines.whatsapp.amount).toBeNull();
      expect(r.cost.total).toBe(0.29);
      await prisma.aiRepSettings.update({ where: { tenantId: A.tenantId }, data: { reportSettings: { currency: 'USD', prices: { email: null, callMinute: null, sms: null, whatsapp: null }, warn: { email: 0.02, message: 0.03 } } } });
      expect((await getResults(A.tenantId, { from: '2026-12-01', to: '2026-12-07' }, NOW)).cost.total).toBeNull();
    });
    it('another business\'s numbers are not in this report, and this report holds no lead name, email, phone or company', () => {
      const text = JSON.stringify(report);
      expect(text).not.toContain('ZZ-OTHER-PRODUCT');
      expect(text).not.toMatch(/ZZFirst|ZZLast|ZZCompany|ZZGuest|p4c-qa\.invalid|\+1416777/);
      expect(text).not.toContain(A.tenantId);
      expect(text).not.toContain(A.userId);
      expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
    });
    it('the other business sees only its own numbers', async () => {
      const r = await getResults(other.tenantId, { from: '2026-12-01', to: '2026-12-07' }, NOW);
      expect(r.funnel.stages.map((s: any) => s.count)).toEqual([1, 1, 1, 1, 0, 1]);
      expect(r.channels.email.sent).toBe(5);
      expect(r.products.map((p: any) => p.product)).toEqual(['ZZ-OTHER-PRODUCT']);
    });
    it('a single day, the default range and a range with data on one edge only', async () => {
      const day = await getResults(A.tenantId, { from: '2026-12-03', to: '2026-12-03' }, NOW);
      expect(day.range.days).toBe(1);
      expect(day.channels.email.sent).toBe(7);
      const quiet = await getResults(A.tenantId, { from: '2026-12-04', to: '2026-12-07' }, NOW);
      expect(quiet.channels.email.sent).toBe(0);
      expect(quiet.funnel.stages[0].count).toBe(0);
      const dflt = await getResults(A.tenantId, {}, NOW); // the last 30 days up to 9 December
      expect(dflt.range).toMatchObject({ from: '2026-11-10', to: '2026-12-09', days: 30 });
      expect(dflt.funnel.stages[0].count).toBe(12); // the two outside enrollments (30 November, 8 December) are inside 30 days
    });
  });

  // ============================================================================================================================
  describe('time of day, in the lead\'s own zone', () => {
    it('answer rate by hour and weekday uses each lead\'s zone, the business zone when the lead has none or an unknown one', async () => {
      const o = await tenant('America/Toronto');
      const mk = async (tz: string | null, status: string, at: string) => {
        const e = await enroll(o, { startedAt: '2026-12-02T14:00:00Z', lead: { timezone: tz } });
        await call(o, e, { status, startedAt: new Date(at) });
      };
      await mk('America/Los_Angeles', 'COMPLETED', '2026-12-03T15:30:00Z'); // Thursday 07:30
      await mk('America/Los_Angeles', 'NO_ANSWER', '2026-12-03T15:45:00Z'); // Thursday 07:45
      await mk('Asia/Kolkata', 'COMPLETED', '2026-12-04T03:00:00Z'); // Friday 08:30
      await mk(null, 'BUSY', '2026-12-05T20:00:00Z'); // business zone: Saturday 15:00
      await mk('Nonsense/Zone', 'VOICEMAIL', '2026-12-05T20:30:00Z'); // business zone: Saturday 15:30
      await mk('Pacific/Kiritimati', 'COMPLETED', '2026-12-03T10:00:00Z'); // Friday 00:00 (UTC+14)
      await mk('America/Toronto', 'FAILED', '2026-12-03T15:00:00Z'); // failed starts are not placed
      const r = await getResults(o.tenantId, { from: '2026-12-01', to: '2026-12-07' }, NOW);
      const h = Object.fromEntries(r.time.byHour.filter((b: any) => b.placed).map((b: any) => [b.hour, [b.placed, b.answered, b.answerRate]]));
      expect(h).toEqual({ 7: [2, 1, 0.5], 8: [1, 1, 1], 15: [2, 0, 0], 0: [1, 1, 1] });
      const w = Object.fromEntries(r.time.byWeekday.filter((b: any) => b.placed).map((b: any) => [b.weekday, [b.placed, b.answered]]));
      expect(w).toEqual({ 4: [2, 1], 5: [2, 2], 6: [2, 0] });
      expect(r.time.byHour).toHaveLength(24);
      expect(r.time.byWeekday).toHaveLength(7);
    });
  });

  // ============================================================================================================================
  describe('the day boundary in the business zone (including daylight-saving days)', () => {
    const edge = async (o: SeededOwner, startedAt: string) => { const e = await enroll(o, { startedAt }); await ev(o, e, 'EMAIL_SENT', startedAt, 'EMAIL'); return e; };
    it('an ordinary day: the first and last second of the local range are inside, the seconds just outside are not (Toronto, 1 to 7 December)', async () => {
      const o = await tenant('America/Toronto');
      await edge(o, '2026-12-01T04:59:58Z'); // outside (30 November local)
      await edge(o, '2026-12-01T05:00:00Z'); // inside (the first second of 1 December)
      await edge(o, '2026-12-08T04:59:58Z'); // inside (23:59:58 on 7 December)
      await edge(o, '2026-12-08T05:00:00Z'); // outside
      const r = await getResults(o.tenantId, { from: '2026-12-01', to: '2026-12-07' }, NOW);
      expect(r.funnel.stages[0].count).toBe(2);
      expect(r.channels.email.sent).toBe(2);
    });
    it('the spring change (Toronto, 14 March 2027, a 23 hour day) and the fall change (1 November 2026, a 25 hour day)', async () => {
      const o = await tenant('America/Toronto');
      for (const t of ['2027-03-14T04:59:58Z', '2027-03-14T05:00:00Z', '2027-03-15T03:59:58Z', '2027-03-15T04:00:00Z']) await edge(o, t);
      const spring = await getResults(o.tenantId, { from: '2027-03-14', to: '2027-03-14' }, NOW);
      expect(spring.channels.email.sent).toBe(2);
      expect(spring.funnel.stages[0].count).toBe(2);
      const p = await tenant('America/Toronto');
      for (const t of ['2026-11-01T03:59:58Z', '2026-11-01T04:00:00Z', '2026-11-02T04:59:58Z', '2026-11-02T05:00:00Z']) await edge(p, t);
      const fall = await getResults(p.tenantId, { from: '2026-11-01', to: '2026-11-01' }, NOW);
      expect(fall.channels.email.sent).toBe(2);
      expect(fall.funnel.stages[0].count).toBe(2);
    });
    it('a zone ahead of UTC (Auckland): the local day starts at 11:00 UTC the day before', async () => {
      const o = await tenant('Pacific/Auckland');
      await edge(o, '2026-12-09T10:59:58Z'); // 23:59:58 on 9 December local
      await edge(o, '2026-12-09T11:00:00Z'); // 00:00:00 on 10 December local
      await edge(o, '2026-12-10T10:59:58Z'); // 23:59:58 on 10 December local
      await edge(o, '2026-12-10T11:00:00Z'); // 11 December
      const r = await getResults(o.tenantId, { from: '2026-12-10', to: '2026-12-10' }, NOW);
      expect(r.channels.email.sent).toBe(2);
    });
    it('P4-R2-BUG-9: Havana, whose midnight does not exist on the spring change, starts that day at its first real moment (00:00 local is skipped, so 01:00)', async () => {
      const o = await tenant('America/Havana');
      // 14 March 2027: clocks go from 00:00 to 01:00 (UTC-5 to UTC-4). 05:00Z is 01:00 local the first real moment of the day; 04:30Z is 23:30 on 13 March.
      await edge(o, '2027-03-14T04:30:00Z');
      await edge(o, '2027-03-14T05:00:00Z');
      const r = await getResults(o.tenantId, { from: '2027-03-14', to: '2027-03-14' }, NOW);
      expect(r.channels.email.sent).toBe(1);
    });
  });

  // ============================================================================================================================
  describe('empty data, bad dates and the range limits', () => {
    it('a business with nothing at all: zeros and "not measured", no NaN, no error, every list has its fixed shape', async () => {
      const o = await tenant('America/Toronto');
      const r = await getResults(o.tenantId, {}, NOW);
      expect(r.funnel.stages.map((s: any) => s.count)).toEqual([0, 0, 0, 0, 0, 0]);
      expect(r.funnel.stages.every((s: any) => s.pctOfEnrolled === null && (s.pctOfPrevious === null))).toBe(true);
      expect(r.channels.email).toMatchObject({ sent: 0, openRate: null, replyRate: null });
      expect(r.channels.calls).toMatchObject({ placed: 0, answerRate: null, averageSeconds: null, totalMinutes: 0 });
      expect(r.channels.sms).toMatchObject({ sent: 0, deliveryRate: null, replyRate: null });
      expect(r.products).toEqual([]);
      expect(r.steps).toEqual([]);
      expect(r.optOuts.map((x: any) => [x.channel, x.contacted, x.optedOut, x.rate, x.warning])).toEqual([['EMAIL', 0, 0, null, false], ['CALL', 0, 0, null, false], ['SMS', 0, 0, null, false], ['WHATSAPP', 0, 0, null, false]]);
      expect(r.meetings).toEqual({ booked: 0, cancelled: 0, bySource: {}, bookedOnCalls: 0 });
      expect(r.callTools).toEqual({ total: 0, succeeded: 0, byTool: [], followUps: 0 });
      expect(r.cost.total).toBeNull();
      expect(r.timeSaved.actions).toBe(0);
      expect(JSON.stringify(r)).not.toMatch(/NaN|Infinity|undefined/);
    });
    it('a tenant with no settings row, and one whose stored report settings are hand-damaged, still gets a report with the defaults', async () => {
      const owner = await seedOwner(prisma, { timezone: 'America/Toronto' });
      owners.push(owner);
      expect((await getResults(owner.tenantId, {}, NOW)).cost.currency).toBe('USD');
      await prisma.aiRepSettings.create({ data: { tenantId: owner.tenantId, enabled: true, reportSettings: { currency: 'lots', prices: { email: -5 }, warn: 'no' } } });
      const r = await getResults(owner.tenantId, {}, NOW);
      expect(r.cost.currency).toBe('USD');
      expect(readReportSettings('garbage')).toMatchObject({ currency: 'USD' });
      expect(readReportSettings(null)).toMatchObject({ currency: 'USD' });
      expect(readReportSettings({ currency: 'eur' }).currency).toMatch(/^(EUR|USD)$/);
    });
    it('a tenant with no timezone uses UTC', async () => {
      const owner = await seedOwner(prisma);
      owners.push(owner);
      await prisma.aiRepSettings.create({ data: { tenantId: owner.tenantId, enabled: true } });
      expect((await getResults(owner.tenantId, { from: '2026-12-01', to: '2026-12-01' }, NOW)).range.timezone).toBe('UTC');
    });
    it('366 days is allowed and answers; 367 days is refused; a bad date is refused with a clear message', async () => {
      const o = await tenant('America/Toronto');
      expect((await getResults(o.tenantId, { from: '2025-12-09', to: '2026-12-09' }, NOW)).range.days).toBe(366);
      await expect(getResults(o.tenantId, { from: '2025-12-08', to: '2026-12-09' }, NOW)).rejects.toThrow(/366/);
      await expect(getResults(o.tenantId, { from: '2026-02-30', to: '2026-03-01' }, NOW)).rejects.toThrow(/does not exist/);
      await expect(getResults(o.tenantId, { from: '2026-12-10', to: '2026-12-01' }, NOW)).rejects.toThrow(/after/);
      await expect(getResults(o.tenantId, { days: 0 }, NOW)).rejects.toThrow();
    });
  });

  // ============================================================================================================================
  describe('the API: owner and admin only, validation, tenant isolation', () => {
    let a: SeededOwner;
    let b: SeededOwner;
    let who: 'owner' | 'admin' | 'sales' | 'fakeAdmin' | 'ownerB' | 'none' = 'owner';
    let url = '';
    const roleOf: Record<string, { isSystemRole: boolean; name: string }> = { owner: { isSystemRole: true, name: 'Owner' }, admin: { isSystemRole: true, name: 'Admin' }, sales: { isSystemRole: false, name: 'Sales' }, fakeAdmin: { isSystemRole: false, name: 'Admin' }, ownerB: { isSystemRole: true, name: 'Owner' } };

    beforeAll(async () => {
      a = await tenant('America/Toronto');
      b = await tenant('America/Toronto');
      const app = express();
      app.use(express.json({ limit: '50kb' }));
      app.use((req: any, res: any, next: any) => {
        if (who === 'none') return res.status(401).json({ success: false });
        const t = who === 'ownerB' ? b : a;
        req.user = { userId: t.userId, employeeId: t.employeeId, tenantId: t.tenantId };
        req.context = { tenantId: t.tenantId };
        req.tenant = { id: t.tenantId, settings: { enabledModules: ['ai-assistant', 'leads', 'analytics'] } };
        req.dataAccess = { hasFullAccess: true, canAccessAllLeads: true, allowedClientIds: [], allowedProjectIds: [], employeeId: t.employeeId };
        req.permissions = ['sales_assistant.view', 'analytics.view'];
        req.employee = { id: t.employeeId, role: roleOf[who] };
        next();
      });
      app.get('/ai-rep/reports/results', reportsController.results);
      app.get('/ai-rep/reports/settings', reportsController.getSettings);
      app.put('/ai-rep/reports/settings', reportsController.saveSettings);
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      app.use((err: any, _req: any, res: any, _next: any) => res.status(err.statusCode || err.status || 500).json({ success: false, message: err.message }));
      url = await listen(app);
    });
    const api = async (as: typeof who, method: string, p: string, body?: unknown) => {
      who = as;
      const res = await fetch(`${url}/ai-rep/reports${p}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
      const text = await res.text();
      let json: any = null;
      try { json = JSON.parse(text); } catch { /* text */ }
      return { status: res.status, json, text, headers: res.headers };
    };
    const good = { currency: 'EUR', prices: { email: 0.5, callMinute: 1, sms: null, whatsapp: 0 }, warn: { email: 0.05, message: 0.1 } };

    it('only an owner or admin (a system role) may read results or settings or save settings: a rep, a custom role named Admin and a missing login are refused', async () => {
      for (const as of ['sales', 'fakeAdmin'] as const) {
        expect((await api(as, 'GET', '/results')).status).toBe(403);
        expect((await api(as, 'GET', '/settings')).status).toBe(403);
        expect((await api(as, 'PUT', '/settings', good)).status).toBe(403);
      }
      expect((await api('none', 'GET', '/results')).status).toBe(401);
      for (const as of ['owner', 'admin'] as const) {
        const r = await api(as, 'GET', '/results?days=7');
        expect(r.status).toBe(200);
        expect(r.headers.get('cache-control')).toMatch(/no-store/);
        expect((await api(as, 'GET', '/settings')).status).toBe(200);
      }
      expect((await getReportSettings(a.tenantId)).currency).toBe('USD'); // the refused saves changed nothing
    });
    it('the query is validated: unknown fields, bad dates, days out of range and a too long range are 400, never 500', async () => {
      for (const q of ['?days=0', '?days=367', '?days=abc', '?days=1.5', '?days=-1', '?from=2026-13-01', '?from=2026-02-30', '?from=20261201', '?to=tomorrow', '?from=2026-12-10&to=2026-12-01', '?from=2025-01-01&to=2026-12-09', '?foo=bar', '?tenantId=x', '?from=2026-12-01&from=2026-12-02', '?days=7&days=8']) {
        const r = await api('owner', 'GET', `/results${q}`);
        expect({ q, status: r.status }).toEqual({ q, status: 400 });
      }
      for (const q of ['', '?days=1', '?days=366', '?from=2026-12-01&to=2026-12-07', '?from=2026-12-01', '?to=2026-12-01&days=3']) expect({ q, status: (await api('owner', 'GET', `/results${q}`)).status }).toEqual({ q, status: 200 });
    });
    it('the tenant is always the signed-in one: another business\'s owner sees only its own settings and results', async () => {
      expect((await api('owner', 'PUT', '/settings', good)).status).toBe(200);
      expect((await api('owner', 'GET', '/settings')).json.data.settings.currency).toBe('EUR');
      expect((await api('ownerB', 'GET', '/settings')).json.data.settings.currency).toBe('USD');
      expect((await api('ownerB', 'GET', '/results?tenantId=' + a.tenantId)).status).toBe(400);
      const ra = await api('owner', 'GET', '/results?days=7');
      const rb = await api('ownerB', 'GET', '/results?days=7');
      expect(ra.json.data.cost.currency).toBe('EUR');
      expect(rb.json.data.cost.currency).toBe('USD');
    });
    it('PUT /reports/settings accepts a full valid body, normalises the currency and rejects everything else with 400', async () => {
      const ok = await api('owner', 'PUT', '/settings', { ...good, currency: ' usd ' });
      expect(ok.status).toBe(200);
      expect(ok.json.data.settings.currency).toBe('USD');
      expect((await getReportSettings(a.tenantId)).prices).toEqual(good.prices);
      const bad: Array<[string, unknown]> = [
        ['no body', undefined],
        ['empty object', {}],
        ['array', []],
        ['string', '"x"'],
        ['null', 'null'],
        ['missing prices', { currency: 'USD', warn: good.warn }],
        ['missing warn', { currency: 'USD', prices: good.prices }],
        ['missing a price', { ...good, prices: { email: 1, callMinute: 1, sms: 1 } }],
        ['extra field', { ...good, extra: 1 }],
        ['extra price', { ...good, prices: { ...good.prices, voice: 1 } }],
        ['currency too short', { ...good, currency: 'US' }],
        ['currency too long', { ...good, currency: 'USDD' }],
        ['currency symbol', { ...good, currency: 'U$D' }],
        ['currency digits', { ...good, currency: '123' }],
        ['currency number', { ...good, currency: 840 }],
        ['negative price', { ...good, prices: { ...good.prices, email: -0.01 } }],
        ['huge price', { ...good, prices: { ...good.prices, email: 100_001 } }],
        ['price as text', { ...good, prices: { ...good.prices, email: '0.5' } }],
        ['price NaN as text', { ...good, prices: { ...good.prices, email: 'NaN' } }],
        ['price undefined key', { ...good, prices: { ...good.prices, sms: undefined } }],
        ['warn zero', { ...good, warn: { email: 0, message: 0.1 } }],
        ['warn over one', { ...good, warn: { email: 1.01, message: 0.1 } }],
        ['warn text', { ...good, warn: { email: 'a', message: 0.1 } }],
        ['warn null', { ...good, warn: { email: null, message: 0.1 } }],
        ['prototype key', '{"__proto__": {"x": 1}, "currency": "USD"}'],
        ['nested prices', { ...good, prices: { ...good.prices, email: { a: 1 } } }],
        ['broken json', '{"currency": '],
      ];
      for (const [label, body] of bad) {
        const r = await api('owner', 'PUT', '/settings', body as never);
        expect({ label, status: r.status, ok: r.status >= 400 && r.status < 500 }).toEqual({ label, status: r.status, ok: true });
      }
      // None of the refused bodies changed what is stored.
      expect(await getReportSettings(a.tenantId)).toEqual({ ...good, currency: 'USD' });
      // The limits themselves are accepted.
      const edge = await api('owner', 'PUT', '/settings', { currency: 'JPY', prices: { email: 0, callMinute: 100_000, sms: null, whatsapp: null }, warn: { email: 0.001, message: 1 } });
      expect(edge.status).toBe(200);
    });
    it('a settings save for a business that has no AI Sales Rep row yet creates it without touching anything else', async () => {
      const t = await seedOwner(prisma, { timezone: 'America/Toronto' });
      owners.push(t);
      const saved = await saveReportSettings(t.tenantId, t.userId, good);
      expect(saved.currency).toBe('EUR');
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId: t.tenantId } });
      expect(row.enabled).toBe(false);
      expect(row.reportSettings.currency).toBe('EUR');
    });
  });

  // ============================================================================================================================
  describe('speed with 40,000 enrolled leads', () => {
    it('the report for a business with 40,000 enrollments, 120,000 events, 40,000 calls and meetings answers in a few seconds and counts correctly', async () => {
      const o = await tenant('America/Toronto');
      const t = o.tenantId;
      const p = t.slice(0, 8);
      const N = 40_000;
      await prisma.$executeRawUnsafe(`INSERT INTO "Lead" (id, "tenantId", "firstName", "lastName", email, status, timezone, "createdAt", "updatedAt")
        SELECT 'rl-${p}-' || g, '${t}', 'Bulk' || g, 'Lead', 'bulk' || g || '@p4c-bulk.invalid', (CASE WHEN g % 20 = 0 THEN 'WON' ELSE 'CONTACTED' END)::"LeadStatus", 'America/Toronto', now(), now() FROM generate_series(1, ${N}) g`);
      await prisma.$executeRawUnsafe(`INSERT INTO "AiRepEnrollment" (id, "tenantId", "leadId", "ownerUserId", status, outcome, product, "startedAt", "createdAt", "updatedAt")
        SELECT 're-${p}-' || g, '${t}', 'rl-${p}-' || g, '${o.userId}', 'COMPLETED', CASE WHEN g % 10 = 0 THEN 'INTERESTED' ELSE 'NO_RESPONSE' END, 'Product ' || (g % 5), timestamp '2026-12-03 15:00:00' + (g % 100000) * interval '1 second', now(), now() FROM generate_series(1, ${N}) g`);
      await prisma.$executeRawUnsafe(`INSERT INTO "AiRepEvent" (id, "enrollmentId", "tenantId", "leadId", type, channel, summary, "createdAt")
        SELECT 'ev-${p}-' || g || '-' || k, 're-${p}-' || g, '${t}', 'rl-${p}-' || g, CASE k WHEN 1 THEN 'EMAIL_SENT' WHEN 2 THEN 'EMAIL_SENT' ELSE 'REPLY_RECEIVED' END, 'EMAIL', 'qa', timestamp '2026-12-03 16:00:00' + (g % 50000) * interval '1 second' + k * interval '1 minute'
        FROM generate_series(1, ${N}) g, generate_series(1, 3) k WHERE k < 3 OR g % 4 = 0`);
      await prisma.$executeRawUnsafe(`INSERT INTO "AiRepCall" (id, "tenantId", "enrollmentId", "leadId", attempt, "idempotencyKey", "platformCallId", "toNumber", status, "durationSeconds", "startedAt", "createdAt", "updatedAt")
        SELECT 'rc-${p}-' || g, '${t}', 're-${p}-' || g, 'rl-${p}-' || g, 1, 'rk-${p}-' || g, 'rp-${p}-' || g, '+14165550000', CASE WHEN g % 3 = 0 THEN 'COMPLETED' ELSE 'NO_ANSWER' END, 60, timestamp '2026-12-03 15:00:00' + (g % 100000) * interval '1 second', now(), now() FROM generate_series(1, ${N}) g`);
      await prisma.$executeRawUnsafe('ANALYZE "AiRepEvent"');
      await prisma.$executeRawUnsafe('ANALYZE "AiRepEnrollment"');
      await prisma.$executeRawUnsafe('ANALYZE "AiRepCall"');
      const started = Date.now();
      const r = await getResults(t, { from: '2026-12-01', to: '2026-12-07' }, NOW);
      const ms = Date.now() - started;
      // eslint-disable-next-line no-console
      console.log(`C report with ${N} enrollments: ${ms} ms`);
      // Counted by hand from the SQL above: all 40,000 enrolled; every one has an email (contacted); a reply for g % 4 = 0 (10,000);
      // interested g % 10 = 0 (4,000); won g % 20 = 0 (2,000); emails sent 80,000; calls placed 40,000, answered g % 3 = 0 (13,333).
      expect(r.funnel.stages[1].count).toBe(40_000);
      expect(r.funnel.stages[5].count).toBe(2_000);
      expect(r.funnel.stages[0].count).toBe(40_000);
      expect(r.channels.email.sent).toBe(80_000);
      expect(r.channels.calls.placed).toBe(40_000);
      expect(r.channels.calls.answered).toBe(13_333);
      expect(r.products).toHaveLength(5);
      expect(r.products.reduce((s: number, x: any) => s + x.enrolled, 0)).toBe(40_000);
      expect(ms).toBeLessThan(8000);
      // And again, twenty at once: the reports do not pile up into something slow.
      const t0 = Date.now();
      await Promise.all(Array.from({ length: 10 }, () => getResults(t, { from: '2026-12-01', to: '2026-12-07' }, NOW)));
      expect(Date.now() - t0).toBeLessThan(40_000);
    });
  });
});
