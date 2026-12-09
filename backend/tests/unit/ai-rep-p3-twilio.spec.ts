// AI Sales Rep Phase 3 M2: the Twilio messaging service. No request leaves the machine: fetch is replaced.
import {
  checkAccount,
  classifyTwilioError,
  findRecentMessages,
  sendSms,
  sendWhatsAppTemplate,
  sendWhatsAppText,
  twilioSignature,
  verifyTwilioSignature,
  whatsappWindowOpen,
  WindowClosedError,
} from '../../src/modules/ai-rep/messaging/twilio-messaging';

const creds = { accountSid: 'AC' + 'a'.repeat(32), authToken: 'unit-test-token' };
const cb = 'https://api.example.com/api/v1/public/twilio/messaging/status?m=abc';

const respond = (status: number, body: unknown) => Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
let fetchMock: jest.Mock;
beforeEach(() => {
  fetchMock = jest.fn();
  (global as any).fetch = fetchMock;
});

describe('verifyTwilioSignature', () => {
  // The worked example from Twilio's own documentation.
  const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
  const params = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };
  const signature = '0/KCTR6DLpKmkAf8muzZqo1nDgQ=';

  it('accepts the documented example', () => {
    expect(verifyTwilioSignature('12345', url, params, signature)).toBe(true);
    expect(twilioSignature('12345', url, Object.entries(params))).toBe(signature);
  });
  it('rejects a changed field, a changed url, a wrong token and a missing or malformed signature', () => {
    expect(verifyTwilioSignature('12345', url, { ...params, Digits: '9999' }, signature)).toBe(false);
    expect(verifyTwilioSignature('12345', url.replace('mycompany', 'other'), params, signature)).toBe(false);
    expect(verifyTwilioSignature('54321', url, params, signature)).toBe(false);
    expect(verifyTwilioSignature('12345', url, params, undefined)).toBe(false);
    expect(verifyTwilioSignature('12345', url, params, '')).toBe(false);
    expect(verifyTwilioSignature('12345', url, params, 'short')).toBe(false);
    expect(verifyTwilioSignature('', url, params, signature)).toBe(false);
  });
  it('field order does not matter, a repeated field keeps every value', () => {
    const shuffled: Array<[string, string]> = [['To', '+18005551212'], ['CallSid', 'CA1234567890ABCDE'], ['From', '+12349013030'], ['Digits', '1234'], ['Caller', '+12349013030']];
    expect(verifyTwilioSignature('12345', url, shuffled, signature)).toBe(true);
    const withRepeat: Array<[string, string]> = [...shuffled, ['Digits', '5']];
    expect(verifyTwilioSignature('12345', url, withRepeat, signature)).toBe(false);
  });
});

describe('error codes', () => {
  it('account and set-up codes are never about the number', () => {
    for (const code of [20003, 21606, 21408, 63007, 63038, 30034]) expect(classifyTwilioError(code, 400).kind).toBe('ACCOUNT');
    expect(classifyTwilioError(undefined, 401).kind).toBe('ACCOUNT');
  });
  it('per-number codes, opt-out, window and rate', () => {
    for (const code of [21211, 21614, 30003, 30005, 30006, 63024]) expect(classifyTwilioError(code, 400).kind).toBe('NUMBER');
    expect(classifyTwilioError(21610, 400).kind).toBe('OPT_OUT');
    expect(classifyTwilioError(63016, 400).kind).toBe('WINDOW');
    expect(classifyTwilioError(20429, 429).kind).toBe('RATE');
    expect(classifyTwilioError(undefined, 429).kind).toBe('RATE');
  });
  it('an unknown 4xx code is about the message; a 5xx is an unknown outcome', () => {
    expect(classifyTwilioError(99999, 400)).toEqual({ kind: 'MESSAGE', definite: true });
    expect(classifyTwilioError(undefined, 503)).toEqual({ kind: 'TRANSIENT', definite: false });
  });
});

describe('sendSms', () => {
  it('posts the form to the account with basic auth, the idempotency token and the status callback; returns the sid', async () => {
    fetchMock.mockReturnValue(respond(201, { sid: 'SM1', status: 'queued' }));
    const sent = await sendSms(creds, { to: '+14165550123', body: 'Hello. Reply STOP to opt out.', from: '+14165550000', statusCallback: cb, idempotencyKey: 'key-1' });
    expect(sent).toEqual({ sid: 'SM1', status: 'queued' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${creds.accountSid}/Messages.json`);
    expect(init.method).toBe('POST');
    expect(init.headers['I-Twilio-Idempotency-Token']).toBe('key-1');
    expect(init.headers.Authorization).toBe(`Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString('base64')}`);
    const form = new URLSearchParams(init.body);
    expect(form.get('To')).toBe('+14165550123');
    expect(form.get('From')).toBe('+14165550000');
    expect(form.get('StatusCallback')).toBe(cb);
    expect(form.get('MessagingServiceSid')).toBeNull();
    expect(init.signal).toBeDefined();
  });
  it('uses the messaging service instead of a number when one is set', async () => {
    fetchMock.mockReturnValue(respond(201, { sid: 'SM2' }));
    await sendSms(creds, { to: '+14165550123', body: 'x', from: '+14165550000', messagingServiceSid: 'MG' + 'b'.repeat(32), statusCallback: cb, idempotencyKey: 'k' });
    const form = new URLSearchParams(fetchMock.mock.calls[0][1].body);
    expect(form.get('MessagingServiceSid')).toBe('MG' + 'b'.repeat(32));
    expect(form.get('From')).toBeNull();
  });
  it('a refusal is definite and classified by code', async () => {
    fetchMock.mockReturnValue(respond(400, { code: 21211, message: 'The To number is not valid' }));
    await expect(sendSms(creds, { to: '+1', body: 'x', from: '+14165550000', statusCallback: cb, idempotencyKey: 'k' })).rejects.toMatchObject({ kind: 'NUMBER', code: 21211, definite: true });
    fetchMock.mockReturnValue(respond(401, { code: 20003, message: 'Authenticate' }));
    await expect(sendSms(creds, { to: '+14165550123', body: 'x', from: '+14165550000', statusCallback: cb, idempotencyKey: 'k' })).rejects.toMatchObject({ kind: 'ACCOUNT', definite: true });
  });
  it('a timeout, a network error, a 5xx and a 2xx without an id are unknown outcomes (never a refusal)', async () => {
    fetchMock.mockRejectedValue(Object.assign(new Error('aborted'), { name: 'TimeoutError' }));
    await expect(sendSms(creds, { to: '+14165550123', body: 'x', from: '+1', statusCallback: cb, idempotencyKey: 'k' })).rejects.toMatchObject({ kind: 'TRANSIENT', definite: false });
    fetchMock.mockReturnValue(respond(503, 'unavailable'));
    await expect(sendSms(creds, { to: '+14165550123', body: 'x', from: '+1', statusCallback: cb, idempotencyKey: 'k' })).rejects.toMatchObject({ definite: false });
    fetchMock.mockReturnValue(respond(201, {}));
    await expect(sendSms(creds, { to: '+14165550123', body: 'x', from: '+1', statusCallback: cb, idempotencyKey: 'k' })).rejects.toMatchObject({ definite: false });
  });
  it('the error text never carries the token', async () => {
    fetchMock.mockReturnValue(respond(401, { code: 20003, message: 'bad' }));
    const error = await sendSms(creds, { to: '+14165550123', body: 'x', from: '+1', statusCallback: cb, idempotencyKey: 'k' }).catch((e) => e as Error);
    expect(String((error as Error).message)).not.toContain(creds.authToken);
    expect(String((error as Error).stack)).not.toContain(creds.authToken);
  });
  it('without a sender it refuses before any request', async () => {
    await expect(sendSms(creds, { to: '+14165550123', body: 'x', statusCallback: cb, idempotencyKey: 'k' })).rejects.toMatchObject({ kind: 'ACCOUNT' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('WhatsApp', () => {
  it('a template goes with its content id and numbered variables, with whatsapp: addresses', async () => {
    fetchMock.mockReturnValue(respond(201, { sid: 'SMwa' }));
    await sendWhatsAppTemplate(creds, { from: '+14165550000', to: '+14165550123', contentSid: 'HX' + 'c'.repeat(32), variables: ['Ada', 'Sam', 'Acme', 'CRM'], statusCallback: cb, idempotencyKey: 'k' });
    const form = new URLSearchParams(fetchMock.mock.calls[0][1].body);
    expect(form.get('From')).toBe('whatsapp:+14165550000');
    expect(form.get('To')).toBe('whatsapp:+14165550123');
    expect(form.get('ContentSid')).toBe('HX' + 'c'.repeat(32));
    expect(JSON.parse(form.get('ContentVariables') as string)).toEqual({ 1: 'Ada', 2: 'Sam', 3: 'Acme', 4: 'CRM' });
    expect(form.get('Body')).toBeNull();
  });

  const now = new Date('2026-12-09T12:00:00Z');
  const base = { from: '+14165550000', to: '+14165550123', body: 'Hi', statusCallback: cb, idempotencyKey: 'k', now };

  it('free-form text is refused by the service, with no request, when the 24-hour window is closed', async () => {
    await expect(sendWhatsAppText(creds, { ...base, lastInboundAt: null })).rejects.toBeInstanceOf(WindowClosedError);
    await expect(sendWhatsAppText(creds, { ...base, lastInboundAt: new Date(now.getTime() - 24 * 3600_000) })).rejects.toBeInstanceOf(WindowClosedError);
    await expect(sendWhatsAppText(creds, { ...base, lastInboundAt: new Date(now.getTime() - 25 * 3600_000) })).rejects.toMatchObject({ kind: 'WINDOW' });
    await expect(sendWhatsAppText(creds, { ...base, lastInboundAt: new Date(now.getTime() + 60_000) })).rejects.toBeInstanceOf(WindowClosedError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('free-form text goes out inside the window', async () => {
    fetchMock.mockReturnValue(respond(201, { sid: 'SMwa2' }));
    const sent = await sendWhatsAppText(creds, { ...base, lastInboundAt: new Date(now.getTime() - 23 * 3600_000) });
    expect(sent.sid).toBe('SMwa2');
    expect(new URLSearchParams(fetchMock.mock.calls[0][1].body).get('Body')).toBe('Hi');
  });
  it('the window rule', () => {
    expect(whatsappWindowOpen(new Date(now.getTime() - 1000), now)).toBe(true);
    expect(whatsappWindowOpen(new Date(now.getTime() - 24 * 3600_000 + 1), now)).toBe(true);
    expect(whatsappWindowOpen(null, now)).toBe(false);
  });
});

describe('account check and lookup', () => {
  it('checkAccount passes for an active account and throws a classified error otherwise', async () => {
    fetchMock.mockReturnValue(respond(200, { status: 'active' }));
    await expect(checkAccount(creds)).resolves.toBeUndefined();
    fetchMock.mockReturnValue(respond(200, { status: 'suspended' }));
    await expect(checkAccount(creds)).rejects.toMatchObject({ kind: 'ACCOUNT' });
    fetchMock.mockReturnValue(respond(401, { code: 20003, message: 'x' }));
    await expect(checkAccount(creds)).rejects.toMatchObject({ kind: 'ACCOUNT' });
  });
  it('findRecentMessages matches by sender, recipient, a window around the attempt and the text, never by recipient alone', async () => {
    const at = new Date('2026-12-09T12:00:00Z');
    fetchMock.mockReturnValue(
      respond(200, {
        messages: [
          { sid: 'SMold', date_created: 'Tue, 08 Dec 2026 10:00:00 +0000', status: 'delivered', direction: 'outbound-api', body: 'Hello Ada' },
          { sid: 'SMother', date_created: 'Wed, 09 Dec 2026 12:00:20 +0000', status: 'sent', direction: 'outbound-api', body: 'A different text' },
          { sid: 'SMnew', date_created: 'Wed, 09 Dec 2026 12:00:30 +0000', status: 'sent', direction: 'outbound-api', body: 'Hello   Ada' },
          { sid: 'SMlate', date_created: 'Wed, 09 Dec 2026 13:00:00 +0000', status: 'sent', direction: 'outbound-api', body: 'Hello Ada' },
        ],
      }),
    );
    expect(await findRecentMessages(creds, { from: '+14165550000', to: '+14165550123', at, channel: 'SMS', body: 'Hello Ada' })).toEqual([{ sid: 'SMnew', status: 'sent' }]);
    const url = String(fetchMock.mock.calls[0][0]);
    expect(url).toContain('To=%2B14165550123');
    expect(url).not.toContain('DateSent=');
    fetchMock.mockReturnValue(respond(200, { messages: [] }));
    expect(await findRecentMessages(creds, { from: '+14165550000', to: '+14165550123', at, channel: 'WHATSAPP', body: 'x' })).toEqual([]);
    expect(fetchMock.mock.calls[1][0]).toContain('From=whatsapp%3A%2B14165550000');
  });
});
