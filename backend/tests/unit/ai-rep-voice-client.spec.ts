import { createVoiceClient, validVoiceBaseUrl, VoiceError, VoiceStartCallRequest } from '../../src/modules/ai-rep/voice/voice-client';
import { leadCallNumber, singleZoneForCountry, toE164 } from '../../src/modules/ai-rep/voice/phone';

const KEY = 'test-key-not-real';
const request: VoiceStartCallRequest = {
  idempotencyKey: 'enr1:attempt-1',
  externalLeadId: 'lead1',
  to: '+14165550123',
  lead: { name: 'Priya Shah' },
  agentId: 'agent1',
  context: { product: 'Website', pitch: 'We build sites', callToAction: 'a 15-minute call' },
};

const reply = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function client(fetchImpl: jest.Mock, timeoutMs?: number) {
  return createVoiceClient({ baseUrl: 'https://voice.example.com/', apiKey: KEY, fetchImpl: fetchImpl as never, timeoutMs });
}

describe('voice client (C2)', () => {
  it('startCall posts to the contract path with the bearer key and returns the call id', async () => {
    const f = jest.fn().mockResolvedValue(reply(200, { callId: 'c1', status: 'DIALING' }));
    await expect(client(f).startCall(request)).resolves.toEqual({ callId: 'c1', status: 'DIALING' });
    const [url, init] = f.mock.calls[0];
    expect(url).toBe('https://voice.example.com/api/v1/integrations/crm/calls');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(JSON.parse(init.body).idempotencyKey).toBe('enr1:attempt-1');
  });

  it.each([
    // 409 and 422 without a `code` are not a do-not-call or a calling-hours answer: the code decides.
    [409, 'HTTP'],
    [422, 'HTTP'],
    [400, 'HTTP'],
    [429, 'BUSY'],
    [402, 'USAGE_LIMIT'],
    [500, 'HTTP'],
  ])('maps HTTP %i to a typed %s error and does not retry', async (status, kind) => {
    const f = jest.fn().mockResolvedValue(reply(status, { message: 'nope' }));
    await expect(client(f).startCall(request)).rejects.toMatchObject({ name: 'VoiceError', kind, status });
    expect(f).toHaveBeenCalledTimes(1);
  });

  it.each([
    [422, 'NO_PHONE_NUMBER', 'NO_PHONE_NUMBER'],
    [422, 'OUTSIDE_CALLING_HOURS', 'OUTSIDE_CALLING_HOURS'],
    [404, 'AGENT_NOT_FOUND', 'AGENT_NOT_FOUND'],
    [409, 'DO_NOT_CALL', 'DO_NOT_CALL'],
    [404, 'CALL_NOT_FOUND', 'CALL_NOT_FOUND'],
    [409, 'IDEMPOTENCY_MISMATCH', 'IDEMPOTENCY_MISMATCH'],
    [409, 'SOMETHING_NEW', 'HTTP'],
  ])('reads the platform error code: %i %s gives %s', async (status, code, kind) => {
    const f = jest.fn().mockResolvedValue(reply(status, { statusCode: status, code, message: 'm' }));
    await expect(client(f).startCall(request)).rejects.toMatchObject({ kind, code });
  });

  it('retries once on a network error, then succeeds', async () => {
    const f = jest.fn().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValueOnce(reply(200, { callId: 'c2', status: 'DIALING' }));
    await expect(client(f).startCall(request)).resolves.toMatchObject({ callId: 'c2' });
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('gives up after one retry with a NETWORK error that never contains the key', async () => {
    const f = jest.fn().mockRejectedValue(new TypeError(`fetch failed Bearer ${KEY}`));
    const error = await client(f).startCall(request).catch((e) => e);
    expect(error).toBeInstanceOf(VoiceError);
    expect(error.kind).toBe('NETWORK');
    expect(error.message).not.toContain(KEY);
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('times out after the configured time (aborts the request) and retries once', async () => {
    const f = jest.fn((_url: string, init: { signal: AbortSignal }) =>
      new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))),
    );
    const error = await client(f as never, 20).getCall('c1').catch((e) => e);
    expect(error.kind).toBe('NETWORK');
    expect(f).toHaveBeenCalledTimes(2);
  });

  it('rejects an answer without a call id', async () => {
    await expect(client(jest.fn().mockResolvedValue(reply(200, {}))).startCall(request)).rejects.toMatchObject({ kind: 'HTTP' });
  });

  it('getCall, cancelCall, addDoNotCall and health use the contract paths', async () => {
    const f = jest.fn().mockResolvedValue(reply(200, { callId: 'c/1', status: 'COMPLETED' }));
    const c = client(f);
    await c.getCall('c/1');
    await c.cancelCall('c1');
    await c.addDoNotCall(['+14165550123'], 'DO_NOT_CALL');
    await c.health();
    expect(f.mock.calls.map(([u, i]) => `${i.method} ${u.replace('https://voice.example.com/api/v1/integrations/crm', '')}`)).toEqual([
      'GET /calls/c%2F1',
      'POST /calls/c1/cancel',
      'PUT /do-not-call',
      'GET /health',
    ]);
    expect(JSON.parse(f.mock.calls[2][1].body)).toEqual({ numbers: ['+14165550123'], reason: 'DO_NOT_CALL' });
  });

  it('streamRecording returns a readable stream and passes Range through', async () => {
    const f = jest.fn().mockResolvedValue(new Response('audio-bytes', { status: 206, headers: { 'content-type': 'audio/mpeg', 'content-range': 'bytes 0-10/20' } }));
    const out = await client(f).streamRecording('c1', 'bytes=0-10');
    expect(f.mock.calls[0][1].headers.Range).toBe('bytes=0-10');
    expect(out.status).toBe(206);
    expect(out.contentType).toBe('audio/mpeg');
    const chunks: Buffer[] = [];
    for await (const chunk of out.stream) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString()).toBe('audio-bytes');
  });

  it('streamRecording throws a typed error on 404', async () => {
    await expect(client(jest.fn().mockResolvedValue(reply(404))).streamRecording('c1')).rejects.toMatchObject({ kind: 'HTTP', status: 404 });
  });

  it('accepts https addresses and local http only', () => {
    expect(validVoiceBaseUrl('https://voice.example.com')).toBe(true);
    expect(validVoiceBaseUrl('http://localhost:4000')).toBe(true);
    expect(validVoiceBaseUrl('http://voice.example.com')).toBe(false);
    expect(validVoiceBaseUrl('https://user:pw@voice.example.com')).toBe(false);
    expect(validVoiceBaseUrl('nonsense')).toBe(false);
  });
});

describe('phone normalisation (C2)', () => {
  it.each([
    ['+1 (416) 555-0123', undefined, '+14165550123'],
    ['416-555-0123', 'Canada', '+14165550123'],
    ['(212) 555 0100', 'United States', '+12125550100'],
    ['1 416 555 0123', 'CA', '+14165550123'],
    ['0044 20 7946 0958', undefined, '+442079460958'],
    ['020 7946 0958', 'UK', '+442079460958'],
    ['98765 43210', 'India', '+919876543210'],
    ['416-555-0123 ext 22', 'Canada', '+14165550123'],
  ])('normalises %s (%s) to %s', (raw, country, expected) => {
    expect(toE164(raw, country)).toBe(expected);
  });

  it.each([
    ['', 'Canada'],
    [null, 'Canada'],
    ['555-0123', 'Canada'],
    ['416-555-0123', undefined],
    ['416-555-0123', 'Atlantis'],
    ['016-555-0123', 'Canada'],
    ['+12', undefined],
    ['abc', 'Canada'],
  ])('cannot normalise %s (%s)', (raw, country) => {
    expect(toE164(raw as string | null, country)).toBeNull();
  });

  it('leadCallNumber uses phone first, then mobileNo', () => {
    expect(leadCallNumber({ phone: '416-555-0123', mobileNo: '647-555-0100', country: 'Canada' })).toEqual({ number: '+14165550123', field: 'phone' });
    expect(leadCallNumber({ phone: 'bad', mobileNo: '647-555-0100', country: 'Canada' })).toEqual({ number: '+16475550100', field: 'mobileNo' });
    expect(leadCallNumber({ phone: null, mobileNo: null })).toBeNull();
  });

  it('finds a single timezone only for single-zone countries', () => {
    expect(singleZoneForCountry('India')).toBe('Asia/Kolkata');
    expect(singleZoneForCountry('Canada')).toBeNull();
    expect(singleZoneForCountry('United States')).toBeNull();
    expect(singleZoneForCountry(null)).toBeNull();
  });
});
