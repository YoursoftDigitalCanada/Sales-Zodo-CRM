const upsert = jest.fn();
const findUnique = jest.fn();
jest.mock('../../src/config/database', () => ({
  prisma: { aiRepVoiceConnection: { findUnique: (...a: unknown[]) => findUnique(...a), upsert: (...a: unknown[]) => upsert(...a) } },
}));

import { decryptSecret } from '../../src/common/utils/secret-crypto';
import { getConnectionStatus, getVoiceClient, saveConnection } from '../../src/modules/ai-rep/voice/voice-connection';

const KEY = 'unit-test-api-key';
const SECRET = 'unit-test-webhook-secret';

beforeEach(() => {
  jest.resetAllMocks();
});

describe('voice connection storage (C2)', () => {
  it('stores the key and the webhook secret encrypted, never in plain text', async () => {
    findUnique.mockResolvedValue(null);
    await saveConnection('t1', { baseUrl: 'https://voice.example.com/', apiKey: KEY, webhookSecret: SECRET });
    const create = upsert.mock.calls[0][0].create;
    expect(create.tenantId).toBe('t1');
    expect(create.baseUrl).toBe('https://voice.example.com');
    expect(create.apiKeyEncrypted).toMatch(/^enc:/);
    expect(create.apiKeyEncrypted).not.toContain(KEY);
    expect(decryptSecret(create.apiKeyEncrypted)).toBe(KEY);
    expect(decryptSecret(create.webhookSecretEncrypted)).toBe(SECRET);
  });

  it('needs both secrets the first time and rejects a non-https address', async () => {
    findUnique.mockResolvedValue(null);
    await expect(saveConnection('t1', { baseUrl: 'https://voice.example.com', apiKey: KEY })).rejects.toThrow(/both are needed/);
    await expect(saveConnection('t1', { baseUrl: 'http://voice.example.com', apiKey: KEY, webhookSecret: SECRET })).rejects.toThrow(/https/);
    expect(upsert).not.toHaveBeenCalled();
  });

  it('keeps the stored secrets when an update leaves them out', async () => {
    findUnique.mockResolvedValue({ baseUrl: 'https://voice.example.com', apiKeyEncrypted: 'enc:x', webhookSecretEncrypted: 'enc:y', enabled: true, failureCount: 0 });
    await saveConnection('t1', { baseUrl: 'https://voice.example.com', enabled: false });
    const update = upsert.mock.calls[0][0].update;
    expect(update).toEqual({ baseUrl: 'https://voice.example.com', enabled: false });
  });

  it('the status never carries a secret', async () => {
    findUnique.mockResolvedValue({
      baseUrl: 'https://voice.example.com', apiKeyEncrypted: 'enc:a:b:c', webhookSecretEncrypted: 'enc:d:e:f', enabled: true, failureCount: 1, lastError: null, lastOkAt: null,
    });
    const status = await getConnectionStatus('t1');
    expect(JSON.stringify(status)).not.toMatch(/enc:/);
    expect(status).toMatchObject({ connected: true, hasApiKey: true, hasWebhookSecret: true });
  });

  it('getVoiceClient is null with no connection or when it is switched off', async () => {
    findUnique.mockResolvedValueOnce(null);
    expect(await getVoiceClient('t1')).toBeNull();
    findUnique.mockResolvedValueOnce({ enabled: false, apiKeyEncrypted: 'enc:x', baseUrl: 'https://v.example.com' });
    expect(await getVoiceClient('t1')).toBeNull();
  });
});
