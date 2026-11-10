import fs from 'fs';
import path from 'path';

const uploadRoot = '/tmp/QA-20260928-agent5-email-uploads';
const mockEmailsRepository = {
  findById: jest.fn(),
};

jest.mock('../../src/config', () => ({
  config: {
    upload: { uploadPath: uploadRoot },
    app: { isProduction: false, port: 3000 },
  },
}));
jest.mock('../../src/modules/emails/emails.repository', () => ({
  emailsRepository: mockEmailsRepository,
}));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: {},
}));
jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({
  mailAccountsRepository: {},
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/common/services/mailer.service', () => ({
  mailerService: {},
}));
jest.mock('../../src/common/services/imap-poller.service', () => ({
  imapPoller: {},
}));

import { emailsService } from '../../src/modules/emails/emails.service';
import { toEmailResponseDto } from '../../src/modules/emails/emails.dto';
import { normalizeSendEmailBody } from '../../src/modules/emails/emails-send.middleware';

describe('email attachment security', () => {
  const tenantPath = path.join(uploadRoot, 'tenant-a', 'emails');
  const fileName = 'QA-20260928-agent5-attachment.txt';
  const absolutePath = path.join(tenantPath, fileName);

  beforeAll(() => {
    fs.mkdirSync(tenantPath, { recursive: true });
    fs.writeFileSync(absolutePath, 'test attachment');
  });

  afterAll(() => {
    fs.rmSync(uploadRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('does not expose stored attachment paths in email responses', () => {
    const response = toEmailResponseDto({
      id: 'email-1',
      subject: 'Attachment',
      bodyText: null,
      bodyHtml: null,
      fromAddress: 'sender@example.com',
      fromName: null,
      toAddresses: [],
      ccAddresses: [],
      bccAddresses: [],
      folder: 'INBOX',
      status: 'RECEIVED',
      isRead: false,
      isStarred: false,
      isImportant: false,
      hasAttachments: true,
      snoozedUntil: null,
      scheduledFor: null,
      receivedAt: new Date(),
      sentAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      tenantId: 'tenant-a',
      mailboxOwnerUserId: 'user-a',
      mailAccountId: null,
      sentById: null,
      clientId: null,
      leadId: null,
      messageId: null,
      threadId: null,
      deletedAt: null,
      claimedAt: null,
      claimedBy: null,
      processingStartedAt: null,
      sendAttempts: 0,
      lastError: null,
      attachments: [{
        id: 'attachment-1',
        filename: fileName,
        mimeType: 'text/plain',
        size: BigInt(15),
        path: `/uploads/tenant-a/emails/${fileName}`,
      }],
    } as any);

    expect(response.attachments[0]).toEqual({
      id: 'attachment-1',
      filename: fileName,
      mimeType: 'text/plain',
      size: 15,
    });
    expect(response.attachments[0]).not.toHaveProperty('path');
  });

  it('preserves scheduledFor while normalizing multipart draft bodies', () => {
    const req = {
      body: {
        toAddresses: '[{"email":"customer@example.com"}]',
        subject: 'Scheduled message',
        bodyText: 'Hello',
        mailAccountId: 'account-1',
        scheduledFor: '2026-09-29T10:00:00.000Z',
      },
      files: [],
    } as any;
    const next = jest.fn();

    normalizeSendEmailBody(req, {} as any, next);

    expect(req.body.scheduledFor).toBe('2026-09-29T10:00:00.000Z');
    expect(req.body.mailAccountId).toBe('account-1');
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('downloads only an attachment belonging to the current tenant mailbox', async () => {
    mockEmailsRepository.findById.mockResolvedValue({
      id: 'email-1',
      attachments: [{
        id: 'attachment-1',
        filename: fileName,
        mimeType: 'text/plain',
        path: `/uploads/tenant-a/emails/${fileName}`,
      }],
    });

    const result = await emailsService.downloadAttachment('email-1', 'attachment-1', 'tenant-a', 'user-a');

    expect(mockEmailsRepository.findById).toHaveBeenCalledWith('email-1', 'tenant-a', 'user-a');
    expect(result.filePath).toBe(fs.realpathSync(absolutePath));
  });

  it('rejects an attachment path outside the current tenant upload directory', async () => {
    mockEmailsRepository.findById.mockResolvedValue({
      id: 'email-1',
      attachments: [{
        id: 'attachment-1',
        filename: fileName,
        mimeType: 'text/plain',
        path: `/uploads/tenant-b/emails/${fileName}`,
      }],
    });

    await expect(
      emailsService.downloadAttachment('email-1', 'attachment-1', 'tenant-a', 'user-a'),
    ).rejects.toThrow('outside the tenant upload directory');
  });
});
