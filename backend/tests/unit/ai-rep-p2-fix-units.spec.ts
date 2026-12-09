// Fixer tests (Phase 2): pieces that need no database. Typed errors by code, timezone names,
// phone trunk zeros, a stalled body, and a hung enrollment that must not freeze the worker.
const findMany = jest.fn();
/**
 * A tick reads twice: the due rows first, then the reply checks. The candidates come back from the first read only,
 * so each row is offered once.
 */
const candidatesOf = (rows: unknown) => {
  let n = 0;
  findMany.mockImplementation(async () => (n++ % 2 === 0 ? rows : []));
};
const updateMany = jest.fn();
const processEnrollment = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: { aiRepEnrollment: { findMany: (...a: unknown[]) => findMany(...a), updateMany: (...a: unknown[]) => updateMany(...a) } },
}));
jest.mock('../../src/modules/ai-rep/ai-rep.engine', () => ({ processEnrollment: (...a: unknown[]) => processEnrollment(...a) }));

import { createVoiceClient, VoiceError } from '../../src/modules/ai-rep/voice/voice-client';
import { toE164 } from '../../src/modules/ai-rep/voice/phone';
import { callTimeZone, validRegionZone } from '../../src/modules/ai-rep/ai-rep.guard';
import { runTick } from '../../src/modules/ai-rep/ai-rep.worker';

const KEY = 'zk_fix_secret_key_123';
const req = {
  idempotencyKey: 'e:attempt-1', externalLeadId: 'l1', to: '+14165550123', lead: { name: 'A' }, agentId: 'a1',
  context: { product: 'P', pitch: 'x', callToAction: 'c' },
};
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const client = (fetchImpl: unknown, timeoutMs = 100) => createVoiceClient({ baseUrl: 'https://voice.example', apiKey: KEY, timeoutMs, fetchImpl: fetchImpl as typeof fetch });

describe('b. errors are typed by the code in the body, never by the status alone', () => {
  const cases: Array<[number, Record<string, unknown>, string]> = [
    [409, { code: 'DO_NOT_CALL' }, 'DO_NOT_CALL'],
    [422, { code: 'OUTSIDE_CALLING_HOURS' }, 'OUTSIDE_CALLING_HOURS'],
    [422, { code: 'NO_PHONE_NUMBER' }, 'NO_PHONE_NUMBER'],
    [429, { code: 'BUSY' }, 'BUSY'],
    [402, { code: 'USAGE_LIMIT' }, 'USAGE_LIMIT'],
    [404, { code: 'AGENT_NOT_FOUND' }, 'AGENT_NOT_FOUND'],
    [409, { code: 'IDEMPOTENCY_MISMATCH' }, 'IDEMPOTENCY_MISMATCH'],
    [409, { code: 'CALL_FINISHED' }, 'CALL_FINISHED'],
    [404, { code: 'CALL_NOT_FOUND' }, 'CALL_NOT_FOUND'],
    [404, { code: 'RECORDING_NOT_AVAILABLE' }, 'RECORDING_NOT_AVAILABLE'],
    // Unknown code or no code: a plain HTTP error, never a suppression or an hours answer.
    [409, { code: 'SOMETHING_NEW', message: 'new rule' }, 'HTTP'],
    [409, { message: 'conflict' }, 'HTTP'],
    [422, { message: 'unprocessable' }, 'HTTP'],
    [422, { code: 'ANOTHER_ONE' }, 'HTTP'],
    [400, { message: ['to must be E.164'] }, 'HTTP'],
  ];
  for (const [status, body, kind] of cases) {
    it(`${status} ${JSON.stringify(body)} -> ${kind}`, async () => {
      const f = jest.fn().mockResolvedValue(json(status, { statusCode: status, ...body }));
      await expect(client(f).startCall(req)).rejects.toMatchObject({ name: 'VoiceError', kind, status });
      expect(f).toHaveBeenCalledTimes(1);
    });
  }
  it('the platform message is kept for the log, with the key and bearer tokens removed', async () => {
    const f = jest.fn().mockResolvedValue(json(400, { statusCode: 400, message: `bad request Bearer ${KEY} and ${KEY} again` }));
    const err = (await client(f).startCall(req).catch((e) => e)) as VoiceError;
    expect(err.message).toContain('bad request');
    expect(err.message).not.toContain(KEY);
  });
});

describe('C2-BUG-1 / C2-BUG-2: one timeout for the whole answer, typed non-JSON', () => {
  it('a body that stalls is a NETWORK error after the timeout, tried twice (same key), for getCall too', async () => {
    const stalled = () => new Response(new ReadableStream({ start() { /* never ends */ } }), { status: 200 });
    const f = jest.fn().mockImplementation(async () => stalled());
    const err = (await client(f, 40).getCall('c1').catch((e) => e)) as VoiceError;
    expect(err).toMatchObject({ kind: 'NETWORK' });
    expect(f).toHaveBeenCalledTimes(2);
  }, 5000);
  it('an error body that stalls is cut off too', async () => {
    const f = jest.fn().mockImplementation(async () => new Response(new ReadableStream({ start() { /* never */ } }), { status: 500 }));
    await expect(client(f, 40).startCall(req)).rejects.toMatchObject({ kind: 'NETWORK' });
  }, 5000);
  it('a 200 with a body that is not JSON is a VoiceError HTTP, not a SyntaxError', async () => {
    const err = (await client(jest.fn().mockResolvedValue(new Response('<html>', { status: 200 }))).getCall('c1').catch((e) => e)) as VoiceError;
    expect(err).toBeInstanceOf(VoiceError);
    expect(err.kind).toBe('HTTP');
  });
  it('a recording stream is only timed until its headers arrive', async () => {
    const audio = new Response(new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1, 2, 3])); } }), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    const out = await client(jest.fn().mockResolvedValue(audio), 40).streamRecording('c1');
    expect(out.status).toBe(200);
    await new Promise((r) => setTimeout(r, 120)); // longer than the timeout: the stream is not cut
    out.stream.destroy();
  });
});

describe('C2-BUG-3 / C2-BUG-4: phone numbers', () => {
  const ok: Array<[string, string | null, string]> = [
    ['+44 (0)20 7946 0958', null, '+442079460958'],
    ['+44 (0) 7911 123456', null, '+447911123456'],
    ['+44 020 7946 0958', null, '+442079460958'],
    ['0044 (0)20 7946 0958', null, '+442079460958'],
    ['+91 98765 43210', null, '+919876543210'],
    ['+49 30 12345678', null, '+493012345678'],
    ['+1 (416) 555-0123', null, '+14165550123'],
  ];
  for (const [raw, country, want] of ok) it(`"${raw}" -> ${want}`, () => expect(toE164(raw, country)).toBe(want));
  for (const raw of ['+1 416 555', '+1 416 555 012', '+1 416 555 01234', '+44 20', '+4412', '+999 1234']) {
    it(`"${raw}" is not dialable`, () => expect(toE164(raw, null)).toBeNull());
  }
});

describe('e. only IANA region names decide calling hours', () => {
  for (const name of ['America/Toronto', 'Asia/Kolkata', 'Europe/London', 'America/Argentina/Buenos_Aires', 'Pacific/Auckland']) {
    it(`accepts ${name}`, () => expect(validRegionZone(name)).toBe(name));
  }
  for (const name of ['EST', 'PST', 'GMT', 'UTC', 'GMT+5', 'UTC+05:30', 'Etc/GMT+5', 'US/Eastern', 'EST5EDT', '+05:30', 'Mars/Phobos', '', ' ', 'Toronto']) {
    it(`"${name}" counts as no timezone`, () => expect(validRegionZone(name)).toBeNull());
  }
  it('callTimeZone falls back to the single-zone country, else null', () => {
    expect(callTimeZone({ timezone: 'EST', country: 'India' })).toBe('Asia/Kolkata');
    expect(callTimeZone({ timezone: 'EST', country: 'Canada' })).toBeNull();
    expect(callTimeZone({ timezone: 'America/Toronto', country: null })).toBe('America/Toronto');
  });
});

describe('C2-BUG-1 (worker): a hung or throwing enrollment never leaves the tick stuck', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    updateMany.mockResolvedValue({ count: 1 });
  });
  afterEach(() => jest.useRealTimers());

  it('a hung enrollment is let go after its time limit, the next one runs, and the next tick is not blocked', async () => {
    jest.useFakeTimers();
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    processEnrollment.mockImplementation((id: string) => (id === 'e1' ? new Promise(() => undefined) : Promise.resolve({ outcome: 'sent' })));
    const tick = runTick();
    await jest.advanceTimersByTimeAsync(4 * 60 * 1000 + 10);
    expect(await tick).toBe(1); // e2 processed, e1 abandoned
    expect(processEnrollment).toHaveBeenCalledWith('e2', expect.any(Date));
    findMany.mockResolvedValue([]);
    await runTick();
    expect(findMany).toHaveBeenCalledTimes(4); // the second tick really ran (two reads per tick)
  });

  it('a tick whose query never returns is replaced by a new one after 15 minutes', async () => {
    jest.useFakeTimers();
    findMany.mockImplementationOnce(() => new Promise(() => undefined));
    void runTick();
    await jest.advanceTimersByTimeAsync(60_000);
    findMany.mockResolvedValue([]);
    expect(await runTick()).toBe(0);
    expect(findMany).toHaveBeenCalledTimes(1); // still treated as running
    await jest.advanceTimersByTimeAsync(15 * 60_000);
    expect(await runTick()).toBe(0);
    expect(findMany).toHaveBeenCalledTimes(3); // the hung read, then the replacing tick's two reads
  });

  it('an enrollment that throws does not leave the flag set', async () => {
    candidatesOf([{ id: 'e-throws', tenantId: 't1' }]);
    processEnrollment.mockRejectedValueOnce(new Error('boom'));
    expect(await runTick()).toBe(0);
    processEnrollment.mockResolvedValue({ outcome: 'sent' });
    expect(await runTick()).toBe(1);
  });
});
