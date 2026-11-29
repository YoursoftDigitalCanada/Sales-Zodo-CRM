const mockMailbox = jest.fn();
const mockSendMail = jest.fn();
const mockSaveSent = jest.fn();

jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({ mailAccountsRepository: { runtime: mockMailbox } }));
jest.mock('../../src/modules/emails/emails.repository', () => ({ emailsRepository: { send: mockSaveSent } }));
jest.mock('../../src/common/services/mailer.service', () => ({ mailerService: { sendMailWithConfigDetailed: mockSendMail } }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));
jest.mock('../../src/common/services/imap-poller.service', () => ({ imapPoller: {} }));

import { emailsService } from '../../src/modules/emails/emails.service';

describe('composed mail open tracking', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMailbox.mockResolvedValue({
      tenantId: 'tenant-a',
      accountId: 'account-a',
      smtp: { host: 'smtp.example.com', port: 587, user: 'sender@example.com', pass: 'secret', senderName: 'Sender' },
    });
    mockSaveSent.mockImplementation(async (_tenantId, data, options) => ({
      id: options.id, tenantId: 'tenant-a', ...data,
      folder: 'SENT', status: 'SENT', isRead: true, isStarred: false, isImportant: false,
      hasAttachments: false, snoozedUntil: null, scheduledFor: null,
      firstOpenedAt: null, labels: [], attachments: [], sentAt: new Date(), receivedAt: null, createdAt: new Date(),
    }));
  });

  it('sends a pixel but does not put it in the saved message body', async () => {
    mockSendMail.mockResolvedValue({ sent: true, messageId: 'smtp-1' });
    const result = await emailsService.sendEmail('tenant-a', 'user-a', {
      toAddresses: [{ email: 'buyer@example.com' }], subject: 'Hello', bodyHtml: '<p>Hi</p>',
    } as any);

    const sentHtml = mockSendMail.mock.calls[0][1].html as string;
    const savedBody = mockSaveSent.mock.calls[0][1].bodyHtml as string;
    const token = mockSaveSent.mock.calls[0][2].openTrackingToken as string;
    expect(sentHtml).toContain(`/api/v1/public/emails/open/${token}`);
    expect(savedBody).toBe('<p>Hi</p>');
    expect(result.firstOpenedAt).toBeNull();
  });

  it('does not save a sent message when SMTP rejects it', async () => {
    mockSendMail.mockResolvedValue({ sent: false, error: 'SMTP rejected' });
    await expect(emailsService.sendEmail('tenant-a', 'user-a', {
      toAddresses: [{ email: 'buyer@example.com' }], subject: 'Hello', bodyHtml: '<p>Hi</p>',
    } as any)).rejects.toThrow('SMTP rejected');
    expect(mockSaveSent).not.toHaveBeenCalled();
  });
});
