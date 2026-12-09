/**
 * QA (channels, round 1): one-click AI calling (platform provisioning) against a real throwaway database.
 * The platform is never contacted: the SSRF-guarded fetch is replaced by a stateful mock of the contract in
 * ai-agent-platform/docs/crm-provisioning.md. Opt-in: AI_REP_P3_QA_DB=1 and DATABASE_URL = .../zodo_p3_qa_backend.
 */
import { randomUUID } from 'crypto';
import { cleanTenants } from './ai-rep-p3-helpers';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const run = process.env.AI_REP_P3_QA_DB === '1' && /zodo_p3_qa_backend/.test(process.env.DATABASE_URL || '');
const d = run ? describe : describe.skip;
const PLATFORM = 'https://platform.ch-qa.example';
const SECRET = 'ch-qa-provisioning-secret-0123456789abcdef';
const AUTH_TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
const ACCOUNT = `AC${'c'.repeat(32)}`;

d('CH QA: one-click AI calling', () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  process.env.PUBLIC_API_URL = 'https://api.ch-qa.example';
  const { prisma } = require('../../src/config/database');
  const addr = require('../../src/modules/ai-rep/voice/voice-address');
  const prov = require('../../src/modules/ai-rep/voice/voice-provisioning');
  const conn = require('../../src/modules/ai-rep/messaging/messaging-connection');
  const { decryptSecret } = require('../../src/common/utils/secret-crypto');
  /* eslint-enable @typescript-eslint/no-var-requires */
  type Reply = { status: number; body?: unknown; raw?: string } | 'timeout';
  type Call = { method: string; url: string; path: string; headers: any; body: any };
  const calls: Call[] = [];
  let handler: (c: Call) => Reply = () => ({ status: 200, body: {} });
  const tenants: string[] = [];
  const keep = { ...process.env };
  const realFetch = global.fetch;
  const outside: string[] = [];
  let seq = 0;
  const runId = randomUUID().slice(0, 6);

  beforeAll(() => {
    jest.spyOn(addr, 'guardedFetch').mockImplementation(async (input: any, init: any = {}) => {
      const url = String(input);
      const c: Call = { method: init.method ?? 'GET', url, path: url.replace(PLATFORM, ''), headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined };
      calls.push(c);
      const r = handler(c);
      if (r === 'timeout') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      return new Response(r.raw ?? JSON.stringify(r.body ?? {}), { status: r.status });
    });
    (global as any).fetch = jest.fn(async (input: any, init: any) => {
      const u = String(input);
      if (/twilio\.com|facebook\.com|platform\.ch-qa/.test(u)) {
        outside.push(u);
        return new Response('{}', { status: 500 });
      }
      return realFetch(input, init);
    });
  });
  afterAll(async () => {
    jest.restoreAllMocks();
    (global as any).fetch = realFetch;
    await cleanTenants(prisma, tenants);
    await prisma.$disconnect();
  });
  beforeEach(() => {
    calls.length = 0;
    outside.length = 0;
    process.env.AI_VOICE_PLATFORM_URL = PLATFORM;
    process.env.CRM_PROVISIONING_SECRET = SECRET;
    prov.clearReadinessCache();
    handler = () => ({ status: 200, body: {} });
  });
  afterEach(() => {
    process.env.AI_VOICE_PLATFORM_URL = keep.AI_VOICE_PLATFORM_URL;
    process.env.CRM_PROVISIONING_SECRET = keep.CRM_PROVISIONING_SECRET;
    if (keep.AI_VOICE_PLATFORM_URL === undefined) delete process.env.AI_VOICE_PLATFORM_URL;
    if (keep.CRM_PROVISIONING_SECRET === undefined) delete process.env.CRM_PROVISIONING_SECRET;
  });

  async function tenant(name = 'Acme Roofing') {
    const n = ++seq;
    const id = randomUUID();
    await prisma.tenant.create({ data: { id, name: `${name} ${runId}-${n}`, slug: `chc-${runId}-${n}` } });
    tenants.push(id);
    return id;
  }
  const voiceRow = (id: string) => prisma.aiRepVoiceConnection.findUnique({ where: { tenantId: id } });
  /** A tiny platform: the first PUT of a tenant returns keys, repeats return null, rotate returns new ones. */
  function platformState() {
    const keys = new Map<string, number>();
    return (c: Call): Reply => {
      const m = /\/tenants\/([^/]+)$/.exec(c.path);
      if (c.method === 'PUT' && m) {
        const t = decodeURIComponent(m[1]);
        const first = !keys.has(t);
        if (first || c.body?.rotate) keys.set(t, (keys.get(t) ?? 0) + 1);
        const v = keys.get(t);
        return { status: 200, body: { organizationId: 'org-1', agentId: `agent-${t.slice(0, 4)}`, apiKey: first || c.body?.rotate ? `key-${t.slice(0, 6)}-${v}` : null, webhookSecret: first || c.body?.rotate ? `whsec-${t.slice(0, 6)}-${v}` : null, readiness: { canPlaceCalls: true, problems: [] } } };
      }
      if (c.method === 'GET' && m) return { status: 200, body: { canPlaceCalls: true, problems: [], hasOutboundNumber: false, outboundNumber: null, plan: `plan-${m[1].slice(0, 4)}`, usesOwnTwilio: false, twilioStatus: 'NOT_CONNECTED', connectionActive: true } };
      return { status: 200, body: {} };
    };
  }

  describe('availability, secrets and the tenant id', () => {
    it('with the platform address or the secret unset (or too short), calling is "not available" and nothing is sent anywhere', async () => {
      const t = await tenant();
      for (const env of [{ AI_VOICE_PLATFORM_URL: '' }, { CRM_PROVISIONING_SECRET: '' }, { CRM_PROVISIONING_SECRET: 'short' }, { AI_VOICE_PLATFORM_URL: 'http://169.254.169.254' }, { AI_VOICE_PLATFORM_URL: 'https://user:pw@platform.ch-qa.example' }]) {
        Object.assign(process.env, env);
        await expect(prov.turnOnCalling(t)).rejects.toThrow(/not available/i);
        await expect(prov.connectNumber(t, { accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123' })).rejects.toThrow(/not available/i);
        await expect(prov.testCall(t, '+14165550123')).rejects.toThrow(/not available/i);
        await expect(prov.turnOffCalling(t)).rejects.toThrow(/not available/i);
        const st = await prov.getProvisioningStatus(t);
        expect(st).toMatchObject({ available: false, readiness: null });
        process.env.AI_VOICE_PLATFORM_URL = PLATFORM;
        process.env.CRM_PROVISIONING_SECRET = SECRET;
      }
      expect(calls).toHaveLength(0);
    });
    it('the tenant id sent to the platform is the session tenant; the secret goes only in the Authorization header', async () => {
      const t = await tenant();
      handler = platformState();
      const st = await prov.turnOnCalling(t, { greetingName: 'Acme' });
      expect(calls[0].path).toBe(`/api/v1/provisioning/crm/tenants/${t}`);
      expect(calls[0].headers.Authorization).toBe(`Bearer ${SECRET}`);
      expect(JSON.stringify(calls[0].body)).not.toContain(SECRET);
      expect(calls[0].body.webhookUrl).toBe(`https://api.ch-qa.example/api/v1/public/ai-rep/voice-events/${t}`);
      expect(Object.keys(calls[0].body).sort()).toEqual(['agent', 'businessName', 'timezone', 'webhookUrl']);
      expect(JSON.stringify(st)).not.toContain(SECRET);
      expect(JSON.stringify(st)).not.toMatch(/key-|whsec-/);
    });
    it('the platform secret never appears in any error, even when the platform echoes it back', async () => {
      const t = await tenant();
      for (const r of [{ status: 400, body: { message: `bad request ${SECRET}` } }, { status: 409, body: { code: 'SOMETHING_NEW', message: `echo ${SECRET}` } }, { status: 422, body: { message: [`x ${SECRET}`] } }] as Reply[]) {
        handler = () => r;
        const e = await prov.turnOnCalling(t).catch((x: Error) => x);
        expect(e).toBeInstanceOf(Error);
        expect(e.message).not.toContain(SECRET);
      }
    });
    it('the company name is required: a business without a name is told to set it, nothing is sent', async () => {
      const id = randomUUID();
      await prisma.tenant.create({ data: { id, name: '   ', slug: `chc-${runId}-blank` } });
      tenants.push(id);
      await expect(prov.turnOnCalling(id)).rejects.toThrow(/company name/i);
      expect(calls).toHaveLength(0);
    });
  });

  describe('turn on, repeat, reconnect', () => {
    it('first call stores both keys encrypted and the agent id; a repeat (null keys) keeps the stored ones; only Reconnect rotates, both keys together', async () => {
      const t = await tenant();
      handler = platformState();
      await prov.turnOnCalling(t);
      const first = await voiceRow(t);
      expect(first.apiKeyEncrypted).not.toContain('key-');
      const k1 = decryptSecret(first.apiKeyEncrypted);
      const w1 = decryptSecret(first.webhookSecretEncrypted);
      expect(k1).toMatch(/^key-/);
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: t } })).voiceAgentId).toMatch(/^agent-/);
      await prov.turnOnCalling(t);
      const again = await voiceRow(t);
      expect(decryptSecret(again.apiKeyEncrypted)).toBe(k1);
      expect(decryptSecret(again.webhookSecretEncrypted)).toBe(w1);
      await prov.turnOnCalling(t, { rotate: true });
      const rot = await voiceRow(t);
      expect(decryptSecret(rot.apiKeyEncrypted)).not.toBe(k1);
      expect(decryptSecret(rot.webhookSecretEncrypted)).not.toBe(w1);
      expect(decryptSecret(rot.apiKeyEncrypted).split('-').pop()).toBe(decryptSecret(rot.webhookSecretEncrypted).split('-').pop());
    });
    it('a repeat with null keys when this CRM holds none says "Reconnect" and stores nothing', async () => {
      const t = await tenant();
      handler = () => ({ status: 200, body: { agentId: 'agent-x', apiKey: null, webhookSecret: null } });
      await expect(prov.turnOnCalling(t)).rejects.toThrow(/Reconnect/);
      expect(await voiceRow(t)).toBeNull();
      expect(await prisma.aiRepSettings.findUnique({ where: { tenantId: t } })).toBeNull();
    });
    it('an answer with a key and no secret (or the reverse), or no agent id, or wrong types: nothing half-saved, the existing connection is untouched', async () => {
      const t = await tenant();
      handler = platformState();
      await prov.turnOnCalling(t);
      const before = await voiceRow(t);
      for (const body of [{ agentId: 'a', apiKey: 'k-new', webhookSecret: null }, { agentId: 'a', apiKey: null, webhookSecret: 's-new' }, { apiKey: 'k', webhookSecret: 's' }, { agentId: 5, apiKey: {}, webhookSecret: [] }, []]) {
        handler = () => ({ status: 200, body });
        await expect(prov.turnOnCalling(t, { rotate: true })).rejects.toThrow();
        const now = await voiceRow(t);
        expect(now.apiKeyEncrypted).toBe(before.apiKeyEncrypted);
        expect(now.webhookSecretEncrypted).toBe(before.webhookSecretEncrypted);
      }
    });
    it.each([
      ['a timeout', 'timeout' as const],
      ['a 500', { status: 500, body: { message: 'boom' } }],
      ['a 502 HTML page', { status: 502, raw: '<html>bad gateway</html>' }],
      ['a 503 HTML page', { status: 503, raw: '<html>unavailable</html>' }],
      ['200 with HTML', { status: 200, raw: '<html>login</html>' }],
      ['200 with an array', { status: 200, body: [1, 2] }],
      ['200 with nothing', { status: 200, raw: '' }],
    ])('%s: a clear 503-style message, nothing saved, and an existing connection keeps its key and secret', async (_n, reply) => {
      const t = await tenant();
      handler = platformState();
      await prov.turnOnCalling(t);
      const before = await voiceRow(t);
      handler = () => reply as Reply;
      const e = await prov.turnOnCalling(t, { rotate: true }).catch((x: Error) => x);
      expect(e.message).toMatch(/Nothing was changed|not be reached|could not be understood|not available/i);
      expect(e.message).not.toMatch(/PrismaClient|ECONN|at \w+\.<anonymous>/);
      const now = await voiceRow(t);
      expect(now.apiKeyEncrypted).toBe(before.apiKeyEncrypted);
      expect(now.webhookSecretEncrypted).toBe(before.webhookSecretEncrypted);
      const fresh = await tenant();
      await expect(prov.turnOnCalling(fresh)).rejects.toThrow();
      expect(await voiceRow(fresh)).toBeNull();
    });
    it('two clicks at once: the platform is asked one after the other and the first key survives', async () => {
      const t = await tenant();
      handler = platformState();
      const r = await Promise.allSettled([prov.turnOnCalling(t), prov.turnOnCalling(t), prov.turnOnCalling(t)]);
      expect(r.filter((x) => x.status === 'rejected').map((x: any) => x.reason.message)).toEqual([]);
      expect(await prisma.aiRepVoiceConnection.count({ where: { tenantId: t } })).toBe(1);
      expect(decryptSecret((await voiceRow(t)).apiKeyEncrypted)).toMatch(/-1$/);
    });
    it('CH-BUG-5: a repeat that returns no key must not re-point an existing connection (another address, its own key) at this platform', async () => {
      const t = await tenant();
      const { encryptSecret } = require('../../src/common/utils/secret-crypto');
      await prisma.aiRepVoiceConnection.create({ data: { tenantId: t, baseUrl: 'https://other-platform.example', apiKeyEncrypted: encryptSecret('manual-key-0123456789'), webhookSecretEncrypted: encryptSecret('manual-secret-0123456789') } });
      handler = () => ({ status: 200, body: { agentId: 'agent-x', apiKey: null, webhookSecret: null } });
      await prov.turnOnCalling(t).catch(() => undefined);
      const row = await voiceRow(t);
      // either refused (and untouched), or the key and the address stay a matching pair
      expect(row.baseUrl === 'https://other-platform.example' || decryptSecret(row.apiKeyEncrypted) !== 'manual-key-0123456789').toBe(true);
    });
  });

  describe('platform error codes become sentences', () => {
    const codes: Array<[string, number]> = [
      ['UNAUTHORIZED', 401], ['RATE_LIMITED', 429], ['TENANT_NOT_FOUND', 404], ['ORGANIZATION_DELETED', 409], ['AGENT_MISSING', 409], ['PLAN_LIMIT', 402],
      ['NO_PHONE_NUMBERS_CONFIGURED', 409], ['NO_PHONE_NUMBER_AVAILABLE', 409], ['PHONE_NUMBER_NOT_ALLOWED', 403], ['PHONE_NUMBER_UNAVAILABLE', 409],
      ['PHONE_NUMBER_NOT_ON_ACCOUNT', 422], ['PHONE_NUMBER_NOT_VOICE_CAPABLE', 422], ['PHONE_NUMBER_ALREADY_ASSIGNED', 409], ['TELEPHONY_UNAVAILABLE', 503],
      ['TWILIO_CREDENTIALS_INVALID', 422], ['TWILIO_ACCOUNT_PROBLEM', 422], ['TWILIO_NOT_CONNECTED', 409], ['OWN_TWILIO_IN_USE', 409], ['NO_PHONE_NUMBER', 422],
      ['DO_NOT_CALL', 409], ['OUTSIDE_CALLING_HOURS', 422], ['BUSY', 429], ['USAGE_LIMIT', 402], ['TEST_CALL_LIMIT', 429],
    ];
    it.each(codes)('%s (%i) gets its own plain sentence, never the raw code or the platform\'s text', async (code, status) => {
      const t = await tenant();
      handler = () => ({ status, body: { code, message: 'RAW PLATFORM TEXT 12345' } });
      const e = await prov.testCall(t, '+14165550123').catch((x: Error) => x);
      expect(e.message).not.toMatch(/RAW PLATFORM TEXT/);
      expect(e.message).not.toMatch(/refused the request/);
      expect(e.message).not.toContain(code);
      expect(e.message.length).toBeGreaterThan(30);
    });
    it('an unknown code and a plain 400 validation message are shown as one cleaned line; an HTML 429 is a rate-limit sentence', async () => {
      const t = await tenant();
      handler = () => ({ status: 400, body: { message: ['to must be a valid phone number', 'x'] } });
      expect((await prov.testCall(t, '+14165550123').catch((x: Error) => x)).message).toMatch(/to must be a valid phone number/);
      handler = () => ({ status: 429, raw: '<html>slow down</html>' });
      expect((await prov.testCall(t, '+14165550123').catch((x: Error) => x)).message).toMatch(/Too many requests/);
      handler = () => ({ status: 409, body: { code: 'BRAND_NEW_CODE', message: 'line1\nline2 <script>x</script>' } });
      const e = await prov.testCall(t, '+14165550123').catch((x: Error) => x);
      expect(e.message).not.toMatch(/\n/);
    });
  });

  describe('own Twilio number', () => {
    it('the auth token goes to the platform and nowhere else: not stored, not in any answer or error, not in any log', async () => {
      const t = await tenant();
      handler = platformState();
      await prov.turnOnCalling(t);
      handler = () => ({ status: 200, body: { organizationId: 'o', connected: true, twilioAccountSid: `AC...cccc`, outboundNumber: '+1******0123', previousCleanup: null, readiness: { canPlaceCalls: true, problems: [] } } });
      const out = await prov.connectNumber(t, { accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+1 (416) 555-0123' });
      expect(calls[calls.length - 1].body).toEqual({ accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123' });
      expect(JSON.stringify(out)).not.toContain(AUTH_TOKEN);
      expect(JSON.stringify(out)).not.toContain(ACCOUNT);
      for (const table of ['aiRepVoiceConnection', 'aiRepMessagingConnection', 'aiRepSettings', 'aiRepMetaConnection']) {
        const rows = await prisma[table].findMany({ where: { tenantId: t } });
        expect(JSON.stringify(rows)).not.toContain(AUTH_TOKEN);
      }
      handler = () => ({ status: 422, body: { code: 'TWILIO_CREDENTIALS_INVALID', message: `bad ${AUTH_TOKEN} ${ACCOUNT}` } });
      const e = await prov.connectNumber(t, { accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123' }).catch((x: Error) => x);
      expect(e.message).not.toContain(AUTH_TOKEN);
      handler = () => ({ status: 400, body: { message: `Authentication failed for ${AUTH_TOKEN} on ${ACCOUNT}` } });
      const e2 = await prov.connectNumber(t, { accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123' }).catch((x: Error) => x);
      expect(e2.message).not.toContain(AUTH_TOKEN);
      expect(e2.message).not.toContain(ACCOUNT);
    });
    it('bad numbers, SIDs and tokens are refused before any request; connecting needs "turn on" first', async () => {
      const t = await tenant();
      await expect(prov.connectNumber(t, { accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123' })).rejects.toThrow(/Turn on AI calling first/);
      handler = platformState();
      await prov.turnOnCalling(t);
      calls.length = 0;
      for (const bad of [{ phoneNumber: 'abc' }, { phoneNumber: '' }, { phoneNumber: '+1416' }, { accountSid: 'AC123' }, { accountSid: `AC${'z'.repeat(32)}` }, { authToken: 'short' }, { authToken: `${AUTH_TOKEN}!!` }, { authToken: '' }]) {
        await expect(prov.connectNumber(t, { accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123', ...bad })).rejects.toThrow();
      }
      expect(calls).toHaveLength(0);
    });
    it('useSmsAccount uses only this tenant\'s own stored token; a tenant on the server account or with none cannot send a token at all', async () => {
      const a = await tenant();
      const b = await tenant();
      handler = platformState();
      await prov.turnOnCalling(a);
      await prov.turnOnCalling(b);
      await conn.saveMessagingConnection(a, { accountSid: `AC${'1'.repeat(32)}`, authToken: 'tenant-a-own-token-0123456789abcdef', smsFrom: '+14165557811' });
      calls.length = 0;
      await expect(prov.connectNumber(b, { useSmsAccount: true, phoneNumber: '+14165550123' })).rejects.toThrow(/No Twilio account is connected/);
      expect(calls).toHaveLength(0);
      handler = () => ({ status: 200, body: { connected: true } });
      await prov.connectNumber(a, { useSmsAccount: true, phoneNumber: '+14165550123' });
      expect(calls[0].path).toContain(`/tenants/${a}/twilio`);
      expect(calls[0].body.authToken).toBe('tenant-a-own-token-0123456789abcdef');
      expect(calls[0].body.accountSid).toBe(`AC${'1'.repeat(32)}`);
      // the explicit values are ignored when the flag is set: they cannot be combined to read or swap the stored token
      calls.length = 0;
      await prov.connectNumber(a, { useSmsAccount: true, accountSid: ACCOUNT, authToken: AUTH_TOKEN, phoneNumber: '+14165550123' });
      expect(calls[0].body.authToken).toBe('tenant-a-own-token-0123456789abcdef');
      const st = await prov.getProvisioningStatus(a);
      expect(JSON.stringify(st)).not.toContain('tenant-a-own-token');
      expect(st.smsTwilioAccount.accountSid).toMatch(/^AC\.\.\.1111$/);
    });
    it('test call: bad numbers are refused before any request; destination errors (400, one line) reach the person as that lead\'s problem; none of this changes the connection', async () => {
      const t = await tenant();
      handler = platformState();
      await prov.turnOnCalling(t);
      calls.length = 0;
      for (const bad of ['', 'abc', '+1', '12', '+1416555012345678901234567890']) await expect(prov.testCall(t, bad)).rejects.toThrow();
      expect(calls).toHaveLength(0);
      handler = () => ({ status: 400, body: { message: 'The number +1******0123 is not verified for a trial account' } });
      await expect(prov.testCall(t, '+14165550123')).rejects.toThrow(/not verified for a trial/);
      handler = () => ({ status: 200, body: { callId: 'call-1', status: 'DIALING' } });
      expect(await prov.testCall(t, '+14165550123')).toMatchObject({ placed: true, callId: 'call-1' });
      handler = () => ({ status: 200, body: { status: 'DIALING' } });
      expect((await prov.testCall(t, '+14165550123')).placed).toBe(false);
    });
    it('CH-BUG-4: a disconnect that the platform answers with 503 and a list of numbers it could not put back must not say "nothing was changed"', async () => {
      const t = await tenant();
      handler = () => ({ status: 503, body: { code: 'TELEPHONY_UNAVAILABLE', message: 'Twilio unreachable', restoredNumbers: [], notRestoredNumbers: ['+1******0123'] } });
      const e = await prov.disconnectNumber(t).catch((x: Error) => x);
      expect(e).toBeInstanceOf(Error);
      expect(e.message).not.toMatch(/nothing was changed/i);
    });
    it('disconnect answers: the fields are passed on as booleans only; a failed list means webhooksRestored false', async () => {
      const t = await tenant();
      handler = () => ({ status: 200, body: { disconnected: true, webhooksRestored: false, restoredNumbers: [], failedNumbers: ['+1******0123'] } });
      expect(await prov.disconnectNumber(t)).toEqual({ disconnected: true, webhooksRestored: false });
      handler = () => ({ status: 200, body: { disconnected: 'yes', webhooksRestored: 1 } });
      expect(await prov.disconnectNumber(t)).toEqual({ disconnected: false, webhooksRestored: false });
    });
  });

  describe('turn off, status and the readiness cache', () => {
    it('turn off: the platform is asked first; when it is down nothing local changes; when it answers (or the business is unknown there) the local connection goes and calls are switched off', async () => {
      const t = await tenant();
      handler = platformState();
      await prov.turnOnCalling(t);
      await prisma.aiRepSettings.update({ where: { tenantId: t }, data: { callsEnabled: true } });
      handler = () => 'timeout';
      await expect(prov.turnOffCalling(t)).rejects.toThrow();
      expect(await voiceRow(t)).not.toBeNull();
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: t } })).callsEnabled).toBe(true);
      handler = () => ({ status: 404, body: { code: 'TENANT_NOT_FOUND', message: 'x' } });
      await prov.turnOffCalling(t);
      expect(await voiceRow(t)).toBeNull();
      expect((await prisma.aiRepSettings.findUnique({ where: { tenantId: t } })).callsEnabled).toBe(false);
    });
    it('the readiness cache is per tenant: A\'s data is never served to B, a repeat within 30 seconds asks once, and every action clears it', async () => {
      const a = await tenant();
      const b = await tenant();
      handler = platformState();
      const sa = await prov.getProvisioningStatus(a);
      const sb = await prov.getProvisioningStatus(b);
      expect(sa.readiness.plan).not.toBe(sb.readiness.plan);
      expect(sa.readiness.plan).toBe(`plan-${a.slice(0, 4)}`);
      const n = calls.length;
      await prov.getProvisioningStatus(a);
      await prov.getProvisioningStatus(b);
      expect(calls.length).toBe(n);
      await prov.turnOnCalling(a);
      const n2 = calls.length; // after the action's own status
      await prov.getProvisioningStatus(a); // the status the action returned is already fresh
      expect(calls.length).toBe(n2);
      await prov.getProvisioningStatus(b);
      expect(calls.length).toBe(n2);
    });
    it('status when the platform is down or refuses: a message, never an exception and never someone else\'s data; an unknown business is "not set up", not an error', async () => {
      const a = await tenant();
      handler = 'timeout' as any;
      handler = () => 'timeout';
      const down = await prov.getProvisioningStatus(a);
      expect(down.readiness).toBeNull();
      expect(down.readinessError).toMatch(/could not be reached/);
      prov.clearReadinessCache();
      handler = () => ({ status: 404, body: { code: 'TENANT_NOT_FOUND' } });
      const none = await prov.getProvisioningStatus(a);
      expect(none.readiness).toBeNull();
      expect(none.readinessError).toBeNull();
      prov.clearReadinessCache();
      handler = () => ({ status: 401, body: { code: 'UNAUTHORIZED' } });
      expect((await prov.getProvisioningStatus(a)).readinessError).toMatch(/provisioning secret/);
    });
    it('nothing in this file ever reached a real address', () => {
      expect(outside).toEqual([]);
    });
  });
});
