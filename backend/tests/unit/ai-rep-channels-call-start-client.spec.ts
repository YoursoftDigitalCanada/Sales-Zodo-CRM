// Channels fix round 2: the call-start answers of the platform are typed (platform mocked, no network).
import { createVoiceClient, VoiceStartCallRequest } from '../../src/modules/ai-rep/voice/voice-client';

const KEY = 'test-key-not-real';
const request: VoiceStartCallRequest = { idempotencyKey: 'enr1:attempt-1', externalLeadId: 'lead1', to: '+14165550123', lead: { name: 'Priya Shah' }, agentId: 'agent1', context: { product: 'Website', pitch: 'We build sites', callToAction: 'a call' } };
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const client = (f: jest.Mock) => createVoiceClient({ baseUrl: 'https://voice.example.com', apiKey: KEY, fetchImpl: f as never });

describe('call start answers (voice client, fix round 2)', () => {
  it('503 CALL_UNCONFIRMED carries the call id and is never retried by the client (a second request would be a second try)', async () => {
    const f = jest.fn().mockResolvedValue(reply(503, { statusCode: 503, code: 'CALL_UNCONFIRMED', message: 'm', details: { callId: 'c-1', status: 'DIALING' } }));
    await expect(client(f).startCall(request)).rejects.toMatchObject({ kind: 'CALL_UNCONFIRMED', status: 503, details: { callId: 'c-1' } });
    expect(f).toHaveBeenCalledTimes(1);
  });
  it('409 CALL_UNCONFIRMED_PENDING carries the call id', async () => {
    const f = jest.fn().mockResolvedValue(reply(409, { code: 'CALL_UNCONFIRMED_PENDING', message: 'm', details: { callId: 'c-2' } }));
    await expect(client(f).startCall(request)).rejects.toMatchObject({ kind: 'CALL_UNCONFIRMED_PENDING', details: { callId: 'c-2' } });
  });
  it('an odd call id in details is dropped, never trusted', async () => {
    const f = jest.fn().mockResolvedValue(reply(503, { code: 'CALL_UNCONFIRMED', details: { callId: '<script>x</script>' } }));
    const e = await client(f).startCall(request).catch((x) => x);
    expect(e.kind).toBe('CALL_UNCONFIRMED');
    expect(e.details).toBeUndefined();
  });
  it('422 TWILIO_ACCOUNT_PROBLEM, 429 RATE_LIMITED and a destination 400 get their own kinds; other 400s stay plain', async () => {
    const kind = async (status: number, body: unknown) => (await client(jest.fn().mockResolvedValue(reply(status, body))).startCall(request).catch((x) => x)).kind;
    expect(await kind(422, { code: 'TWILIO_ACCOUNT_PROBLEM', message: 'suspended' })).toBe('TWILIO_ACCOUNT_PROBLEM');
    expect(await kind(429, { code: 'RATE_LIMITED', message: 'x' })).toBe('RATE_LIMITED');
    expect(await kind(429, { code: 'BUSY', message: 'x' })).toBe('BUSY');
    expect(await kind(400, { code: 'DESTINATION_NOT_ALLOWED', message: 'x' })).toBe('DESTINATION_NOT_ALLOWED');
    expect(await kind(400, { code: 'INVALID_DESTINATION', message: 'x' })).toBe('BAD_DESTINATION');
    expect(await kind(400, { code: 'CALL_REJECTED', message: 'x' })).toBe('HTTP');
    expect(await kind(400, { message: 'The destination number is unverified (trial account)' })).toBe('HTTP'); // words decide nothing
    expect(await kind(400, { message: ['to must be E.164'] })).toBe('HTTP');
  });
});
