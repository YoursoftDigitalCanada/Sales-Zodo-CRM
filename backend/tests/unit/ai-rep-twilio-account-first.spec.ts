// Settings > Channels & AI: card 1 (Twilio account) is saved before card 2 (SMS number) can be filled in.
const upsert = jest.fn();
const findUnique = jest.fn();
const checkAccount = jest.fn();
const ownsNumber = jest.fn();
jest.mock('../../src/config/database', () => {
  const models = {
    aiRepMessagingConnection: { findUnique: (...a: unknown[]) => findUnique(...a), upsert: (...a: unknown[]) => upsert(...a) },
    aiRepSettings: { updateMany: jest.fn() },
  };
  return { prisma: { ...models, $transaction: async (fn: (tx: unknown) => unknown) => fn(models) } };
});
jest.mock('../../src/modules/ai-rep/messaging/twilio-messaging', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/messaging/twilio-messaging'),
  checkAccount: (...a: unknown[]) => checkAccount(...a),
  accountOwnsNumber: (...a: unknown[]) => ownsNumber(...a),
}));

import { getMessagingStatus, saveMessagingConnection, verifySendersOwnership } from '../../src/modules/ai-rep/messaging/messaging-connection';
import { TwilioError } from '../../src/modules/ai-rep/messaging/twilio-messaging';

const SID = 'AC' + '1'.repeat(32);
const TOKEN = 'unit-test-twilio-token';
// What the Twilio account card sends when nothing is saved yet.
const card1 = { accountSid: SID, authToken: TOKEN, smsFrom: null, whatsappFrom: null, messagingServiceSid: null };
const verify = { verify: verifySendersOwnership };

beforeEach(() => jest.resetAllMocks());

describe('the Twilio account is saved before any number', () => {
  it('saves the account alone, after Twilio accepted it', async () => {
    findUnique.mockResolvedValue(null);
    await saveMessagingConnection('t1', card1, verify);
    expect(checkAccount).toHaveBeenCalledWith({ accountSid: SID, authToken: TOKEN });
    expect(upsert.mock.calls[0][0].create).toMatchObject({ accountSid: SID, smsFrom: null, whatsappFrom: null, messagingServiceSid: null });
  });

  it('the saved account counts as connected, so the SMS card opens, and the number can then be added', async () => {
    findUnique.mockResolvedValueOnce(null);
    await saveMessagingConnection('t1', card1, verify);
    const row = { ...upsert.mock.calls[0][0].create, smsFailureCount: 0, whatsappFailureCount: 0, lastError: null, lastOkAt: null };
    findUnique.mockResolvedValue(row);
    expect(await getMessagingStatus('t1')).toMatchObject({ connected: true, hasAuthToken: true, smsFrom: null });
    ownsNumber.mockResolvedValue(true);
    await saveMessagingConnection('t1', { accountSid: SID, smsFrom: '+14165550000', whatsappFrom: null, messagingServiceSid: null }, verify);
    expect(ownsNumber).toHaveBeenCalledWith({ accountSid: SID, authToken: TOKEN }, '+14165550000');
    expect(upsert.mock.calls[1][0].update).toMatchObject({ smsFrom: '+14165550000' });
  });

  it('a wrong token is refused in plain words and nothing is saved', async () => {
    findUnique.mockResolvedValue(null);
    checkAccount.mockRejectedValue(new TwilioError('Authenticate', 'ACCOUNT', 20003, 401, true));
    await expect(saveMessagingConnection('t1', card1, verify)).rejects.toThrow(/did not accept the account id and auth token/);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('Twilio not answering saves nothing either', async () => {
    findUnique.mockResolvedValue(null);
    checkAccount.mockRejectedValue(new TwilioError('timeout', 'TRANSIENT', undefined, undefined, false));
    await expect(saveMessagingConnection('t1', card1, verify)).rejects.toThrow(/Nothing was saved/);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('an empty first save is still refused', async () => {
    findUnique.mockResolvedValue(null);
    await expect(saveMessagingConnection('t1', { smsFrom: null }, verify)).rejects.toThrow(/at least one sender/);
  });
});
