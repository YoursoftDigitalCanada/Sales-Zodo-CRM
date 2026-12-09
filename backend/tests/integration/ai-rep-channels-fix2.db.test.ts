/**
 * AI Sales Rep channels: the tenant's own Meta WhatsApp connection (save and test), the WhatsApp provider choice, the send
 * through the existing seam, and template sync, against a real database with Meta mocked at the fetch level.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database). Meta is never contacted.
 */
import { randomUUID } from 'crypto';
import { cleanTenants, dbEnabled, seedTenant } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
const notices: Array<{ tenantId: string; title: string }> = [];
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({
  adminUserIds: jest.fn().mockResolvedValue([]),
  notifyTenantAdmins: jest.fn(async (tenantId: string, n: { title: string }) => {
    notices.push({ tenantId, title: n.title });
  }),
}));

const d = dbEnabled() ? describe : describe.skip;
const TOKEN = 'EAAB-meta-test-token-0123456789abcdef';
const SECRET = 'metaappsecret0123456789abcdef';

d('Channels fix round 2: single active template, one-transaction sender clear, phone id change', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.channels-qa.example';
  const { prisma } = require('../../src/config/database');
  const addr = require('../../src/modules/ai-rep/voice/voice-address');
  const meta = require('../../src/modules/ai-rep/messaging/meta-connection');
  const api = require('../../src/modules/ai-rep/ai-rep.messages');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const tenants: string[] = [];
  type Call = { url: string; method: string; headers: Record<string, string>; body: any };
  const calls: Call[] = [];
  type Reply = { status: number; body?: unknown; raw?: string } | 'timeout';
  let phones: Array<{ id: string; display_phone_number: string }> = [];
  let templates: any[] = [];
  let sendReply: Reply | ((c: Call) => Reply) = { status: 200, body: {} };
  let listReply: Reply | null = null;
  let seq = 0;

  beforeAll(() => {
    jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any, init: any = {}) => {
      const url = new URL(String(input));
      const call: Call = { url: String(input), method: init.method ?? 'GET', headers: Object.fromEntries(Object.entries(init.headers ?? {})), body: init.body ? JSON.parse(init.body) : undefined };
      calls.push(call);
      let r: Reply;
      if (call.method === 'POST') {
        r = typeof sendReply === 'function' ? sendReply(call) : sendReply;
        if (typeof r !== 'string' && r.status < 300 && !r.raw && !(r.body && Object.keys(r.body as object).length)) r = { status: 200, body: { messages: [{ id: `wamid.${randomUUID().replace(/-/g, '')}` }] } };
      } else if (listReply) r = listReply;
      else if (url.pathname.endsWith('/phone_numbers')) r = { status: 200, body: { data: phones } };
      else if (url.pathname.endsWith('/message_templates')) {
        const after = url.searchParams.get('after');
        r = after ? { status: 200, body: { data: templates.slice(2) } } : { status: 200, body: { data: templates.slice(0, 2), ...(templates.length > 2 ? { paging: { next: `https://graph.facebook.com/v21.0/${url.pathname.split('/')[2]}/message_templates?after=1` } } : {}) } };
      } else r = { status: 404, body: { error: { message: 'nope', code: 100 } } };
      if (r === 'timeout') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
      return new Response(r.raw ?? JSON.stringify(r.body ?? {}), { status: r.status });
    });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    notices.length = 0;
    listReply = null;
    sendReply = { status: 200, body: {} };
    templates = [];
  });

  const ids = () => {
    seq += 1;
    return { waba: `9000000${String(seq).padStart(4, '0')}`, phone: `8000000${String(seq).padStart(4, '0')}` };
  };
  /** A tenant with a lead, no Twilio, and (optionally) a verified Meta connection chosen as the provider. */
  const seed = async (o: { connect?: boolean; choose?: boolean; settingsOver?: any; leadOver?: any } = {}) => {
    const s = await seedTenant(prisma, async () => undefined, { connection: false, settingsOver: { sendDays: [0, 1, 2, 3, 4, 5, 6], messageStart: '00:00', messageEnd: '23:59', ...(o.settingsOver ?? {}) }, leadOver: o.leadOver });
    tenants.push(s.tenantId);
    const i = ids();
    if (o.connect !== false) {
      phones = [{ id: i.phone, display_phone_number: '+1 647-555-0199' }];
      await meta.saveMetaConnection(s.tenantId, { wabaId: i.waba, phoneNumberId: i.phone, accessToken: TOKEN, appSecret: SECRET });
      if (o.choose !== false) await meta.setWhatsAppProvider(s.tenantId, 'META');
      await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { whatsappEnabled: true } });
    }
    return { ...s, ...i };
  };

  it('two active templates for one purpose and language: switching one on switches the other off, in one request', async () => {
    const s = await seed();
    const mk = (name: string, active: boolean) => prisma.aiRepWhatsAppTemplate.create({ data: { tenantId: s.tenantId, purpose: 'FOLLOW_UP', name, contentSid: `meta:${randomUUID()}`, language: 'en', variables: [], provider: 'META', providerStatus: 'APPROVED', variableCount: 0, active } });
    const a = await mk('a', true);
    const b = await mk('b', false);
    const c = await prisma.aiRepWhatsAppTemplate.create({ data: { tenantId: s.tenantId, purpose: 'FOLLOW_UP', name: 'c', contentSid: `meta:${randomUUID()}`, language: 'fr', variables: [], provider: 'META', providerStatus: 'APPROVED', variableCount: 0, active: true } });
    await api.updateTemplate(s.tenantId, b.id, { active: true });
    const rows = await prisma.aiRepWhatsAppTemplate.findMany({ where: { tenantId: s.tenantId }, orderBy: { name: 'asc' } });
    expect(rows.map((r: any) => [r.name, r.active])).toEqual([['a', false], ['b', true], ['c', true]]); // another language is untouched
    await Promise.all([api.updateTemplate(s.tenantId, a.id, { active: true }), api.updateTemplate(s.tenantId, b.id, { active: true })]);
    expect(await prisma.aiRepWhatsAppTemplate.count({ where: { tenantId: s.tenantId, purpose: 'FOLLOW_UP', language: 'en', active: true } })).toBe(1); // two switches at once leave exactly one on
    void c;
  });

  it('clearing the WhatsApp number (Twilio provider) switches WhatsApp off in the same transaction; the SMS number stays', async () => {
    const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
    const s = await seed({ connect: false });
    await prisma.aiRepMessagingConnection.create({ data: { tenantId: s.tenantId, accountSid: `AC${'1'.repeat(32)}`, authTokenEncrypted: 'x', smsFrom: '+14165550001', whatsappFrom: '+14165550002', whatsappProvider: 'TWILIO' } });
    await prisma.aiRepSettings.update({ where: { tenantId: s.tenantId }, data: { whatsappEnabled: true, smsEnabled: true } });
    await saveMessagingConnection(s.tenantId, { whatsappFrom: '' });
    const st = await prisma.aiRepSettings.findUnique({ where: { tenantId: s.tenantId } });
    expect(st).toMatchObject({ whatsappEnabled: false, smsEnabled: true });
  });

  it('changing the Meta phone number id while WhatsApp is on switches WhatsApp off until it is tested again, and says so', async () => {
    const s = await seed();
    const cur = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: s.tenantId } });
    const same = await meta.saveMetaConnection(s.tenantId, { wabaId: cur.wabaId, phoneNumberId: cur.phoneNumberId });
    expect(same.whatsappSwitchedOff).toBe(false);
    expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: s.tenantId } })).whatsappEnabled).toBe(true);
    const next = ids();
    phones = [{ id: next.phone, display_phone_number: '+1 647-555-0123' }];
    const out = await meta.saveMetaConnection(s.tenantId, { wabaId: cur.wabaId, phoneNumberId: next.phone });
    expect(out.whatsappSwitchedOff).toBe(true);
    expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: s.tenantId } })).whatsappEnabled).toBe(false);
  });

  it('round 3: creating a template that is switched on switches the older one off for the same purpose and language', async () => {
    const s = await seed({ connect: false });
    const mk = (name: string, language: string) => api.createTemplate(s.tenantId, { purpose: 'INTRO', name, contentSid: `HX${randomUUID().replace(/-/g, '')}`, language });
    await mk('first', 'en');
    await mk('french', 'fr');
    await mk('second', 'en');
    const rows = await prisma.aiRepWhatsAppTemplate.findMany({ where: { tenantId: s.tenantId }, orderBy: { name: 'asc' } });
    expect(rows.map((r: any) => [r.name, r.active])).toEqual([['first', false], ['french', true], ['second', true]]);
  });
});
