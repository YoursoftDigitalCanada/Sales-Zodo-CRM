const mockClaim = jest.fn();
const mockMarkSent = jest.fn();
const mockMarkFailed = jest.fn();
const mockMarkUncertain = jest.fn();
const mockRenewClaim = jest.fn();
const mockSend = jest.fn();
const mockMailboxConfig = jest.fn();
const mockHoldReason = jest.fn();

jest.mock('../../src/modules/emails/emails.repository', () => ({
  SCHEDULED_EMAIL_LEASE_MS: 15 * 60 * 1000,
  emailsRepository: {
    claimScheduledDraftsDue: mockClaim,
    renewScheduledDraftClaim: mockRenewClaim,
    markDraftSent: mockMarkSent,
    markDraftFailed: mockMarkFailed,
    markDraftDeliveryUncertain: mockMarkUncertain,
  },
}));
jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({
  mailAccountsRepository: { runtime: mockMailboxConfig },
}));
jest.mock('../../src/common/services/mailer.service', () => ({
  mailerService: { sendMailWithConfigDetailed: mockSend },
}));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({
  outreachService: { holdReasonForScheduledDraft: mockHoldReason },
}));
jest.mock('../../src/common/services/imap-poller.service', () => ({ imapPoller: {} }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { emailsService } from '../../src/modules/emails/emails.service';

const draft = {
  id: 'draft-1', tenantId: 'tenant-1', mailboxOwnerUserId: 'user-1', mailAccountId: 'account-1',
  toAddresses: [{ email: 'buyer@example.com' }], ccAddresses: [], bccAddresses: [],
  attachments: [], subject: 'Invoice', bodyHtml: '<p>Invoice</p>', bodyText: 'Invoice',
};

describe('scheduled email delivery outcome', () => {
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockClaim.mockResolvedValue([draft]);
    mockMailboxConfig.mockResolvedValue({
      tenantId: 'tenant-1',
      smtp: { host: 'smtp.example.com', port: 587, user: 'sender@example.com', pass: 'test-password' },
    });
    mockMarkSent.mockResolvedValue({});
    mockMarkFailed.mockResolvedValue({ count: 1 });
    mockMarkUncertain.mockResolvedValue({ count: 1 });
    mockRenewClaim.mockResolvedValue({ count: 1 });
    mockHoldReason.mockResolvedValue(null);
  });

  afterEach(() => {
    consoleError.mockRestore();
  });

  it('marks a delivered message sent', async () => {
    mockSend.mockResolvedValue({ sent: true, messageId: 'smtp-1' });

    await emailsService.sendDueScheduledDrafts('worker-1');

    expect(mockMarkSent).toHaveBeenCalledWith('draft-1', 'worker-1', expect.objectContaining({ messageId: 'smtp-1' }));
    const deliveredHtml = mockSend.mock.calls[0][1].html as string;
    const token = mockMarkSent.mock.calls[0][2].openTrackingToken as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(deliveredHtml).toContain(`/api/v1/public/emails/open/${token}`);
    expect(mockMarkFailed).not.toHaveBeenCalled();
    expect(mockMarkUncertain).not.toHaveBeenCalled();
  });

  it('holds an AI follow-up step when the lead already replied', async () => {
    mockHoldReason.mockResolvedValue('Follow-up stopped: the lead replied');

    await emailsService.sendDueScheduledDrafts('worker-1');

    expect(mockSend).not.toHaveBeenCalled();
    expect(mockMarkSent).not.toHaveBeenCalled();
    expect(mockMarkFailed).toHaveBeenCalledWith('draft-1', 'worker-1', 'Follow-up stopped: the lead replied');
  });

  it('records SMTP rejection as failed without marking sent', async () => {
    mockSend.mockResolvedValue({ sent: false, error: 'SMTP rejected' });

    await emailsService.sendDueScheduledDrafts('worker-1');

    expect(mockMarkFailed).toHaveBeenCalledWith('draft-1', 'worker-1', 'SMTP rejected');
    expect(mockMarkSent).not.toHaveBeenCalled();
    expect(mockMarkUncertain).not.toHaveBeenCalled();
  });

  it('never sends a scheduled draft without its original account', async () => {
    mockClaim.mockResolvedValue([{ ...draft, mailAccountId: null }]);

    await emailsService.sendDueScheduledDrafts('worker-1');

    expect(mockSend).not.toHaveBeenCalled();
    expect(mockMarkFailed).toHaveBeenCalledWith('draft-1', 'worker-1', 'Scheduled email has no mail account');
  });

  it('requires review when SMTP accepted but saving sent status failed', async () => {
    mockSend.mockResolvedValue({ sent: true, messageId: 'smtp-1' });
    mockMarkSent.mockRejectedValue(new Error('database unavailable'));

    await emailsService.sendDueScheduledDrafts('worker-1');

    expect(mockMarkUncertain).toHaveBeenCalledWith('draft-1', 'worker-1', 'database unavailable');
    expect(mockMarkFailed).not.toHaveBeenCalled();
  });

  it('renews queued drafts while a previous SMTP send is slow', async () => {
    jest.useFakeTimers();
    let finishFirst: ((result: { sent: boolean; messageId: string }) => void) | undefined;
    try {
      mockClaim.mockResolvedValue([draft, { ...draft, id: 'draft-2' }]);
      mockSend
        .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
        .mockResolvedValue({ sent: true, messageId: 'smtp-2' });

      const processing = emailsService.sendDueScheduledDrafts('worker-1');
      await jest.advanceTimersByTimeAsync(5 * 60 * 1000);

      expect(mockRenewClaim).toHaveBeenCalledWith('draft-1', 'worker-1');
      expect(mockRenewClaim).toHaveBeenCalledWith('draft-2', 'worker-1');

      finishFirst?.({ sent: true, messageId: 'smtp-1' });
      await processing;
      expect(mockMarkSent).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
