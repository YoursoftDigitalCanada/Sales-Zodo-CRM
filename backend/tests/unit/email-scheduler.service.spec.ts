const sendDueScheduledDrafts = jest.fn();
const loggerError = jest.fn();

jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: { sendDueScheduledDrafts },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), error: loggerError },
}));

import { emailScheduler } from '../../src/common/services/email-scheduler.service';

describe('EmailSchedulerService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('contains delivery failures and logs them instead of rejecting the scheduler cycle', async () => {
    sendDueScheduledDrafts.mockRejectedValueOnce(new Error('mail database unavailable'));

    await expect((emailScheduler as any).runCycle()).resolves.toBeUndefined();

    expect(loggerError).toHaveBeenCalledWith(
      '[EmailScheduler] Scheduled delivery cycle failed',
      expect.objectContaining({ error: 'mail database unavailable', workerId: expect.any(String) }),
    );
  });
});
