const quoteFindFirst = jest.fn();
const sendTenantEmail = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: { quote: { findFirst: quoteFindFirst } },
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { quoteSignatureReminderService } from '../../src/modules/quotes/quote-signature-reminder.service';

describe('proposal signature reminder sender', () => {
  afterEach(() => {
    quoteSignatureReminderService.cancelReminder('quote-mail-test');
    jest.clearAllMocks();
  });

  it('uses system SMTP for a tenant-scoped proposal reminder', async () => {
    quoteFindFirst.mockResolvedValue({ status: 'SENT' });
    sendTenantEmail.mockResolvedValue({ sent: true });
    quoteSignatureReminderService.scheduleReminder({
      tenantId: 'tenant-1', quoteId: 'quote-mail-test', senderUserId: 'user-1',
      recipientName: 'Jane Buyer', recipientEmail: 'jane@example.com',
      publicLink: 'https://example.test/proposal/quote-mail-test',
      sentAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    });

    await (quoteSignatureReminderService as any).processReminders();

    expect(quoteFindFirst).toHaveBeenCalledWith({
      where: { id: 'quote-mail-test', tenantId: 'tenant-1' }, select: { status: true },
    });
    expect(sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', useSystemSender: true, to: 'jane@example.com',
    }));
  });
});
