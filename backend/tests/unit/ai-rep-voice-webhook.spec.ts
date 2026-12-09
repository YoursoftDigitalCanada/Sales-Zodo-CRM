const getWebhookSecret = jest.fn();
const eventCreate = jest.fn();
const eventDelete = jest.fn();
const callFindFirst = jest.fn();
const applyCallResult = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepWebhookEvent: { create: (...a: unknown[]) => eventCreate(...a), deleteMany: (...a: unknown[]) => eventDelete(...a) },
    aiRepCall: { findFirst: (...a: unknown[]) => callFindFirst(...a) },
  },
}));
jest.mock('../../src/modules/ai-rep/voice/voice-connection', () => ({ getWebhookSecret: (...a: unknown[]) => getWebhookSecret(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.call-results', () => ({ applyCallResult: (...a: unknown[]) => applyCallResult(...a) }));

import express from 'express';
import http from 'http';
import { AddressInfo } from 'net';
import { processVoiceEvent, signVoiceEvent, verifyVoiceSignature } from '../../src/modules/ai-rep/voice/voice-webhook';
import { voiceEventsPublicRoutes } from '../../src/modules/ai-rep/voice/voice-events.public-routes';

const SECRET = 'unit-test-webhook-secret';
const TENANT = 'tenant-1';
const nowSeconds = () => Math.floor(Date.now() / 1000);

const event = (over: Record<string, unknown> = {}) => ({
  id: 'evt_1', type: 'call.summarized', callId: 'plat1', externalLeadId: 'lead1', idempotencyKey: 'en1:attempt-1', status: 'COMPLETED',
  durationSeconds: 143, salesOutcome: 'INTERESTED', callbackAt: null, summary: 'Interested', nextAction: 'Send quote', sentiment: 'positive',
  transcript: [{ speaker: 'agent', text: 'Hi', at: 1 }], hasRecording: true, ...over,
});

let server: http.Server;
let base = '';

beforeAll(async () => {
  const app = express();
  // Same order as app.ts: this path raw first, then the JSON parser (which must leave it alone).
  app.use('/api/v1/public/ai-rep/voice-events', express.raw({ type: () => true, limit: '2mb' }));
  app.use(express.json());
  app.use('/api/v1/public', voiceEventsPublicRoutes);
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/public/ai-rep/voice-events`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function post(tenant: string, body: string, headers: Record<string, string> = {}) {
  const res = await fetch(`${base}/${tenant}`, { method: 'POST', body, headers: { 'content-type': 'application/json', ...headers } });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}
const signed = (body: string, t = nowSeconds(), secret = SECRET) => ({ 'x-agent-signature': signVoiceEvent(secret, t, body) });
const settle = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  for (const fn of [getWebhookSecret, eventCreate, eventDelete, callFindFirst, applyCallResult]) fn.mockReset();
  getWebhookSecret.mockResolvedValue(SECRET);
  eventCreate.mockResolvedValue({});
  eventDelete.mockResolvedValue({ count: 1 });
  callFindFirst.mockResolvedValue({ id: 'call1', platformCallId: 'plat1' });
  applyCallResult.mockResolvedValue({ acted: true });
});

describe('signature check (C5)', () => {
  const body = JSON.stringify(event());
  it('accepts a correct signature', () => {
    expect(verifyVoiceSignature(SECRET, signVoiceEvent(SECRET, nowSeconds(), body), body)).toBe('ok');
  });
  it('rejects a wrong secret, a changed body, and a malformed or missing header', () => {
    expect(verifyVoiceSignature(SECRET, signVoiceEvent('other-secret', nowSeconds(), body), body)).toBe('mismatch');
    expect(verifyVoiceSignature(SECRET, signVoiceEvent(SECRET, nowSeconds(), body), body + ' ')).toBe('mismatch');
    expect(verifyVoiceSignature(SECRET, 't=abc,v1=00', body)).toBe('malformed');
    expect(verifyVoiceSignature(SECRET, `t=${nowSeconds()}`, body)).toBe('malformed');
    expect(verifyVoiceSignature(SECRET, `t=${nowSeconds()},v1=short`, body)).toBe('mismatch');
    expect(verifyVoiceSignature(SECRET, undefined, body)).toBe('missing');
    expect(verifyVoiceSignature('', signVoiceEvent(SECRET, nowSeconds(), body), body)).toBe('missing');
  });
  it('rejects a timestamp more than 5 minutes old or in the future, accepts one just inside', () => {
    const now = Date.now();
    const at = (s: number) => signVoiceEvent(SECRET, Math.floor(now / 1000) + s, body);
    expect(verifyVoiceSignature(SECRET, at(-301), body, now)).toBe('expired');
    expect(verifyVoiceSignature(SECRET, at(301), body, now)).toBe('expired');
    expect(verifyVoiceSignature(SECRET, at(-299), body, now)).toBe('ok');
  });
  it('accepts any of several v1 values (secret rotation)', () => {
    const t = nowSeconds();
    const good = signVoiceEvent(SECRET, t, body).split('v1=')[1];
    expect(verifyVoiceSignature(SECRET, `t=${t},v1=${'0'.repeat(64)},v1=${good}`, body)).toBe('ok');
  });
});

describe('POST /public/ai-rep/voice-events/:tenantId (C5)', () => {
  it('rejects a bad signature with 401 and touches nothing', async () => {
    const body = JSON.stringify(event());
    const r = await post(TENANT, body, signed(body, nowSeconds(), 'wrong'));
    expect(r.status).toBe(401);
    expect(eventCreate).not.toHaveBeenCalled();
    expect(applyCallResult).not.toHaveBeenCalled();
  });

  it('rejects an old timestamp with 401', async () => {
    const body = JSON.stringify(event());
    const r = await post(TENANT, body, signed(body, nowSeconds() - 600));
    expect(r.status).toBe(401);
    expect(eventCreate).not.toHaveBeenCalled();
  });

  it('answers the same 401 for a tenant with no connection (nothing to probe)', async () => {
    getWebhookSecret.mockResolvedValue('');
    const body = JSON.stringify(event());
    expect((await post(TENANT, body, signed(body))).status).toBe(401);
    expect((await post(TENANT, body)).status).toBe(401);
  });

  it('reads the secret of the tenant in the URL only', async () => {
    const body = JSON.stringify(event());
    await post(TENANT, body, signed(body));
    expect(getWebhookSecret).toHaveBeenCalledWith(TENANT);
    expect((await post('bad tenant!', body, signed(body))).status).toBe(404);
  });

  it('verifies the exact bytes that were signed (whitespace and key order are kept)', async () => {
    const body = `{ "id":"evt_9",  "type":"call.finished","callId":"plat1","status":"NO_ANSWER" }`;
    const r = await post(TENANT, body, signed(body));
    expect(r.status).toBe(200);
  });

  it('rejects a body that is not an event with 400, after the signature is checked', async () => {
    const bad = '{"nope":true}';
    expect((await post(TENANT, bad, signed(bad))).status).toBe(400);
    const notJson = 'not json';
    expect((await post(TENANT, notJson, signed(notJson))).status).toBe(400);
    expect(eventCreate).not.toHaveBeenCalled();
  });

  it('a good event: 200 at once, the id is recorded for the tenant, the result is applied afterwards', async () => {
    const body = JSON.stringify(event());
    const r = await post(TENANT, body, signed(body));
    expect(r).toEqual({ status: 200, json: { success: true } });
    expect(eventCreate).toHaveBeenCalledWith({ data: { id: 'evt_1', tenantId: TENANT } });
    await settle();
    expect(callFindFirst.mock.calls[0][0].where).toMatchObject({ tenantId: TENANT, OR: [{ platformCallId: 'plat1' }, { idempotencyKey: 'en1:attempt-1' }] });
    expect(applyCallResult).toHaveBeenCalledTimes(1);
    expect(applyCallResult.mock.calls[0].slice(0, 2)).toEqual([TENANT, 'call1']);
    expect(applyCallResult.mock.calls[0][2]).toMatchObject({ type: 'call.summarized', status: 'COMPLETED', salesOutcome: 'INTERESTED', durationSeconds: 143, hasRecording: true });
  });

  it('a duplicate event id is answered 200 and not handled again', async () => {
    eventCreate.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    const body = JSON.stringify(event());
    const r = await post(TENANT, body, signed(body));
    expect(r).toEqual({ status: 200, json: { success: true, duplicate: true } });
    await settle();
    expect(applyCallResult).not.toHaveBeenCalled();
    expect(callFindFirst).not.toHaveBeenCalled();
  });

  it('a database failure while recording answers 500 so the platform retries', async () => {
    eventCreate.mockRejectedValue(new Error('db down'));
    const body = JSON.stringify(event());
    expect((await post(TENANT, body, signed(body))).status).toBe(500);
    expect(applyCallResult).not.toHaveBeenCalled();
  });

  it('a failure while applying forgets the event id so a retry is processed', async () => {
    applyCallResult.mockRejectedValue(new Error('boom'));
    const body = JSON.stringify(event());
    expect((await post(TENANT, body, signed(body))).status).toBe(200);
    await settle();
    await settle();
    expect(eventDelete).toHaveBeenCalledWith({ where: { id: 'evt_1', tenantId: TENANT } });
  });
});

describe('processVoiceEvent (C5)', () => {
  it('ignores event types it does not act on and calls it cannot find in this tenant', async () => {
    expect(await processVoiceEvent(TENANT, event({ type: 'call.started' }) as never)).toMatchObject({ handled: false, reason: 'unhandled type' });
    callFindFirst.mockResolvedValue(null);
    expect(await processVoiceEvent(TENANT, event() as never)).toMatchObject({ handled: false, reason: 'unknown call' });
    expect(applyCallResult).not.toHaveBeenCalled();
  });

  it('finds the call by idempotency key when the platform call id is not stored yet', async () => {
    await processVoiceEvent(TENANT, event({ callId: 'new-id' }) as never);
    expect(callFindFirst.mock.calls[0][0].where.OR).toContainEqual({ idempotencyKey: 'en1:attempt-1' });
  });
});
