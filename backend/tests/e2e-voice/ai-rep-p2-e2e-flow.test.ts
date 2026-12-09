/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-var-requires */
/**
 * C7 end to end: the real CRM (app, worker engine, webhook route) <-> the real platform API over real HTTP,
 * with a mocked telephony provider, mocked summary model and mocked storage. See README.md.
 * A scenario that exposes a bug is named with its E2E-BUG id and is expected to FAIL until the bug is fixed.
 */
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/emails/mailbox.repository', () => {
  const actual = jest.requireActual('../../src/modules/emails/mailbox.repository');
  return {
    ...actual,
    mailboxRepository: {
      ...actual.mailboxRepository,
      getRuntimeConfig: async (userId: string) => {
        const { currentCrm } = require('./ai-rep-p2-e2e-harness');
        const tenantId = currentCrm()?.mailboxes.get(userId);
        if (!tenantId) return null;
        return { tenantId, mailboxAddress: 'owner@qa-sender.test', smtp: { host: 'smtp.qa.local', user: 'qa', pass: 'qa', senderEmail: 'owner@qa-sender.test' } };
      },
    },
  };
});

import { createHmac } from 'crypto';
import * as H from './ai-rep-p2-e2e-harness';

const d = H.e2eEnabled ? describe : describe.skip;
jest.setTimeout(240_000);

const MIN = 60_000;
const DAYMS = 24 * 60 * MIN;

/** Offset of a zone at an instant, in ms. */
function offsetMs(zone: string, at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(at.getTime() / 1000) * 1000;
}
/** The instant of local clock time hh:mm, `dayOffset` days after today's date in the zone, with its ISO string in that zone's offset. */
function localTime(zone: string, dayOffset: number, hh: number, mm: number, from = new Date()) {
  const local = new Date(from.getTime() + offsetMs(zone, from));
  const wall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + dayOffset, hh, mm, 0);
  let instant = wall - offsetMs(zone, new Date(wall));
  instant = wall - offsetMs(zone, new Date(instant));
  const off = offsetMs(zone, new Date(instant)) / MIN;
  const sign = off < 0 ? '-' : '+';
  const abs = Math.abs(off);
  const iso = `${new Date(wall).toISOString().slice(0, 19)}${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}`;
  return { at: new Date(instant), iso };
}
const localParts = (zone: string, at: Date) => {
  const o = new Date(at.getTime() + offsetMs(zone, at));
  return { h: o.getUTCHours(), m: o.getUTCMinutes(), day: o.getUTCDay() };
};

d('AI calls end to end: real CRM <-> real platform (mocked provider)', () => {
  let crm: H.Crm;
  let openai: import('http').Server;
  const worlds: H.World[] = [];

  beforeAll(async () => {
    openai = await H.startMockOpenAi();
    await H.startPlatform(true);
    crm = await H.bootCrm();
    H.setCurrentCrm(crm);
  }, 240_000);

  afterAll(async () => {
    await H.stopPlatform();
    await new Promise((r) => crm?.server.close(r));
    await new Promise((r) => openai?.close(r));
    await crm?.prisma.$disconnect();
  });

  // ---- helpers ------------------------------------------------------------------------------
  const prisma = () => crm.prisma;

  async function world(label: string, plan: Array<{ channel: 'EMAIL' | 'CALL'; day: number }>, extra: Record<string, unknown> = {}) {
    const w = await H.newWorld(crm, label);
    worlds.push(w);
    const saved = await H.saveConnection(w);
    expect(saved.status).toBe(200);
    await H.putSettings(w, H.callSettings(w, plan, extra));
    return w;
  }

  async function state(w: H.World, leadId: string) {
    const p = prisma();
    const enrollment = await p.aiRepEnrollment.findFirst({ where: { tenantId: w.tenantId, leadId } });
    return {
      enrollment,
      lead: await p.lead.findFirst({ where: { id: leadId, tenantId: w.tenantId } }),
      calls: await p.aiRepCall.findMany({ where: { tenantId: w.tenantId, leadId }, orderBy: { startedAt: 'asc' } }),
      events: enrollment ? await p.aiRepEvent.findMany({ where: { tenantId: w.tenantId, enrollmentId: enrollment.id }, orderBy: { createdAt: 'asc' } }) : [],
      activities: await p.leadActivity.findMany({ where: { leadId }, orderBy: { createdAt: 'asc' } }),
      salesCalls: await p.salesCall.findMany({ where: { tenantId: w.tenantId, leadId } }),
      comms: await p.communicationLog.findMany({ where: { tenantId: w.tenantId, leadId } }),
      tasks: await p.task.findMany({ where: { tenantId: w.tenantId, leadId } }),
      notifications: await p.notification.findMany({ where: { tenantId: w.tenantId } }),
      suppressions: await p.aiRepSuppression.findMany({ where: { tenantId: w.tenantId } }),
    };
  }

  /** Make a lead, enrol it and run the engine once: the CALL step starts a call. */
  async function dial(w: H.World, leadData: Record<string, unknown> = {}) {
    const lead = await H.makeLead(crm, w, leadData);
    const en = await H.enrol(crm, w, lead.id);
    const r = await crm.processEnrollment(en.id, new Date(Date.now() + 1000));
    expect(r).toMatchObject({ outcome: 'call_started' });
    const call = await prisma().aiRepCall.findFirstOrThrow({ where: { tenantId: w.tenantId, leadId: lead.id } });
    expect(call.platformCallId).toBeTruthy();
    return { lead, en, call };
  }

  const finishOnPlatform = (call: any, providerStatus: string, durationSeconds = 143, answeredBy?: string) =>
    H.ctl('POST', '/control/finish', { callId: call.platformCallId, providerStatus, durationSeconds, ...(answeredBy ? { answeredBy } : {}) });

  async function summarizeOnPlatform(call: any, p: { segments: Array<{ speaker: 'ASSISTANT' | 'USER'; text: string }>; salesOutcome: string; callbackAt?: string | null; summary?: string; nextAction?: string }) {
    await H.ctl('POST', '/control/summarize', {
      callId: call.platformCallId,
      segments: p.segments.map((s, i) => ({ ...s, startMs: 1000 + i * 4000 })),
      salesOutcome: p.salesOutcome,
      callbackAt: p.callbackAt ?? null,
      summary: p.summary ?? `Summary of the call (${p.salesOutcome}).`,
      nextAction: p.nextAction ?? null,
    });
  }

  const handled = (call: any) => H.waitFor(async () => {
    const row = await prisma().aiRepCall.findFirstOrThrow({ where: { id: call.id } });
    return row.resultHandledAt ? row : null;
  }, `CRM to handle the result of call ${call.id}`);

  /** A completed, answered call: call.finished then call.summarized, both delivered by the platform to the CRM. */
  async function answered(call: any, p: Parameters<typeof summarizeOnPlatform>[1], durationSeconds = 143) {
    await finishOnPlatform(call, 'completed', durationSeconds);
    await summarizeOnPlatform(call, p);
    return handled(call);
  }

  const settle = (ms = 700) => H.sleep(ms);
  const platformCall = (call: any) => H.ctl('GET', `/control/call/${call.platformCallId}`);
  /** The calls the (mocked) provider was asked to place for this organisation. */
  async function providerCalls(w: H.World): Promise<Array<{ to?: string; sid: string }>> {
    const org = await H.ctl('GET', `/control/org/${w.platform.orgId}`);
    return (await H.ctl('GET', '/control/provider-calls')).filter((c: any) => org.sids.includes(c.sid));
  }
  const events = (st: any, type: string) => st.events.filter((e: any) => e.type === type);

  /** Replays the exact bytes and headers of a webhook the platform sent (a retry after a lost answer). */
  async function replayWebhook(entry: H.Crm['webhookLog'][number], tenantId: string) {
    const res = await fetch(`${H.CRM_URL}/api/v1/public/ai-rep/voice-events/${tenantId}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-signature': String(entry.headers['x-agent-signature']), 'x-agent-event-id': String(entry.headers['x-agent-event-id']) },
      body: entry.raw.toString('utf8'),
    });
    return { status: res.status, body: await res.json().catch(() => null) };
  }
  const webhooksFor = (w: H.World) => crm.webhookLog.filter((x) => String(x.headers['x-agent-event-id'] ?? '').length && x.raw.toString().includes('"callId"'));

  // ---- 1. Connection ----------------------------------------------------------------------------
  describe('1. connection', () => {
    it('saves the connection, tests it against the platform health route, switches calls on', async () => {
      const w = await H.newWorld(crm, 'c1');
      worlds.push(w);

      const before = await w.api('GET', '/ai-rep/calls/connection');
      expect(before.status).toBe(200);
      expect(before.body.data.connected).toBe(false);

      const saved = await H.saveConnection(w);
      expect(saved.status).toBe(200);
      expect(saved.body.data).toMatchObject({ connected: true, baseUrl: H.PLATFORM_URL, enabled: true, hasApiKey: true, hasWebhookSecret: true });
      expect(JSON.stringify(saved.body)).not.toContain(w.platform.key);
      expect(JSON.stringify(saved.body)).not.toContain(w.platform.secret);
      const row = await prisma().aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(row.apiKeyEncrypted).not.toContain(w.platform.key);
      expect(row.apiKeyEncrypted.startsWith('enc:')).toBe(true);
      expect(row.webhookSecretEncrypted.startsWith('enc:')).toBe(true);
      // The platform has not heard from the key yet.
      expect((await H.ctl('GET', `/control/org/${w.platform.orgId}`)).clients[0].lastUsedAt).toBeNull();

      const test = await w.api('POST', '/ai-rep/calls/connection/test');
      expect(test.status).toBe(200);
      expect(test.body.data).toMatchObject({ ok: true });
      const after = await w.api('GET', '/ai-rep/calls/connection');
      expect(after.body.data.lastOkAt).toBeTruthy();
      expect(after.body.data.failureCount).toBe(0);
      expect((await H.ctl('GET', `/control/org/${w.platform.orgId}`)).clients[0].lastUsedAt).toBeTruthy();

      const settings = await H.putSettings(w, { enabled: true, knowledge: H.KNOWLEDGE, callsEnabled: true, voiceAgentId: w.platform.agentId });
      expect(settings).toMatchObject({ callsEnabled: true, voiceAgentId: w.platform.agentId });
      const got = await w.api('GET', '/ai-rep/settings');
      expect(got.body.data.settings.callsEnabled).toBe(true);
    });

    it('a wrong key makes the test button fail clearly and the CRM stays disabled for calls', async () => {
      const w = await H.newWorld(crm, 'c1b');
      worlds.push(w);
      await H.saveConnection(w, { apiKey: 'zak_live_not_a_real_key_for_this_test' });
      const test = await w.api('POST', '/ai-rep/calls/connection/test');
      expect(test.body.data.ok).toBe(false);
      expect(test.body.data.message).toMatch(/did not accept the key/i);
    });

    it('the webhook path the CRM shows is the one the platform was given, and it accepts only the platform signature', async () => {
      const w = await world('c1c', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const info = await w.api('GET', '/ai-rep/calls/connection');
      expect(info.body.data.webhookPath).toBe(`/api/v1/public/ai-rep/voice-events/${w.tenantId}`);
      const bad = await fetch(`${H.CRM_URL}${info.body.data.webhookPath}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-signature': 't=1,v1=00' }, body: '{}' });
      expect(bad.status).toBe(401);
    });
  });

  // ---- 2. A planned call --------------------------------------------------------------------------
  describe('2. enrolled lead with a CALL step', () => {
    it('places the call at the planned time, inside calling hours, with the right product in metadata.crm and in the sales prompt block', async () => {
      const w = await world('c2', [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 3 }]);
      H.queueAi('ai_rep_product', { product: 'SEO audit', reason: 'They have no search traffic.' });
      const lead = await H.makeLead(crm, w, { phone: '4165551234' });
      const en = await H.enrol(crm, w, lead.id);
      const t0 = new Date();

      // Day 0: the email goes out, the call is planned for tomorrow. The platform has heard nothing.
      expect(await crm.processEnrollment(en.id, t0)).toMatchObject({ outcome: 'sent' });
      let st = await state(w, lead.id);
      expect(st.enrollment.nextActionType).toBe('CALL');
      const planned = st.enrollment.nextActionAt as Date;
      expect(Math.abs(planned.getTime() - (t0.getTime() + DAYMS))).toBeLessThan(5 * MIN);
      expect((await H.ctl('GET', `/control/org/${w.platform.orgId}`)).crmCalls).toBe(0);

      // Before the planned time: nothing. At the planned time: one call.
      expect(await crm.processEnrollment(en.id, new Date(planned.getTime() - MIN))).toMatchObject({ outcome: 'not_due' });
      expect((await providerCalls(w)).length).toBe(0);
      expect(await crm.processEnrollment(en.id, planned)).toMatchObject({ outcome: 'call_started' });
      const provider = await providerCalls(w);
      expect(provider).toHaveLength(1);
      expect(provider[0].to).toBe('+14165551234');

      st = await state(w, lead.id);
      expect(st.calls).toHaveLength(1);
      const call = st.calls[0];
      expect(call).toMatchObject({ attempt: 1, status: 'DIALING', toNumber: '+14165551234' });
      expect(call.idempotencyKey).toBe(`${st.enrollment.id}:attempt-1`);
      expect(events(st, 'CALL_STARTED')).toHaveLength(1);
      // Inside the CRM's calling hours in the lead's own time, at the moment the platform received it.
      const lp = localParts(w.zone, new Date());
      expect(lp.h * 60 + lp.m).toBeGreaterThanOrEqual(9 * 60 + 30);
      expect(lp.h * 60 + lp.m).toBeLessThanOrEqual(17 * 60 + 30);

      // What the platform stored.
      const stored = await platformCall(call);
      expect(stored).toMatchObject({ externalLeadId: lead.id, idempotencyKey: call.idempotencyKey, status: 'DIALING' });
      const crmMeta = stored.metadata.crm;
      expect(crmMeta.lead).toMatchObject({ name: `${lead.firstName} ${lead.lastName}`, company: lead.companyName, email: lead.email, timezone: w.zone });
      expect(crmMeta.context.product).toBe('SEO audit');
      expect(crmMeta.context.productDetails).toContain('audit');
      expect(crmMeta.context.pitch).toBe(H.KNOWLEDGE.pitch);
      expect(crmMeta.context.callToAction).toBe(H.KNOWLEDGE.callToAction);
      expect(crmMeta.context.faqs).toEqual(H.KNOWLEDGE.faqs);
      expect(crmMeta.context.objections).toEqual(H.KNOWLEDGE.objections);
      expect(crmMeta.context.neverSay).toEqual(H.KNOWLEDGE.neverSay);
      expect(crmMeta.context.callerName).toBe('Rakesh from E2E c2 Digital');
      expect(crmMeta.context.history).toMatch(/email/i);

      // What the AI would be told on the call.
      const prompt = await H.ctl('GET', `/control/prompt/${call.platformCallId}`);
      expect(prompt.layerKeys).toContain('sales_call');
      expect(prompt.salesCallLayer).toContain('SEO audit');
      expect(prompt.salesCallLayer).toContain(H.KNOWLEDGE.pitch);
      expect(prompt.salesCallLayer).toContain(H.KNOWLEDGE.callToAction);
      expect(prompt.salesCallLayer).toContain('How long does it take?');
      expect(prompt.salesCallLayer).toContain('Too expensive');
      expect(prompt.salesCallLayer).toContain('discounts');
      expect(prompt.salesCallLayer).toMatch(/AI assistant/i);
      expect(prompt.salesCallLayer).toContain('Rakesh from E2E c2 Digital');

      // The lead page shows the call in progress through the CRM API.
      const page = await w.api('GET', `/ai-rep/calls?leadId=${lead.id}`);
      expect(page.status).toBe(200);
      expect(page.body.data.items).toHaveLength(1);
      expect(page.body.data.items[0]).toMatchObject({ status: 'DIALING', resultHandledAt: null });
      expect(page.body.data.phone).toMatchObject({ hasPhone: true, suppressed: false });
      await finishOnPlatform(call, 'no-answer');
      await handled(call);
    });
  });

  // ---- 3. Every outcome ------------------------------------------------------------------------------
  describe('3. provider outcomes delivered to the CRM, each applied exactly once', () => {
    let w: H.World;
    const PLAN = [{ channel: 'CALL' as const, day: 0 }, { channel: 'EMAIL' as const, day: 2 }, { channel: 'CALL' as const, day: 4 }, { channel: 'EMAIL' as const, day: 6 }];
    beforeAll(async () => {
      w = await world('c3', PLAN);
    });

    /** Delivered twice more: the same event again (platform retry after a lost answer) must change nothing. */
    async function noSecondEffect(leadId: string, before: any) {
      for (const entry of crm.webhookLog.filter((x) => x.status === 200).slice(-3)) await replayWebhook(entry, w.tenantId);
      await settle();
      const after = await state(w, leadId);
      expect(after.salesCalls).toHaveLength(before.salesCalls.length);
      expect(after.comms).toHaveLength(before.comms.length);
      expect(after.events.length).toBe(before.events.length);
      expect(after.tasks.length).toBe(before.tasks.length);
      expect(after.activities.length).toBe(before.activities.length);
      expect(after.enrollment.callAttempts).toBe(before.enrollment.callAttempts);
      expect(after.enrollment.nextActionAt?.getTime() ?? null).toBe(before.enrollment.nextActionAt?.getTime() ?? null);
    }

    it('INTERESTED: hand over to the owner, lead HOT, HIGH task with the summary, one SalesCall and one CommunicationLog', async () => {
      const { lead, call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'ASSISTANT', text: "Hi, I'm an AI assistant calling for Yoursoft." }, { speaker: 'USER', text: 'Yes, tell me more, I am interested.' }], salesOutcome: 'INTERESTED', summary: 'Priya wants a proposal for the redesign.', nextAction: 'Send a proposal' });
      await settle();
      const st = await state(w, lead.id);
      expect(st.calls[0]).toMatchObject({ status: 'COMPLETED', salesOutcome: 'INTERESTED', durationSeconds: 143, hasRecording: true, summary: 'Priya wants a proposal for the redesign.', nextAction: 'Send a proposal' });
      expect(st.enrollment).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
      expect(st.lead.temperature).toBe('HOT');
      expect(events(st, 'CALL_FINISHED')).toHaveLength(1);
      expect(events(st, 'HANDOVER')).toHaveLength(1);
      expect(st.tasks).toHaveLength(1);
      expect(st.tasks[0]).toMatchObject({ priority: 'HIGH' });
      expect(st.tasks[0].description).toContain('Priya wants a proposal');
      expect(st.notifications.some((n: any) => /needs you/.test(n.title))).toBe(true);
      expect(st.salesCalls).toHaveLength(1);
      expect(st.salesCalls[0]).toMatchObject({ direction: 'Outbound', outcome: 'Interested', duration: 2, nextAction: 'Send a proposal' });
      expect(st.salesCalls[0].callNotes).toContain('Priya wants a proposal');
      expect(st.comms).toHaveLength(1);
      expect(st.comms[0]).toMatchObject({ type: 'PHONE_CALL', direction: 'OUTBOUND', to: call.toNumber });
      expect(st.calls[0].salesCallId).toBe(st.salesCalls[0].id);
      expect(st.activities.filter((a: any) => a.type === 'AI_REP' && /finished: interested/.test(a.title))).toHaveLength(1);
      // The webhooks really came signed from the platform, to the real route, and were accepted.
      const hooks = crm.webhookLog.filter((x) => x.raw.includes(call.platformCallId));
      expect(hooks.length).toBeGreaterThanOrEqual(2);
      expect(hooks.every((x) => x.status === 200)).toBe(true);
      expect(String(hooks[0].headers['x-agent-signature'])).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
      const signed = hooks[0];
      const [t, v1] = String(signed.headers['x-agent-signature']).split(',').map((p) => p.split('=')[1]);
      expect(createHmac('sha256', w.platform.secret).update(`${t}.`).update(signed.raw).digest('hex')).toBe(v1);
      expect(Math.abs(Number(t) - Date.now() / 1000)).toBeLessThan(120);
      await noSecondEffect(lead.id, st);
    });

    it('MEETING_REQUESTED: handed over like INTERESTED', async () => {
      const { lead, call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'USER', text: 'Can we set up a meeting on Thursday?' }], salesOutcome: 'MEETING_REQUESTED', summary: 'Wants a meeting.' });
      const st = await state(w, lead.id);
      expect(st.enrollment).toMatchObject({ status: 'WAITING_HUMAN', outcome: 'INTERESTED' });
      expect(st.tasks).toHaveLength(1);
      expect(st.salesCalls[0].outcome).toBe('Interested');
    });

    it('NOT_INTERESTED: stop with outcome NOT_INTERESTED, note on the lead', async () => {
      const { lead, call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'USER', text: 'No thanks, we are not interested.' }], salesOutcome: 'NOT_INTERESTED', summary: 'Declined.' });
      await settle();
      const st = await state(w, lead.id);
      expect(st.enrollment).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED', nextActionAt: null });
      expect(st.activities.filter((a: any) => a.type === 'NOTE' && /Not interested/.test(a.title))).toHaveLength(1);
      expect(st.salesCalls).toHaveLength(1);
      expect(st.salesCalls[0].outcome).toBe('Not Interested');
      expect(st.comms).toHaveLength(1);
      expect(st.tasks).toHaveLength(0);
      await noSecondEffect(lead.id, st);
    });

    it('CALLBACK_REQUESTED "call me back tomorrow at 10": callbackAt in the lead timezone, the CRM calls then', async () => {
      const { lead, call } = await dial(w);
      const want = localTime(w.zone, 1, 10, 0);
      await answered(call, {
        segments: [{ speaker: 'USER', text: 'I am busy now. Please call me back tomorrow at 10.' }],
        salesOutcome: 'CALLBACK_REQUESTED',
        callbackAt: want.iso,
        summary: 'Asked for a call tomorrow at 10.',
      });
      await settle();
      // The platform sent the time with the lead's offset.
      const sent = crm.webhookLog.filter((x) => x.raw.includes(call.platformCallId)).map((x) => JSON.parse(x.raw.toString())).find((e) => e.type === 'call.summarized');
      expect(sent.callbackAt).toBe(want.iso);
      let st = await state(w, lead.id);
      expect(st.calls[0].callbackAt?.getTime()).toBe(want.at.getTime());
      expect(st.enrollment).toMatchObject({ status: 'ACTIVE', nextActionType: 'CALL' });
      expect(st.enrollment.nextActionAt.getTime()).toBe(want.at.getTime());
      expect(events(st, 'RESCHEDULED')).toHaveLength(1);
      expect(st.salesCalls[0]).toMatchObject({ outcome: 'Callback Requested' });
      expect(st.salesCalls[0].followUpDate?.getTime()).toBe(want.at.getTime());
      await noSecondEffect(lead.id, st);
      // At that time the call is placed again (second attempt, a new idempotency key).
      expect(await crm.processEnrollment(st.enrollment.id, new Date(want.at.getTime() - MIN))).toMatchObject({ outcome: 'not_due' });
      expect(await crm.processEnrollment(st.enrollment.id, want.at)).toMatchObject({ outcome: 'call_started' });
      st = await state(w, lead.id);
      expect(st.calls).toHaveLength(2);
      expect(st.calls[1].idempotencyKey).toBe(`${st.enrollment.id}:attempt-2`);
      await finishOnPlatform(st.calls[1], 'no-answer');
      await handled(st.calls[1]);
    });

    it('CALLBACK_REQUESTED without a time: next call in 2 working days', async () => {
      const { lead, call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'USER', text: 'Call me back sometime later.' }], salesOutcome: 'CALLBACK_REQUESTED', callbackAt: null });
      const st = await state(w, lead.id);
      expect(st.enrollment).toMatchObject({ status: 'ACTIVE', nextActionType: 'CALL' });
      const gap = st.enrollment.nextActionAt.getTime() - Date.now();
      expect(gap).toBeGreaterThan(DAYMS);
      expect(gap).toBeLessThan(5 * DAYMS);
      const lp = localParts(w.zone, st.enrollment.nextActionAt);
      expect(lp.h * 60 + lp.m).toBe(9 * 60 + 30);
    });

    it('DO_NOT_CALL "stop calling me": number suppressed in both systems, never dialled again, emails continue', async () => {
      const { lead, call } = await dial(w, { phone: '4165552000' });
      await answered(call, { segments: [{ speaker: 'USER', text: 'Please stop calling me.' }], salesOutcome: 'NOT_INTERESTED', summary: 'Asked to stop.' });
      await settle(1500);
      const st = await state(w, lead.id);
      // The platform's own words-over-model rule turned the model's answer into DO_NOT_CALL.
      expect(st.calls[0].salesOutcome).toBe('DO_NOT_CALL');
      expect(st.suppressions.find((s: any) => s.value === '+14165552000')).toMatchObject({ channel: 'PHONE', reason: 'DO_NOT_CALL' });
      const listed = await H.ctl('GET', `/control/dnc/${w.platform.orgId}`);
      expect(listed).toEqual(expect.arrayContaining([expect.objectContaining({ phone: '+14165552000', source: 'AI_CALL' })]));
      expect(st.enrollment.status).toBe('ACTIVE');
      expect(st.enrollment.nextActionType).toBe('EMAIL');
      expect(events(st, 'CALL_FINISHED')).toHaveLength(1);
      await noSecondEffect(lead.id, st);
      // Even when the CRM is made to try (its own guard first): the CALL step is skipped, the platform sees no new call.
      const before = (await providerCalls(w)).length;
      await prisma().aiRepEnrollment.updateMany({ where: { id: st.enrollment.id }, data: { planStep: 2, nextActionType: 'CALL', nextActionAt: new Date() } });
      const r = await crm.processEnrollment(st.enrollment.id, new Date());
      expect(r.outcome).toBe('skipped');
      expect((await providerCalls(w)).length).toBe(before);
      // And the platform refuses it on its own, if the CRM's list were empty.
      const direct = await fetch(`${H.PLATFORM_URL}/api/v1/integrations/crm/calls`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${w.platform.key}` },
        body: JSON.stringify({ idempotencyKey: `direct-${Date.now()}`, externalLeadId: lead.id, to: '+14165552000', lead: { name: 'X', timezone: w.zone }, agentId: w.platform.agentId, context: { product: 'P', pitch: 'x', callToAction: 'y' } }),
      });
      expect(direct.status).toBe(409);
      expect((await direct.json()).code).toBe('DO_NOT_CALL');
    });

    it('WRONG_NUMBER: number marked bad, no more calls, emails continue, note on the lead', async () => {
      const { lead, call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'USER', text: 'Sorry, you have the wrong number.' }], salesOutcome: 'WRONG_NUMBER', summary: 'Wrong number.' });
      await settle();
      const st = await state(w, lead.id);
      expect(st.enrollment.phoneBad).toBe(true);
      expect(st.enrollment).toMatchObject({ status: 'ACTIVE', nextActionType: 'EMAIL' });
      expect(st.activities.filter((a: any) => a.type === 'NOTE' && /Wrong phone number/.test(a.title))).toHaveLength(1);
      expect(st.salesCalls[0].outcome).toBe('Wrong Number');
      expect(events(st, 'SKIPPED')).toHaveLength(1);
      await noSecondEffect(lead.id, st);
    });

    it('UNCLEAR: handover with the summary', async () => {
      const { lead, call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'USER', text: 'Hmm.' }], salesOutcome: 'UNCLEAR', summary: 'Bad line.' });
      const st = await state(w, lead.id);
      expect(st.enrollment.status).toBe('WAITING_HUMAN');
      expect(events(st, 'HANDOVER')).toHaveLength(1);
    });

    describe.each([
      ['no-answer', 'NO_ANSWER', 'No Answer', undefined],
      ['busy', 'BUSY', 'No Answer', undefined],
      ['in-progress', 'VOICEMAIL', 'Voicemail', 'machine_start'],
    ])('provider %s', (providerStatus, expected, label, answeredBy) => {
      it(`${expected}: attempt counted, retry on the next working day at the other half of the day`, async () => {
        const { lead, call } = await dial(w);
        const started = new Date();
        await finishOnPlatform(call, providerStatus, 0, answeredBy as string | undefined);
        const row = await handled(call);
        expect(row.status).toBe(expected);
        await settle();
        const st = await state(w, lead.id);
        expect(st.enrollment).toMatchObject({ status: 'ACTIVE', callAttempts: 1, nextActionType: 'CALL' });
        expect(events(st, 'RESCHEDULED')).toHaveLength(1);
        expect(events(st, 'CALL_FINISHED')).toHaveLength(1);
        const at = st.enrollment.nextActionAt as Date;
        expect(at.getTime()).toBeGreaterThan(started.getTime() + 12 * 60 * MIN);
        // Morning call -> afternoon retry (mid of 09:30-17:30 = 13:30); afternoon call -> morning retry (09:30).
        const wasMorning = localParts(w.zone, started).h * 60 + localParts(w.zone, started).m < 13 * 60 + 30;
        const lp = localParts(w.zone, at);
        expect(lp.h * 60 + lp.m).toBe(wasMorning ? 13 * 60 + 30 : 9 * 60 + 30);
        expect(st.salesCalls).toHaveLength(1);
        expect(st.salesCalls[0].outcome).toBe(label);
        expect(st.comms).toHaveLength(1);
        expect(st.calls[0].salesOutcome).toBeNull();
        await noSecondEffect(lead.id, st);
      });
    });

    it('FAILED: retried once after 30 minutes; a second failure counts as an attempt', async () => {
      const { lead, en, call } = await dial(w);
      await finishOnPlatform(call, 'failed', 0);
      await handled(call);
      let st = await state(w, lead.id);
      expect(st.calls[0].status).toBe('FAILED');
      expect(st.salesCalls).toHaveLength(0); // no call took place: no row on the Calls page
      expect(st.enrollment).toMatchObject({ callAttempts: 0, nextActionType: 'CALL' });
      const gap = st.enrollment.nextActionAt.getTime() - Date.now();
      expect(gap).toBeGreaterThan(28 * MIN);
      expect(gap).toBeLessThan(31 * MIN);
      // The retry goes out 30 minutes later (the platform only sees real time).
      const retryAt = st.enrollment.nextActionAt as Date;
      expect(await crm.processEnrollment(en.id, retryAt)).toMatchObject({ outcome: 'call_started' });
      st = await state(w, lead.id);
      expect(st.calls).toHaveLength(2);
      await finishOnPlatform(st.calls[1], 'failed', 0);
      await handled(st.calls[1]);
      st = await state(w, lead.id);
      expect(st.enrollment.callAttempts).toBe(1);
      expect(st.enrollment.nextActionType).toBe('CALL');
      expect(st.enrollment.nextActionAt.getTime()).toBeGreaterThan(Date.now() + 12 * 60 * MIN);
    });
  });

  // ---- 4. The call on the lead page, the Calls page, the recording ------------------------------------------
  describe('4. screens data through the CRM API and the recording stream', () => {
    it('shows the call with summary and transcript on the lead and on the Calls list; streams the recording with Range and hides the platform', async () => {
      const w = await world('c4', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, call } = await dial(w);
      await answered(call, {
        segments: [{ speaker: 'ASSISTANT', text: "Hello, I'm an AI assistant." }, { speaker: 'USER', text: 'Send me details please.' }, { speaker: 'ASSISTANT', text: 'Of course.' }],
        salesOutcome: 'INTERESTED',
        summary: 'Wants details.',
      });
      await settle();

      const leadView = await w.api('GET', `/ai-rep/leads/${lead.id}`);
      expect(leadView.status).toBe(200);
      const page = await w.api('GET', `/ai-rep/calls?leadId=${lead.id}`);
      const item = page.body.data.items[0];
      expect(item).toMatchObject({ status: 'COMPLETED', salesOutcome: 'INTERESTED', durationSeconds: 143, summary: 'Wants details.', hasRecording: true });
      expect(item.transcript).toBeUndefined(); // the list carries no transcripts; the drawer opens one call
      const one = await w.api('GET', `/ai-rep/calls/${item.id}`);
      expect(one.status).toBe(200);
      expect(one.body.data.transcript).toEqual([
        { speaker: 'agent', text: "Hello, I'm an AI assistant.", at: 1 },
        { speaker: 'lead', text: 'Send me details please.', at: 5 },
        { speaker: 'agent', text: 'Of course.', at: 9 },
      ]);
      const all = await w.api('GET', '/ai-rep/calls');
      expect(all.body.data.items.map((c: any) => c.id)).toContain(item.id);

      // The existing Calls page (engagement) lists the SalesCall written by the CRM.
      const calls = await w.api('GET', '/engagement/calls');
      expect(calls.status).toBe(200);
      const rows = calls.body.data?.items ?? calls.body.data ?? calls.body.items ?? [];
      const mine = (Array.isArray(rows) ? rows : rows.calls ?? []).find((c: any) => c.leadId === lead.id);
      expect(mine).toBeTruthy();
      expect(mine.outcome).toBe('Interested');
      expect(mine.callNotes).toContain('[AI Sales Rep]');
      // The lead timeline.
      const acts = await w.api('GET', `/leads/${lead.id}/activities`);
      expect(acts.status).toBe(200);
      expect(JSON.stringify(acts.body)).toContain('finished: interested');

      // The recording: whole file, then a Range request, through the CRM route.
      const full = await w.api('GET', `/ai-rep/calls/${item.id}/recording`);
      expect(full.status).toBe(200);
      expect(full.headers.get('content-type')).toMatch(/^audio\//);
      expect(full.raw.length).toBe(2000);
      expect(full.headers.get('accept-ranges')).toBe('bytes');
      expect(full.headers.get('content-encoding')).toBeNull(); // a gzip'd body would break byte ranges
      const part = await w.api('GET', `/ai-rep/calls/${item.id}/recording`, undefined, { range: 'bytes=0-99' });
      expect(part.status).toBe(206);
      expect(part.headers.get('content-range')).toBe('bytes 0-99/2000');
      expect(part.raw.length).toBe(100);
      expect(part.headers.get('content-encoding')).toBeNull();
      const tail = await w.api('GET', `/ai-rep/calls/${item.id}/recording`, undefined, { range: 'bytes=1900-' });
      expect(tail.status).toBe(206);
      expect(tail.headers.get('content-range')).toBe('bytes 1900-1999/2000');
      // Nothing of the platform leaks: not the address, not the key, not its call id, in headers or body.
      for (const r of [full, part, tail]) {
        const lines: string[] = [];
        r.headers.forEach((v, k) => lines.push(`${k}: ${v}`));
        const headerText = lines.join('\n');
        expect(headerText).not.toContain(String(H.PORTS.platform));
        expect(headerText).not.toContain(w.platform.key);
        expect(headerText).not.toContain(call.platformCallId);
        expect(headerText.toLowerCase()).not.toContain('authorization');
      }
      for (const r of [leadView, page, one]) {
        const text = JSON.stringify(r.body);
        expect(text).not.toContain(w.platform.key);
        expect(text).not.toContain(w.platform.secret);
        expect(text).not.toContain(`127.0.0.1:${H.PORTS.platform}`);
      }
      // Another tenant cannot reach it.
      const other = await H.newWorld(crm, 'c4x');
      worlds.push(other);
      expect((await other.api('GET', `/ai-rep/calls/${item.id}`)).status).toBe(404);
      expect((await other.api('GET', `/ai-rep/calls/${item.id}/recording`)).status).toBe(404);
    });
  });

  // ---- 5. A lost webhook ----------------------------------------------------------------------------
  describe('5. lost webhook recovered by polling; a retried webhook does not act twice', () => {
    it('route failing: the CRM polls after 30 minutes, acts once; the platform retry afterwards changes nothing', async () => {
      const w = await world('c5', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, en, call } = await dial(w);
      crm.webhookFailure.remaining = -1; // every delivery is answered 500 until reset
      await answered0(call);
      async function answered0(c: any) {
        await finishOnPlatform(c, 'completed', 90);
        await summarizeOnPlatform(c, { segments: [{ speaker: 'USER', text: 'Not interested, thanks.' }], salesOutcome: 'NOT_INTERESTED', summary: 'Declined politely.' });
      }
      await H.waitFor(async () => (await platformCall(call)).deliveries.filter((x: any) => x.attempts >= 1).length >= 2, 'both deliveries to fail once');
      const plat = await platformCall(call);
      expect(plat.deliveries.map((x: any) => x.type).sort()).toEqual(['call.finished', 'call.summarized']);
      expect(plat.deliveries.every((x: any) => x.status === 'PENDING' && x.lastStatusCode === 500 && x.nextAttemptAt)).toBe(true);
      const nextAt = new Date(plat.deliveries[0].nextAttemptAt).getTime() - Date.now();
      expect(nextAt).toBeGreaterThan(30_000); // the first retry waits about a minute
      expect(nextAt).toBeLessThan(120_000);
      let st = await state(w, lead.id);
      expect(st.calls[0].resultHandledAt).toBeNull();
      expect(st.enrollment.status).toBe('ACTIVE');

      // 10 minutes in: still waiting (the poll is for calls with no final event 30 minutes after they started).
      expect(await crm.processEnrollment(en.id, new Date(Date.now() + 10 * MIN))).toMatchObject({ outcome: 'waiting', detail: 'call_open' });
      // 31 minutes in: the CRM polls the platform and applies the result.
      const r = await crm.processEnrollment(en.id, new Date(Date.now() + 31 * MIN));
      expect(r).toMatchObject({ outcome: 'waiting', detail: 'call_result_applied' });
      st = await state(w, lead.id);
      expect(st.calls[0]).toMatchObject({ status: 'COMPLETED', salesOutcome: 'NOT_INTERESTED', durationSeconds: 90, summary: 'Declined politely.', hasRecording: true });
      expect(st.calls[0].transcript).toEqual([{ speaker: 'lead', text: 'Not interested, thanks.', at: 1 }]);
      expect(st.enrollment).toMatchObject({ status: 'STOPPED', outcome: 'NOT_INTERESTED' });
      expect(st.salesCalls).toHaveLength(1);
      expect(st.comms).toHaveLength(1);
      expect(events(st, 'CALL_FINISHED')).toHaveLength(1);

      // The platform's retry now reaches a working route: duplicates in effect, one action.
      crm.webhookFailure.remaining = 0;
      const retried = await H.ctl('POST', '/control/retry-deliveries', { callId: call.platformCallId });
      expect(retried.retried).toBe(2);
      await settle(1200);
      const after = await platformCall(call);
      expect(after.deliveries.every((x: any) => x.status === 'DELIVERED')).toBe(true);
      const st2 = await state(w, lead.id);
      expect(st2.salesCalls).toHaveLength(1);
      expect(st2.comms).toHaveLength(1);
      expect(events(st2, 'CALL_FINISHED')).toHaveLength(1);
      expect(st2.activities.length).toBe(st.activities.length);
      expect(st2.enrollment.status).toBe('STOPPED');
    });
  });

  // ---- 6. Platform down, then back ----------------------------------------------------------------------
  describe('6. platform down, then back', () => {
    it('calls pause and the owner is told, email steps continue, calls resume after the health check', async () => {
      const w = await world('c6', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 1 }, { channel: 'CALL', day: 2 }]);
      const w2plan = [{ channel: 'EMAIL' as const, day: 0 }, { channel: 'CALL' as const, day: 1 }];
      const a = await H.makeLead(crm, w);
      const enA = await H.enrol(crm, w, a.id);

      await H.stopPlatform();
      expect(await H.platformUp()).toBe(false);

      // Three failed starts in a row (each replays the same key 15 minutes apart) pause calls and tell the owner.
      let now = new Date();
      const results: string[] = [];
      for (let i = 0; i < 3; i++) {
        const r = await crm.processEnrollment(enA.id, now);
        results.push(`${r.outcome}`);
        const st = await state(w, a.id);
        now = new Date((st.enrollment.nextActionAt as Date).getTime() + 1000);
      }
      expect(results).toEqual(['error', 'error', 'error']);
      let conn = await prisma().aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(conn.failureCount).toBe(3);
      expect(conn.lastError).toMatch(/could not reach/i);
      let st = await state(w, a.id);
      expect(st.notifications.some((n: any) => n.title === 'AI calls paused' && n.type === 'WARNING')).toBe(true);
      expect(events(st, 'ERROR').length).toBeGreaterThanOrEqual(3);
      expect(st.enrollment.callAttempts).toBe(0);

      // While paused: the call step is postponed (not skipped, not lost) ...
      const paused = await crm.processEnrollment(enA.id, now);
      expect(paused).toMatchObject({ outcome: 'retry_later' });
      st = await state(w, a.id);
      expect(st.enrollment.nextActionType).toBe('CALL');
      expect(st.enrollment.planStep).toBe(0);

      // ... while a lead whose next step is an EMAIL carries on (platform still down).
      await H.putSettings(w, { plan: w2plan });
      const b = await H.makeLead(crm, w);
      const enB = await H.enrol(crm, w, b.id);
      expect(await crm.processEnrollment(enB.id, new Date())).toMatchObject({ outcome: 'sent' });
      expect(crm.sent.filter((s) => s.leadId === b.id)).toHaveLength(1);
      await H.putSettings(w, { plan: [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 1 }, { channel: 'CALL', day: 2 }] });

      // The platform comes back. Within 15 minutes the worker does not check; after that it does, and calls resume.
      await H.startPlatform(false);
      await crm.runMaintenance(new Date(Date.now() + 1000));
      conn = await prisma().aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(conn.failureCount).toBe(0);
      expect(conn.lastError).toBeNull();
      st = await state(w, a.id);
      expect(st.notifications.some((n: any) => n.title === 'AI calls resumed')).toBe(true);
      st = await state(w, a.id);
      const resumed = await crm.processEnrollment(enA.id, new Date(Math.max(Date.now() + 2000, (st.enrollment.nextActionAt as Date).getTime() + 1000)));
      expect(resumed).toMatchObject({ outcome: 'call_started' });
      st = await state(w, a.id);
      // Same idempotency key as the unconfirmed first start: the platform never saw it, so one call.
      expect(st.calls).toHaveLength(1);
      expect(st.calls[0].idempotencyKey).toBe(`${st.enrollment.id}:attempt-1`);
      expect(await providerCalls(w)).toHaveLength(1);
      await finishOnPlatform(st.calls[0], 'no-answer');
      await handled(st.calls[0]);
    });
  });

  // ---- 7. Do-not-call from the CRM lead page ------------------------------------------------------------------
  describe('7. do not call from the CRM reaches the platform', () => {
    it('the lead page control lists the number on the platform; the platform refuses it on its own paths', async () => {
      const w = await world('c7', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const lead = await H.makeLead(crm, w, { phone: '4165553000' });
      const en = await H.enrol(crm, w, lead.id);
      const res = await w.api('POST', `/ai-rep/leads/${lead.id}/do-not-call`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ suppressed: 1, platformTold: true });
      const sup = await prisma().aiRepSuppression.findMany({ where: { tenantId: w.tenantId } });
      expect(sup).toHaveLength(1);
      expect(sup[0]).toMatchObject({ channel: 'PHONE', value: '+14165553000', reason: 'MANUAL' });
      expect(sup[0].platformNotifiedAt).toBeTruthy();
      expect(await H.ctl('GET', `/control/dnc/${w.platform.orgId}`)).toEqual([expect.objectContaining({ phone: '+14165553000' })]);

      // The platform's integration path.
      const direct = await fetch(`${H.PLATFORM_URL}/api/v1/integrations/crm/calls`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${w.platform.key}` },
        body: JSON.stringify({ idempotencyKey: `dnc-${Date.now()}`, externalLeadId: lead.id, to: '+14165553000', lead: { name: 'X', timezone: w.zone }, agentId: w.platform.agentId, context: { product: 'P', pitch: 'x', callToAction: 'y' } }),
      });
      expect(direct.status).toBe(409);
      expect((await direct.json()).code).toBe('DO_NOT_CALL');
      // Another path of the platform (the manual call).
      const manual = await H.ctl('POST', '/control/manual-call', { organizationId: w.platform.orgId, agentId: w.platform.agentId, to: '+14165553000' });
      expect(manual).toMatchObject({ placed: false, code: 'DO_NOT_CALL' });
      // The CRM does not even try: the step is skipped.
      expect(await crm.processEnrollment(en.id, new Date(Date.now() + 1000))).toMatchObject({ outcome: 'skipped' });
      expect(await providerCalls(w)).toHaveLength(0);
      const st = await state(w, lead.id);
      expect(st.events.some((e: any) => e.type === 'DO_NOT_CALL')).toBe(true);
      expect(st.activities.some((a: any) => a.type === 'AI_REP' && /do not call/i.test(a.title))).toBe(true);
    });

    it('a number only the platform has listed: the CRM learns from the 409, suppresses it and stops dialling', async () => {
      const w = await world('c7b', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const lead = await H.makeLead(crm, w, { phone: '4165553100' });
      await fetch(`${H.PLATFORM_URL}/api/v1/integrations/crm/do-not-call`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${w.platform.key}` },
        body: JSON.stringify({ numbers: ['+14165553100'], reason: 'owner request' }),
      });
      const en = await H.enrol(crm, w, lead.id);
      await crm.processEnrollment(en.id, new Date());
      await crm.processEnrollment(en.id, new Date());
      const sup = await prisma().aiRepSuppression.findFirst({ where: { tenantId: w.tenantId, value: '+14165553100' } });
      expect(sup).toMatchObject({ channel: 'PHONE', source: 'platform' });
      expect(await providerCalls(w)).toHaveLength(0);
    });
  });

  // ---- 8. A revoked key ----------------------------------------------------------------------------------
  describe('8. revoked key', () => {
    it('the CRM fails clearly, places nothing and tells the owner', async () => {
      const w = await world('c8', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const revoke = await fetch(`${H.PLATFORM_URL}/api/v1/integration-clients/${w.platform.clientId}/revoke`, { method: 'POST', headers: { authorization: `Bearer ${w.platform.adminToken}` } });
      expect([200, 201]).toContain(revoke.status);
      const test = await w.api('POST', '/ai-rep/calls/connection/test');
      expect(test.body.data).toMatchObject({ ok: false });
      expect(test.body.data.message).toMatch(/did not accept the key/i);

      const lead = await H.makeLead(crm, w);
      const en = await H.enrol(crm, w, lead.id);
      let now = new Date();
      for (let i = 0; i < 3; i++) {
        const r = await crm.processEnrollment(en.id, now);
        expect(r.outcome).toBe('error');
        now = new Date(((await state(w, lead.id)).enrollment.nextActionAt as Date).getTime() + 1000);
      }
      expect(await providerCalls(w)).toHaveLength(0);
      expect((await H.ctl('GET', `/control/org/${w.platform.orgId}`)).outboundCalls).toBe(0);
      const st = await state(w, lead.id);
      const conn = await w.api('GET', '/ai-rep/calls/connection');
      expect(conn.body.data.failureCount).toBeGreaterThanOrEqual(3);
      expect(conn.body.data.lastError).toMatch(/401|key/i);
      expect(st.notifications.some((n: any) => n.title === 'AI calls paused' && /key|401/i.test(n.message))).toBe(true);
      expect(events(st, 'ERROR').length).toBeGreaterThanOrEqual(3);
      expect(st.enrollment.callAttempts).toBe(0); // a bad key is not the lead's fault: no attempt used
      expect(st.enrollment.status).toBe('ACTIVE');
    });

    it('a call open when the key is revoked: the platform sends nothing more, the CRM polls with 401 and closes the call after 60 minutes', async () => {
      const w = await world('c8b', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, en, call } = await dial(w);
      await fetch(`${H.PLATFORM_URL}/api/v1/integration-clients/${w.platform.clientId}/revoke`, { method: 'POST', headers: { authorization: `Bearer ${w.platform.adminToken}` } });
      const before = crm.webhookLog.length;
      await finishOnPlatform(call, 'no-answer');
      await settle(1500);
      expect(crm.webhookLog.length).toBe(before); // a revoked client gets nothing
      expect(await crm.processEnrollment(en.id, new Date(Date.now() + 31 * MIN))).toMatchObject({ outcome: 'waiting', detail: 'call_open' });
      expect(await crm.processEnrollment(en.id, new Date(Date.now() + 61 * MIN))).toMatchObject({ outcome: 'waiting', detail: 'call_result_applied' });
      const st = await state(w, lead.id);
      expect(st.calls[0]).toMatchObject({ status: 'FAILED', closedByTimeout: true });
    });
  });

  // ---- 9. Calls off ----------------------------------------------------------------------------------------
  describe('9. calls off: Phase 1 email-only behaves as before and the platform receives nothing', () => {
    it('sends the emails, completes with no reply, no call row, nothing on the platform', async () => {
      const w = await H.newWorld(crm, 'c9');
      worlds.push(w);
      await H.saveConnection(w); // a saved connection alone must not make the CRM talk to the platform
      await H.putSettings(w, { enabled: true, mode: 'AUTOPILOT', knowledge: H.KNOWLEDGE, emailSteps: 2, stepGapDays: [0, 3], quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], callsEnabled: false, plan: null });
      const lead = await H.makeLead(crm, w);
      const en = await H.enrol(crm, w, lead.id);
      const t0 = new Date();
      expect(await crm.processEnrollment(en.id, t0)).toMatchObject({ outcome: 'sent' });
      expect(await crm.processEnrollment(en.id, new Date(t0.getTime() + 4 * DAYMS))).toMatchObject({ outcome: 'sent' });
      expect(await crm.processEnrollment(en.id, new Date(t0.getTime() + 9 * DAYMS))).toMatchObject({ outcome: 'completed' });
      const st = await state(w, lead.id);
      expect(st.enrollment).toMatchObject({ status: 'COMPLETED', outcome: 'NO_RESPONSE', step: 2, callAttempts: 0 });
      expect(crm.sent.filter((s) => s.leadId === lead.id)).toHaveLength(2);
      expect(st.calls).toHaveLength(0);
      expect(st.events.filter((e: any) => e.channel === 'CALL' || /CALL/.test(e.type))).toHaveLength(0);
      const org = await H.ctl('GET', `/control/org/${w.platform.orgId}`);
      expect(org).toMatchObject({ outboundCalls: 0, doNotCall: 0, webhookDeliveries: 0 });
      expect(org.clients[0].lastUsedAt).toBeNull(); // the key was never used
      expect(await providerCalls(w)).toHaveLength(0);
    });

    it('calls on but the plan has no CALL step (built from emailSteps): same, and no call is made', async () => {
      const w = await H.newWorld(crm, 'c9b');
      worlds.push(w);
      await H.saveConnection(w);
      await H.putSettings(w, { enabled: true, mode: 'AUTOPILOT', knowledge: H.KNOWLEDGE, emailSteps: 2, stepGapDays: [0, 3], quietStart: '00:00', quietEnd: '23:59', sendDays: [0, 1, 2, 3, 4, 5, 6], callsEnabled: true, voiceAgentId: w.platform.agentId, plan: null });
      const lead = await H.makeLead(crm, w);
      const en = await H.enrol(crm, w, lead.id);
      expect(await crm.processEnrollment(en.id, new Date())).toMatchObject({ outcome: 'sent' });
      const org = await H.ctl('GET', `/control/org/${w.platform.orgId}`);
      expect(org.crmCalls).toBe(0);
      expect(org.clients[0].lastUsedAt).toBeNull();
    });
  });

  // ---- 10. One live call per organisation -------------------------------------------------------------------
  describe('10. two enrolled leads: the platform answers BUSY for the second and the CRM retries it', () => {
    it('does not drop the second lead: retried later, and called once the first call has ended', async () => {
      const w = await world('c10', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const l1 = await H.makeLead(crm, w);
      const l2 = await H.makeLead(crm, w);
      const e1 = await H.enrol(crm, w, l1.id);
      const e2 = await H.enrol(crm, w, l2.id);
      const t0 = new Date();
      expect(await crm.processEnrollment(e1.id, t0)).toMatchObject({ outcome: 'call_started' });
      const second = await crm.processEnrollment(e2.id, t0);
      expect(second).toMatchObject({ outcome: 'retry_later', detail: 'busy' });
      let st2 = await state(w, l2.id);
      expect(st2.enrollment).toMatchObject({ status: 'ACTIVE', nextActionType: 'CALL', callAttempts: 0 });
      const wait = st2.enrollment.nextActionAt.getTime() - t0.getTime();
      expect(wait).toBeGreaterThanOrEqual(4 * MIN);
      expect(wait).toBeLessThanOrEqual(6 * MIN);
      expect(await providerCalls(w)).toHaveLength(1);
      expect((await H.ctl('GET', `/control/org/${w.platform.orgId}`)).crmCalls).toBe(1);

      // The first call ends (not interested), then the second lead is retried and called.
      const st1 = await state(w, l1.id);
      await finishOnPlatform(st1.calls[0], 'completed', 30);
      await summarizeOnPlatform(st1.calls[0], { segments: [{ speaker: 'USER', text: 'No thanks.' }], salesOutcome: 'NOT_INTERESTED' });
      await handled(st1.calls[0]);
      const retryAt = st2.enrollment.nextActionAt as Date;
      expect(await crm.processEnrollment(e2.id, new Date(retryAt.getTime() - MIN))).toMatchObject({ outcome: 'not_due' });
      const again = await crm.processEnrollment(e2.id, retryAt);
      expect(again).toMatchObject({ outcome: 'call_started' }); // E2E-BUG candidates: the BUSY row must not count against the lead
      st2 = await state(w, l2.id);
      expect(st2.calls.filter((c: any) => c.platformCallId)).toHaveLength(1);
      expect(await providerCalls(w)).toHaveLength(2);
      await finishOnPlatform(st2.calls[st2.calls.length - 1], 'no-answer');
    });
  });


  // ---- 11. More contract probes (error codes, cancel, recording edge cases) --------------------------------------
  describe('11. contract probes', () => {
    it('7c. do not call while a call is open: the CRM cancels it on the platform, the cancelled result is handled once and nothing is dialled again', async () => {
      const w = await world('c11a', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, en, call } = await dial(w);
      const res = await w.api('POST', `/ai-rep/leads/${lead.id}/do-not-call`);
      expect(res.status).toBe(200);
      await H.waitFor(async () => (await platformCall(call)).status === 'CANCELLED', 'platform to cancel the call');
      const row = await handled(call);
      expect(row.status).toBe('CANCELLED');
      let st = await state(w, lead.id);
      expect(st.salesCalls).toHaveLength(0); // no call took place
      expect(st.comms).toHaveLength(0);
      expect(events(st, 'CALL_FINISHED')).toHaveLength(1);
      // The retry the result table asks for after a failed/cancelled call never dials a suppressed number.
      const at = new Date((st.enrollment.nextActionAt as Date).getTime() + 1000);
      const r = await crm.processEnrollment(en.id, at);
      expect(r.outcome).toBe('skipped');
      expect(await providerCalls(w)).toHaveLength(1);
      st = await state(w, lead.id);
      expect(st.calls).toHaveLength(1);
    });

    it('422 OUTSIDE_CALLING_HOURS from the platform (CRM hours widened to all day, lead at night): retried in an hour, the attempt is not used', async () => {
      const w = await world('c11b', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }], { callStart: '00:00', callEnd: '23:59' });
      const lead = await H.makeLead(crm, w, { timezone: H.nightZone() });
      const en = await H.enrol(crm, w, lead.id);
      const t0 = new Date(Date.now() + 1000);
      expect(await crm.processEnrollment(en.id, t0)).toMatchObject({ outcome: 'retry_later', detail: 'outside_calling_hours' });
      const st = await state(w, lead.id);
      expect(st.enrollment).toMatchObject({ nextActionType: 'CALL', callAttempts: 0, status: 'ACTIVE' });
      const wait = st.enrollment.nextActionAt.getTime() - t0.getTime();
      expect(wait).toBeGreaterThanOrEqual(59 * MIN);
      expect(wait).toBeLessThanOrEqual(61 * MIN);
      expect(await providerCalls(w)).toHaveLength(0);
      expect((await prisma().aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } })).failureCount).toBe(0);
    });

    it('a wrong voice agent id: the platform says AGENT_NOT_FOUND and the owner can read why', async () => {
      const w = await world('c11c', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }], { voiceAgentId: '00000000-0000-4000-8000-000000000000' });
      const lead = await H.makeLead(crm, w);
      const en = await H.enrol(crm, w, lead.id);
      const r = await crm.processEnrollment(en.id, new Date(Date.now() + 1000));
      expect(r.outcome).toBe('error');
      const conn = await w.api('GET', '/ai-rep/calls/connection');
      expect(conn.body.data.lastError).toMatch(/agent/i);
      expect(await providerCalls(w)).toHaveLength(0);
    });

    it('E2E-BUG-1: the platform has no outbound phone number (NO_PHONE_NUMBER is the platform set-up, not the lead): the lead must stay callable and the owner be told', async () => {
      const w = await world('c11d', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      await H.ctl('POST', '/control/deactivate-numbers', { organizationId: w.platform.orgId });
      const lead = await H.makeLead(crm, w);
      const en = await H.enrol(crm, w, lead.id);
      await crm.processEnrollment(en.id, new Date(Date.now() + 1000));
      const st = await state(w, lead.id);
      // Wrong today: the CRM reads the platform's NO_PHONE_NUMBER as "this lead's number cannot be dialled".
      expect(st.enrollment.phoneBad).toBe(false);
      const conn = await prisma().aiRepVoiceConnection.findUnique({ where: { tenantId: w.tenantId } });
      expect(conn.failureCount).toBeGreaterThan(0);
    });

    it('E2E-BUG-3: recording: an unsatisfiable Range is answered 416 (as the platform does), not turned into a 400', async () => {
      const w = await world('c11e', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { call } = await dial(w);
      await answered(call, { segments: [{ speaker: 'USER', text: 'Call me later.' }], salesOutcome: 'UNCLEAR' });
      const row = await prisma().aiRepCall.findFirstOrThrow({ where: { id: call.id } });
      const bad = await w.api('GET', `/ai-rep/calls/${row.id}/recording`, undefined, { range: 'bytes=5000-' });
      expect(bad.status).toBe(416);
    });


    it('the worker tick (not only a direct engine call) places the planned call', async () => {
      const w = await world('c11g', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const lead = await H.makeLead(crm, w);
      await H.enrol(crm, w, lead.id);
      // The tick takes the oldest due rows first (batch of 10, shared with every tenant in this database).
      for (let i = 0; i < 12; i++) {
        await crm.runTick(new Date(Date.now() + 1000));
        if (await prisma().aiRepCall.count({ where: { tenantId: w.tenantId } })) break;
      }
      const st = await state(w, lead.id);
      expect(st.calls).toHaveLength(1);
      expect(st.calls[0].platformCallId).toBeTruthy();
      expect(await providerCalls(w)).toHaveLength(1);
      await finishOnPlatform(st.calls[0], 'no-answer');
      await handled(st.calls[0]);
    });

    it('three unanswered attempts: each retry goes out at its planned time, then calls stop and the plan continues by email', async () => {
      const w = await world('c11h', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 1 }, { channel: 'CALL', day: 2 }, { channel: 'EMAIL', day: 3 }]);
      const first = await dial(w);
      let call = first.call;
      const en = first.en;
      for (let attempt = 1; attempt <= 3; attempt++) {
        await finishOnPlatform(call, 'no-answer', 0);
        await handled(call);
        const st = await state(w, first.lead.id);
        expect(st.enrollment.callAttempts).toBe(attempt);
        if (attempt === 3) break;
        expect(st.enrollment.nextActionType).toBe('CALL');
        expect(await crm.processEnrollment(en.id, st.enrollment.nextActionAt)).toMatchObject({ outcome: 'call_started' });
        call = (await state(w, first.lead.id)).calls[attempt];
        expect(call.idempotencyKey).toBe(`${en.id}:attempt-${attempt + 1}`);
      }
      let st = await state(w, first.lead.id);
      expect(st.enrollment).toMatchObject({ status: 'ACTIVE', nextActionType: 'EMAIL', callAttempts: 3 });
      expect(st.events.some((e: any) => e.type === 'SKIPPED' && /reached 3 call attempts/.test(e.summary))).toBe(true);
      expect(await providerCalls(w)).toHaveLength(3);
      // The email step goes out; the later CALL step is skipped because the maximum is used up.
      expect(await crm.processEnrollment(en.id, st.enrollment.nextActionAt)).toMatchObject({ outcome: 'sent' });
      st = await state(w, first.lead.id);
      expect(st.enrollment.nextActionType).toBe('CALL');
      expect(await crm.processEnrollment(en.id, st.enrollment.nextActionAt)).toMatchObject({ outcome: 'skipped' });
      expect(await providerCalls(w)).toHaveLength(3);
    });

    it('E2E-BUG-2: an email after an unanswered call mentions the call in one line (the result table: "I tried calling earlier today")', async () => {
      const w = await world('c11i', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 1 }, { channel: 'CALL', day: 3 }], { maxCallAttempts: 1 });
      const { lead, en, call } = await dial(w);
      await finishOnPlatform(call, 'no-answer', 0);
      await handled(call);
      const st = await state(w, lead.id);
      expect(st.enrollment.nextActionType).toBe('EMAIL');
      const before = H.aiCalls.length;
      expect(await crm.processEnrollment(en.id, st.enrollment.nextActionAt)).toMatchObject({ outcome: 'sent' });
      const prompt = H.aiCalls.slice(before).map((c) => `${c.system}\n${c.user}`).join('\n');
      expect(prompt).toMatch(/tried calling|thanks for your time on the phone|phone call|earlier call|spoke on the phone|called you/i);
    });

    it('callback asked for outside calling hours is moved into them (07:00 -> 09:30, 19:00 -> next morning 09:30)', async () => {
      const w = await world('c11j', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      for (const [hh, dayOffset, wantDay] of [[7, 1, 1], [19, 1, 2]] as const) {
        const { lead, call } = await dial(w);
        const asked = localTime(w.zone, dayOffset, hh, 0);
        await answered(call, { segments: [{ speaker: 'USER', text: `Call me back tomorrow at ${hh}.` }], salesOutcome: 'CALLBACK_REQUESTED', callbackAt: asked.iso });
        const st = await state(w, lead.id);
        const lp = localParts(w.zone, st.enrollment.nextActionAt);
        expect(lp.h * 60 + lp.m).toBe(9 * 60 + 30);
        expect(Math.round((st.enrollment.nextActionAt.getTime() - localTime(w.zone, wantDay, 9, 30).at.getTime()) / MIN)).toBe(0);
      }
    });

    it('E2E-BUG-4: a long call keeps its whole transcript on the lead (the platform sends up to 3000 lines, the CRM drawer must show them all)', async () => {
      const w = await world('c11k', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, call } = await dial(w);
      const segments = Array.from({ length: 700 }, (_, i) => ({ speaker: (i % 2 ? 'USER' : 'ASSISTANT') as 'USER' | 'ASSISTANT', text: `Line ${i}` }));
      await answered(call, { segments, salesOutcome: 'INTERESTED' });
      const row = await prisma().aiRepCall.findFirstOrThrow({ where: { leadId: lead.id } });
      expect((row.transcript as unknown[]).length).toBe(700);
    });

    it('stopping the lead while a call is open: the worker cancels it on the platform and closes the call', async () => {
      const w = await world('c11l', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, en, call } = await dial(w);
      expect((await w.api('POST', `/ai-rep/enrollments/${en.id}/stop`)).status).toBe(200);
      await crm.runMaintenance(new Date(Date.now() + 6 * MIN));
      await H.waitFor(async () => (await platformCall(call)).status === 'CANCELLED', 'platform to cancel the call of a stopped lead');
      await handled(call);
      const st = await state(w, lead.id);
      expect(st.enrollment.status).toBe('STOPPED');
      expect(st.salesCalls).toHaveLength(0);
    });

    it('the daily maximum counts placed calls only: a BUSY refusal does not use up a slot', async () => {
      const w = await world('c11m', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }], { maxCallsPerDay: 2 });
      const l1 = await H.makeLead(crm, w);
      const l2 = await H.makeLead(crm, w);
      const l3 = await H.makeLead(crm, w);
      const [e1, e2, e3] = [await H.enrol(crm, w, l1.id), await H.enrol(crm, w, l2.id), await H.enrol(crm, w, l3.id)];
      const t0 = new Date(Date.now() + 1000);
      expect(await crm.processEnrollment(e1.id, t0)).toMatchObject({ outcome: 'call_started' });
      expect(await crm.processEnrollment(e2.id, t0)).toMatchObject({ detail: 'busy' });
      const c1 = (await state(w, l1.id)).calls[0];
      await finishOnPlatform(c1, 'no-answer', 0);
      await handled(c1);
      const retry = (await state(w, l2.id)).enrollment.nextActionAt as Date;
      expect(await crm.processEnrollment(e2.id, retry)).toMatchObject({ outcome: 'call_started' });
      const c2 = (await state(w, l2.id)).calls.find((c: any) => c.platformCallId);
      await finishOnPlatform(c2, 'no-answer', 0);
      await handled(c2);
      // Two calls were placed today: the third lead waits for tomorrow, and the platform is not asked.
      const third = await crm.processEnrollment(e3.id, new Date(retry.getTime() + 10 * MIN));
      expect(third.outcome).toBe('retry_later');
      expect(await providerCalls(w)).toHaveLength(2);
    });

    it('a call.finished COMPLETED event without a summary does not act; the summary then acts once (outcome only from call.summarized)', async () => {
      const w = await world('c11f', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const { lead, call } = await dial(w);
      await finishOnPlatform(call, 'completed', 50);
      await H.waitFor(() => crm.webhookLog.some((x) => x.raw.includes(call.platformCallId) && x.raw.includes('call.finished')), 'call.finished');
      await settle();
      let st = await state(w, lead.id);
      expect(st.calls[0]).toMatchObject({ status: 'COMPLETED', resultHandledAt: null });
      expect(st.enrollment.status).toBe('ACTIVE');
      expect(st.salesCalls).toHaveLength(0);
      await summarizeOnPlatform(call, { segments: [{ speaker: 'USER', text: 'Yes please send a proposal.' }], salesOutcome: 'INTERESTED' });
      await handled(call);
      st = await state(w, lead.id);
      expect(st.enrollment.status).toBe('WAITING_HUMAN');
      expect(st.salesCalls).toHaveLength(1);
    });
  });

  // ---- 12. the tools the AI uses during a call (Phase 4 B2) -----------------------------------
  // The platform's test server cannot make the AI speak, so no tool call can be emitted by the platform itself here.
  // What is real: the call (placed through the real platform, with its real call id), the integration client's real
  // webhook secret, and the real CRM route. The request is signed exactly like the platform's tool service signs it
  // (headers x-agent-tool, x-agent-event-id = requestId, x-agent-signature = t=<s>,v1=HMAC(secret, t.rawBody)).
  describe('12. call tools: signed requests for a real call', () => {
    const toolCall = async (w: H.World, call: any, tool: string, args: Record<string, unknown> = {}, over: { callId?: string; leadId?: string } = {}) => {
      const requestId = `req-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const raw = JSON.stringify({ tool, callId: over.callId ?? call.platformCallId, externalLeadId: over.leadId ?? call.leadId, arguments: args, requestId, sentAt: new Date().toISOString() });
      const ts = Math.floor(Date.now() / 1000);
      const v1 = createHmac('sha256', w.platform.secret).update(`${ts}.${raw}`).digest('hex');
      const res = await fetch(`${H.CRM_URL}/api/v1/public/ai-rep/voice-events/${w.tenantId}/tools/${tool}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json', 'user-agent': 'zodo-ai-agent-platform-tools/1', 'x-agent-tool': tool, 'x-agent-event-id': requestId, 'x-agent-signature': `t=${ts},v1=${v1}` },
        body: raw,
      });
      return { status: res.status, body: await res.json().catch(() => null) };
    };

    it('product info, availability, booking and the opt-out work for the open call; a finished call and another lead get nothing', async () => {
      const w = await world('c12a', [{ channel: 'CALL', day: 0 }, { channel: 'EMAIL', day: 2 }]);
      const avail = await w.api('PUT', '/ai-rep/booking/availability', { enabled: true, workingDays: [0, 1, 2, 3, 4, 5, 6], startTime: '08:00', endTime: '20:00', minNoticeHours: 1 });
      expect(avail.status).toBe(200);
      await H.putSettings(w, { bookingEnabled: true });
      const { lead, call } = await dial(w, { phone: '4165552777' });
      const other = await H.makeLead(crm, w);

      const product = await toolCall(w, call, 'get_product_info', { name: 'redesign' });
      expect(product).toMatchObject({ status: 200, body: { success: true } });
      expect(product.body.message).toContain('from $2,400');

      const free = await toolCall(w, call, 'check_availability', {});
      expect(free.body.success).toBe(true);
      expect(free.body.data.slots.length).toBeGreaterThanOrEqual(1);
      const booked = await toolCall(w, call, 'book_meeting', { slot: free.body.data.slots[0].slot });
      expect(booked.body.success).toBe(true);
      expect(await prisma().aiRepMeeting.count({ where: { tenantId: w.tenantId, leadId: lead.id, status: 'BOOKED', source: 'CALL' } })).toBe(1);

      // The lead of another call, with this call's id: refused, no data.
      const wrongLead = await toolCall(w, call, 'get_product_info', { name: 'redesign' }, { leadId: other.id });
      expect(wrongLead.body).toEqual({ success: false, message: 'I cannot do that for this call.' });

      const dnc = await toolCall(w, call, 'mark_do_not_call', {});
      expect(dnc.body.success).toBe(true);
      expect(await prisma().aiRepSuppression.findFirst({ where: { tenantId: w.tenantId, channel: 'PHONE', value: '+14165552777', source: 'ai-rep-call-tool' } })).toBeTruthy();

      // The call finishes on the platform and the CRM handles the result; after that the same call gets nothing.
      await answered(call, { segments: [{ speaker: 'USER', text: 'Thanks, goodbye.' }], salesOutcome: 'INTERESTED' });
      const closed = await toolCall(w, call, 'get_product_info', { name: 'redesign' });
      expect(closed.body).toEqual({ success: false, message: 'I cannot do that for this call.' });
    });
  });

  // keep a reference so lint does not flag the helper used for diagnostics
  void webhooksFor;
});
