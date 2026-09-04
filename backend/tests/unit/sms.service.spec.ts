const createMessage = jest.fn();
const twilioFactory = jest.fn(() => ({ messages: { create: createMessage } }));

jest.mock('twilio', () => ({
  __esModule: true,
  default: twilioFactory,
}));

jest.mock('../../src/config', () => ({
  config: {
    twilio: {
      accountSid: 'AC00000000000000000000000000000000',
      authToken: 'test-token',
      phoneNumber: '+15550001111',
      messagingServiceSid: 'MG00000000000000000000000000000000',
    },
  },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: {
    warn: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
  },
}));

import { normalizeSmsPhone, SmsService } from '../../src/common/services/sms.service';

describe('SmsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    createMessage.mockResolvedValue({ sid: 'SM-test', status: 'queued' });
  });

  it('accepts only normalized E.164 destinations', () => {
    expect(normalizeSmsPhone('+1 (555) 222-3333')).toBe('+15552223333');
    expect(normalizeSmsPhone('555-222-3333')).toBeNull();
    expect(normalizeSmsPhone('+0123')).toBeNull();
  });

  it('uses the configured messaging service without exposing a sender number', async () => {
    const service = new SmsService();
    const result = await service.sendSmsDetailed({
      to: '+15552223333',
      message: 'A lead was assigned to you.',
    });

    expect(createMessage).toHaveBeenCalledWith({
      to: '+15552223333',
      body: 'A lead was assigned to you.',
      messagingServiceSid: 'MG00000000000000000000000000000000',
    });
    expect(result).toEqual({ sent: true, sid: 'SM-test', status: 'queued' });
  });

  it('keeps the legacy helper simulated until a workflow explicitly opts in', async () => {
    const service = new SmsService();
    const sent = await service.sendSms({
      to: '+15552223333',
      message: 'Legacy workflow message.',
      tenantId: 'tenant-1',
    });

    expect(sent).toBe(true);
    expect(createMessage).not.toHaveBeenCalled();
  });

  it('does not call Twilio for an invalid destination', async () => {
    const service = new SmsService();
    const result = await service.sendSmsDetailed({
      to: '555-222-3333',
      message: 'A lead was assigned to you.',
    });

    expect(createMessage).not.toHaveBeenCalled();
    expect(result).toMatchObject({ sent: false, error: 'Invalid E.164 phone number' });
  });
});
