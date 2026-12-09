import crypto from 'crypto';
import * as addr from '../../src/modules/ai-rep/voice/voice-address';
import {
  classifyMetaError,
  findWabaPhoneNumber,
  graphBase,
  listMetaTemplates,
  MetaError,
  metaSignature,
  parseMetaTemplate,
  sendMetaTemplate,
  sendMetaText,
  verifyMetaSignature,
} from '../../src/modules/ai-rep/messaging/meta-whatsapp';

/** Meta WhatsApp client: everything runs against a mocked fetch; Meta is never contacted. */
const AUTH = { accessToken: 'EAAB-test-token-0123456789abcdef', appSecret: 'appsecret0123456789abcdef' };
type Call = { url: string; method: string; headers: Record<string, string>; body: any };
const calls: Call[] = [];
let handler: (url: URL, init: any) => { status: number; body?: unknown; raw?: string } | 'timeout' | 'down';

beforeEach(() => {
  calls.length = 0;
  delete process.env.META_GRAPH_BASE_URL;
  delete process.env.META_GRAPH_VERSION;
  jest.spyOn(addr, 'guardedFetch').mockImplementation((async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    calls.push({ url: String(input), method: init.method ?? 'GET', headers: Object.fromEntries(Object.entries(init.headers ?? {})), body: init.body ? JSON.parse(init.body) : undefined });
    const r = handler(url, init);
    if (r === 'timeout') throw Object.assign(new Error('t'), { name: 'TimeoutError' });
    if (r === 'down') throw new Error('ECONNRESET');
    return new Response(r.raw ?? JSON.stringify(r.body ?? {}), { status: r.status });
  }) as never);
});
afterEach(() => jest.restoreAllMocks());

describe('graph address', () => {
  it('has safe defaults and reads the environment', () => {
    expect(graphBase()).toBe('https://graph.facebook.com/v21.0');
    process.env.META_GRAPH_BASE_URL = 'https://graph.example.test/';
    process.env.META_GRAPH_VERSION = 'v22.0';
    expect(graphBase()).toBe('https://graph.example.test/v22.0');
    process.env.META_GRAPH_VERSION = 'latest; rm -rf';
    expect(graphBase()).toBe('https://graph.example.test/v21.0');
  });
});

describe('error classes', () => {
  it.each([
    [131026, 'NUMBER', true],
    [131050, 'OPT_OUT', true],
    [131047, 'WINDOW', true],
    [132001, 'MESSAGE', true],
    [132012, 'MESSAGE', true],
    [190, 'ACCOUNT', true],
    [131031, 'ACCOUNT', true],
    [200, 'ACCOUNT', true],
    [130429, 'RATE', true],
    [131056, 'RATE', true],
    [131000, 'TRANSIENT', false],
    [2, 'TRANSIENT', false],
  ])('code %s is %s', (code, kind, definite) => {
    expect(classifyMetaError(code as number, 400)).toEqual({ kind, definite });
  });
  it('falls back on the HTTP status', () => {
    expect(classifyMetaError(undefined, 401).kind).toBe('ACCOUNT');
    expect(classifyMetaError(undefined, 429).kind).toBe('RATE');
    expect(classifyMetaError(undefined, 503)).toEqual({ kind: 'TRANSIENT', definite: false });
    expect(classifyMetaError(999999, 400).kind).toBe('MESSAGE');
  });
});

describe('signature', () => {
  const body = Buffer.from('{"object":"whatsapp_business_account"}');
  it('accepts exactly the HMAC-SHA256 of the raw body with the secret', () => {
    const header = `sha256=${crypto.createHmac('sha256', 'secret-one').update(body).digest('hex')}`;
    expect(metaSignature('secret-one', body)).toBe(header);
    expect(verifyMetaSignature('secret-one', body, header)).toBe(true);
    expect(verifyMetaSignature('secret-two', body, header)).toBe(false);
    expect(verifyMetaSignature('secret-one', Buffer.from('{"object":"x"}'), header)).toBe(false);
    expect(verifyMetaSignature('secret-one', body, undefined)).toBe(false);
    expect(verifyMetaSignature('secret-one', body, header.replace('sha256=', 'sha1='))).toBe(false);
    expect(verifyMetaSignature('', body, header)).toBe(false);
    expect(verifyMetaSignature('secret-one', body, 'x'.repeat(500))).toBe(false);
  });
});

describe('sending', () => {
  it('sends free-form text inside the window to the phone number id, with a bearer token and appsecret_proof', async () => {
    handler = () => ({ status: 200, body: { messages: [{ id: 'wamid.ABCDEFGH12345' }] } });
    const sent = await sendMetaText(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', body: 'Hello', lastInboundAt: new Date(Date.now() - 3600_000) });
    expect(sent).toEqual({ sid: 'wamid.ABCDEFGH12345', status: 'sent' });
    const u = new URL(calls[0].url);
    expect(u.origin + u.pathname).toBe('https://graph.facebook.com/v21.0/1000200030004/messages');
    expect(u.searchParams.get('appsecret_proof')).toBe(crypto.createHmac('sha256', AUTH.appSecret).update(AUTH.accessToken).digest('hex'));
    expect(calls[0].headers.Authorization).toBe(`Bearer ${AUTH.accessToken}`);
    expect(calls[0].body).toEqual({ messaging_product: 'whatsapp', recipient_type: 'individual', to: '14165550123', type: 'text', text: { body: 'Hello', preview_url: false } });
  });

  it('refuses free-form text outside the 24-hour window before any request', async () => {
    handler = () => ({ status: 200, body: {} });
    await expect(sendMetaText(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', body: 'Hi', lastInboundAt: new Date(Date.now() - 25 * 3600_000) })).rejects.toMatchObject({ kind: 'WINDOW', definite: true });
    await expect(sendMetaText(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', body: 'Hi', lastInboundAt: null })).rejects.toMatchObject({ kind: 'WINDOW' });
    expect(calls).toHaveLength(0);
  });

  it('sends a template with the language and the body parameters in order', async () => {
    handler = () => ({ status: 200, body: { messages: [{ id: 'wamid.TEMPLATE12345' }] } });
    await sendMetaTemplate(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', name: 'intro_v1', language: 'en_US', variables: ['Ada', 'Sam'] });
    expect(calls[0].body.template).toEqual({ name: 'intro_v1', language: { code: 'en_US' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Ada' }, { type: 'text', text: 'Sam' }] }] });
    await sendMetaTemplate(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', name: 'plain', language: 'en', variables: [] });
    expect(calls[1].body.template).toEqual({ name: 'plain', language: { code: 'en' } });
  });

  it('an answer without a message id, a timeout and a 5xx are unknown outcomes (never a refusal)', async () => {
    const send = () => sendMetaTemplate(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', name: 'a', language: 'en', variables: [] });
    handler = () => ({ status: 200, body: { messages: [] } });
    await expect(send()).rejects.toMatchObject({ kind: 'TRANSIENT', definite: false });
    handler = () => 'timeout';
    await expect(send()).rejects.toMatchObject({ kind: 'TRANSIENT', definite: false });
    handler = () => 'down';
    await expect(send()).rejects.toMatchObject({ kind: 'TRANSIENT', definite: false });
    handler = () => ({ status: 502, raw: '<html>Bad gateway</html>' });
    await expect(send()).rejects.toMatchObject({ kind: 'TRANSIENT', definite: false });
    handler = () => ({ status: 200, raw: '<html>ok</html>' });
    await expect(send()).rejects.toMatchObject({ kind: 'TRANSIENT', definite: false });
  });

  it('maps Meta error objects, and never lets the token into a message', async () => {
    handler = () => ({ status: 400, body: { error: { message: `Invalid OAuth access token ${AUTH.accessToken} (#190)`, type: 'OAuthException', code: 190 } } });
    const err = await sendMetaTemplate(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', name: 'a', language: 'en', variables: [] }).catch((e) => e);
    expect(err).toBeInstanceOf(MetaError);
    expect(err).toMatchObject({ kind: 'ACCOUNT', code: 190, definite: true });
    expect(err.message).not.toContain(AUTH.accessToken);
    handler = () => ({ status: 400, raw: '<html>gateway</html>' });
    await expect(sendMetaTemplate(AUTH, { phoneNumberId: '1000200030004', to: '+14165550123', name: 'a', language: 'en', variables: [] })).rejects.toMatchObject({ definite: false });
  });
});

describe('verifying a phone number id', () => {
  const page = (ids: string[], next?: string) => ({ data: ids.map((id) => ({ id, display_phone_number: '+1 416-555-0123', verified_name: 'Acme' })), ...(next ? { paging: { next } } : {}) });
  it('finds the id in the WABA list (several pages) and reads the display number', async () => {
    handler = (u) =>
      u.searchParams.get('after') ? { status: 200, body: page(['2222222222']) } : { status: 200, body: page(['1111111111'], `${graphBase()}/waba/phone_numbers?after=abc`) };
    const found = await findWabaPhoneNumber(AUTH, '555000111', '2222222222');
    expect(found).toMatchObject({ id: '2222222222', displayNumber: '+14165550123', verifiedName: 'Acme' });
    expect(calls).toHaveLength(2);
  });
  it('returns null only when the whole list is read and the id is not in it', async () => {
    handler = () => ({ status: 200, body: page(['1111111111']) });
    expect(await findWabaPhoneNumber(AUTH, '555000111', '9999999999')).toBeNull();
  });
  it('refuses unknown shapes, HTML, timeouts and a next page on another host', async () => {
    handler = () => ({ status: 200, body: { data: 'nope' } });
    await expect(findWabaPhoneNumber(AUTH, '5550001', '1111111111')).rejects.toMatchObject({ definite: false });
    handler = () => ({ status: 200, raw: '<html></html>' });
    await expect(findWabaPhoneNumber(AUTH, '5550001', '1111111111')).rejects.toMatchObject({ definite: false });
    handler = () => 'timeout';
    await expect(findWabaPhoneNumber(AUTH, '5550001', '1111111111')).rejects.toMatchObject({ definite: false });
    handler = () => ({ status: 200, body: page(['1'], 'https://evil.example/steal') });
    await expect(findWabaPhoneNumber(AUTH, '5550001', '1111111111')).rejects.toMatchObject({ definite: false });
    expect(calls.every((c) => new URL(c.url).host === 'graph.facebook.com')).toBe(true);
  });
  it('a page that never ends is not followed past the limit', async () => {
    handler = () => ({ status: 200, body: page(['1'], `${graphBase()}/w/phone_numbers?after=x`) });
    await expect(findWabaPhoneNumber(AUTH, '5550001', '1111111111')).rejects.toMatchObject({ definite: false });
    expect(calls.length).toBeLessThanOrEqual(20);
  });
  it('a 4xx that is not a Meta error object proves nothing', async () => {
    handler = () => ({ status: 404, raw: '<html>not found</html>' });
    await expect(findWabaPhoneNumber(AUTH, '5550001', '1111111111')).rejects.toMatchObject({ definite: false });
  });
});

describe('templates', () => {
  const tpl = (over: Record<string, unknown> = {}) => ({ name: 'intro_v1', language: 'en_US', status: 'APPROVED', category: 'MARKETING', components: [{ type: 'BODY', text: 'Hi {{1}}, this is {{2}}.' }], ...over });
  it('reads name, language, status, body and variable count', () => {
    expect(parseMetaTemplate(tpl())).toMatchObject({ name: 'intro_v1', language: 'en_US', status: 'APPROVED', body: 'Hi {{1}}, this is {{2}}.', variableCount: 2, unsupported: false });
    expect(parseMetaTemplate(tpl({ components: [{ type: 'BODY', text: 'No variables' }] }))).toMatchObject({ variableCount: 0, unsupported: false });
  });
  it('flags what this CRM cannot send: media header, variables in header or buttons, named or gapped parameters', () => {
    expect(parseMetaTemplate(tpl({ components: [{ type: 'HEADER', format: 'IMAGE' }, { type: 'BODY', text: 'x' }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(tpl({ components: [{ type: 'HEADER', format: 'TEXT', text: 'Hi {{1}}' }, { type: 'BODY', text: 'x' }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(tpl({ components: [{ type: 'BODY', text: 'x' }, { type: 'BUTTONS', buttons: [{ type: 'URL', url: 'https://a.test/{{1}}' }] }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(tpl({ components: [{ type: 'BODY', text: 'Hi {{name}}' }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(tpl({ components: [{ type: 'BODY', text: 'Hi {{2}}' }] }))?.unsupported).toBe(true);
    expect(parseMetaTemplate(tpl({ components: [{ type: 'BODY', text: 'Hi' }, { type: 'BUTTONS', buttons: [{ type: 'QUICK_REPLY', text: 'Yes' }] }] }))?.unsupported).toBe(false);
  });
  it('ignores records that are not templates', () => {
    expect(parseMetaTemplate(null)).toBeNull();
    expect(parseMetaTemplate(tpl({ name: 'Bad Name!' }))).toBeNull();
    expect(parseMetaTemplate(tpl({ language: 'english' }))).toBeNull();
    expect(parseMetaTemplate(tpl({ status: 5 }))).toBeNull();
  });
  it('lists every page and refuses a list it cannot read', async () => {
    handler = (u) =>
      u.searchParams.get('after')
        ? { status: 200, body: { data: [tpl({ name: 'second' })] } }
        : { status: 200, body: { data: [tpl({ name: 'first' })], paging: { next: `${graphBase()}/waba/message_templates?after=1` } } };
    expect((await listMetaTemplates(AUTH, '5550001')).map((t) => t.name)).toEqual(['first', 'second']);
    handler = () => ({ status: 200, body: { templates: [] } });
    await expect(listMetaTemplates(AUTH, '5550001')).rejects.toMatchObject({ definite: false });
  });
});
