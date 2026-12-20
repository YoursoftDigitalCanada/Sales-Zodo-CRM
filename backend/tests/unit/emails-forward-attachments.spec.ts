import fs from 'fs';
import path from 'path';

const uploadRoot = '/tmp/QA-forward-attachments-spec-uploads';
const mockFindById = jest.fn();
const mockSaveSent = jest.fn();
const mockSaveDraft = jest.fn();
const mockMailbox = jest.fn();
const mockResolveAccount = jest.fn();
const mockSendMail = jest.fn();

jest.mock('../../src/config', () => ({
  config: {
    upload: { uploadPath: '/tmp/QA-forward-attachments-spec-uploads', maxFileSize: 10 * 1024 * 1024 },
    app: { isProduction: false, port: 3000 },
  },
}));
jest.mock('../../src/modules/emails/emails.repository', () => ({
  emailsRepository: { findById: mockFindById, send: mockSaveSent, saveDraft: mockSaveDraft },
}));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({ mailboxRepository: {} }));
jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({
  mailAccountsRepository: { runtime: mockMailbox, resolve: mockResolveAccount },
}));
jest.mock('../../src/common/services/mailer.service', () => ({ mailerService: { sendMailWithConfigDetailed: mockSendMail } }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));
jest.mock('../../src/common/services/imap-poller.service', () => ({ imapPoller: {} }));

import { emailsService } from '../../src/modules/emails/emails.service';
import { sendEmailSchema, saveDraftSchema } from '../../src/modules/emails/emails.validators';
import { normalizeSendEmailBody } from '../../src/modules/emails/emails-send.middleware';

const MESSAGE_ID = '11111111-1111-4111-8111-111111111111';
const ATTACHMENT_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_ATTACHMENT_ID = '33333333-3333-4333-8333-333333333333';
const tenantDir = path.join(uploadRoot, 'tenant-a', 'emails');
const otherTenantDir = path.join(uploadRoot, 'tenant-b', 'emails');
const originalName = 'original-quote.pdf';
const originalContent = 'original quote bytes';

function originalEmail(attachmentPath = `/uploads/tenant-a/emails/${originalName}`) {
  return {
    id: MESSAGE_ID,
    attachments: [{ id: ATTACHMENT_ID, filename: 'Quote.pdf', mimeType: 'application/pdf', size: BigInt(20), path: attachmentPath }],
  };
}

function savedEmail(data: any, id = 'saved-1') {
  return {
    id, tenantId: 'tenant-a', ...data,
    folder: 'SENT', status: 'SENT', isRead: true, isStarred: false, isImportant: false,
    hasAttachments: (data.attachments?.length || 0) > 0, snoozedUntil: null, scheduledFor: null,
    firstOpenedAt: null, labels: [], attachments: [], sentAt: new Date(), receivedAt: null, createdAt: new Date(),
  };
}

const sendData = (extra: Record<string, unknown> = {}) => ({
  toAddresses: [{ email: 'buyer@example.com' }], subject: 'Fwd: Quote', bodyHtml: '<p>See below</p>', ...extra,
}) as any;

describe('forwarding existing email attachments', () => {
  beforeAll(() => {
    fs.mkdirSync(tenantDir, { recursive: true });
    fs.mkdirSync(otherTenantDir, { recursive: true });
    fs.writeFileSync(path.join(tenantDir, originalName), originalContent);
    fs.writeFileSync(path.join(otherTenantDir, originalName), 'other tenant secret');
  });

  afterAll(() => {
    fs.rmSync(uploadRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockMailbox.mockResolvedValue({
      tenantId: 'tenant-a',
      accountId: 'account-a',
      smtp: { host: 'smtp.example.com', port: 587, user: 'sender@example.com', pass: 'secret', senderName: 'Sender' },
    });
    mockResolveAccount.mockResolvedValue({ id: 'account-a', tenantId: 'tenant-a' });
    mockSendMail.mockResolvedValue({ sent: true, messageId: 'smtp-1' });
    mockSaveSent.mockImplementation(async (_tenantId, data, options) => savedEmail(data, options.id));
    mockSaveDraft.mockImplementation(async (_tenantId, data) => ({ ...savedEmail(data, 'draft-1'), folder: 'DRAFTS', status: 'DRAFT' }));
  });

  describe('tenant and mailbox ownership', () => {
    it('looks the source email up in the current tenant and mailbox only, and refuses one it cannot see', async () => {
      mockFindById.mockResolvedValue(null);

      await expect(emailsService.sendEmail('tenant-a', 'user-a', sendData({
        forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }],
      }))).rejects.toThrow('Forwarded email not found');

      expect(mockFindById).toHaveBeenCalledWith(MESSAGE_ID, 'tenant-a', 'user-a');
      expect(mockSendMail).not.toHaveBeenCalled();
      expect(mockSaveSent).not.toHaveBeenCalled();
    });

    it('refuses an attachment id that does not belong to the referenced email', async () => {
      mockFindById.mockResolvedValue(originalEmail());

      await expect(emailsService.sendEmail('tenant-a', 'user-a', sendData({
        forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: OTHER_ATTACHMENT_ID }],
      }))).rejects.toThrow('Forwarded attachment not found');
      expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('refuses a stored file outside the tenant upload directory', async () => {
      mockFindById.mockResolvedValue(originalEmail(`/uploads/tenant-b/emails/${originalName}`));

      await expect(emailsService.sendEmail('tenant-a', 'user-a', sendData({
        forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }],
      }))).rejects.toThrow('outside the tenant upload directory');
      expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('removes freshly uploaded files when a forwarded reference is rejected', async () => {
      mockFindById.mockResolvedValue(null);
      const uploadedPath = path.join(tenantDir, 'temp-upload.txt');
      fs.writeFileSync(uploadedPath, 'upload');

      await expect(emailsService.sendEmail('tenant-a', 'user-a', sendData({
        forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }],
      }), undefined, [{ path: uploadedPath, filename: 'temp-upload.txt', originalname: 'note.txt', size: 6, mimetype: 'text/plain' } as any]))
        .rejects.toThrow('Forwarded email not found');
      expect(fs.existsSync(uploadedPath)).toBe(false);
    });

    it('enforces the shared attachment count limit across uploads and forwarded files', async () => {
      const refs = Array.from({ length: 11 }, (_, i) => ({ messageId: MESSAGE_ID, attachmentId: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` }));
      await expect(emailsService.loadForwardedAttachments('tenant-a', 'user-a', refs)).rejects.toThrow('at most 10 attachments');
      expect(mockFindById).not.toHaveBeenCalled();
    });
  });

  describe('building the outgoing message', () => {
    it('attaches the original bytes to the SMTP message and saves an independent copy on the sent email', async () => {
      mockFindById.mockResolvedValue(originalEmail());

      await emailsService.sendEmail('tenant-a', 'user-a', sendData({
        forwardAttachments: [
          { messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID },
          { messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID },
        ],
      }));

      const outgoing = mockSendMail.mock.calls[0][1];
      expect(outgoing.attachments).toHaveLength(1);
      expect(outgoing.attachments[0]).toMatchObject({ filename: 'Quote.pdf', contentType: 'application/pdf' });
      expect(Buffer.from(outgoing.attachments[0].content).toString()).toBe(originalContent);

      const saved = mockSaveSent.mock.calls[0][1].attachments;
      expect(saved).toHaveLength(1);
      expect(saved[0]).toMatchObject({ filename: 'Quote.pdf', mimeType: 'application/pdf', size: originalContent.length });
      expect(saved[0].path).toMatch(/^\/uploads\/tenant-a\/emails\/.+-Quote\.pdf$/);
      expect(saved[0].path).not.toBe(`/uploads/tenant-a/emails/${originalName}`);
      const copyPath = path.join(uploadRoot, saved[0].path.replace(/^\/uploads\//, ''));
      expect(fs.readFileSync(copyPath, 'utf8')).toBe(originalContent);
    });

    it('sends exactly as before when no forwarded attachments are given', async () => {
      await emailsService.sendEmail('tenant-a', 'user-a', sendData());

      expect(mockFindById).not.toHaveBeenCalled();
      expect(mockSendMail.mock.calls[0][1].attachments).toEqual([]);
      expect(mockSaveSent.mock.calls[0][1].attachments).toEqual([]);
    });

    it('does not copy forwarded files when SMTP rejects the message', async () => {
      mockFindById.mockResolvedValue(originalEmail());
      mockSendMail.mockResolvedValue({ sent: false, error: 'SMTP rejected' });
      const before = fs.readdirSync(tenantDir).length;

      await expect(emailsService.sendEmail('tenant-a', 'user-a', sendData({
        forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }],
      }))).rejects.toThrow('SMTP rejected');
      expect(fs.readdirSync(tenantDir).length).toBe(before);
    });

    it('keeps forwarded attachments on a saved or scheduled draft', async () => {
      mockFindById.mockResolvedValue(originalEmail());

      await emailsService.saveDraft('tenant-a', 'user-a', {
        subject: 'Fwd: Quote', forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }],
      } as any);

      expect(mockFindById).toHaveBeenCalledWith(MESSAGE_ID, 'tenant-a', 'user-a');
      const saved = mockSaveDraft.mock.calls[0][1].attachments;
      expect(saved).toHaveLength(1);
      expect(saved[0].path).toMatch(/^\/uploads\/tenant-a\/emails\//);
    });
  });

  describe('request contract', () => {
    it('parses multipart JSON references and accepts a forward with only forwarded attachments', () => {
      const req = {
        body: {
          toAddresses: '[{"email":"buyer@example.com"}]',
          subject: 'Fwd: Quote',
          forwardAttachments: JSON.stringify([{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }]),
        },
        files: [],
      } as any;
      normalizeSendEmailBody(req, {} as any, jest.fn());

      expect(req.body.forwardAttachments).toEqual([{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }]);
      expect(sendEmailSchema.safeParse({ body: req.body }).success).toBe(true);
    });

    it('leaves bodies without references unchanged', () => {
      const req = { body: { toAddresses: [{ email: 'buyer@example.com' }], subject: 'Hi', bodyText: 'Hello' } } as any;
      normalizeSendEmailBody(req, {} as any, jest.fn());
      expect(req.body).not.toHaveProperty('forwardAttachments');
    });

    it('rejects malformed references and more than 10 attachments in total', () => {
      const base = { toAddresses: [{ email: 'buyer@example.com' }], subject: 'Fwd', bodyText: 'Hi' };
      expect(sendEmailSchema.safeParse({ body: { ...base, forwardAttachments: [{ messageId: 'not-a-uuid', attachmentId: ATTACHMENT_ID }] } }).success).toBe(false);
      expect(sendEmailSchema.safeParse({
        body: { ...base, attachmentsCount: 9, forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }, { messageId: MESSAGE_ID, attachmentId: OTHER_ATTACHMENT_ID }] },
      }).success).toBe(false);
      expect(saveDraftSchema.safeParse({ body: { forwardAttachments: [{ messageId: MESSAGE_ID, attachmentId: ATTACHMENT_ID }] } }).success).toBe(true);
    });
  });
});
