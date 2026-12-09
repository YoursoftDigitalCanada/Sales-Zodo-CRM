/**
 * AI Sales Rep channels: Meta's WhatsApp webhook through the REAL express app and a real database. Runs only when
 * AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied). Meta is never contacted:
 * the one outgoing call (the opt-out confirmation) is answered by a mock.
 */
import { randomUUID } from 'crypto';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
const notices: Array<{ tenantId: string; title: string }> = [];
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({
  adminUserIds: jest.fn().mockResolvedValue([]),
  notifyTenantAdmins: jest.fn(async (tenantId: string, n: { title: string }) => {
    notices.push({ tenantId, title: n.title });
  }),
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: jest.fn().mockResolvedValue(undefined) } }));

const url = process.env.AI_REP_QA_DATABASE_URL;
const d = url && process.env.DATABASE_URL === url ? describe : describe.skip;
const PATH = '/api/v1/public/meta/whatsapp/webhook';
const SECRET_A = 'secretAAAA0123456789abcdef';
const SECRET_B = 'secretBBBB0123456789abcdef';
const TOKEN = 'EAAB-webhook-token-0123456789abcdef';

d('Meta WhatsApp webhook', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.channels-qa.example';
  const { prisma } = require('../../src/config/database');
  const { createApp } = require('../../src/app');
  const addr = require('../../src/modules/ai-rep/voice/voice-address');
  const meta = require('../../src/modules/ai-rep/messaging/meta-connection');
  const { metaSignature } = require('../../src/modules/ai-rep/messaging/meta-whatsapp');
  /* eslint-enable @typescript-eslint/no-var-requires */
  const graphPosts: any[] = [];
  let phones: any[] = [];
  let server: import('http').Server;
  let base = '';
  const tenants: string[] = [];
  const run = randomUUID().slice(0, 6);
  let seq = 0;

  beforeAll(async () => {
    jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any, init: any = {}) => {
      if ((init.method ?? 'GET') === 'POST') {
        graphPosts.push({ url: String(input), body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ messages: [{ id: `wamid.${randomUUID().replace(/-/g, '')}` }] }), { status: 200 });
      }
      return new Response(JSON.stringify({ data: phones }), { status: 200 });
    });
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    server = (require('http') as typeof import('http')).createServer(createApp());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    await new Promise((r) => server.close(r));
    for (const t of tenants) {
      await prisma.aiRepMessage.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSuppression.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepMessagingConnection.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepMetaConnection.deleteMany({ where: { tenantId: t } });
      await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
      await prisma.communicationLog.deleteMany({ where: { tenantId: t } });
      await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: t } } });
      await prisma.lead.deleteMany({ where: { tenantId: t } });
      await prisma.tenant.deleteMany({ where: { id: t } });
    }
    await prisma.$disconnect();
  });
  beforeEach(() => {
    graphPosts.length = 0;
    notices.length = 0;
  });

  async function seed(secret = SECRET_A) {
    const n = ++seq;
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `mw-${run}-${n}`, slug: `mw-${run}-${n}` } });
    tenants.push(id);
    const waba = `7100${String(n).padStart(6, '0')}`;
    const phone = `7200${String(n).padStart(6, '0')}`;
    const display = `+1416557${String(1000 + n).padStart(4, '0')}`;
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true, whatsappEnabled: true, requireMessagingConsent: false } });
    phones = [{ id: phone, display_phone_number: display }];
    await meta.saveMetaConnection(id, { wabaId: waba, phoneNumberId: phone, accessToken: TOKEN, appSecret: secret });
    await meta.setWhatsAppProvider(id, 'META');
    await prisma.aiRepSettings.update({ where: { tenantId: id }, data: { whatsappEnabled: true } });
    const status = await meta.getMetaStatus(id);
    const leadPhone = `+1647557${String(3000 + n).padStart(4, '0')}`;
    const lead = await prisma.lead.create({ data: { tenantId: id, firstName: 'Ada', lastName: `W${n}`, email: `ada${n}-${run}@x-qa.com`, phone: leadPhone, country: 'Canada', timezone: 'America/Toronto', smsConsent: true, whatsappConsent: true } });
    const enrollment = await prisma.aiRepEnrollment.create({ data: { tenantId: id, leadId: lead.id, ownerUserId: 'u', nextActionType: 'EMAIL', nextActionAt: new Date(Date.now() + 86_400_000) } });
    return { id, waba, phone, display, leadPhone, lead, enrollment, verifyToken: status.verifyToken as string };
  }

  type Seeded = Awaited<ReturnType<typeof seed>>;
  const wamid = () => `wamid.${randomUUID().replace(/-/g, '')}`;
  const textMessage = (s: Seeded, text: string, id = wamid(), over: any = {}) => ({ from: s.leadPhone.replace('+', ''), id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: text }, ...over });
  const payload = (s: Seeded, value: { messages?: any[]; statuses?: any[] }, over: { waba?: string; phone?: string } = {}) => ({
    object: 'whatsapp_business_account',
    entry: [{ id: over.waba ?? s.waba, changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { display_phone_number: s.display.replace('+', ''), phone_number_id: over.phone ?? s.phone }, contacts: [{ wa_id: s.leadPhone.replace('+', ''), profile: { name: 'Ada' } }], ...value } }] }],
  });
  async function post(body: unknown, opts: { secret?: string | null; raw?: string; header?: string } = {}) {
    const raw = opts.raw ?? JSON.stringify(body);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (opts.header) headers['X-Hub-Signature-256'] = opts.header;
    else if (opts.secret !== null) headers['X-Hub-Signature-256'] = metaSignature(opts.secret ?? SECRET_A, Buffer.from(raw));
    const res = await fetch(`${base}${PATH}`, { method: 'POST', headers, body: raw });
    return { status: res.status, text: await res.text() };
  }
  const settle = () => new Promise((r) => setTimeout(r, 400));
  const messagesOf = (s: Seeded, where: any = {}) => prisma.aiRepMessage.findMany({ where: { tenantId: s.id, ...where }, orderBy: { createdAt: 'asc' } });

  describe('GET verification', () => {
    it('echoes the challenge for the tenant\'s verify token and nothing else', async () => {
      const a = await seed();
      const ok = await fetch(`${base}${PATH}?hub.mode=subscribe&hub.verify_token=${a.verifyToken}&hub.challenge=1158201444`);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe('1158201444');
      expect(ok.headers.get('content-type')).toMatch(/text\/plain/);
      for (const q of [
        `hub.mode=subscribe&hub.verify_token=${'x'.repeat(30)}&hub.challenge=1`,
        `hub.mode=subscribe&hub.verify_token=${a.verifyToken}x&hub.challenge=1`,
        `hub.mode=unsubscribe&hub.verify_token=${a.verifyToken}&hub.challenge=1`,
        `hub.mode=subscribe&hub.verify_token=${a.verifyToken}`,
        `hub.mode=subscribe&hub.verify_token=${a.verifyToken}&hub.challenge=${encodeURIComponent('<script>alert(1)</script>')}`,
        `hub.mode=subscribe&hub.verify_token=short&hub.challenge=1`,
        '',
      ]) {
        const r = await fetch(`${base}${PATH}${q ? `?${q}` : ''}`);
        expect(r.status).toBe(403);
      }
    });
    it('a rotated token stops the old one working', async () => {
      const a = await seed();
      const rotated = await meta.rotateMetaVerifyToken(a.id);
      expect((await fetch(`${base}${PATH}?hub.mode=subscribe&hub.verify_token=${a.verifyToken}&hub.challenge=5`)).status).toBe(403);
      expect((await fetch(`${base}${PATH}?hub.mode=subscribe&hub.verify_token=${rotated.verifyToken}&hub.challenge=5`)).status).toBe(200);
    });
  });

  describe('signature and tenant', () => {
    it('no signature, a wrong secret, a bad format, a changed body and an unknown phone number id all get the same 403 and store nothing', async () => {
      const a = await seed();
      const body = payload(a, { messages: [textMessage(a, 'hello')] });
      expect((await post(body, { secret: null })).status).toBe(403);
      expect((await post(body, { secret: 'wrong-secret-0123456789' })).status).toBe(403);
      expect((await post(body, { header: 'sha256=' + 'a'.repeat(64) })).status).toBe(403);
      expect((await post(body, { header: metaSignature(SECRET_A, Buffer.from(JSON.stringify(body))).replace('sha256=', '') })).status).toBe(403);
      const raw = JSON.stringify(body);
      const signed = metaSignature(SECRET_A, Buffer.from(raw));
      const res = await fetch(`${base}${PATH}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': signed }, body: raw.replace('hello', 'hellO') });
      expect(res.status).toBe(403);
      expect((await post(payload(a, { messages: [textMessage(a, 'hi')] }, { phone: '9999999999' }))).status).toBe(403);
      await settle();
      expect(await prisma.aiRepMessage.count({ where: { tenantId: a.id } })).toBe(0);
    });

    it('a payload signed with tenant A\'s secret can never act for tenant B', async () => {
      const a = await seed(SECRET_A);
      const b = await seed(SECRET_B);
      // B's phone number id, A's signature
      const forB = payload(b, { messages: [textMessage(b, 'pretend to be B')] });
      expect((await post(forB, { secret: SECRET_A })).status).toBe(403);
      // one payload naming both tenants, signed by A: only A's part is processed
      const both = payload(a, { messages: [textMessage(a, 'for A')] });
      both.entry.push(payload(b, { messages: [textMessage(b, 'for B')] }).entry[0]);
      expect((await post(both, { secret: SECRET_A })).status).toBe(200);
      await settle();
      expect((await messagesOf(a)).map((m: any) => m.body)).toEqual(['for A']);
      expect(await messagesOf(b)).toHaveLength(0);
      // and the other way round
      const flip = payload(b, { messages: [textMessage(b, 'for B again')] });
      flip.entry.push(payload(a, { messages: [textMessage(a, 'for A again')] }).entry[0]);
      expect((await post(flip, { secret: SECRET_B })).status).toBe(200);
      await settle();
      expect((await messagesOf(b)).map((m: any) => m.body)).toEqual(['for B again']);
      expect((await messagesOf(a)).map((m: any) => m.body)).toEqual(['for A']);
    });

    it('a change whose WABA id is not the tenant\'s own is ignored even with a valid signature', async () => {
      const a = await seed();
      expect((await post(payload(a, { messages: [textMessage(a, 'wrong waba')] }, { waba: '1111111111' }))).status).toBe(200);
      await settle();
      expect(await messagesOf(a)).toHaveLength(0);
    });

    it('bad bodies are refused without storing anything', async () => {
      const a = await seed();
      expect((await post(null, { raw: 'not json' })).status).toBe(400);
      expect((await post(null, { raw: '' })).status).toBe(400);
      expect((await post({ object: 'page', entry: [] })).status).toBe(400);
      expect((await post({ object: 'whatsapp_business_account', entry: [] })).status).toBe(403);
      expect(await messagesOf(a)).toHaveLength(0);
    });
  });

  describe('inbound messages', () => {
    it('a lead\'s text is stored linked to the lead, schedules the answer, opens the window and is in the communication log', async () => {
      const a = await seed();
      const id = wamid();
      const r = await post(payload(a, { messages: [textMessage(a, 'How much is the Pro plan?', id)] }));
      expect(r).toEqual({ status: 200, text: 'EVENT_RECEIVED' });
      await settle();
      const [m] = await messagesOf(a);
      expect(m).toMatchObject({ channel: 'WHATSAPP', direction: 'INBOUND', sentBy: 'LEAD', body: 'How much is the Pro plan?', providerSid: id, status: 'RECEIVED', fromNumber: a.leadPhone, toNumber: a.display, leadId: a.lead.id, enrollmentId: a.enrollment.id });
      expect(m.answerAfter).toBeInstanceOf(Date);
      expect((await prisma.aiRepEnrollment.findUnique({ where: { id: a.enrollment.id } })).messageDueAt).toBeInstanceOf(Date);
      expect(await prisma.communicationLog.count({ where: { tenantId: a.id, direction: 'INBOUND', type: 'TEXT_MESSAGE' } })).toBe(1);
    });

    it('a replay or a retry of the same message id stores it once', async () => {
      const a = await seed();
      const body = payload(a, { messages: [textMessage(a, 'once', 'wamid.REPLAYED0123456789')] });
      expect((await post(body)).status).toBe(200);
      expect((await post(body)).status).toBe(200);
      expect((await post(body)).status).toBe(200);
      await settle();
      expect(await messagesOf(a)).toHaveLength(1);
    });

    it('buttons and list replies carry their text, attachments are noted, reactions and system notices are ignored', async () => {
      const a = await seed();
      const body = payload(a, {
        messages: [
          textMessage(a, '', wamid(), { type: 'button', text: undefined, button: { text: 'Yes please', payload: 'x' } }),
          textMessage(a, '', wamid(), { type: 'interactive', text: undefined, interactive: { type: 'button_reply', button_reply: { id: '1', title: 'Call me' } } }),
          textMessage(a, '', wamid(), { type: 'image', text: undefined, image: { id: 'm1' } }),
          textMessage(a, '', wamid(), { type: 'reaction', text: undefined, reaction: { emoji: '👍' } }),
          textMessage(a, '', wamid(), { type: 'system', text: undefined }),
          textMessage(a, 'x'.repeat(5000)),
        ],
      });
      expect((await post(body)).status).toBe(200);
      await settle();
      const bodies = (await messagesOf(a)).map((m: any) => m.body);
      expect(bodies).toHaveLength(4);
      expect(bodies).toEqual(expect.arrayContaining(['Yes please', 'Call me', '[The lead sent an attachment]']));
      expect(bodies.some((b: string) => b.length === 4000)).toBe(true);
    });

    it('a message from an unknown number is stored unlinked, nobody answers it and the admins are told', async () => {
      const a = await seed();
      expect((await post(payload(a, { messages: [textMessage(a, 'who is this', wamid(), { from: '14165550000' })] }))).status).toBe(200);
      await settle();
      const [m] = await messagesOf(a);
      expect(m).toMatchObject({ leadId: null, fromNumber: '+14165550000' });
      expect(notices.filter((n) => n.tenantId === a.id)).toHaveLength(1);
    });

    it.each(['STOP', ' stop. ', 'Unsubscribe', 'CANCEL', 'ARRÊT'])('"%s" opts the number out of WhatsApp, never reaches the AI, and gets one confirmation inside the window', async (word) => {
      const a = await seed();
      expect((await post(payload(a, { messages: [textMessage(a, word)] }))).status).toBe(200);
      await settle();
      const sup = await prisma.aiRepSuppression.findMany({ where: { tenantId: a.id } });
      expect(sup).toMatchObject([{ channel: 'WHATSAPP', value: a.leadPhone, reason: 'OPT_OUT', source: 'inbound-stop' }]);
      const [m] = await messagesOf(a, { direction: 'INBOUND' });
      expect(m).toMatchObject({ answerAfter: null });
      expect(m.handledAt).toBeInstanceOf(Date);
      // the one confirmation went out through Meta as free text (the STOP opened the 24-hour window)
      const out = graphPosts.filter((p) => p.url.includes(`/${a.phone}/messages`));
      expect(out).toHaveLength(1);
      expect(out[0].body).toMatchObject({ type: 'text', to: a.leadPhone.replace('+', '') });
      // a repeated STOP adds nothing and sends nothing more
      graphPosts.length = 0;
      await post(payload(a, { messages: [textMessage(a, word)] }));
      await settle();
      expect(graphPosts).toHaveLength(0);
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(1);
    });

    it('START on WhatsApp is stored and changes nothing (consent for WhatsApp is the lead\'s own recorded consent)', async () => {
      const a = await seed();
      await post(payload(a, { messages: [textMessage(a, 'STOP')] }));
      await settle();
      await post(payload(a, { messages: [textMessage(a, 'START')] }));
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id } })).toBe(1);
    });
  });

  describe('delivery updates', () => {
    async function outbound(s: Seeded, status = 'SENT', over: any = {}) {
      return prisma.aiRepMessage.create({
        data: { tenantId: s.id, leadId: s.lead.id, enrollmentId: s.enrollment.id, channel: 'WHATSAPP', direction: 'OUTBOUND', sentBy: 'AI', kind: 'PLAN', body: 'Hi', providerSid: wamid(), status, fromNumber: s.display, toNumber: s.leadPhone, ...over },
      });
    }
    const statusOf = (s: Seeded, m: any, status: string, extra: any = {}) => payload(s, { statuses: [{ id: m.providerSid, status, timestamp: '1', recipient_id: s.leadPhone.replace('+', ''), ...extra }] });
    const fresh = (id: string) => prisma.aiRepMessage.findUnique({ where: { id } });

    it('sent, delivered, read move a message forward only; a late or repeated one changes nothing', async () => {
      const a = await seed();
      const m = await outbound(a, 'SENT');
      await post(statusOf(a, m, 'delivered'));
      expect((await fresh(m.id)).status).toBe('DELIVERED');
      await post(statusOf(a, m, 'sent')); // late
      expect((await fresh(m.id)).status).toBe('DELIVERED');
      await post(statusOf(a, m, 'read'));
      expect((await fresh(m.id)).status).toBe('READ');
      await post(statusOf(a, m, 'delivered'));
      expect((await fresh(m.id)).status).toBe('READ');
    });

    it('a failure records the code and applies the number rules: 131026 puts the number on the WhatsApp stop list, 131050 opts it out', async () => {
      const a = await seed();
      const m = await outbound(a, 'SENT');
      await post(statusOf(a, m, 'failed', { errors: [{ code: 131026, title: 'Message undeliverable' }] }));
      expect(await fresh(m.id)).toMatchObject({ status: 'FAILED', errorCode: '131026' });
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: a.id } })).toMatchObject([{ channel: 'WHATSAPP', value: a.leadPhone, reason: 'WRONG_NUMBER', source: 'meta:131026' }]);
      const b = await seed();
      const m2 = await outbound(b, 'SENT');
      await post(statusOf(b, m2, 'failed', { errors: [{ code: 131050, title: 'opted out' }] }), { secret: SECRET_A });
      expect(await prisma.aiRepSuppression.findMany({ where: { tenantId: b.id } })).toMatchObject([{ reason: 'OPT_OUT', source: 'meta:131050' }]);
      expect(await prisma.aiRepEvent.count({ where: { tenantId: a.id, type: 'MESSAGE_FAILED' } })).toBe(1);
    });

    it('a status for another tenant\'s message id does nothing (statuses are matched inside the signing tenant)', async () => {
      const a = await seed(SECRET_A);
      const b = await seed(SECRET_B);
      const mb = await outbound(b, 'SENT');
      // A signs a status that names B's wamid, with A's own phone number id
      await post(payload(a, { statuses: [{ id: mb.providerSid, status: 'failed', recipient_id: b.leadPhone.replace('+', ''), errors: [{ code: 131026 }] }] }), { secret: SECRET_A });
      expect((await fresh(mb.id)).status).toBe('SENT');
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: { in: [a.id, b.id] } } })).toBe(0);
    });

    it('a status that carries the id of a send whose answer was lost settles that one attempt, never when two could fit', async () => {
      const a = await seed();
      const lost = await outbound(a, 'ATTEMPTING', { providerSid: null, startUnconfirmed: true });
      const id = wamid();
      await post(payload(a, { statuses: [{ id, status: 'delivered', recipient_id: a.leadPhone.replace('+', '') }] }));
      expect(await fresh(lost.id)).toMatchObject({ providerSid: id, status: 'DELIVERED', startUnconfirmed: false });
      const b = await seed();
      const l1 = await outbound(b, 'ATTEMPTING', { providerSid: null });
      const l2 = await outbound(b, 'ATTEMPTING', { providerSid: null });
      await post(payload(b, { statuses: [{ id: wamid(), status: 'delivered', recipient_id: b.leadPhone.replace('+', '') }] }), { secret: SECRET_A });
      expect((await fresh(l1.id)).providerSid).toBeNull();
      expect((await fresh(l2.id)).providerSid).toBeNull();
    });

    it('unknown ids, odd statuses and rubbish fields are ignored with a 200 (Meta must not retry them)', async () => {
      const a = await seed();
      const m = await outbound(a, 'SENT');
      const r = await post(payload(a, { statuses: [{ id: 'short', status: 'delivered' }, { id: m.providerSid, status: 'exploded' }, 'junk', null, { id: wamid(), status: 'read', recipient_id: 'abc' }] }));
      expect(r.status).toBe(200);
      expect((await fresh(m.id)).status).toBe('SENT');
    });
  });

  describe('fix round 1: provider, problem status and wrong app secret', () => {
    it('events for a business that does not use Meta for WhatsApp are ignored (200, nothing stored); a removed connection is refused', async () => {
      const a = await seed();
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: a.id }, data: { whatsappProvider: 'TWILIO' } });
      const r = await post(payload(a, { messages: [textMessage(a, 'hello')] }));
      expect(r.status).toBe(200);
      await settle();
      expect(await messagesOf(a, { direction: 'INBOUND' })).toHaveLength(0);
      await prisma.aiRepMetaConnection.delete({ where: { tenantId: a.id } });
      expect((await post(payload(a, { messages: [textMessage(a, 'hello')] }))).status).toBe(403);
    });

    it('a connection in PROBLEM still takes inbound messages', async () => {
      const a = await seed();
      await prisma.aiRepMetaConnection.update({ where: { tenantId: a.id }, data: { status: 'PROBLEM', lastError: 'x' } });
      expect((await post(payload(a, { messages: [textMessage(a, 'still here')] }))).status).toBe(200);
      await settle();
      expect(await messagesOf(a, { direction: 'INBOUND' })).toHaveLength(1);
    });

    it('an unsigned or wrongly signed request changes nothing for any business (no flag, no counter, no timestamp)', async () => {
      const a = await seed();
      const b = await seed();
      for (const opts of [{ secret: 'someOtherSecret0123456789abcdef' }, { secret: null }]) {
        const r = await post({ object: 'whatsapp_business_account', entry: [...payload(a, { messages: [textMessage(a, 'x')] }).entry, ...payload(b, { messages: [textMessage(b, 'x')] }).entry] }, opts as never);
        expect(r.status).toBe(403);
      }
      for (const t of [a, b]) {
        const row = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: t.id } });
        expect(row).toMatchObject({ signatureRefusedAt: null, signatureRefusedCount: 0, lastVerifiedWebhookAt: null });
        expect(await meta.getMetaStatus(t.id)).toMatchObject({ signatureProblem: false });
        expect(await messagesOf(t, { direction: 'INBOUND' })).toHaveLength(0);
      }
    });

    it('the "no verified message has arrived" warning comes from facts only: sent through Meta, a sensible time passed, no correctly signed webhook since', async () => {
      const a = await seed();
      const sent = (ageHours: number) => prisma.aiRepMessage.create({ data: { tenantId: a.id, leadId: a.lead.id, channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', providerSid: wamid(), idempotencyKey: `k-${randomUUID()}`, status: 'SENT', provider: 'META', fromNumber: a.display, toNumber: a.leadPhone, createdAt: new Date(Date.now() - ageHours * 3600_000) } });
      expect(await meta.getMetaStatus(a.id)).toMatchObject({ signatureProblem: false }); // nothing sent yet
      await sent(1);
      expect(await meta.getMetaStatus(a.id)).toMatchObject({ signatureProblem: false }); // too recent to say
      await sent(5);
      expect(await meta.getMetaStatus(a.id)).toMatchObject({ signatureProblem: true, lastVerifiedWebhookAt: null });
      expect((await post(payload(a, { messages: [textMessage(a, 'real')] }))).status).toBe(200);
      await settle();
      const status = await meta.getMetaStatus(a.id);
      expect(status.signatureProblem).toBe(false);
      expect(status.lastVerifiedWebhookAt).not.toBeNull();
    });

    it('a STOP signed correctly and sent to the old Meta number after a switch to Twilio is still honoured; other messages are not processed', async () => {
      const a = await seed();
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: a.id }, data: { whatsappProvider: 'TWILIO' } });
      await post(payload(a, { messages: [textMessage(a, 'tell me more')] }));
      await post(payload(a, { messages: [textMessage(a, 'STOP')] }));
      await settle();
      expect(await prisma.aiRepSuppression.count({ where: { tenantId: a.id, channel: 'WHATSAPP', value: a.leadPhone } })).toBe(1);
      expect(await messagesOf(a, { direction: 'INBOUND' })).toHaveLength(1);
      expect(graphPosts).toHaveLength(0); // no confirmation is sent through the new provider's channel
    });

    it('a message in flight at a provider switch is reconciled against the provider that sent it', async () => {
      const a = await seed();
      const row = await prisma.aiRepMessage.create({ data: { tenantId: a.id, leadId: a.lead.id, channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', providerSid: null, idempotencyKey: `k-${randomUUID()}`, status: 'ATTEMPTING', provider: 'META', fromNumber: a.display, toNumber: a.leadPhone, startUnconfirmed: true, createdAt: new Date(Date.now() - 2 * 3600_000) } });
      await prisma.aiRepMessagingConnection.update({ where: { tenantId: a.id }, data: { whatsappProvider: 'TWILIO' } }); // switched while in flight
      const { reconcileUnknownMessages } = require('../../src/modules/ai-rep/messaging/messaging-health');
      const twilioCalls: string[] = [];
      const spy = jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any) => { twilioCalls.push(String(input)); return new Response('{}', { status: 200 }); });
      await reconcileUnknownMessages(new Date());
      spy.mockRestore();
      expect(twilioCalls.filter((u) => /twilio/i.test(u))).toHaveLength(0); // a Meta row is never looked up at Twilio
      expect((await prisma.aiRepMessage.findUnique({ where: { id: row.id } })).status).toBe('FAILED');
    });
  });
});
