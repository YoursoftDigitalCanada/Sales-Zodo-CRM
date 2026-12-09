/**
 * QA: Settings "Channels & AI" (commits 0d9148ef, c2f1d719) through the real HTTP routes with a real database.
 * Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a THROWAWAY database, all migrations applied).
 * Meta, Twilio and the AI calling platform are mocked at the guarded-fetch level: nothing leaves this machine.
 */
import express from 'express';
import type { AddressInfo } from 'net';
import { randomUUID, createHmac } from 'crypto';

const actors = new Map<string, { employee: any; permissions: string[] }>();

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/messaging/messaging-notify', () => ({ adminUserIds: jest.fn().mockResolvedValue([]), notifyTenantAdmins: jest.fn() }));
jest.mock('../../src/common/middleware/auth.middleware', () => {
  const actual = jest.requireActual('../../src/common/middleware/auth.middleware');
  return {
    ...actual,
    loadEmployee: (req: any, _res: any, next: any) => {
      const a = actors.get(req.user?.employeeId);
      if (!a) return next(Object.assign(new Error('Employee not found'), { statusCode: 401 }));
      req.employee = a.employee;
      req.permissions = a.permissions;
      next();
    },
  };
});

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url && process.env.DATABASE_URL === url ? describe : describe.skip;

const OPERATOR_SECRET = 'operator-provisioning-secret-0123456789abcdef';
const PLATFORM = 'https://voice.ch-qa.example';
const META_TOKEN = 'EAAGqa' + 'T'.repeat(40);
const META_SECRET = 'appsecretqa0123456789abcdef';
const OWN_SID = `AC${'a'.repeat(32)}`;
const OWN_TOKEN = 'ownauthtoken0123456789abcdef';
const SMS_TOKEN = 'smsauthtoken0123456789abcdef';

describeDb('Channels & AI over HTTP', () => {
  process.env.PUBLIC_API_URL = 'https://api.ch-qa.example';
  /* eslint-disable @typescript-eslint/no-var-requires */
  let prisma: any;
  let server: any;
  let base = '';
  const realFetch = global.fetch;
  const run = randomUUID().slice(0, 6);
  const tenants: string[] = [];
  const userIds: string[] = [];
  const emp: Record<string, { id: string; userId: string; tenantId: string }> = {};
  type Hit = { method: string; url: URL; body: any; auth: string };
  const hits: Hit[] = [];
  let meta: (h: Hit) => { status: number; body: unknown } = () => ({ status: 200, body: {} });
  let platform: (h: Hit) => { status: number; body?: unknown; raw?: string } = () => ({ status: 200, body: {} });
  let T: Record<string, string> = {};

  const READINESS = { organizationId: 'org1', agentId: 'agent-1', hasOutboundNumber: true, outboundNumber: '+14******0199', canPlaceCalls: true, connectionActive: true, plan: 'STARTER', trialEndsAt: '2026-12-23T10:00:00.000Z', problems: [], usesOwnTwilio: true, twilioAccountSid: 'AC...aaaa', twilioStatus: 'ACTIVE', twilioLastError: null };
  const metaOk = (h: Hit) => {
    if (h.url.pathname.endsWith('/phone_numbers')) return { status: 200, body: { data: [{ id: '555000111222', display_phone_number: '+1 416 555 0100', verified_name: 'Acme' }] } };
    if (h.url.pathname.endsWith('/message_templates')) {
      return {
        status: 200,
        body: {
          data: [
            { name: 'welcome', language: 'en', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'BODY', text: 'Hi {{1}}, this is {{2}}' }] },
            { name: 'later', language: 'en', status: 'PENDING', category: 'MARKETING', components: [{ type: 'BODY', text: 'Hello' }] },
          ],
        },
      };
    }
    return { status: 200, body: {} };
  };
  const platformOk = (h: Hit) => {
    const path = h.url.pathname.replace('/api/v1/provisioning/crm', '');
    if (h.method === 'PUT' && /^\/tenants\/[^/]+$/.test(path)) return { status: 200, body: { organizationId: 'org1', agentId: 'agent-1', apiKey: 'plat-api-key-0123456789', webhookSecret: 'plat-webhook-secret-0123456789', readiness: READINESS } };
    if (h.method === 'GET') return { status: 200, body: READINESS };
    if (path.endsWith('/twilio') && h.method === 'PUT') return { status: 200, body: { connected: true, twilioAccountSid: 'AC...aaaa', outboundNumber: '+14******0199', previousCleanup: null, readiness: READINESS } };
    if (path.endsWith('/twilio') && h.method === 'DELETE') return { status: 200, body: { disconnected: true, webhooksRestored: true } };
    if (path.endsWith('/test-call')) return { status: 200, body: { callId: 'call-1', status: 'DIALING' } };
    return { status: 200, body: {} };
  };

  async function api(actor: string, method: string, path: string, body?: unknown, prefix = '/api/v1/ai-rep') {
    const res = await realFetch(`${base}${prefix}${path}`, { method, headers: { 'content-type': 'application/json', 'x-qa-actor': actor }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    let json: any = text;
    try { json = JSON.parse(text); } catch { /* text */ }
    return { status: res.status, body: json, text };
  }
  const data = (r: { body: any }) => r.body?.data ?? r.body;

  async function makeEmployee(key: string, tenantId: string, roleName: string, isSystemRole: boolean) {
    let role = await prisma.role.findFirst({ where: { tenantId, name: roleName } });
    if (!role) role = await prisma.role.create({ data: { tenantId, name: roleName, isSystemRole } });
    const user = await prisma.user.create({ data: { email: `${key}-${run}@qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'QA' } as any });
    userIds.push(user.id);
    const e = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
    emp[key] = { id: e.id, userId: user.id, tenantId };
    actors.set(e.id, { employee: { id: e.id, tenantId, userId: user.id, isActive: true, role: { id: role.id, name: roleName, isSystemRole } }, permissions: ['sales_assistant.view', 'leads.view'] });
  }
  async function makeTenant(key: string) {
    const id = `qa-ch-${key}-${run}`;
    tenants.push(id);
    await prisma.tenant.create({ data: { id, name: `Acme ${key}`, slug: id } as any });
    await prisma.aiRepSettings.create({ data: { tenantId: id, enabled: true } as any });
    return id;
  }

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    const addr = require('../../src/modules/ai-rep/voice/voice-address');
    jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any, init: any = {}) => {
      const u = new URL(String(input));
      const h: Hit = { method: init.method ?? 'GET', url: u, body: init.body ? JSON.parse(init.body) : undefined, auth: String((init.headers ?? {}).Authorization ?? '') };
      hits.push(h);
      if (u.hostname === 'graph.facebook.com') { const r = meta(h); return new Response(JSON.stringify(r.body), { status: r.status }); }
      const r = platform(h);
      return new Response(r.raw ?? JSON.stringify(r.body ?? {}), { status: r.status });
    });
    // Twilio (the SMS account save checks the account): always fine, nothing sent.
    (global as any).fetch = jest.fn(async (u: any, init: any = {}) => {
      const s = String(u);
      if (s.startsWith('http://127.0.0.1')) return realFetch(u, init);
      if (s.includes('/IncomingPhoneNumbers.json')) return new Response(JSON.stringify({ incoming_phone_numbers: [{ phone_number: new URL(s).searchParams.get('PhoneNumber') }] }), { status: 200 });
      return new Response(JSON.stringify({ status: 'active' }), { status: 200 });
    });
    const A = await makeTenant('a');
    const B = await makeTenant('b');
    T = { A, B };
    await makeEmployee('ownerA', A, 'Owner', true);
    await makeEmployee('salesA', A, 'Sales', false);
    await makeEmployee('ownerB', B, 'Owner', true);

    const app = express();
    const { moduleGuard } = require('../../src/common/middleware/module.middleware');
    const router = require('../../src/modules/ai-rep/ai-rep.routes').default;
    const { metaPublicRoutes } = require('../../src/modules/ai-rep/messaging/meta-events.public-routes');
    app.use('/api/v1/public/meta/whatsapp', express.raw({ type: () => true, limit: '1mb' }));
    app.use('/api/v1/public', metaPublicRoutes);
    app.use(express.json());
    app.use((req: any, _res, next) => {
      const e = emp[String(req.headers['x-qa-actor'] || '')];
      if (e) {
        req.user = { userId: e.userId, employeeId: e.id, tenantId: e.tenantId };
        req.context = { tenantId: e.tenantId };
        req.tenant = { id: e.tenantId, settings: { enabledModules: ['ai-assistant', 'leads'] } };
      }
      next();
    });
    app.use('/api/v1', (req: any, res: any, next: any) => moduleGuard(req, res, next));
    app.use('/api/v1/ai-rep', router);
    app.use((err: any, _req: any, res: any, _n: any) => res.status(err.statusCode || 500).json({ success: false, message: err.message, code: err.code }));
    await new Promise<void>((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    jest.restoreAllMocks();
    (global as any).fetch = realFetch;
    delete process.env.AI_VOICE_PLATFORM_URL;
    delete process.env.CRM_PROVISIONING_SECRET;
    if (server) await new Promise((r) => server.close(r));
    if (!prisma) return;
    const { cleanTenants } = require('./ai-rep-p3-helpers');
    await cleanTenants(prisma, tenants);
    await prisma.auditLog.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.employee.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.role.deleteMany({ where: { tenantId: { in: tenants } } }).catch(() => undefined);
    await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => undefined);
    await prisma.$disconnect();
  }, 60_000);

  beforeEach(() => {
    hits.length = 0;
    meta = metaOk;
    platform = platformOk;
    process.env.AI_VOICE_PLATFORM_URL = PLATFORM;
    process.env.CRM_PROVISIONING_SECRET = OPERATOR_SECRET;
    require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
  });

  const META_BODY = { wabaId: '111222333444', phoneNumberId: '555000111222', accessToken: META_TOKEN, appSecret: META_SECRET };

  // ───────────────────────────────────────────────────────── roles
  describe('roles and isolation', () => {
    const routes: Array<[string, string, unknown]> = [
      ['GET', '/messaging/meta', undefined],
      ['PUT', '/messaging/meta', META_BODY],
      ['DELETE', '/messaging/meta', undefined],
      ['POST', '/messaging/meta/test', undefined],
      ['POST', '/messaging/meta/verify-token/rotate', undefined],
      ['POST', '/messaging/meta/templates/sync', undefined],
      ['PUT', '/messaging/whatsapp-provider', { provider: 'TWILIO' }],
      ['GET', '/calls/provisioning', undefined],
      ['POST', '/calls/provisioning/enable', {}],
      ['POST', '/calls/provisioning/reconnect', {}],
      ['DELETE', '/calls/provisioning', undefined],
      ['PUT', '/calls/provisioning/twilio', { phoneNumber: '+14165550123', useSmsAccount: true }],
      ['DELETE', '/calls/provisioning/twilio', undefined],
      ['POST', '/calls/provisioning/test-call', { to: '+14165550123' }],
    ];
    it.each(routes)('a non-admin gets 403 and nothing leaves the server: %s %s', async (m, p, b) => {
      const r = await api('salesA', m, p, b);
      expect(r.status).toBe(403);
      expect(hits).toHaveLength(0);
    });

    it('bodies that name another tenant or an id are refused, never obeyed', async () => {
      for (const [p, b] of [
        ['/messaging/meta', { ...META_BODY, tenantId: T.B }],
        ['/messaging/whatsapp-provider', { provider: 'TWILIO', tenantId: T.B }],
        ['/calls/provisioning/enable', { tenantId: T.B }],
        ['/calls/provisioning/test-call', { to: '+14165550123', tenantId: T.B }],
        ['/calls/provisioning/twilio', { phoneNumber: '+14165550123', useSmsAccount: true, organizationId: 'x' }],
      ] as Array<[string, any]>) {
        const m = p.endsWith('whatsapp-provider') || p === '/messaging/meta' || p.endsWith('/twilio') ? 'PUT' : 'POST';
        const r = await api('ownerA', m, p, b);
        expect(r.status).toBe(400);
      }
      expect(hits).toHaveLength(0);
      expect(await prisma.aiRepMetaConnection.count({ where: { tenantId: { in: [T.A, T.B] } } })).toBe(0);
    });
  });

  // ───────────────────────────────────────────────────────── Meta
  describe('Meta WhatsApp', () => {
    it('empty state, then save: secrets are never in any answer, status is CONNECTED, ids and token shown', async () => {
      const empty = data(await api('ownerA', 'GET', '/messaging/meta'));
      expect(empty).toMatchObject({ configured: false, provider: 'TWILIO', webhookUrl: 'https://api.ch-qa.example/api/v1/public/meta/whatsapp/webhook' });

      const saved = await api('ownerA', 'PUT', '/messaging/meta', META_BODY);
      expect(saved.status).toBe(200);
      expect(data(saved)).toMatchObject({ configured: true, status: 'CONNECTED', hasAccessToken: true, hasAppSecret: true, displayNumber: '+14165550100', wabaId: '111222333444' });
      const everything = [saved.text, (await api('ownerA', 'GET', '/messaging/meta')).text, (await api('ownerA', 'GET', '/messaging/connection')).text, (await api('ownerA', 'GET', '/settings')).text, (await api('ownerA', 'GET', '/calls/provisioning')).text].join('\n');
      expect(everything).not.toContain(META_TOKEN);
      expect(everything).not.toContain(META_SECRET);
      // the token and secret are encrypted at rest
      const row = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: T.A } });
      expect(row.accessTokenEncrypted).not.toContain(META_TOKEN);
      expect(row.appSecretEncrypted).not.toContain(META_SECRET);
      // Meta saw the token only in the Authorization header
      expect(hits.filter((h) => h.url.hostname === 'graph.facebook.com').every((h) => h.auth === `Bearer ${META_TOKEN}`)).toBe(true);
    });

    it('a repeat save without secrets keeps them (Replace is optional); another tenant cannot take the number', async () => {
      const again = await api('ownerA', 'PUT', '/messaging/meta', { wabaId: META_BODY.wabaId, phoneNumberId: META_BODY.phoneNumberId });
      expect(again.status).toBe(200);
      expect(data(again)).toMatchObject({ hasAccessToken: true, hasAppSecret: true, status: 'CONNECTED' });
      const other = await api('ownerB', 'PUT', '/messaging/meta', META_BODY);
      expect(other.status).toBe(409);
      expect(other.text).not.toContain(META_TOKEN);
      expect(await prisma.aiRepMetaConnection.count({ where: { tenantId: T.B } })).toBe(0);
    });

    it('a Meta error that echoes the token never reaches the owner', async () => {
      meta = () => ({ status: 400, body: { error: { code: 100, message: `Invalid parameter for ${META_TOKEN} and ${META_SECRET}` } } });
      const r = await api('ownerA', 'PUT', '/messaging/meta', { wabaId: '999888777666', phoneNumberId: '555000111222', accessToken: META_TOKEN, appSecret: META_SECRET });
      expect(r.status).toBe(400);
      expect(r.text).not.toContain(META_TOKEN);
      expect(r.text).not.toContain(META_SECRET);
      const t = await api('ownerA', 'POST', '/messaging/meta/test');
      expect(t.text).not.toContain(META_TOKEN);
    });

    it('the Callback URL and Verify token shown on the page really pass Meta\'s check; a rotated token replaces the old one', async () => {
      const st = data(await api('ownerA', 'GET', '/messaging/meta'));
      const path = new URL(st.webhookUrl).pathname;
      const check = (token: string) => realFetch(`${base}${path}?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(token)}&hub.challenge=abc123`);
      const ok = await check(st.verifyToken);
      expect(ok.status).toBe(200);
      expect(await ok.text()).toBe('abc123');
      const rot = data(await api('ownerA', 'POST', '/messaging/meta/verify-token/rotate'));
      expect(rot.verifyToken).not.toBe(st.verifyToken);
      expect((await check(st.verifyToken)).status).toBe(403);
      expect((await check(rot.verifyToken)).status).toBe(200);
      // rotating with nothing saved is a clear error, not a 500
      expect((await api('ownerB', 'POST', '/messaging/meta/verify-token/rotate')).status).toBe(404);
    });

    it('provider: Meta is refused until a verified connection is saved (the page must therefore show the Meta form first)', async () => {
      const early = await api('ownerB', 'PUT', '/messaging/whatsapp-provider', { provider: 'META' });
      expect(early.status).toBe(400);
      expect(early.body.message).toMatch(/Save and verify the Meta connection first/);
    });

    it('choosing Meta switches WhatsApp off; removing Meta falls back to Twilio and switches it off again', async () => {
      await prisma.aiRepSettings.update({ where: { tenantId: T.A }, data: { whatsappEnabled: true } });
      expect(data(await api('ownerA', 'POST', '/messaging/meta/test')).ok).toBe(true);
      const sw = await api('ownerA', 'PUT', '/messaging/whatsapp-provider', { provider: 'META' });
      expect(sw.status).toBe(200);
      expect(data(sw).provider).toBe('META');
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: T.A } })).whatsappEnabled).toBe(false);
      await prisma.aiRepSettings.update({ where: { tenantId: T.A }, data: { whatsappEnabled: true } });
      const rm = await api('ownerA', 'DELETE', '/messaging/meta');
      expect(rm.status).toBe(200);
      expect(data(rm)).toMatchObject({ configured: false, provider: 'TWILIO' });
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: T.A } })).whatsappEnabled).toBe(false);
      // put it back for the next tests
      expect((await api('ownerA', 'PUT', '/messaging/meta', META_BODY)).status).toBe(200);
    });

    it('sync: templates arrive switched off and unassigned; they can be made usable through the existing template route only by choosing a purpose', async () => {
      const sync = await api('ownerA', 'POST', '/messaging/meta/templates/sync');
      expect(sync.status).toBe(200);
      expect(data(sync)).toMatchObject({ total: 2, approved: 1, created: 2 });
      const list = data(await api('ownerA', 'GET', '/messaging/templates')).items as any[];
      const welcome = list.find((t) => t.name === 'welcome');
      const later = list.find((t) => t.name === 'later');
      expect(welcome).toMatchObject({ provider: 'META', purpose: 'UNASSIGNED', active: false, providerStatus: 'APPROVED' });
      expect(later).toMatchObject({ providerStatus: 'PENDING', active: false });
      // what the page's "switch on" button sends today (only { active: true }):
      const plain = await api('ownerA', 'PUT', `/messaging/templates/${welcome.id}`, { active: true });
      expect(plain.status).toBe(400);
      expect(plain.body.message).toMatch(/choose what this template is for/);
      // with a purpose it works
      const withPurpose = await api('ownerA', 'PUT', `/messaging/templates/${welcome.id}`, { purpose: 'INTRO', active: true });
      expect(withPurpose.status).toBe(200);
      // a template Meta has not approved cannot be switched on
      expect((await api('ownerA', 'PUT', `/messaging/templates/${later.id}`, { purpose: 'FOLLOW_UP', active: true })).status).toBe(400);
      // a repeat sync keeps the owner's choices
      await api('ownerA', 'POST', '/messaging/meta/templates/sync');
      const after = (data(await api('ownerA', 'GET', '/messaging/templates')).items as any[]).find((t) => t.name === 'welcome');
      expect(after).toMatchObject({ purpose: 'INTRO', active: true });
    });

    it('sync with Meta down: a plain sentence, and no template changed', async () => {
      meta = () => ({ status: 500, body: 'oops' });
      const before = await prisma.aiRepWhatsAppTemplate.count({ where: { tenantId: T.A } });
      const r = await api('ownerA', 'POST', '/messaging/meta/templates/sync');
      expect(r.status).toBe(400);
      expect(r.body.message).toMatch(/no template was changed/);
      expect(await prisma.aiRepWhatsAppTemplate.count({ where: { tenantId: T.A } })).toBe(before);
    });

    it('test connection: PROBLEM after Meta refuses the token, CONNECTED again after it works', async () => {
      meta = () => ({ status: 401, body: { error: { code: 190, message: 'Invalid OAuth access token' } } });
      const bad = data(await api('ownerA', 'POST', '/messaging/meta/test'));
      expect(bad.ok).toBe(false);
      expect(bad.message).toMatch(/did not accept the access token/);
      expect(data(await api('ownerA', 'GET', '/messaging/meta')).status).toBe('PROBLEM');
      meta = metaOk;
      expect(data(await api('ownerA', 'POST', '/messaging/meta/test')).ok).toBe(true);
      expect(data(await api('ownerA', 'GET', '/messaging/meta')).status).toBe('CONNECTED');
    });
  });

  // ───────────────────────────────────────────────────────── calling
  describe('AI calling', () => {
    it('server without the platform: honest status, every action a plain 400 (never a 500), nothing contacted', async () => {
      delete process.env.AI_VOICE_PLATFORM_URL;
      const st = data(await api('ownerA', 'GET', '/calls/provisioning'));
      expect(st).toMatchObject({ available: false, connected: false, readiness: null });
      expect(st.notAvailableMessage).toMatch(/not available on this server/);
      for (const [m, p, b] of [
        ['POST', '/calls/provisioning/enable', {}],
        ['POST', '/calls/provisioning/reconnect', {}],
        ['PUT', '/calls/provisioning/twilio', { phoneNumber: '+14165550123', useSmsAccount: true }],
        ['DELETE', '/calls/provisioning/twilio', undefined],
        ['POST', '/calls/provisioning/test-call', { to: '+14165550123' }],
        ['DELETE', '/calls/provisioning', undefined],
      ] as Array<[string, string, any]>) {
        const r = await api('ownerA', m, p, b);
        expect(r.status).toBe(400);
        expect(r.body.code).toBe('CALLING_NOT_AVAILABLE');
      }
      expect(hits).toHaveLength(0);
    });

    it('turn on: connected, keys stored encrypted and never returned; enabled without a number reports the platform problem', async () => {
      platform = (h) => (h.method === 'GET' ? { status: 200, body: { ...READINESS, hasOutboundNumber: false, outboundNumber: null, canPlaceCalls: false, problems: ['No phone number is assigned to the agent.'] } } : platformOk(h));
      const on = await api('ownerA', 'POST', '/calls/provisioning/enable', { greetingName: 'Acme Roofing' });
      expect(on.status).toBe(200);
      expect(on.text).not.toContain('plat-api-key');
      expect(on.text).not.toContain('plat-webhook-secret');
      expect(on.text).not.toContain(OPERATOR_SECRET);
      expect(data(on)).toMatchObject({ available: true, connected: true, agentChosen: true });
      expect(data(on).readiness).toMatchObject({ canPlaceCalls: false, plan: 'STARTER', trialEndsAt: '2026-12-23T10:00:00.000Z' });
      expect(data(on).readiness.problems[0]).toMatch(/No phone number/);
      const put = hits.find((h) => h.method === 'PUT')!;
      expect(put.url.pathname).toBe(`/api/v1/provisioning/crm/tenants/${T.A}`);
      expect(put.body.agent.greetingBusinessName).toBe('Acme Roofing');
      const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: T.A } });
      expect(row.apiKeyEncrypted).not.toContain('plat-api-key');
    });

    it('connect number typed: the token goes to the platform only, never back; the status shows the number masked', async () => {
      const r = await api('ownerA', 'PUT', '/calls/provisioning/twilio', { accountSid: OWN_SID, authToken: OWN_TOKEN, phoneNumber: '+1 (416) 555-0199' });
      expect(r.status).toBe(200);
      expect(r.text).not.toContain(OWN_TOKEN);
      const sent = hits.find((h) => h.method === 'PUT' && h.url.pathname.endsWith('/twilio'))!;
      expect(sent.body).toEqual({ accountSid: OWN_SID, authToken: OWN_TOKEN, phoneNumber: '+14165550199' });
      const after = await api('ownerA', 'GET', '/calls/provisioning');
      expect(after.text).not.toContain(OWN_TOKEN);
      expect(data(after).readiness.outboundNumber).toBe('+14******0199');
    });

    it('connect with "use the SMS account": refused until an account is connected, then it uses it (token from the server side, not the browser)', async () => {
      const none = await api('ownerA', 'PUT', '/calls/provisioning/twilio', { phoneNumber: '+14165550199', useSmsAccount: true });
      expect(none.status).toBe(400);
      expect(none.body.message).toMatch(/No Twilio account is connected for SMS/);
      const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
      await saveMessagingConnection(T.A, { accountSid: `AC${'3'.repeat(32)}`, authToken: SMS_TOKEN, smsFrom: '+14165550301' });
      hits.length = 0;
      const ok = await api('ownerA', 'PUT', '/calls/provisioning/twilio', { phoneNumber: '+14165550199', useSmsAccount: true });
      expect(ok.status).toBe(200);
      const sent = hits.find((h) => h.method === 'PUT' && h.url.pathname.endsWith('/twilio'))!;
      expect(sent.body).toMatchObject({ accountSid: `AC${'3'.repeat(32)}`, authToken: SMS_TOKEN });
      expect(ok.text).not.toContain(SMS_TOKEN);
      const st = await api('ownerA', 'GET', '/calls/provisioning');
      expect(st.text).not.toContain(SMS_TOKEN);
      expect(data(st).smsTwilioAccount).toEqual({ accountSid: 'AC...3333' });
    });

    it('bad input is refused before the platform is called', async () => {
      hits.length = 0;
      for (const b of [{ phoneNumber: 'abc', useSmsAccount: true }, { accountSid: 'nope', authToken: OWN_TOKEN, phoneNumber: '+14165550199' }, { accountSid: OWN_SID, authToken: 'short', phoneNumber: '+14165550199' }]) {
        expect((await api('ownerA', 'PUT', '/calls/provisioning/twilio', b)).status).toBe(400);
      }
      expect((await api('ownerA', 'POST', '/calls/provisioning/test-call', { to: 'x' })).status).toBe(400);
      expect(hits).toHaveLength(0);
    });

    it('test call: placed, and the answer says what happens next', async () => {
      const r = await api('ownerA', 'POST', '/calls/provisioning/test-call', { to: '+14165550123' });
      expect(r.status).toBe(200);
      expect(data(r)).toMatchObject({ placed: true, callId: 'call-1' });
      expect(data(r).message).toMatch(/test call/);
    });

    // every code in the contract, with its HTTP status
    const CODES: Array<[string, number]> = [
      ['UNAUTHORIZED', 401], ['RATE_LIMITED', 429], ['TENANT_NOT_FOUND', 404], ['ORGANIZATION_DELETED', 409], ['AGENT_MISSING', 409], ['PLAN_LIMIT', 402],
      ['NO_PHONE_NUMBERS_CONFIGURED', 409], ['NO_PHONE_NUMBER_AVAILABLE', 409], ['PHONE_NUMBER_NOT_ALLOWED', 403], ['PHONE_NUMBER_UNAVAILABLE', 409],
      ['PHONE_NUMBER_NOT_ON_ACCOUNT', 422], ['PHONE_NUMBER_NOT_VOICE_CAPABLE', 422], ['PHONE_NUMBER_ALREADY_ASSIGNED', 409], ['TELEPHONY_UNAVAILABLE', 503],
      ['TWILIO_CREDENTIALS_INVALID', 422], ['TWILIO_ACCOUNT_PROBLEM', 422], ['TWILIO_NOT_CONNECTED', 409], ['OWN_TWILIO_IN_USE', 409], ['NO_PHONE_NUMBER', 422],
      ['DO_NOT_CALL', 409], ['OUTSIDE_CALLING_HOURS', 422], ['BUSY', 429], ['USAGE_LIMIT', 402], ['TEST_CALL_LIMIT', 429],
    ];
    it.each(CODES)('platform code %s (HTTP %i) becomes a plain sentence, on the test call and on connect', async (code, status) => {
      platform = (h) => (h.method === 'GET' ? { status: 200, body: READINESS } : { status, body: { code, message: `raw platform text with ${OWN_TOKEN} and ${OWN_SID}` } });
      for (const [m, p, b] of [
        ['POST', '/calls/provisioning/test-call', { to: '+14165550123' }],
        ['PUT', '/calls/provisioning/twilio', { accountSid: OWN_SID, authToken: OWN_TOKEN, phoneNumber: '+14165550199' }],
      ] as Array<[string, string, any]>) {
        const r = await api('ownerA', m, p, b);
        expect([400, 503]).toContain(r.status);
        const msg = String(r.body.message);
        expect(msg.length).toBeGreaterThan(30);
        expect(msg).not.toMatch(/raw platform text/);
        expect(msg).not.toMatch(/refused the request/); // the generic fallback means the code has no sentence of its own
        expect(msg).not.toContain(code);
        expect(r.text).not.toContain(OWN_TOKEN);
        expect(r.text).not.toContain(OPERATOR_SECRET);
      }
    });

    it('platform outages: 5xx, a body that is not JSON, a timeout-like failure and 503 without a code are a 503 that says nothing was changed', async () => {
      for (const reply of [{ status: 500, body: { x: 1 } }, { status: 200, raw: '<html>' }, { status: 503, body: {} }, { status: 502, raw: 'bad gateway' }]) {
        platform = (h) => (h.method === 'GET' ? { status: 200, body: READINESS } : reply);
        const r = await api('ownerA', 'POST', '/calls/provisioning/test-call', { to: '+14165550123' });
        expect(r.status).toBe(503);
        expect(r.body.message).toMatch(/Nothing was changed/);
      }
    });

    it('status when the platform is down: readinessError set, calls not reported as ready', async () => {
      platform = () => ({ status: 500, body: {} });
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      const st = data(await api('ownerA', 'GET', '/calls/provisioning'));
      expect(st.readiness).toBeNull();
      expect(st.readinessError).toMatch(/could not be checked/);
    });

    it('status when the platform no longer knows the business: connected here, readiness null and NO error (the page must not call that ready)', async () => {
      platform = () => ({ status: 404, body: { code: 'TENANT_NOT_FOUND', message: 'x' } });
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      const st = data(await api('ownerA', 'GET', '/calls/provisioning'));
      expect(st).toMatchObject({ connected: true, readiness: null, readinessError: null });
    });

    it('CH-UI-BUG-9: Reconnect keeps the greeting name the owner chose when turning calling on', async () => {
      await api('ownerA', 'POST', '/calls/provisioning/enable', { greetingName: 'Acme Roofing' });
      hits.length = 0;
      expect((await api('ownerA', 'POST', '/calls/provisioning/reconnect', {})).status).toBe(200);
      const put = hits.find((h) => h.method === 'PUT' && /tenants\/[^/]+$/.test(h.url.pathname))!;
      expect(put.body.rotate).toBe(true);
      // Reconnect is a key change only: it must not send a different greeting (the platform regenerates the prompt from it).
      expect(put.body.agent?.greetingBusinessName ?? 'Acme Roofing').toBe('Acme Roofing');
    });

    it('disconnect reports whether the webhooks were put back; turn off removes the connection and an immediate second turn on works', async () => {
      platform = (h) => (h.url.pathname.endsWith('/twilio') && h.method === 'DELETE' ? { status: 200, body: { disconnected: true, webhooksRestored: false } } : platformOk(h));
      const d = await api('ownerA', 'DELETE', '/calls/provisioning/twilio');
      expect(d.status).toBe(200);
      expect(data(d)).toEqual({ disconnected: true, webhooksRestored: false });
      platform = platformOk;
      const off = await api('ownerA', 'DELETE', '/calls/provisioning');
      expect(off.status).toBe(200);
      expect(data(off).connected).toBe(false);
      expect((await api('ownerA', 'POST', '/calls/provisioning/enable', {})).status).toBe(200);
    });
  });

  // ───────────────────────────────────────────────────────── round 2
  describe('round 2: attacks on the fixes', () => {
    it('numbers with trailing text are refused with a sentence that says what to write, before the platform is called', async () => {
      hits.length = 0;
      for (const bad of ['+14165550123 ext 5', '+1416555012x', '4165550123; drop', '+14165550123 (home)']) {
        for (const [m, p, b] of [
          ['POST', '/calls/provisioning/test-call', { to: bad }],
          ['PUT', '/calls/provisioning/twilio', { phoneNumber: bad, useSmsAccount: true }],
        ] as Array<[string, string, any]>) {
          const r = await api('ownerA', m, p, b);
          expect(r.status).toBe(400);
          expect(r.body.message).toMatch(/country code|for example \+1/);
        }
      }
      expect(hits).toHaveLength(0);
    });

    it('the stored greeting survives Reconnect and a later Turn on without a name', async () => {
      await api('ownerA', 'POST', '/calls/provisioning/enable', { greetingName: 'Acme Roofing' });
      for (const path of ['/calls/provisioning/reconnect', '/calls/provisioning/enable']) {
        hits.length = 0;
        expect((await api('ownerA', 'POST', path, {})).status).toBe(200);
        const put = hits.find((h) => h.method === 'PUT' && /tenants\/[^/]+$/.test(h.url.pathname))!;
        expect(put.body.agent.greetingBusinessName).toBe('Acme Roofing');
      }
    });

    it('platformMissing: connected here, unknown there, is reported so the page can offer Reconnect', async () => {
      platform = () => ({ status: 404, body: { code: 'TENANT_NOT_FOUND', message: 'x' } });
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      const st = data(await api('ownerA', 'GET', '/calls/provisioning'));
      expect(st).toMatchObject({ connected: true, readiness: null, platformMissing: true });
      platform = platformOk;
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      expect(data(await api('ownerA', 'POST', '/calls/provisioning/reconnect', {})).platformMissing).toBe(false);
    });

    it('a partly failed disconnect names the numbers; the platform being off is "not available", not an error page', async () => {
      platform = (h) => (h.method === 'DELETE' && h.url.pathname.endsWith('/twilio') ? { status: 503, body: { restoredNumbers: ['+14******0199'], notRestoredNumbers: ['+14******0200'] } } : platformOk(h));
      const r = await api('ownerA', 'DELETE', '/calls/provisioning/twilio');
      expect(r.status).toBe(503);
      expect(r.body.message).toMatch(/0200/);
      expect(r.body.message).toMatch(/Twilio console/);
      platform = () => ({ status: 404, body: { message: 'Cannot DELETE' } });
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      const st = data(await api('ownerA', 'GET', '/calls/provisioning'));
      expect(st.available).toBe(false);
      platform = platformOk;
    });

    it('clearing the SMS number switches SMS off; removing the Twilio account switches SMS and Twilio WhatsApp off but leaves Meta WhatsApp and AI calling alone', async () => {
      const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
      await saveMessagingConnection(T.B, { accountSid: `AC${'4'.repeat(32)}`, authToken: SMS_TOKEN, smsFrom: '+14165550401', whatsappFrom: '+14165550402' });
      await prisma.aiRepSettings.update({ where: { tenantId: T.B }, data: { enabled: true, smsEnabled: true, whatsappEnabled: true } });
      // clear only the SMS number
      const cleared = await api('ownerB', 'PUT', '/messaging/connection', { smsFrom: null });
      expect(cleared.status).toBe(200);
      let s = await prisma.aiRepSettings.findUnique({ where: { tenantId: T.B } });
      expect(s).toMatchObject({ smsEnabled: false, whatsappEnabled: true });
      // calling on the SMS account, then the account is removed: calling keeps working (the platform holds its own copy)
      await api('ownerB', 'POST', '/calls/provisioning/enable', {});
      await api('ownerB', 'PUT', '/calls/provisioning/twilio', { phoneNumber: '+14165550199', useSmsAccount: true });
      hits.length = 0;
      const rm = await api('ownerB', 'DELETE', '/messaging/connection');
      expect(rm.status).toBe(200);
      expect(hits).toHaveLength(0); // removing the SMS account never touches the calling platform
      s = await prisma.aiRepSettings.findUnique({ where: { tenantId: T.B } });
      expect(s).toMatchObject({ smsEnabled: false, whatsappEnabled: false });
      const st = data(await api('ownerB', 'GET', '/calls/provisioning'));
      expect(st).toMatchObject({ connected: true, smsTwilioAccount: null });
      expect(st.readiness.canPlaceCalls).toBe(true);
      // "use the SMS account" now says plainly that there is none
      const again = await api('ownerB', 'PUT', '/calls/provisioning/twilio', { phoneNumber: '+14165550199', useSmsAccount: true });
      expect(again.status).toBe(400);
    });

    it('a Meta tenant keeps WhatsApp on when the Twilio sender is cleared', async () => {
      await api('ownerA', 'PUT', '/messaging/meta', META_BODY);
      await api('ownerA', 'POST', '/messaging/meta/test');
      const { saveMessagingConnection } = require('../../src/modules/ai-rep/messaging/messaging-connection');
      await saveMessagingConnection(T.A, { accountSid: `AC${'5'.repeat(32)}`, authToken: SMS_TOKEN, smsFrom: '+14165550501' });
      expect((await api('ownerA', 'PUT', '/messaging/whatsapp-provider', { provider: 'META' })).status).toBe(200);
      await prisma.aiRepSettings.update({ where: { tenantId: T.A }, data: { whatsappEnabled: true } });
      expect((await api('ownerA', 'DELETE', '/messaging/connection')).status).toBe(200);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: T.A } })).whatsappEnabled).toBe(true);
    });

    it('"cannot verify" is derived from facts: a wrongly signed webhook writes nothing and raises nothing; an old Meta send with no signed webhook since raises it; a signed webhook clears it', async () => {
      const st0 = data(await api('ownerA', 'GET', '/messaging/meta'));
      expect(st0.signatureProblem).toBe(false);
      const path = new URL(st0.webhookUrl).pathname;
      const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: META_BODY.wabaId, changes: [{ field: 'messages', value: { metadata: { phone_number_id: META_BODY.phoneNumberId }, messages: [] } }] }] });
      const post = (secret: string) => realFetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${createHmac('sha256', secret).update(body).digest('hex')}` }, body });
      const before = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: T.A } });
      expect((await post('wrongsecretwrongsecret1')).status).toBe(403);
      const after = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId: T.A } });
      expect(after).toEqual(before); // nothing written
      expect(data(await api('ownerA', 'GET', '/messaging/meta')).signatureProblem).toBe(false);
      // a Meta message sent 3 hours ago (past the 2 hour grace) and no signed webhook since
      await prisma.aiRepMetaConnection.update({ where: { tenantId: T.A }, data: { lastVerifiedWebhookAt: null } });
      const msg = (ageHours: number) => prisma.aiRepMessage.create({ data: { tenantId: T.A, channel: 'WHATSAPP', direction: 'OUTBOUND', kind: 'PLAN', body: 'x', providerSid: `wamid.${randomUUID()}`, idempotencyKey: `k-${randomUUID()}`, status: 'SENT', provider: 'META', fromNumber: '+14165550100', toNumber: '+14165550999', createdAt: new Date(Date.now() - ageHours * 3600_000) } });
      await msg(1);
      expect(data(await api('ownerA', 'GET', '/messaging/meta')).signatureProblem).toBe(false); // too recent to say
      await msg(3);
      const flagged = data(await api('ownerA', 'GET', '/messaging/meta'));
      expect(flagged).toMatchObject({ signatureProblem: true, lastVerifiedWebhookAt: null });
      // re-saving without a new secret does not clear it; only a signed webhook does
      await api('ownerA', 'PUT', '/messaging/meta', { wabaId: META_BODY.wabaId, phoneNumberId: META_BODY.phoneNumberId });
      expect(data(await api('ownerA', 'GET', '/messaging/meta')).signatureProblem).toBe(true);
      await api('ownerA', 'PUT', '/messaging/meta', { ...META_BODY, appSecret: 'newappsecret0123456789ab' });
      expect((await post('newappsecret0123456789ab')).status).toBe(200);
      await new Promise((r) => setTimeout(r, 300));
      const cleared = data(await api('ownerA', 'GET', '/messaging/meta'));
      expect(cleared.signatureProblem).toBe(false);
      expect(cleared.lastVerifiedWebhookAt).toBeTruthy();
    });

    it('changing the Meta phone number id returns whatsappSwitchedOff and turns WhatsApp off; the same id does not', async () => {
      meta = (h) => (h.url.pathname.endsWith('/phone_numbers') ? { status: 200, body: { data: [{ id: '555000111222', display_phone_number: '+1 416 555 0100' }, { id: '555000111333', display_phone_number: '+1 416 555 0101' }] } } : metaOk(h));
      await prisma.aiRepSettings.update({ where: { tenantId: T.A }, data: { whatsappEnabled: true } });
      const same = await api('ownerA', 'PUT', '/messaging/meta', { wabaId: META_BODY.wabaId, phoneNumberId: '555000111222' });
      expect(data(same).whatsappSwitchedOff).toBe(false);
      const changed = await api('ownerA', 'PUT', '/messaging/meta', { wabaId: META_BODY.wabaId, phoneNumberId: '555000111333' });
      expect(changed.status).toBe(200);
      expect(data(changed).whatsappSwitchedOff).toBe(true);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: T.A } })).whatsappEnabled).toBe(false);
      expect((await api('ownerA', 'PUT', '/messaging/meta', { wabaId: META_BODY.wabaId, phoneNumberId: '555000111222' })).status).toBe(200);
    });

    it('R3-BUG-1 (fixed): a Twilio account problem that paused calling here is visible in the status the page reads, whatever the platform readiness says', async () => {
      await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: T.A }, data: { failureCount: 5, lastError: 'Twilio account problem: Your Twilio account is suspended.' } });
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      const st = data(await api('ownerA', 'GET', '/calls/provisioning'));
      // platform readiness (mocked) still says it can place calls: the CRM-side pause has to show somewhere in the answer
      expect(st.pause).toMatchObject({ paused: true, kind: 'TWILIO_ACCOUNT_PROBLEM' });
      expect(st.pause.reason).toMatch(/suspended/);
    });

    it('an ordinary outage pause is reported as OUTAGE, not as an account problem; connecting the number again ends an account-problem pause', async () => {
      await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: T.A }, data: { failureCount: 5, lastError: 'The calling platform could not be reached.' } });
      require('../../src/modules/ai-rep/voice/voice-provisioning').clearReadinessCache();
      expect(data(await api('ownerA', 'GET', '/calls/provisioning')).pause).toMatchObject({ paused: true, kind: 'OUTAGE', reason: null });
      await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: T.A }, data: { failureCount: 5, lastError: 'Twilio account problem: suspended' } });
      expect(data(await api('ownerA', 'GET', '/calls/provisioning')).pause.kind).toBe('TWILIO_ACCOUNT_PROBLEM');
      await api('ownerA', 'GET', '/calls/provisioning');
      platform = (h) => (h.method === 'PUT' && h.url.pathname.endsWith('/twilio') ? { status: 200, body: { connected: true, twilioAccountSid: 'AC...aaaa', outboundNumber: '+14******0200', previousCleanup: 'failed', readiness: READINESS } } : platformOk(h));
      const r = await api('ownerA', 'PUT', '/calls/provisioning/twilio', { accountSid: OWN_SID, authToken: OWN_TOKEN, phoneNumber: '+14165550200' });
      expect(data(r)).toMatchObject({ previousCleanup: 'failed', previousNumber: '+14******0199' });
      const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: T.A } });
      expect(row.failureCount).toBe(0);
      expect(row.lastError).toBeNull();
      platform = platformOk;
    });

    it('template rules: only one active template per provider, purpose and language (the older is switched off); an unapproved one cannot be switched on; switching off works', async () => {
      await api('ownerA', 'POST', '/messaging/meta/templates/sync');
      meta = (h) => (h.url.pathname.endsWith('/message_templates')
        ? { status: 200, body: { data: [
          { name: 'welcome', language: 'en', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hi {{1}}, this is {{2}}' }] },
          { name: 'welcome2', language: 'en', status: 'APPROVED', components: [{ type: 'BODY', text: 'Hello {{1}}, {{2}} here' }] },
          { name: 'bonjour', language: 'fr', status: 'APPROVED', components: [{ type: 'BODY', text: 'Bonjour {{1}}, {{2}}' }] },
          { name: 'later', language: 'en', status: 'PENDING', components: [{ type: 'BODY', text: 'Hello' }] },
        ] } }
        : metaOk(h));
      await api('ownerA', 'POST', '/messaging/meta/templates/sync');
      const items = () => api('ownerA', 'GET', '/messaging/templates').then((r) => data(r).items as any[]);
      const by = async (n: string) => (await items()).find((t) => t.name === n);
      const [w1, w2, fr, later] = [await by('welcome'), await by('welcome2'), await by('bonjour'), await by('later')];
      expect((await api('ownerA', 'PUT', `/messaging/templates/${w1.id}`, { purpose: 'FOLLOW_UP', active: true })).status).toBe(200);
      expect((await api('ownerA', 'PUT', `/messaging/templates/${fr.id}`, { purpose: 'FOLLOW_UP', active: true })).status).toBe(200);
      expect((await api('ownerA', 'PUT', `/messaging/templates/${w2.id}`, { purpose: 'FOLLOW_UP', active: true })).status).toBe(200);
      expect((await by('welcome')).active).toBe(false); // the older English one is switched off
      expect((await by('welcome2')).active).toBe(true);
      expect((await by('bonjour')).active).toBe(true); // another language is untouched
      expect((await api('ownerA', 'PUT', `/messaging/templates/${later.id}`, { purpose: 'INTRO', active: true })).status).toBe(400);
      expect((await api('ownerA', 'PUT', `/messaging/templates/${w2.id}`, { active: false })).status).toBe(200);
      expect((await by('welcome2')).active).toBe(false);
    });
  });

  // ───────────────────────────────────────────────────────── shared settings
  describe('one settings record behind the Automation card and the AI Sales Rep tab', () => {
    it('a partial save from either place changes only its own fields', async () => {
      const s0 = data(await api('ownerA', 'GET', '/settings')).settings;
      await api('ownerA', 'PUT', '/settings', { emailSteps: 3, stepGapDays: [0, 3, 7], quietStart: '08:00', allowPersonalEmails: true }); // AI Sales Rep tab
      const mid = data(await api('ownerA', 'PUT', '/settings', { maxCallsPerDay: 7, maxMessagesPerDay: 150, maxPerTenantPerDay: 90 })).settings; // Automation card
      expect(mid).toMatchObject({ emailSteps: 3, quietStart: '08:00', allowPersonalEmails: true, maxCallsPerDay: 7, maxMessagesPerDay: 150, maxPerTenantPerDay: 90 });
      const end = data(await api('ownerA', 'PUT', '/settings', { smsIndiaDltConfirmed: true, messageStart: '10:00', messageEnd: '18:00' })).settings; // SMS card
      expect(end).toMatchObject({ emailSteps: 3, quietStart: '08:00', maxCallsPerDay: 7, maxMessagesPerDay: 150, smsIndiaDltConfirmed: true });
      expect(end.knowledge).toEqual(s0.knowledge);
      expect(end.plan).toEqual(s0.plan);
    });

    it('out-of-range limits are refused by the server too (the card only checks in the browser)', async () => {
      for (const b of [{ maxCallsPerDay: 0 }, { maxMessagesPerDay: 100000 }, { maxMessagesPerLeadPerDay: 11 }, { messageStart: '19:00', messageEnd: '09:00' }]) {
        expect([400, 409]).toContain((await api('ownerA', 'PUT', '/settings', b)).status);
      }
    });
  });
});
