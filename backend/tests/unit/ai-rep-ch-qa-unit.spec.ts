// QA (channels, round 1): Meta error mapping, signature check, template parsing, calling error sentences. No database.
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { classifyMetaError, metaSignature, parseMetaTemplate, verifyMetaSignature, graphBase } from '../../src/modules/ai-rep/messaging/meta-whatsapp';
import { cleanReadiness } from '../../src/modules/ai-rep/voice/voice-provisioning';

describe('Meta error codes: account-level errors are about the account, destination errors are about one person', () => {
  it('CH-BUG-1: errors about one recipient are never account-level (they would pause WhatsApp for the whole business)', () => {
    // 131049: Meta chose not to deliver THIS message to THIS person (ecosystem quality). 130472: THIS person is in a Meta experiment.
    for (const code of [131049, 130472]) expect(classifyMetaError(code, 400).kind).not.toBe('ACCOUNT');
  });
  it('CH-BUG-2: 131009 is "parameter value is not valid" (a template value), not a bad phone number', () => {
    expect(classifyMetaError(131009, 400).kind).not.toBe('NUMBER');
  });
  it('real account-level and recipient-level codes', () => {
    for (const code of [190, 131031, 131042, 131045, 133010, 368]) expect(classifyMetaError(code, 400).kind).toBe('ACCOUNT');
    expect(classifyMetaError(131026, 400).kind).toBe('NUMBER');
    expect(classifyMetaError(131047, 400).kind).toBe('WINDOW');
    expect(classifyMetaError(131050, 400).kind).toBe('OPT_OUT');
    expect(classifyMetaError(131056, 400).kind).toBe('RATE');
    expect(classifyMetaError(undefined, 503)).toMatchObject({ kind: 'TRANSIENT', definite: false });
    expect(classifyMetaError(132001, 400).kind).toBe('MESSAGE'); // template does not exist
  });
  it('an unknown code is a refusal of the message, never an account problem and never "sent"', () => {
    const r = classifyMetaError(999999, 400);
    expect(['MESSAGE', 'NUMBER']).toContain(r.kind);
    expect(r.definite).toBe(true);
  });
});

describe('X-Hub-Signature-256', () => {
  const secret = 'appSecret0123456789abcdef';
  const raw = Buffer.from('{"object":"whatsapp_business_account","entry":[]}');
  const good = metaSignature(secret, raw);
  it('accepts only sha256=<64 hex> of the exact bytes', () => {
    expect(verifyMetaSignature(secret, raw, good)).toBe(true);
    expect(verifyMetaSignature(secret, Buffer.from(JSON.stringify(JSON.parse(raw.toString()), null, 1)), good)).toBe(false); // re-serialised
    expect(verifyMetaSignature(secret, raw, undefined)).toBe(false);
    expect(verifyMetaSignature(secret, raw, '')).toBe(false);
    expect(verifyMetaSignature(secret, raw, good.replace('sha256=', 'sha1='))).toBe(false);
    expect(verifyMetaSignature(secret, raw, `sha1=${crypto.createHmac('sha1', secret).update(raw).digest('hex')}`)).toBe(false);
    expect(verifyMetaSignature(secret, raw, good.slice(0, -2))).toBe(false);
    expect(verifyMetaSignature(secret, raw, `${good}00`)).toBe(false);
    expect(verifyMetaSignature(secret, raw, good.replace('sha256=', ''))).toBe(false);
    expect(verifyMetaSignature(secret, raw, `sha256=${'0'.repeat(64)}`)).toBe(false);
    expect(verifyMetaSignature('', raw, good)).toBe(false);
    expect(verifyMetaSignature(`${secret}x`, raw, good)).toBe(false);
  });
  it('a header with a multi-byte character of the same string length is refused without throwing', () => {
    const bad = `${good.slice(0, -1)}é`;
    expect(() => verifyMetaSignature(secret, raw, bad)).not.toThrow();
    expect(verifyMetaSignature(secret, raw, bad)).toBe(false);
  });
});

describe('template parsing: hostile or unsupported templates are never usable', () => {
  const t = (over: Record<string, unknown> = {}, body = 'Hi {{1}}, this is {{2}}') => ({ name: 'intro_1', language: 'en_US', status: 'APPROVED', components: [{ type: 'BODY', text: body }], ...over });
  it('a normal template', () => expect(parseMetaTemplate(t())).toMatchObject({ name: 'intro_1', variableCount: 2, unsupported: false }));
  it.each([
    ['gaps in the numbers', 'Hi {{1}} {{3}}'],
    ['named parameters', 'Hi {{first_name}}'],
    ['no body', ''],
  ])('%s are unsupported', (_n, body) => expect(parseMetaTemplate(t({}, body))?.unsupported).toBe(true));
  it('media header, header variable or url button variable are unsupported', () => {
    expect(parseMetaTemplate(t({ components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'x' }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(t({ components: [{ type: 'HEADER', format: 'TEXT', text: 'Hi {{1}}' }, { type: 'BODY', text: 'x' }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(t({ components: [{ type: 'BODY', text: 'x' }, { type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://a.example/{{1}}' }] }] }))?.unsupported).toBe(true);
  });
  it('a name or language that is not a plain identifier is dropped (they go into a request body and a lookup key)', () => {
    for (const name of ['../x', 'a b', 'A', 'x:y', 'a'.repeat(600), '', 42]) expect(parseMetaTemplate(t({ name }))).toBeNull();
    for (const language of ['en US', 'en-US', 'e', 'english_unitedstates', '', null]) expect(parseMetaTemplate(t({ language }))).toBeNull();
  });
  it('control characters are removed from the stored text; a status is bounded', () => {
    const p = parseMetaTemplate(t({ status: 'approved\u0000'.repeat(10) }, 'Hi\u0007 {{1}}\u0000 <script>'))!;
    expect([...p.body].some((c) => c.charCodeAt(0) < 9)).toBe(false);
    expect(p.status.length).toBeLessThanOrEqual(20);
    expect(p.status).not.toBe('APPROVED');
  });
  it('a language that Meta writes in the long form with a script (zh_Hans) is not dropped silently', () => {
    expect(parseMetaTemplate(t({ language: 'zh_CN' }))).not.toBeNull();
    expect(parseMetaTemplate(t({ language: 'pt_BR' }))).not.toBeNull();
  });
});

describe('the Graph address', () => {
  const keep = { ...process.env };
  afterEach(() => { process.env = { ...keep }; });
  it('defaults to graph.facebook.com and ignores a malformed version', () => {
    delete process.env.META_GRAPH_BASE_URL;
    process.env.META_GRAPH_VERSION = 'v21.0/../../x';
    expect(graphBase()).toBe('https://graph.facebook.com/v21.0');
  });
});

describe('calling readiness from the platform is cleaned', () => {
  it('only known fields, masked sid, bounded text, no raw token-like text', () => {
    const r = cleanReadiness({ canPlaceCalls: 'yes', problems: ['<b>x</b>\u0000'.repeat(100), 5], outboundNumber: '+14165550123', twilioAccountSid: `AC${'a'.repeat(32)}`, twilioStatus: 'WEIRD', twilioLastError: 'token abc', extra: 'x' });
    expect(r.canPlaceCalls).toBe(false);
    expect(r.twilioAccountSid).toBeNull(); // only the masked AC...1234 form is shown
    expect(r.twilioStatus).toBe('NOT_CONNECTED');
    expect(r.outboundNumber).toMatch(/\*{6}0123$/);
    expect(r.problems.every((p) => p.length <= 240)).toBe(true);
    expect(JSON.stringify(r)).not.toContain('aaaaaaaa');
  });
});

describe('every new owner route is for owners and admins, and only uses the session tenant', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../src/modules/ai-rep/ai-rep.controller.ts'), 'utf8');
  const names = ['getMetaConnection', 'saveMetaConnection', 'deleteMetaConnection', 'testMetaConnection', 'rotateMetaVerifyToken', 'syncMetaTemplates', 'setWhatsAppProvider', 'provisioningStatus', 'turnOnCalling', 'reconnectCalling', 'turnOffCalling', 'connectCallNumber', 'disconnectCallNumber', 'setCallVoice', 'testCall'];
  it.each(names)('%s starts with requireAdmin and never reads a tenant id from the request', (name) => {
    const start = src.indexOf(`    ${name}: wrap(`);
    expect(start).toBeGreaterThan(0);
    const body = src.slice(start, src.indexOf('}),', start));
    expect(body.indexOf('requireAdmin(req)')).toBeGreaterThan(0);
    expect(body.indexOf('requireAdmin(req)')).toBeLessThan(body.indexOf('await'));
    expect(body).not.toMatch(/req\.(body|params|query)\.tenant/i);
    expect(body).toMatch(/context\(req\)\.tenantId/);
  });
});
