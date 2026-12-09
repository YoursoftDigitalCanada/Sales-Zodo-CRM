/**
 * AI Sales Rep Phase 3 M4: the messaging guard (checkMessage) and the channel choice (chooseMessageChannel),
 * every rule, against a real database. Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database).
 */
import { randomUUID } from 'crypto';
import { baseSettings, cleanTenants, dbEnabled, seedTenant, WED_10AM_TORONTO } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const d = dbEnabled() ? describe : describe.skip;

d('messaging guard and channel choice (M4)', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  const { prisma } = require('../../src/config/database');
  const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { checkMessage, SMS_MAX_CHARS, WHATSAPP_MAX_CHARS } = require('../../src/modules/ai-rep/ai-rep.message-guard');
  const { chooseMessageChannel } = require('../../src/modules/ai-rep/ai-rep.message-channel');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const tenants: string[] = [];
  const now = WED_10AM_TORONTO;
  const seed = async (o: any = {}) => {
    const s = await seedTenant(prisma, saveMessagingConnection, o);
    tenants.push(s.tenantId);
    return s;
  };
  const guard = (s: any, settings: any, req: any, at = now, leadOver: any = {}) =>
    checkMessage(settings, s.tenantId, { ...s.lead, ...leadOver }, req, at);
  const STOP_LINE = 'Reply STOP to opt out.';
  const smsPlan = { channel: 'SMS', purpose: 'PLAN', body: `Hi Ada, a quick note from Acme. ${STOP_LINE}` };
  const waTemplate = { channel: 'WHATSAPP', purpose: 'PLAN', template: true, body: 'Hi Ada' };

  afterAll(async () => {
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });

  it('a clean lead passes on SMS and WhatsApp', async () => {
    const s = await seed();
    expect(await guard(s, baseSettings({ consumeTenantLimit: false }), smsPlan)).toMatchObject({ ok: true, to: s.leadPhone, timeZone: 'America/Toronto' });
    expect(await guard(s, baseSettings({ consumeTenantLimit: false }), waTemplate)).toMatchObject({ ok: true, to: s.leadPhone });
  });

  describe('switches', () => {
    it('the AI Sales Rep off or paused: look again in 15 minutes', async () => {
      const s = await seed();
      for (const over of [{ enabled: false }, { paused: true }]) {
        const r = await guard(s, baseSettings(over), smsPlan);
        expect(r).toEqual({ ok: false, retryAt: new Date(now.getTime() + 15 * 60_000) });
      }
    });
    it('a channel that is switched off is skipped with a reason; the other channel is not affected', async () => {
      const s = await seed();
      expect(await guard(s, baseSettings({ smsEnabled: false }), smsPlan)).toMatchObject({ ok: false, skip: true, reason: 'SMS is switched off' });
      expect(await guard(s, baseSettings({ whatsappEnabled: false }), waTemplate)).toMatchObject({ ok: false, skip: true, reason: 'WhatsApp is switched off' });
      expect(await guard(s, baseSettings({ whatsappEnabled: false, consumeTenantLimit: false }), smsPlan)).toMatchObject({ ok: true });
    });
    it('do not contact blocks and stops the plan', async () => {
      const s = await seed();
      expect(await guard(s, baseSettings(), smsPlan, now, { doNotContact: true })).toMatchObject({ ok: false, block: 'STOP', outcome: 'OPTED_OUT' });
    });
  });

  describe('the number', () => {
    it('no number, or one that cannot be normalised, is skipped with a reason', async () => {
      const s = await seed();
      expect(await guard(s, baseSettings(), smsPlan, now, { phone: null, mobileNo: null })).toMatchObject({ skip: true, reason: 'Lead has no phone number' });
      expect(await guard(s, baseSettings(), smsPlan, now, { phone: '12345', mobileNo: null })).toMatchObject({ skip: true, reason: expect.stringMatching(/country code/) });
    });
    it('the mobile number is used first; an opted-out mobile falls back to the phone; both opted out is a skip', async () => {
      const s = await seed({ leadOver: { mobileNo: '+16475569001', phone: '+16475569002' } });
      const settings = baseSettings({ consumeTenantLimit: false });
      expect(await guard(s, settings, smsPlan, now, { mobileNo: '+16475569001', phone: '+16475569002' })).toMatchObject({ ok: true, to: '+16475569001' });
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: '+16475569001', reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect(await guard(s, settings, smsPlan, now, { mobileNo: '+16475569001', phone: '+16475569002' })).toMatchObject({ ok: true, to: '+16475569002' });
      // the opt-out is per channel: WhatsApp still goes to the mobile number
      expect(await guard(s, settings, waTemplate, now, { mobileNo: '+16475569001', phone: '+16475569002' })).toMatchObject({ ok: true, to: '+16475569001' });
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: '+16475569002', reason: 'MANUAL', source: 'user' } });
      expect(await guard(s, settings, smsPlan, now, { mobileNo: '+16475569001', phone: '+16475569002' })).toMatchObject({ skip: true, reason: expect.stringMatching(/do-not-message/) });
    });
    it('another tenant\'s opt-out for the same number does not apply', async () => {
      const a = await seed();
      const b = await seed();
      await prisma.aiRepSuppression.create({ data: { tenantId: b.tenantId, channel: 'SMS', value: a.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect(await guard(a, baseSettings({ consumeTenantLimit: false }), smsPlan)).toMatchObject({ ok: true });
    });
    it('SMS to an Indian number is off unless DLT registration is confirmed; WhatsApp is not held by it', async () => {
      const s = await seed({ leadOver: { country: 'India', phone: '9876543210', timezone: 'Asia/Kolkata' } });
      const lead = { country: 'India', phone: '9876543210', timezone: 'Asia/Kolkata' };
      const noon = new Date('2026-12-09T06:30:00Z'); // 12:00 in Kolkata
      expect(await guard(s, baseSettings(), smsPlan, noon, lead)).toMatchObject({ skip: true, reason: expect.stringMatching(/DLT/) });
      expect(await guard(s, baseSettings({ smsIndiaDltConfirmed: true, consumeTenantLimit: false }), smsPlan, noon, lead)).toMatchObject({ ok: true, to: '+919876543210' });
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), waTemplate, noon, lead)).toMatchObject({ ok: true });
    });
  });

  describe('consent', () => {
    it('no recorded consent for the channel is a skip; consent on one channel does not cover the other', async () => {
      const s = await seed();
      expect(await guard(s, baseSettings(), smsPlan, now, { smsConsent: false })).toMatchObject({ skip: true, reason: 'No recorded SMS consent for this lead' });
      expect(await guard(s, baseSettings(), waTemplate, now, { whatsappConsent: false })).toMatchObject({ skip: true, reason: 'No recorded WhatsApp consent for this lead' });
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), waTemplate, now, { smsConsent: false })).toMatchObject({ ok: true });
    });
    it('the rule applies to answers too; with the rule off the owner accepts the responsibility', async () => {
      const s = await seed();
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      const answer = { channel: 'SMS', purpose: 'ANSWER', body: 'Sure, here you go.' };
      expect(await guard(s, baseSettings(), answer, now, { smsConsent: false })).toMatchObject({ skip: true });
      expect(await guard(s, baseSettings({ requireMessagingConsent: false, consumeTenantLimit: false }), answer, now, { smsConsent: false })).toMatchObject({ ok: true });
    });
    it('a person\'s manual reply to a lead who wrote first is allowed without consent; to a lead who never wrote it is not', async () => {
      const s = await seed();
      const manual = { channel: 'SMS', purpose: 'MANUAL', body: 'Hello from a person' };
      expect(await guard(s, baseSettings(), manual, now, { smsConsent: false })).toMatchObject({ skip: true });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      expect(await guard(s, baseSettings(), manual, now, { smsConsent: false })).toMatchObject({ ok: true });
    });
  });

  describe('the connection', () => {
    it('no connection, or no sender for the channel, is a skip with a reason', async () => {
      const none = await seed({ connection: false });
      expect(await guard(none, baseSettings(), smsPlan)).toMatchObject({ skip: true, reason: 'The messaging connection is not set up' });
      const s = await seed();
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { whatsappFrom: null } });
      expect(await guard(s, baseSettings(), waTemplate)).toMatchObject({ skip: true, reason: expect.stringMatching(/No WhatsApp sender/) });
    });
    it('three account errors in a row pause that channel only: "not now", not a skip, so it recovers by itself', async () => {
      const s = await seed();
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { smsFailureCount: 3 } });
      expect(await guard(s, baseSettings(), smsPlan)).toEqual({ ok: false, retryAt: new Date(now.getTime() + 15 * 60_000) });
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), waTemplate)).toMatchObject({ ok: true });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { smsFailureCount: 0 } });
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), smsPlan)).toMatchObject({ ok: true });
    });
  });

  describe('the text', () => {
    it('SMS: at most 300 characters; a first-contact SMS ends with the opt-out line; an answer needs no line', async () => {
      const s = await seed();
      const settings = baseSettings({ consumeTenantLimit: false });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'PLAN', body: 'x'.repeat(SMS_MAX_CHARS - STOP_LINE.length - 1) + ' ' + STOP_LINE })).toMatchObject({ ok: true });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'PLAN', body: 'x'.repeat(SMS_MAX_CHARS - STOP_LINE.length) + ' ' + STOP_LINE })).toMatchObject({ skip: true, reason: expect.stringMatching(/300/) });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'PLAN', body: 'No opt-out line here' })).toMatchObject({ skip: true, reason: expect.stringMatching(/opt-out line/) });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'PLAN', body: '   ' })).toMatchObject({ skip: true, reason: 'The message is empty' });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'ANSWER', body: 'An answer with no line.' })).toMatchObject({ ok: true });
    });
    it('WhatsApp free-form: at most 600 characters and only inside the 24-hour window; a template has neither rule', async () => {
      const s = await seed();
      const settings = baseSettings({ consumeTenantLimit: false });
      const text = (n: number) => ({ channel: 'WHATSAPP', purpose: 'ANSWER', body: 'y'.repeat(n) });
      // no message from the lead: the window is closed
      expect(await guard(s, settings, text(10))).toMatchObject({ skip: true, reason: expect.stringMatching(/24-hour/) });
      expect(await guard(s, settings, waTemplate)).toMatchObject({ ok: true });
      const inbound = await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.waFrom, createdAt: new Date(now.getTime() - 23 * 3600_000) } });
      expect(await guard(s, settings, text(WHATSAPP_MAX_CHARS))).toMatchObject({ ok: true });
      expect(await guard(s, settings, text(WHATSAPP_MAX_CHARS + 1))).toMatchObject({ skip: true, reason: expect.stringMatching(/600/) });
      await prisma.aiRepMessage.update({ where: { id: inbound.id }, data: { createdAt: new Date(now.getTime() - 25 * 3600_000) } });
      expect(await guard(s, settings, text(10))).toMatchObject({ skip: true, reason: expect.stringMatching(/24-hour/) });
      // an inbound SMS does not open the WhatsApp window
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      expect(await guard(s, settings, text(10))).toMatchObject({ skip: true });
    });
  });

  describe('hours', () => {
    const at = (iso: string) => new Date(iso);
    it('a plan step outside 09:00-19:00 in the lead\'s time waits for the next window on a send day', async () => {
      const s = await seed();
      const settings = baseSettings();
      const late = at('2026-12-10T03:00:00Z'); // Wed 22:00 Toronto
      const r = await guard(s, settings, smsPlan, late);
      expect(r).toMatchObject({ ok: false });
      expect((r as any).retryAt.toISOString()).toBe('2026-12-10T14:00:00.000Z'); // Thu 09:00 Toronto
      const early = at('2026-12-09T13:59:00Z'); // 08:59
      expect((await guard(s, settings, smsPlan, early) as any).retryAt.toISOString()).toBe('2026-12-09T14:00:00.000Z');
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), smsPlan, at('2026-12-09T14:00:00Z'))).toMatchObject({ ok: true });
      expect(await guard(s, settings, smsPlan, at('2026-12-10T00:00:00Z'))).toMatchObject({ ok: false }); // 19:00 sharp is closed
    });
    it('plan steps only on send days; answers every day inside the hours', async () => {
      const s = await seed();
      const sunday = at('2026-12-13T17:00:00Z'); // Sun 12:00 Toronto
      const plan = await guard(s, baseSettings(), smsPlan, sunday);
      expect((plan as any).retryAt.toISOString()).toBe('2026-12-14T14:00:00.000Z'); // Monday 09:00
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), { channel: 'SMS', purpose: 'ANSWER', body: 'Answer' }, sunday)).toMatchObject({ ok: true });
      const answerAtNight = await guard(s, baseSettings(), { channel: 'SMS', purpose: 'ANSWER', body: 'Answer' }, at('2026-12-13T04:00:00Z')); // Sat 23:00
      expect((answerAtNight as any).retryAt.toISOString()).toBe('2026-12-13T14:00:00.000Z'); // Sunday 09:00
    });
    it('a person\'s reply, a test and the opt-out confirmation are not held back by the hours', async () => {
      const s = await seed();
      const night = at('2026-12-10T05:00:00Z'); // 00:00 Toronto
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      const settings = baseSettings();
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'MANUAL', body: 'A person writes' }, night)).toMatchObject({ ok: true });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'OPT_OUT_CONFIRMATION', body: 'bye', to: s.leadPhone }, night)).toMatchObject({ ok: true });
      expect(await checkMessage(settings, s.tenantId, null, { channel: 'SMS', purpose: 'TEST', body: 'test', to: s.leadPhone }, night)).toMatchObject({ ok: true });
    });
    it('the lead\'s own time zone decides, the tenant\'s is the fallback', async () => {
      const s = await seed();
      await prisma.tenantSettings.upsert({ where: { tenantId: s.tenantId }, create: { tenantId: s.tenantId, timezone: 'Asia/Tokyo' } as any, update: { timezone: 'Asia/Tokyo' } });
      const instant = at('2026-12-09T01:00:00Z'); // 10:00 in Tokyo, 20:00 (Tue) in Toronto
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), smsPlan, instant, { timezone: null })).toMatchObject({ ok: true, timeZone: 'Asia/Tokyo' });
      expect(await guard(s, baseSettings(), smsPlan, instant)).toMatchObject({ ok: false }); // the lead's Toronto 20:00 is closed
    });
  });

  describe('limits', () => {
    const planRow = (s: any, over: any = {}) => prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'SENT', fromNumber: s.smsFrom, toNumber: s.leadPhone, createdAt: now, ...over } });
    it('2 plan messages a day per lead (both channels together); answers and failed sends are not counted; tomorrow is fresh', async () => {
      const s = await seed();
      await planRow(s);
      await planRow(s, { kind: 'ANSWER' });
      await planRow(s, { status: 'FAILED' });
      await planRow(s, { createdAt: new Date(now.getTime() - 26 * 3600_000) });
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), smsPlan)).toMatchObject({ ok: true });
      await planRow(s, { channel: 'WHATSAPP' });
      const r = await guard(s, baseSettings(), smsPlan);
      expect(r).toMatchObject({ ok: false });
      expect((r as any).retryAt.toISOString()).toBe('2026-12-10T14:00:00.000Z');
      expect(await guard(s, baseSettings({ consumeTenantLimit: false }), { channel: 'SMS', purpose: 'ANSWER', body: 'A direct answer' })).toMatchObject({ ok: true });
    });
    it('the tenant\'s daily maximum counts plan messages and answers across channels; a pre-check does not count', async () => {
      const s = await seed();
      const settings = baseSettings({ maxMessagesPerDay: 2, maxMessagesPerLeadPerDay: 10 });
      expect(await guard(s, { ...settings, consumeTenantLimit: false }, smsPlan)).toMatchObject({ ok: true });
      expect(await guard(s, { ...settings, consumeTenantLimit: false }, smsPlan)).toMatchObject({ ok: true });
      expect(await guard(s, settings, smsPlan)).toMatchObject({ ok: true }); // 1
      expect(await guard(s, settings, waTemplate)).toMatchObject({ ok: true }); // 2
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'ANSWER', body: 'a' })).toMatchObject({ ok: false, retryAt: expect.any(Date) }); // full
      expect(await guard(s, { ...settings, consumeTenantLimit: false }, smsPlan)).toMatchObject({ ok: false, retryAt: expect.any(Date) });
      // a person's own message counts toward the tenant maximum too (fix round 1, M6-BUG-4): it is refused once the day is full
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'MANUAL', body: 'by a person' })).toMatchObject({ ok: false, retryAt: expect.any(Date) });
    });
    it('a person\'s manual messages have their own per-lead daily cap and do not use the AI\'s per-lead limit', async () => {
      const s = await seed();
      const settings = baseSettings({ maxMessagesPerLeadPerDay: 1, maxMessagesPerDay: 1000 });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'INBOUND', sentBy: 'LEAD', body: 'hi', providerSid: `SM${randomUUID().replace(/-/g, '')}`, status: 'RECEIVED', fromNumber: s.leadPhone, toNumber: s.smsFrom } });
      // 9 manual messages today do not stop the AI's own plan message (limit 1, none of its own sent yet)
      for (let i = 0; i < 9; i++) await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', sentBy: 'USER', kind: 'MANUAL', body: `m${i}`, status: 'SENT', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      expect(await guard(s, settings, { channel: 'SMS', purpose: 'MANUAL', body: 'tenth' })).toMatchObject({ ok: true });
      await prisma.aiRepMessage.create({ data: { tenantId: s.tenantId, leadId: s.lead.id, channel: 'SMS', direction: 'OUTBOUND', sentBy: 'USER', kind: 'MANUAL', body: 'm9', status: 'SENT', fromNumber: s.smsFrom, toNumber: s.leadPhone } });
      const refused = await guard(s, settings, { channel: 'SMS', purpose: 'MANUAL', body: 'eleventh' });
      expect(refused).toMatchObject({ ok: false, skip: true, reason: expect.stringMatching(/10 messages a day/) });
    });
  });

  describe('the opt-out confirmation and the test', () => {
    it('the confirmation goes to an opted-out number (it is the one message after a STOP) but still needs a healthy channel that is switched on', async () => {
      const s = await seed();
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: s.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } });
      const req = { channel: 'SMS', purpose: 'OPT_OUT_CONFIRMATION', body: 'bye', to: s.leadPhone };
      expect(await guard(s, baseSettings(), req, now, { smsConsent: false, doNotContact: true })).toMatchObject({ ok: true, to: s.leadPhone });
      expect(await guard(s, baseSettings({ smsEnabled: false }), req)).toMatchObject({ skip: true });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { smsFailureCount: 3 } });
      expect(await guard(s, baseSettings(), req)).toMatchObject({ ok: false, retryAt: expect.any(Date) });
    });
    it('a test needs only a ready connection, and still respects the opt-out list and the India rule', async () => {
      const s = await seed();
      const req = { channel: 'SMS', purpose: 'TEST', body: 'test', to: s.leadPhone };
      const off = baseSettings({ enabled: false, smsEnabled: false });
      expect(await checkMessage(off, s.tenantId, null, req, now)).toMatchObject({ ok: true });
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'SMS', value: s.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect(await checkMessage(off, s.tenantId, null, req, now)).toMatchObject({ skip: true });
      expect(await checkMessage(off, s.tenantId, null, { ...req, to: '+919876543210' }, now)).toMatchObject({ skip: true, reason: expect.stringMatching(/DLT/) });
    });
  });

  describe('channel choice: WhatsApp, then SMS, then skip', () => {
    const tpl = (tenantId: string, over: any = {}) => prisma.aiRepWhatsAppTemplate.create({ data: { tenantId, purpose: 'MISSED_CALL', name: 'missed_call_v1', contentSid: `HX${randomUUID().replace(/-/g, '')}`, language: 'en', variables: ['LEAD_FIRST_NAME', 'REP_NAME', 'BUSINESS_NAME', 'PRODUCT'], ...over } });
    const choose = (s: any, settings: any, purpose = 'MISSED_CALL', leadOver: any = {}) => chooseMessageChannel(settings, s.tenantId, { ...s.lead, ...leadOver }, purpose, now);

    it('WhatsApp when consent, an active template and the switch are all there', async () => {
      const s = await seed();
      const t = await tpl(s.tenantId);
      const r = await choose(s, baseSettings());
      expect(r).toMatchObject({ channel: 'WHATSAPP', to: s.leadPhone, template: { id: t.id, contentSid: t.contentSid, variables: ['LEAD_FIRST_NAME', 'REP_NAME', 'BUSINESS_NAME', 'PRODUCT'] } });
    });
    it('SMS when WhatsApp is not possible, whatever the reason', async () => {
      const s = await seed();
      expect(await choose(s, baseSettings())).toMatchObject({ channel: 'SMS', to: s.leadPhone }); // no template
      await tpl(s.tenantId);
      expect(await choose(s, baseSettings({ whatsappEnabled: false }))).toMatchObject({ channel: 'SMS' }); // WhatsApp off
      expect(await choose(s, baseSettings(), 'MISSED_CALL', { whatsappConsent: false })).toMatchObject({ channel: 'SMS' }); // no WhatsApp consent
      await prisma.aiRepSuppression.create({ data: { tenantId: s.tenantId, channel: 'WHATSAPP', value: s.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' } });
      expect(await choose(s, baseSettings())).toMatchObject({ channel: 'SMS' }); // opted out of WhatsApp only
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: s.tenantId } });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: s.tenantId }, data: { whatsappFailureCount: 3 } });
      expect(await choose(s, baseSettings())).toMatchObject({ channel: 'SMS' }); // WhatsApp paused by provider errors
    });
    it('an inactive template, or one for another purpose or another tenant, does not count', async () => {
      const s = await seed();
      const other = await seed();
      await tpl(s.tenantId, { active: false });
      await tpl(s.tenantId, { purpose: 'INTRO' });
      await tpl(other.tenantId);
      expect(await choose(s, baseSettings())).toMatchObject({ channel: 'SMS' });
    });
    it('skip when neither is possible, with the reasons in plain words', async () => {
      const s = await seed();
      const r = await choose(s, baseSettings({ smsEnabled: false }));
      expect(r).toEqual({ channel: null, reason: expect.stringMatching(/No approved WhatsApp template for MISSED_CALL.*SMS is switched off/) });
      const noConsent = await choose(s, baseSettings(), 'FOLLOW_UP', { smsConsent: false, whatsappConsent: false });
      expect(noConsent).toMatchObject({ channel: null, reason: expect.stringMatching(/SMS consent/) });
    });
    it('SMS to India without the DLT confirmation is not possible, so an Indian number with no WhatsApp is skipped', async () => {
      const s = await seed({ leadOver: { country: 'India', phone: '9876543210' } });
      const r = await choose(s, baseSettings(), 'MISSED_CALL', { country: 'India', phone: '9876543210' });
      expect(r).toMatchObject({ channel: null, reason: expect.stringMatching(/DLT/) });
      await tpl(s.tenantId);
      expect(await choose(s, baseSettings(), 'MISSED_CALL', { country: 'India', phone: '9876543210' })).toMatchObject({ channel: 'WHATSAPP', to: '+919876543210' });
    });
  });
});
