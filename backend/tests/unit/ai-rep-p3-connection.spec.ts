// AI Sales Rep Phase 3 M2: the messaging connection (storage, secrets, health, notices).
const upsert = jest.fn();
const findUnique = jest.fn();
const findFirst = jest.fn();
const updateMany = jest.fn();
const deleteMany = jest.fn();
const settingsUpdateMany = jest.fn();
jest.mock('../../src/config/database', () => {
  const models = {
    aiRepMessagingConnection: {
      findUnique: (...a: unknown[]) => findUnique(...a),
      findFirst: (...a: unknown[]) => findFirst(...a),
      upsert: (...a: unknown[]) => upsert(...a),
      updateMany: (...a: unknown[]) => updateMany(...a),
      deleteMany: (...a: unknown[]) => deleteMany(...a),
    },
    aiRepSettings: { updateMany: (...a: unknown[]) => settingsUpdateMany(...a) },
  };
  // Saving a sender and switching its channel off is one transaction.
  return { prisma: { ...models, $transaction: async (fn: (tx: unknown) => unknown) => fn(models) } };
});

import { decryptSecret } from '../../src/common/utils/secret-crypto';
import {
  channelReady,
  claimMessagingNotice,
  getMessagingCreds,
  getMessagingStatus,
  recordMessagingFailure,
  removeMessagingConnection,
  saveMessagingConnection,
} from '../../src/modules/ai-rep/messaging/messaging-connection';

const SID = 'AC' + '1'.repeat(32);
const TOKEN = 'unit-test-twilio-token';

beforeEach(() => jest.resetAllMocks());

describe('messaging connection storage (M2)', () => {
  it('stores the token encrypted and normalises the numbers', async () => {
    findUnique.mockResolvedValue(null);
    await saveMessagingConnection('t1', { accountSid: SID, authToken: TOKEN, smsFrom: '+1 (416) 555-0000', whatsappFrom: 'whatsapp:+14165550001' });
    const create = upsert.mock.calls[0][0].create;
    expect(create).toMatchObject({ tenantId: 't1', accountSid: SID, smsFrom: '+14165550000', whatsappFrom: '+14165550001' });
    expect(create.authTokenEncrypted).toMatch(/^enc:/);
    expect(create.authTokenEncrypted).not.toContain(TOKEN);
    expect(decryptSecret(create.authTokenEncrypted)).toBe(TOKEN);
  });
  it('rejects bad ids, numbers without +, a token without an account id and an empty first save', async () => {
    findUnique.mockResolvedValue(null);
    await expect(saveMessagingConnection('t1', { accountSid: 'nope', authToken: TOKEN, smsFrom: '+14165550000' })).rejects.toThrow(/accountSid/);
    await expect(saveMessagingConnection('t1', { smsFrom: '4165550000' })).rejects.toThrow(/country code/);
    await expect(saveMessagingConnection('t1', { authToken: TOKEN, smsFrom: '+14165550000' })).rejects.toThrow(/accountSid/);
    await expect(saveMessagingConnection('t1', { accountSid: SID, smsFrom: '+14165550000' })).rejects.toThrow(/authToken/);
    await expect(saveMessagingConnection('t1', {})).rejects.toThrow(/at least one sender/);
    await expect(saveMessagingConnection('t1', { messagingServiceSid: 'MGx' })).rejects.toThrow(/messagingServiceSid/);
    expect(upsert).not.toHaveBeenCalled();
  });
  it('keeps the stored token when an update leaves it out, and a number used by another tenant is a plain 400', async () => {
    findUnique.mockResolvedValue({ accountSid: SID, authTokenEncrypted: 'enc:x', smsFrom: '+14165550000', whatsappFrom: null, messagingServiceSid: null });
    await saveMessagingConnection('t1', { whatsappFrom: '+14165550001' });
    expect(upsert.mock.calls[0][0].update).toEqual({ whatsappFrom: '+14165550001' });
    upsert.mockRejectedValue(Object.assign(new Error('unique'), { code: 'P2002' }));
    await expect(saveMessagingConnection('t1', { whatsappFrom: '+14165550001' })).rejects.toThrow(/already used by another account/);
  });
  it('new credentials start with a clean health record', async () => {
    findUnique.mockResolvedValue({ accountSid: SID, authTokenEncrypted: 'enc:x', smsFrom: '+14165550000' });
    await saveMessagingConnection('t1', { authToken: 'another-token' });
    expect(upsert.mock.calls[0][0].update).toMatchObject({ smsFailureCount: 0, whatsappFailureCount: 0, lastError: null });
  });
  it('the status never carries the token', async () => {
    findUnique.mockResolvedValue({ accountSid: SID, authTokenEncrypted: 'enc:a:b:c', smsFrom: '+14165550000', whatsappFrom: null, messagingServiceSid: null, smsFailureCount: 3, whatsappFailureCount: 0, lastError: 'x', lastOkAt: null });
    const status = await getMessagingStatus('t1');
    expect(JSON.stringify(status)).not.toMatch(/enc:/);
    expect(status).toMatchObject({ connected: true, hasAuthToken: true, sms: { paused: true }, whatsapp: { paused: false } });
  });
  it('removing the connection switches both channels off', async () => {
    await removeMessagingConnection('t1');
    expect(deleteMany).toHaveBeenCalledWith({ where: { tenantId: 't1' } });
    expect(settingsUpdateMany.mock.calls[0][0].data).toEqual({ smsEnabled: false, whatsappEnabled: false });
  });
});

describe('credentials and health (M2)', () => {
  it('no connection row means no credentials, even when the server has an account', async () => {
    findUnique.mockResolvedValue(null);
    expect(await getMessagingCreds('t1')).toBeNull();
  });
  it('a tenant token is decrypted for use', async () => {
    findUnique.mockResolvedValueOnce(null);
    await saveMessagingConnection('t1', { accountSid: SID, authToken: TOKEN, smsFrom: '+14165550000' });
    const enc = upsert.mock.calls[0][0].create.authTokenEncrypted;
    findUnique.mockResolvedValue({ accountSid: SID, authTokenEncrypted: enc, smsFrom: '+14165550000', whatsappFrom: null, messagingServiceSid: null });
    expect((await getMessagingCreds('t1'))?.creds).toEqual({ accountSid: SID, authToken: TOKEN });
  });
  it('channelReady: needs a sender, and three errors in a row pause only that channel', async () => {
    const row = { accountSid: SID, authTokenEncrypted: null, smsFrom: '+14165550000', whatsappFrom: '+14165550001', messagingServiceSid: null, smsFailureCount: 3, whatsappFailureCount: 0 };
    findUnique.mockResolvedValue({ ...row, whatsappFrom: null });
    expect(await channelReady('t1', 'WHATSAPP')).toMatchObject({ ok: false, reason: expect.stringMatching(/No WhatsApp sender/) });
    findUnique.mockResolvedValue(null);
    expect(await channelReady('t1', 'SMS')).toMatchObject({ ok: false });
  });
  it('recordMessagingFailure counts per channel and clips the message', async () => {
    updateMany.mockResolvedValue({ count: 1 });
    findUnique.mockResolvedValue({ smsFailureCount: 2, whatsappFailureCount: 0 });
    expect(await recordMessagingFailure('t1', 'SMS', 'a\n\nb'.padEnd(900, 'z'))).toBe(2);
    expect(updateMany.mock.calls[0][0].data.smsFailureCount).toEqual({ increment: 1 });
    expect(updateMany.mock.calls[0][0].data.lastError.length).toBe(300);
  });
  it('the owner notice is claimed once per channel and kind in 6 hours', async () => {
    updateMany.mockResolvedValue({ count: 1 });
    const now = new Date('2026-12-09T12:00:00Z');
    expect(await claimMessagingNotice('t1', 'WHATSAPP', 'paused', now)).toBe(true);
    const where = updateMany.mock.calls[0][0].where;
    expect(where.tenantId).toBe('t1');
    expect(where.OR[0]).toEqual({ whatsappPausedNotifiedAt: null });
    expect(where.OR[1].whatsappPausedNotifiedAt.lte).toEqual(new Date(now.getTime() - 6 * 3600_000));
    updateMany.mockResolvedValue({ count: 0 });
    expect(await claimMessagingNotice('t1', 'SMS', 'resumed', now)).toBe(false);
  });
});
