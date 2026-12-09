import { settingsUpdateSchema } from '../../src/modules/ai-rep/ai-rep.settings';

describe('messaging settings validation', () => {
  it('accepts valid values', () => {
    expect(settingsUpdateSchema.safeParse({ smsEnabled: true, whatsappEnabled: false, smsIndiaDltConfirmed: false, requireMessagingConsent: true, messageStart: '09:00', messageEnd: '19:00', maxMessagesPerLeadPerDay: 2, maxMessagesPerDay: 200 }).success).toBe(true);
  });
  it.each([
    [{ messageStart: '9am' }],
    [{ maxMessagesPerLeadPerDay: 0 }],
    [{ maxMessagesPerLeadPerDay: 11 }],
    [{ maxMessagesPerDay: 5001 }],
    [{ smsEnabled: 'yes' }],
    [{ unknownField: true }],
  ])('rejects %j', (body) => {
    expect(settingsUpdateSchema.safeParse(body).success).toBe(false);
  });
});
