// QA (Phase 2, C2): the voice client and phone normalisation. HTTP is mocked; nothing is contacted.
import { createVoiceClient, VoiceError, validVoiceBaseUrl } from '../../src/modules/ai-rep/voice/voice-client';
import { toE164, leadCallNumber, singleZoneForCountry } from '../../src/modules/ai-rep/voice/phone';

const KEY = 'zk_qa_secret_key_abc123';
const req = {
  idempotencyKey: 'e:attempt-1', externalLeadId: 'l1', to: '+14165550123', lead: { name: 'A' }, agentId: 'a1',
  context: { product: 'P', pitch: 'x', callToAction: 'c' },
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const client = (fetchImpl: any, timeoutMs = 200) => createVoiceClient({ baseUrl: 'https://voice.example/', apiKey: KEY, timeoutMs, fetchImpl });

describe('typed errors', () => {
  const cases: Array<[number, any, string]> = [
    [409, { statusCode: 409, code: 'DO_NOT_CALL', message: 'x' }, 'DO_NOT_CALL'],
    [422, { statusCode: 422, code: 'OUTSIDE_CALLING_HOURS', message: 'x' }, 'OUTSIDE_CALLING_HOURS'],
    [422, { statusCode: 422, code: 'NO_PHONE_NUMBER', message: 'x' }, 'NO_PHONE_NUMBER'],
    [429, { statusCode: 429, code: 'BUSY', message: 'x' }, 'BUSY'],
    [402, { statusCode: 402, code: 'USAGE_LIMIT', message: 'x' }, 'USAGE_LIMIT'],
    [404, { statusCode: 404, code: 'AGENT_NOT_FOUND', message: 'x' }, 'AGENT_NOT_FOUND'],
    [401, { statusCode: 401, message: 'nope' }, 'HTTP'],
    [500, { statusCode: 500, message: 'oops' }, 'HTTP'],
    [400, { statusCode: 400, message: ['to must be e164'] }, 'HTTP'],
  ];
  for (const [status, body, kind] of cases) {
    it(`${status} ${body.code || ''} -> ${kind}, sent once (never retried: it could dial twice)`, async () => {
      const f = jest.fn().mockResolvedValue(json(status, body));
      await expect(client(f).startCall(req)).rejects.toMatchObject({ name: 'VoiceError', kind, status });
      expect(f).toHaveBeenCalledTimes(1);
    });
  }
  it('an HTML 502 from a proxy is an HTTP error, once', async () => {
    const f = jest.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    await expect(client(f).startCall(req)).rejects.toMatchObject({ kind: 'HTTP', status: 502 });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('a 200 without a call id is an error, not a call', async () => {
    await expect(client(jest.fn().mockResolvedValue(json(200, { status: 'DIALING' }))).startCall(req)).rejects.toBeInstanceOf(VoiceError);
  });
  it('C2-BUG-2: a 200 whose body is not JSON is a typed VoiceError (not a raw SyntaxError)', async () => {
    const f = jest.fn().mockResolvedValue(new Response('not json', { status: 200 }));
    await expect(client(f).startCall(req)).rejects.toBeInstanceOf(VoiceError);
  });
});

describe('network errors, timeout and retry', () => {
  it('a network error is retried exactly once, then NETWORK; the key is not in the message', async () => {
    const f = jest.fn().mockRejectedValue(new TypeError(`fetch failed Authorization: Bearer ${KEY}`));
    const err: any = await client(f).startCall(req).catch((e) => e);
    expect(err).toMatchObject({ kind: 'NETWORK' });
    expect(f).toHaveBeenCalledTimes(2);
    expect(String(err.message)).not.toContain(KEY);
    expect(JSON.stringify(err)).not.toContain(KEY);
    expect(String(err.stack || '')).not.toContain(KEY);
  });
  it('a network error then success: one retry, second try carries the same body and key', async () => {
    const f = jest.fn().mockRejectedValueOnce(new TypeError('reset')).mockResolvedValueOnce(json(200, { callId: 'c1', status: 'DIALING' }));
    await expect(client(f).startCall(req)).resolves.toEqual({ callId: 'c1', status: 'DIALING' });
    expect(f.mock.calls[0][1].body).toBe(f.mock.calls[1][1].body);
  });
  it('the key travels only in the Authorization header, never in the URL or body', async () => {
    const f = jest.fn().mockResolvedValue(json(200, { callId: 'c1', status: 'DIALING' }));
    await client(f).startCall(req);
    expect(f.mock.calls[0][1].headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(String(f.mock.calls[0][0])).not.toContain(KEY);
    expect(String(f.mock.calls[0][1].body)).not.toContain(KEY);
    expect(f.mock.calls[0][0]).toBe('https://voice.example/api/v1/integrations/crm/calls');
  });
  it('a request that never answers times out (aborted) and is retried once', async () => {
    const f = jest.fn((_u: string, init: any) => new Promise((_r, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
    const err: any = await client(f, 50).startCall(req).catch((e) => e);
    expect(err).toMatchObject({ kind: 'NETWORK' });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it('C2-BUG-1: an answer whose body never finishes arrives is cut off by the timeout, it does not hang forever', async () => {
    const stalled = () => new Response(new ReadableStream({ start() { /* headers sent, body never ends */ } }), { status: 200 });
    const f = jest.fn().mockImplementation(async () => stalled());
    const outcome = await Promise.race([
      client(f, 50).startCall(req).then(() => 'resolved', () => 'rejected'),
      new Promise((r) => setTimeout(() => r('HUNG'), 1500)),
    ]);
    expect(outcome).toBe('rejected');
  }, 5000);
});

describe('other calls', () => {
  it('getCall, cancelCall, addDoNotCall use the contract paths and methods', async () => {
    const f = jest.fn().mockResolvedValue(json(200, { callId: 'c 1', status: 'COMPLETED' }));
    const c = client(f);
    await c.getCall('c 1');
    await c.cancelCall('c 1');
    await c.addDoNotCall(['+14165550123'], 'DO_NOT_CALL');
    expect(f.mock.calls.map(([u, i]: any) => `${i.method} ${u.replace('https://voice.example/api/v1/integrations/crm', '')}`)).toEqual([
      'GET /calls/c%201', 'POST /calls/c%201/cancel', 'PUT /do-not-call',
    ]);
    expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ numbers: ['+14165550123'], reason: 'DO_NOT_CALL' });
  });
  it('the base URL must be https (http only for localhost) with no credentials or query', () => {
    expect(validVoiceBaseUrl('https://voice.example.com')).toBe(true);
    expect(validVoiceBaseUrl('http://localhost:4000')).toBe(true);
    expect(validVoiceBaseUrl('http://voice.example.com')).toBe(false);
    expect(validVoiceBaseUrl('https://user:pw@voice.example.com')).toBe(false);
    expect(validVoiceBaseUrl('https://voice.example.com?x=1')).toBe(false);
    expect(validVoiceBaseUrl('javascript:alert(1)')).toBe(false);
  });
});

describe('phone normalisation by country', () => {
  const ok: Array<[string, string | null, string]> = [
    ['416-555-0123', 'Canada', '+14165550123'],
    ['(212) 555-0199', 'USA', '+12125550199'],
    ['1 212 555 0199', 'United States', '+12125550199'],
    ['07911 123456', 'United Kingdom', '+447911123456'],
    ['+44 7911 123456', null, '+447911123456'],
    ['0044 7911 123456', null, '+447911123456'],
    ['098765 43210', 'India', '+919876543210'],
    ['9876543210', 'India', '+919876543210'],
    ['+91 98765 43210', 'Canada', '+919876543210'],
    ['0151 12345678', 'Germany', '+4915112345678'],
    ['021 123 4567', 'NZ', '+64211234567'],
    ['9123 4567', 'Singapore', '+6591234567'],
  ];
  for (const [raw, country, want] of ok) it(`"${raw}" in ${country ?? 'no country'} -> ${want}`, () => expect(toE164(raw, country)).toBe(want));
  const bad: Array<[string | null, string | null]> = [
    ['4165550123', null], ['4165550123', 'Atlantis'], ['123', 'Canada'], ['015550123', 'Canada'], ['0165550123', 'Canada'],
    ['', 'Canada'], [null, 'Canada'], ['n/a', 'Canada'], ['+0123456789', null], ['+1234', null], ['416 555 0123 / 647 555 0000', 'Canada'],
  ];
  for (const [raw, country] of bad) it(`"${raw}" in ${country ?? 'no country'} cannot be normalised`, () => expect(toE164(raw, country)).toBeNull());
  it('phone first, then mobileNo; zone only for single-zone countries', () => {
    expect(leadCallNumber({ phone: '', mobileNo: '647 555 0199', country: 'Canada' })).toEqual({ number: '+16475550199', field: 'mobileNo' });
    expect(leadCallNumber({ phone: '416 555 0100', mobileNo: '647 555 0199', country: 'Canada' })?.field).toBe('phone');
    expect(singleZoneForCountry('India')).toBe('Asia/Kolkata');
    expect(singleZoneForCountry('Canada')).toBeNull();
    expect(singleZoneForCountry('United States')).toBeNull();
  });
  it('C2-BUG-4: a +number too short to be a real number is not accepted ("+1 416 555" is not dialable)', () => {
    expect(toE164('+1 416 555', null)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// The default sender (guardedFetch) and the address rules, against a real local server.
// ---------------------------------------------------------------------------
import http from 'http';
import { guardedFetch, isBlockedAddress } from '../../src/modules/ai-rep/voice/voice-address';

describe('address rules (SSRF guard)', () => {
  const blocked = ['https://10.0.0.5', 'https://192.168.1.1', 'https://172.16.0.1', 'https://169.254.169.254', 'https://127.0.0.1', 'https://127.1', 'https://2130706433',
    'https://0x7f.0.0.1', 'https://[::1]', 'https://[::ffff:7f00:1]', 'https://[fd00::1]', 'https://[fe80::1]', 'https://100.64.0.1', 'https://0.0.0.0',
    'https://localhost', 'https://intranet', 'https://metadata.google.internal', 'https://printer.local', 'https://localhost.', 'http://voice.example.com', 'ftp://voice.example.com',
    'https://user@voice.example.com', 'https://voice.example.com/?a=1'];
  for (const url of blocked) it(`refuses ${url}`, () => expect(validVoiceBaseUrl(url)).toBe(false));
  for (const url of ['https://voice.example.com', 'https://voice.example.com:8443/base', 'https://203.0.113.9.example.org', 'https://8.8.8.8']) {
    it(`accepts ${url}`, () => expect(validVoiceBaseUrl(url)).toBe(true));
  }
  it('isBlockedAddress covers mapped, NAT64 and 6to4 forms of a private address', () => {
    expect(isBlockedAddress('::ffff:10.0.0.1')).toBe(true);
    expect(isBlockedAddress('64:ff9b::a00:1')).toBe(true);
    expect(isBlockedAddress('2002:a00:1::')).toBe(true);
    expect(isBlockedAddress('2606:4700:4700::1111')).toBe(false);
    expect(isBlockedAddress('93.184.216.34')).toBe(false);
  });
  it('plain http to localhost is not accepted when NODE_ENV is production', () => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(validVoiceBaseUrl('http://localhost:4000')).toBe(false);
      expect(validVoiceBaseUrl('http://127.0.0.1:4000')).toBe(false);
    } finally {
      process.env.NODE_ENV = before;
    }
  });
  it('guardedFetch refuses a private address without opening a connection', async () => {
    await expect(guardedFetch('https://169.254.169.254/latest/meta-data')).rejects.toThrow(/not allowed/i);
    await expect(guardedFetch('http://10.0.0.1/')).rejects.toThrow(/not allowed/i);
  });
});

describe('guardedFetch against a local mock platform', () => {
  let server: http.Server;
  let base = '';
  const hits: string[] = [];
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits.push(`${req.method} ${req.url}`);
      if (req.url?.endsWith('/calls/redir')) { res.writeHead(302, { Location: '/api/v1/integrations/crm/calls/elsewhere' }); res.end(); return; }
      if (req.url?.endsWith('/calls/hang')) return; // never answers
      if (req.url?.endsWith('/calls') && req.method === 'POST') { res.writeHead(200, { 'content-type': 'application/json' }); res.write('{"callId":'); return; } // headers, then silence
      if (req.url?.endsWith('/calls/echo')) {
        let raw = '';
        req.on('data', (c) => { raw += c; });
        req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ auth: req.headers.authorization, ctype: req.headers['content-type'], len: req.headers['content-length'], raw, callId: 'c1', status: 'DIALING' })); });
        return;
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end('{"callId":"x","status":"DIALING"}');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    base = `http://127.0.0.1:${(server.address() as any).port}`;
  });
  afterAll(async () => {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  });

  it('sends the key header and JSON body exactly once and returns the typed result', async () => {
    const c = createVoiceClient({ baseUrl: base, apiKey: KEY, timeoutMs: 1000 });
    hits.length = 0;
    const out: any = await c.getCall('echo');
    expect(out.auth).toBe(`Bearer ${KEY}`);
    expect(hits).toEqual(['GET /api/v1/integrations/crm/calls/echo']);
  });
  it('a redirect is not followed and is reported as an HTTP error (the key is never sent elsewhere)', async () => {
    const c = createVoiceClient({ baseUrl: base, apiKey: KEY, timeoutMs: 1000 });
    hits.length = 0;
    await expect(c.getCall('redir')).rejects.toMatchObject({ kind: 'HTTP', status: 302 });
    expect(hits).toEqual(['GET /api/v1/integrations/crm/calls/redir']);
  });
  it('a platform that never answers is cut off by the timeout and tried twice only', async () => {
    const c = createVoiceClient({ baseUrl: base, apiKey: KEY, timeoutMs: 150 });
    hits.length = 0;
    await expect(c.getCall('hang')).rejects.toMatchObject({ kind: 'NETWORK' });
    expect(hits).toHaveLength(2);
  });
  it('C2-BUG-1 (real sender): a platform that sends headers and then stops is cut off by the timeout', async () => {
    const c = createVoiceClient({ baseUrl: base, apiKey: KEY, timeoutMs: 150 });
    const outcome = await Promise.race([c.startCall(req).then(() => 'resolved', () => 'rejected'), new Promise((r) => setTimeout(() => r('HUNG'), 1500))]);
    expect(outcome).toBe('rejected');
  }, 5000);
  it('a closed port is a NETWORK error with the key nowhere in it', async () => {
    const c = createVoiceClient({ baseUrl: 'http://127.0.0.1:1', apiKey: KEY, timeoutMs: 500 });
    const err: any = await c.getCall('x').catch((e) => e);
    expect(err).toMatchObject({ kind: 'NETWORK' });
    expect(JSON.stringify(err) + err.message + (err.stack || '')).not.toContain(KEY);
  });
  it('a POST body with non-ASCII text is sent with the right content-length', async () => {
    const out: any = await (async () => {
      const r = await guardedFetch(`${base}/api/v1/integrations/crm/calls/echo`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer k' }, body: JSON.stringify({ name: 'Zoë 日本' }) });
      return r.json();
    })();
    expect(out.len).toBe(String(Buffer.byteLength(JSON.stringify({ name: 'Zoë 日本' }))));
    expect(JSON.parse(out.raw).name).toBe('Zoë 日本');
  });
});
