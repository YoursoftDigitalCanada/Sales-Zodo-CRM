const mockRepository = {
  create: jest.fn(),
  findById: jest.fn(),
  findMany: jest.fn(),
  update: jest.fn(),
  updateStatus: jest.fn(),
  updateIfStatus: jest.fn(),
  delete: jest.fn(),
};
const mockActivityLogger = { log: jest.fn() };

const mockDb = {
  employee: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  quote: { findFirst: jest.fn() },
  proposal: { findMany: jest.fn() },
  project: { findFirst: jest.fn() },
  invoice: { count: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  contract: { findFirst: jest.fn(), updateMany: jest.fn() },
  salesReminderSchedule: { updateMany: jest.fn() },
  file: { findFirst: jest.fn() },
  documentMetadata: { updateMany: jest.fn() },
  automationIdempotencyKey: { findFirst: jest.fn(), updateMany: jest.fn() },
  tenantSettings: { findUnique: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/modules/contracts/contracts.repository', () => ({
  contractsRepository: mockRepository,
}));

jest.mock('../../src/config/database', () => ({
  prisma: mockDb,
}));

jest.mock('../../src/modules/invoices/invoices.service', () => ({
  invoicesService: { create: jest.fn() },
}));

jest.mock('../../src/modules/documents/documents.service', () => ({
  documentsService: {
    get: jest.fn(),
    categories: jest.fn(),
    update: jest.fn(),
  },
}));

jest.mock('../../src/modules/files/files.service', () => ({
  filesService: { create: jest.fn(), download: jest.fn() },
}));

jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: jest.fn() },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: mockActivityLogger,
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail: jest.fn() },
}));

jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  AutomationSideEffectUncertainError: class extends Error {},
  automationIdempotencyService: {
    buildKey: jest.fn((tenantId, eventName, entityType, entityId, actionType) =>
      `${tenantId}:${eventName}:${entityType}:${entityId}:${actionType}`),
    runOnce: jest.fn(async (_tenantId, _key, _meta, fn) => ({ executed: true, result: await fn() })),
  },
}));

import { contractsService } from '../../src/modules/contracts/contracts.service';
import { domainEventOutbox } from '../../src/common/events/domain-event-outbox.service';
import { invoicesService } from '../../src/modules/invoices/invoices.service';
import { documentsService } from '../../src/modules/documents/documents.service';
import { tenantMailerService } from '../../src/common/services/tenant-mailer.service';
import { filesService } from '../../src/modules/files/files.service';
import { automationIdempotencyService } from '../../src/modules/automation/automation-idempotency.service';
import { AutomationSideEffectUncertainError } from '../../src/modules/automation/automation-idempotency.service';
import { encryptSecret } from '../../src/common/utils/secret-crypto';
import crypto from 'crypto';
import fs from 'fs/promises';

const baseContract = {
  id: 'contract-1',
  tenantId: 'tenant-1',
  contractNumber: 'CT-00001',
  title: 'Sales Contract',
  description: null,
  status: 'DRAFT',
  clientId: 'client-1',
  client: { id: 'client-1', clientName: 'Acme', primaryEmail: 'buyer@example.com' },
  contactId: 'contact-1',
  contact: { id: 'contact-1', contactName: 'Buyer Person', email: 'buyer@example.com', companyId: 'client-1' },
  quoteId: 'quote-1',
  projectId: 'deal-1',
  value: 2500,
  showValue: true,
  currency: 'CAD',
  startDate: new Date('2026-05-01T00:00:00.000Z'),
  endDate: new Date('2026-06-01T00:00:00.000Z'),
  signedAt: null,
  terms: 'Standard terms',
  notes: null,
  createdAt: new Date('2026-05-01T00:00:00.000Z'),
  updatedAt: new Date('2026-05-01T00:00:00.000Z'),
  createdBy: { id: 'employee-1', userId: 'user-1' },
  quote: {
    id: 'quote-1',
    quoteNumber: 'PR-1',
    items: [{ description: 'Implementation', quantity: 1, unitPrice: 2500, total: 2500 }],
  },
};

const testToken = 'a'.repeat(43);
const ownerToken = 'b'.repeat(43);
const issuedContract = (overrides: Record<string, unknown> = {}) => ({
  ...baseContract,
  status: 'SENT',
  signingTokenHash: crypto.createHash('sha256').update(testToken).digest('hex'),
  signingExpiresAt: new Date(Date.now() + 86400000),
  signingStatus: 'ISSUED',
  signingRecipientEmail: 'buyer@example.com',
  signingSnapshot: {
    contractNumber: 'CT-00001', title: 'Sales Contract', clientName: 'Acme',
    value: 2500, showValue: true, currency: 'CAD', startDate: baseContract.startDate, endDate: baseContract.endDate,
    terms: baseContract.terms,
  },
  sentFileId: 'sent-file',
  ...overrides,
});
const ownerIssuedContract = (overrides: Record<string, unknown> = {}) => ({
  ...issuedContract(),
  signingStatus: 'OWNER_ISSUED',
  customerSignedAt: new Date('2026-05-02T10:30:00.000Z'),
  customerSignedFileId: 'customer-signed-file',
  ownerSignerUserId: 'owner-user',
  ownerSignerEmail: 'owner@example.com',
  ownerSigningTokenHash: crypto.createHash('sha256').update(ownerToken).digest('hex'),
  ownerSigningExpiresAt: new Date(Date.now() + 86400000),
  ...overrides,
});

describe('ContractsService Sales CRM readiness', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockDb.employee.findFirst.mockResolvedValue({ userId: 'owner-user', user: { email: 'owner@example.com' } });
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1', clientId: 'client-1' });
    mockDb.proposal.findMany.mockResolvedValue([]);
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'client-1', quoteId: 'quote-1' });
    mockDb.invoice.count.mockResolvedValue(7);
    mockDb.invoice.findFirst.mockResolvedValue(null);
    mockDb.invoice.findMany.mockResolvedValue([]);
    mockDb.invoice.updateMany.mockResolvedValue({ count: 1 });
    mockDb.contract.updateMany.mockResolvedValue({ count: 1 });
    mockDb.salesReminderSchedule.updateMany.mockResolvedValue({ count: 1 });
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue(null);
    mockDb.automationIdempotencyKey.updateMany.mockResolvedValue({ count: 1 });
    mockDb.file.findFirst.mockResolvedValue(null);
    mockDb.tenantSettings.findUnique.mockResolvedValue({ tenant: { name: 'Acme Workspace' }, integrations: { companyName: 'Acme Workspace' } });
    mockRepository.findById.mockResolvedValue(baseContract);
    mockDb.$transaction.mockImplementation(async (work) => work(mockDb));
    (domainEventOutbox.enqueue as jest.Mock).mockResolvedValue(undefined);
    (tenantMailerService.sendTenantEmail as jest.Mock).mockResolvedValue({
      sent: true,
      senderEmail: 'sales@example.com',
      senderName: 'Sales',
      messageId: 'message-1',
    });
    (automationIdempotencyService.runOnce as jest.Mock).mockImplementation(async (_tenantId, _key, _meta, fn) => ({
      executed: true,
      result: await fn(),
    }));
  });

  it('only deletes tenant-owned drafts and retains signed contracts', async () => {
    mockRepository.findById.mockResolvedValueOnce(null);
    await expect(contractsService.delete('contract-1', 'other-tenant')).rejects.toThrow('Contract not found');
    mockRepository.findById.mockResolvedValueOnce({ ...baseContract, status: 'ACTIVE', signedFileId: 'signed-file' });
    await expect(contractsService.delete('contract-1', 'tenant-1')).rejects.toThrow('Only draft contracts can be deleted');
    mockRepository.findById.mockResolvedValueOnce(baseContract);
    await contractsService.delete('contract-1', 'tenant-1');
    expect(mockRepository.delete).toHaveBeenCalledTimes(1);
    expect(mockRepository.delete).toHaveBeenCalledWith('contract-1', 'tenant-1');
  });

  it('send emails through the tenant mailer and enqueues contract.sent with tenant-scoped context', async () => {
    mockRepository.findById.mockResolvedValue(baseContract);
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      preferredUserId: 'employee-1',
      to: 'buyer@example.com',
      subject: 'Contract CT-00001 from Acme Workspace',
      relatedEntityType: 'Contract',
      relatedEntityId: 'contract-1',
      attachments: [expect.objectContaining({ filename: 'contract-CT-00001.pdf', contentType: 'application/pdf' })],
    }));
    const message = (tenantMailerService.sendTenantEmail as jest.Mock).mock.calls[0][0];
    expect(message.text).toMatch(/https?:\/\/[^\s]+\/contract\/sign\/[A-Za-z0-9_-]+/);
    expect(message.html).toContain('#50ABD7');
    expect(message.html).toContain('#7CB447');
    expect(message.html).toContain('#ED862F');
    expect(message.html).toContain('#F5C444');
    expect(`${message.subject} ${message.html}`).not.toMatch(/roof|inspection|claim/i);
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1' }), data: { sentFileId: 'sent-file' } }));
    expect(mockDb.employee.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', isActive: true, role: { tenantId: 'tenant-1', name: 'Owner', isSystemRole: true }, user: { status: 'ACTIVE' } },
      orderBy: { createdAt: 'asc' }, select: { userId: true, user: { select: { email: true } } },
    });
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'contract-1', tenantId: 'tenant-1' }),
      data: expect.objectContaining({ ownerSignerUserId: 'owner-user', ownerSignerEmail: 'owner@example.com', signingRecipientEmail: 'buyer@example.com' }),
    }));
    expect(mockRepository.updateIfStatus).toHaveBeenCalledWith('contract-1', 'tenant-1', 'DRAFT', { status: 'SENT' }, mockDb);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.sent', expect.objectContaining({
      tenantId: 'tenant-1',
      contractId: 'contract-1',
      contactId: 'contact-1',
      recipientEmail: 'buyer@example.com',
      ownerUserId: 'user-1',
      emailAlreadySent: true,
    }), { entityType: 'Contract', entityId: 'contract-1', dedupeKey: 'contract.sent:contract-1' });
  });

  it('sends to the contractor first and stores the explicitly entered company signer for the second signature', async () => {
    mockDb.employee.findFirst.mockResolvedValue(null);
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    await contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', undefined, 'Second-Owner@Example.com');

    expect(mockDb.employee.findFirst).not.toHaveBeenCalled();
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ownerSignerUserId: null, ownerSignerEmail: 'Second-Owner@Example.com' }),
    }));
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({ to: 'buyer@example.com' }));
  });

  it('allows a company signing address that is not a CRM user', async () => {
    mockDb.employee.findFirst.mockResolvedValue(null);
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    await expect(contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', undefined, 'outsider@example.com'))
      .resolves.toEqual(expect.objectContaining({ status: 'SENT' }));
    expect(mockDb.employee.findFirst).not.toHaveBeenCalled();
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ownerSignerUserId: null, ownerSignerEmail: 'outsider@example.com' }),
    }));
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
  });

  it('retries an exhausted draft key only after a corrected pre-delivery validation failure', async () => {
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({
      id: 'failed-send', retryCount: 3,
      error: 'Company signer email must belong to an active Owner in this workspace.',
    });
    (automationIdempotencyService.runOnce as jest.Mock)
      .mockResolvedValueOnce({ executed: false, skippedReason: 'max_retries' })
      .mockImplementationOnce(async (_tenantId, _key, _meta, fn) => ({ executed: true, result: await fn() }));
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', undefined, 'owner@example.com');

    expect(result.status).toBe('SENT');
    expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ id: 'failed-send', tenantId: 'tenant-1', status: 'FAILED', retryCount: 3 }),
      data: { retryCount: 0 },
    });
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
  });

  it('finishes a failed status transition after SMTP acceptance without sending another email', async () => {
    mockRepository.findById.mockResolvedValue({
      ...baseContract, signingEmailSentAt: new Date(), signingRecipientEmail: 'buyer@example.com',
      ownerSignerEmail: 'owner@example.com', signingTokenHash: 'stored-hash', sentFileId: 'sent-file',
    });
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({ id: 'failed-send', retryCount: 3, error: 'Status update failed' });
    (automationIdempotencyService.runOnce as jest.Mock)
      .mockResolvedValueOnce({ executed: false, skippedReason: 'max_retries' })
      .mockImplementationOnce(async (_tenantId, _key, _meta, fn) => ({ executed: true, result: await fn() }));
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', undefined, 'owner@example.com');

    expect(result.status).toBe('SENT');
    expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledTimes(1);
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('does not reset an exhausted key with uncertain delivery or another tenant contract', async () => {
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({ id: 'failed-send', retryCount: 3, error: 'SMTP connection reset after DATA' });
    (automationIdempotencyService.runOnce as jest.Mock).mockResolvedValue({ executed: false, skippedReason: 'max_retries' });

    await expect(contractsService.send('contract-1', 'tenant-1')).rejects.toThrow('Review the failed send');
    expect(mockDb.automationIdempotencyKey.updateMany).not.toHaveBeenCalled();
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();

    mockRepository.findById.mockResolvedValue(null);
    await expect(contractsService.send('contract-1', 'another-tenant')).rejects.toThrow('Contract not found');
    expect(mockDb.automationIdempotencyKey.findFirst).toHaveBeenCalledTimes(1);
  });

  it('does not permit changing the selected Owner when resending a sent contract', async () => {
    mockRepository.findById.mockResolvedValue({ ...issuedContract(), ownerSignerEmail: 'owner@example.com' });

    await expect(contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', undefined, 'other-owner@example.com'))
      .rejects.toThrow('cannot be reassigned to another company Owner');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('stores a ready-made PDF on a tenant-owned draft and reuses it on duplicate upload', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const buffer = Buffer.from(await pdf.save());
    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const fileId = '4e4b9172-65b6-47c8-958b-fd10833c1771';
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: fileId } as any);
    mockRepository.findById.mockResolvedValueOnce(baseContract).mockResolvedValue({ ...baseContract,
      design: { version: 2, sourceFileId: fileId, fileName: 'agreement.pdf', checksum },
    });
    const file = { buffer, originalname: 'agreement.pdf' } as Express.Multer.File;

    await contractsService.uploadReadyPdf('contract-1', 'tenant-1', file, 'user-1');
    expect(contractsService.saveContractPdfToDocuments).toHaveBeenCalledWith('tenant-1', 'contract-1', 'user-1', 'uploaded',
      { buffer, fileName: 'agreement.pdf' });
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'contract-1', tenantId: 'tenant-1', status: 'DRAFT' }),
      data: { design: { version: 2, sourceFileId: fileId, fileName: 'agreement.pdf', checksum } },
    }));
    mockDb.file.findFirst.mockResolvedValue({ checksum });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer, fileName: 'agreement.pdf' });
    await contractsService.uploadReadyPdf('contract-1', 'tenant-1', file, 'user-1');
    expect(contractsService.saveContractPdfToDocuments).toHaveBeenCalledTimes(1);
  });

  it('blocks cross-tenant and invalid ready-made PDF uploads', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage();
    const buffer = Buffer.from(await pdf.save());
    const save = jest.spyOn(contractsService, 'saveContractPdfToDocuments');
    mockRepository.findById.mockResolvedValue(null);
    await expect(contractsService.uploadReadyPdf('contract-1', 'tenant-other', { buffer, originalname: 'agreement.pdf' } as Express.Multer.File))
      .rejects.toThrow('Contract not found');
    await expect(contractsService.uploadReadyPdf('contract-1', 'tenant-other', { buffer: Buffer.from('not a pdf'), originalname: 'agreement.pdf' } as Express.Multer.File))
      .rejects.toThrow('valid PDF');
    expect(save).not.toHaveBeenCalled();
  });

  it('prepares a separate recipient-initialed PDF while retaining the original', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const pdf = await PDFDocument.create();
    pdf.addPage([612, 792]);
    const original = Buffer.from(await pdf.save());
    const checksum = crypto.createHash('sha256').update(original).digest('hex');
    const sourceFileId = '4e4b9172-65b6-47c8-958b-fd10833c1771';
    mockRepository.findById.mockResolvedValue({ ...baseContract,
      design: { version: 2, sourceFileId, fileName: 'agreement.pdf', checksum },
    });
    mockDb.file.findFirst.mockResolvedValue({ checksum });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: original, fileName: 'agreement.pdf' });
    const save = jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: '4e4b9172-65b6-47c8-958b-fd10833c1772' } as any);

    await contractsService.prepareReadyPdf('contract-1', 'tenant-1',
      { recipientName: 'Abhishek Rai', recipientEmail: 'abhishek@example.com', side: 'right' }, 'user-1');

    const prepared = save.mock.calls[0][4] as { buffer: Buffer; fileName: string };
    expect(prepared.fileName).toBe('initialed-agreement.pdf');
    expect(prepared.buffer.equals(original)).toBe(false);
    expect((await PDFDocument.load(prepared.buffer)).getPageCount()).toBe(1);
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'contract-1', tenantId: 'tenant-1', status: 'DRAFT' }),
      data: { design: expect.objectContaining({ sourceFileId, checksum, recipient: expect.objectContaining({
        name: 'Abhishek Rai', email: 'abhishek@example.com', initials: 'AR', side: 'right',
        preparedChecksum: crypto.createHash('sha256').update(prepared.buffer).digest('hex'),
      }) }) },
    }));
  });

  it('sends the exact prepared PDF bytes shown in preview', async () => {
    const original = Buffer.from('%PDF-1.7\noriginal uploaded pages');
    const buffer = Buffer.from('%PDF-1.7\nrecipient initials applied');
    const checksum = crypto.createHash('sha256').update(original).digest('hex');
    const preparedChecksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const sourceFileId = '4e4b9172-65b6-47c8-958b-fd10833c1771';
    const preparedFileId = '4e4b9172-65b6-47c8-958b-fd10833c1772';
    const contract = { ...baseContract, design: { version: 2, sourceFileId, fileName: 'original.pdf', checksum,
      recipient: { name: 'Buyer Person', email: 'buyer@example.com', initials: 'BP', side: 'right', preparedFileId, preparedChecksum } } };
    mockRepository.findById.mockResolvedValue(contract);
    mockRepository.updateIfStatus.mockResolvedValue({ ...contract, status: 'SENT' });
    mockDb.file.findFirst.mockImplementation(async ({ where }: any) => ({ checksum: where.id === sourceFileId ? checksum : preparedChecksum }));
    jest.spyOn(contractsService as any, 'readStoredPdf').mockImplementation(async (...args: unknown[]) =>
      args[1] === sourceFileId ? { buffer: original, fileName: 'original.pdf' } : { buffer, fileName: 'initialed-original.pdf' });
    const save = jest.spyOn(contractsService, 'saveContractPdfToDocuments');

    const preview = await contractsService.generatePdf('contract-1', 'tenant-1');
    await contractsService.send('contract-1', 'tenant-1', 'user-1');

    expect(preview.buffer).toBe(buffer);
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      attachments: [expect.objectContaining({ filename: 'initialed-original.pdf', content: buffer })],
    }));
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { sentFileId: preparedFileId } }));
    expect(save).not.toHaveBeenCalled();
    expect(mockDb.file.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: sourceFileId, tenantId: 'tenant-1',
        documentMetadata: { is: expect.objectContaining({ linkedEntityType: 'Contract', linkedEntityId: 'contract-1' }) } }),
    }));
  });

  it('requires a new preview when the recipient email changes', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, design: {
      version: 2,
      sourceFileId: '4e4b9172-65b6-47c8-958b-fd10833c1771', fileName: 'agreement.pdf', checksum: 'a'.repeat(64),
      recipient: { name: 'Buyer Person', email: 'buyer@example.com', initials: 'BP', side: 'right',
        preparedFileId: '4e4b9172-65b6-47c8-958b-fd10833c1772', preparedChecksum: 'b'.repeat(64) },
    } });

    await expect(contractsService.send('contract-1', 'tenant-1', 'user-1', 'different@example.com'))
      .rejects.toThrow('Recipient changed');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('rejects a PDF linked to a different contract before preview or email delivery', async () => {
    const buffer = Buffer.from('%PDF-1.7\nother contract');
    const checksum = crypto.createHash('sha256').update(buffer).digest('hex');
    const sourceFileId = '4e4b9172-65b6-47c8-958b-fd10833c1771';
    mockRepository.findById.mockResolvedValue({ ...baseContract,
      design: { version: 2, sourceFileId, fileName: 'other.pdf', checksum,
        recipient: { name: 'Buyer Person', email: 'buyer@example.com', initials: 'BP', side: 'right',
          preparedFileId: '4e4b9172-65b6-47c8-958b-fd10833c1772', preparedChecksum: checksum } },
    });
    mockDb.file.findFirst.mockResolvedValue(null);

    await expect(contractsService.generatePdf('contract-1', 'tenant-1')).rejects.toThrow('missing or no longer matches');
    await expect(contractsService.send('contract-1', 'tenant-1')).rejects.toThrow('missing or no longer matches');
    expect(filesService.download).not.toHaveBeenCalled();
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('refuses to send without a tenant Owner or when the Owner is the customer', async () => {
    mockDb.employee.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ userId: 'buyer-user', user: { email: 'BUYER@example.com' } });

    await expect(contractsService.send('contract-1', 'tenant-1')).rejects.toThrow('valid company signer email');
    await expect(contractsService.send('contract-1', 'tenant-1')).rejects.toThrow('different email addresses');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
    expect(mockDb.contract.updateMany).not.toHaveBeenCalled();
  });

  it('sends a no-value agreement without a price and blocks automatic invoicing', async () => {
    const noValue = { ...baseContract, value: 0, showValue: false };
    mockRepository.findById.mockResolvedValue(noValue);
    mockRepository.updateIfStatus.mockResolvedValue({ ...noValue, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.send('contract-1', 'tenant-1');
    const snapshot = (mockDb.contract.updateMany as jest.Mock).mock.calls[0][0].data.signingSnapshot;
    const message = (tenantMailerService.sendTenantEmail as jest.Mock).mock.calls[0][0];
    const pdf = await (contractsService as any).renderContractPdf(snapshot);

    expect(result.showValue).toBe(false);
    expect(snapshot).toEqual(expect.objectContaining({ value: 0, showValue: false }));
    expect(message.text).not.toContain('Value:');
    expect(message.html).not.toContain('>$0.00<');
    expect(pdf.buffer.toString('latin1')).not.toContain('(Value)');
    await expect(contractsService.createInvoiceFromContract('contract-1', 'tenant-1')).rejects.toThrow('no structured value');
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('rejects a designed contract with empty agreement content before email delivery', async () => {
    mockRepository.findById.mockResolvedValue({
      ...baseContract,
      design: {
        version: 1,
        theme: { accentColor: '#287FA0', fontFamily: 'times', pageSize: 'A4', showLogo: false },
        sections: [{ id: 'break', type: 'PAGE_BREAK' }],
      },
    });

    await expect(contractsService.send('contract-1', 'tenant-1')).rejects.toThrow('Complete each document section');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('sends an imported draft with empty generated blocks without altering its agreement text', async () => {
    const imported = {
      ...baseContract,
      design: {
        version: 1,
        theme: { accentColor: '#0f766e', fontFamily: 'helvetica', pageSize: 'LETTER', showLogo: false },
        sections: [
          { id: 'import-page-1-block-1', type: 'PARAGRAPH' },
          { id: 'import-page-1-block-2', type: 'HEADING', title: 'Services Agreement' },
          { id: 'import-page-1-block-3', type: 'PARAGRAPH', body: 'The parties agree to the stated terms.' },
        ],
      },
    };
    mockRepository.findById.mockResolvedValue(imported);
    mockRepository.updateIfStatus.mockResolvedValue({ ...imported, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1' }),
    }));
  });

  it('does not issue a signing link if the draft changed after it was read', async () => {
    mockDb.contract.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(contractsService.send('contract-1', 'tenant-1'))
      .rejects.toThrow('changed while preparing the signing link');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'contract-1', tenantId: 'tenant-1', updatedAt: baseContract.updatedAt,
        signingStatus: null, signingTokenHash: null,
      }),
    }));
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('sends a contractor agreement to its contact without a customer company', async () => {
    const contractor = {
      ...baseContract, kind: 'CONTRACTOR', clientId: null, client: null, quoteId: null, projectId: null,
      contact: { ...baseContract.contact, contactName: 'Taylor Lee', email: 'taylor@example.com', companyId: null },
    };
    mockRepository.findById.mockResolvedValue(contractor);
    mockRepository.updateIfStatus.mockResolvedValue({ ...contractor, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', to: 'taylor@example.com', relatedEntityType: 'Contract', relatedEntityId: 'contract-1',
    }));
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.sent', expect.objectContaining({
      tenantId: 'tenant-1', contactId: 'contact-1', recipientEmail: 'taylor@example.com', clientId: undefined,
    }), expect.anything());
  });

  it('resends an existing signing request without changing the contract status', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, status: 'SENT', signingEmailSentAt: new Date(), signingRecipientEmail: 'buyer@example.com' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', '7258d396-afdb-4abd-9ecb-84951d49304c');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
    expect(automationIdempotencyService.buildKey).toHaveBeenCalledWith('tenant-1', 'contract.resend', 'Contract', 'contract-1', 'email-request:7258d396-afdb-4abd-9ecb-84951d49304c');
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
  });

  it('does not reassign a sent signing link to another recipient', async () => {
    mockRepository.findById.mockResolvedValue(issuedContract({ signingEmailSentAt: new Date() }));

    await expect(contractsService.send('contract-1', 'tenant-1', 'employee-1', 'other@example.com'))
      .rejects.toThrow('cannot be reassigned');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('reuses the stored sent PDF for resend and CRM download', async () => {
    const stored = Buffer.from('frozen contract bytes');
    mockRepository.findById.mockResolvedValue(issuedContract({ signingEmailSentAt: new Date() }));
    const read = jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: stored, fileName: 'contract-CT-00001.pdf' });
    const save = jest.spyOn(contractsService, 'saveContractPdfToDocuments');

    await contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', 'frozen-resend');
    const download = await contractsService.generatePdf('contract-1', 'tenant-1');

    expect(read).toHaveBeenCalledWith('tenant-1', 'sent-file');
    expect(download.buffer).toBe(stored);
    expect(save).not.toHaveBeenCalled();
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      attachments: [expect.objectContaining({ content: stored })],
    }));
  });

  it('does not send twice when the same resend request is retried', async () => {
    mockRepository.findById.mockResolvedValue(issuedContract({ signingEmailSentAt: new Date() }));
    (automationIdempotencyService.runOnce as jest.Mock).mockResolvedValue({ executed: false, skippedReason: 'duplicate' });

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', '7258d396-afdb-4abd-9ecb-84951d49304c');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('blocks resend while an uncertain delivery needs review', async () => {
    mockRepository.findById.mockResolvedValue(issuedContract());
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({ id: 'uncertain-key' });

    await expect(contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', '7258d396-afdb-4abd-9ecb-84951d49304c'))
      .rejects.toThrow('needs review');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
    expect(mockDb.automationIdempotencyKey.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', entityId: 'contract-1', status: 'NEEDS_REVIEW' }),
    }));
  });

  it('does not mark a failed resend as delivered', async () => {
    mockRepository.findById.mockResolvedValue(issuedContract());
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('frozen contract'), fileName: 'contract-CT-00001.pdf' });
    (tenantMailerService.sendTenantEmail as jest.Mock).mockResolvedValue({ sent: false, error: 'SMTP unavailable' });

    await expect(contractsService.send('contract-1', 'tenant-1', 'employee-1', 'buyer@example.com', '7258d396-afdb-4abd-9ecb-84951d49304c'))
      .rejects.toThrow('SMTP unavailable');
    expect(mockActivityLogger.log).not.toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('resent') }));
  });

  it('does not resend an accepted email when the status transition needs retrying', async () => {
    mockRepository.findById.mockResolvedValue({
      ...baseContract,
      signingEmailSentAt: new Date('2026-05-01T10:00:00.000Z'),
      signingRecipientEmail: 'buyer@example.com',
      signingTokenHash: 'stored-hash',
      sentFileId: 'sent-file',
    });
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });

    const result = await contractsService.send('contract-1', 'tenant-1');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
    expect(mockRepository.updateIfStatus).toHaveBeenCalledTimes(1);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('embeds an uploaded SVG company logo as a PNG email attachment', async () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect width="100" height="50" fill="#50abd7"/></svg>';
    jest.spyOn(fs, 'readFile').mockResolvedValue(Buffer.from(svg) as never);

    const logo = await (contractsService as any).loadLogoEmailAttachment('/uploads/tenant-1/settings/logo.svg', 'tenant-1');

    expect(logo).toEqual(expect.objectContaining({ filename: 'company-logo.png', contentType: 'image/png', contentDisposition: 'inline' }));
    expect(logo.content.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  });

  it('does not mark SENT or enqueue when the tenant mailer rejects delivery', async () => {
    (tenantMailerService.sendTenantEmail as jest.Mock).mockResolvedValue({ sent: false, error: 'SMTP unavailable' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    await expect(contractsService.send('contract-1', 'tenant-1')).rejects.toThrow('SMTP unavailable');
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('does not allow a generic edit to bypass contract email delivery', async () => {
    await expect(contractsService.update('contract-1', 'tenant-1', { status: 'SENT' }))
      .rejects.toThrow('Use the contract send action');
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('routes the status endpoint through the same tenant mailer before marking SENT', async () => {
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });
    jest.spyOn(contractsService, 'saveContractPdfToDocuments').mockResolvedValue({ id: 'sent-file' } as any);

    const result = await contractsService.updateStatus('contract-1', 'tenant-1', 'SENT', 'employee-1');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.sent', expect.objectContaining({ emailAlreadySent: true }), expect.anything());
  });

  it('rejects a concurrent send without claiming delivery succeeded', async () => {
    (automationIdempotencyService.runOnce as jest.Mock).mockResolvedValue({ executed: false, skippedReason: 'in_progress' });

    await expect(contractsService.send('contract-1', 'tenant-1', 'employee-1'))
      .rejects.toThrow('already in progress');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
  });

  it('requires the recipient signing link instead of a CRM status shortcut', async () => {
    await expect(contractsService.sign('contract-1', 'tenant-1', 'employee-1')).rejects.toThrow('secure signing link');
    await expect(contractsService.updateStatus('contract-1', 'tenant-1', 'ACTIVE')).rejects.toThrow('secure signing link');
    mockRepository.findById.mockResolvedValue(issuedContract());
    await expect(contractsService.update('contract-1', 'tenant-1', { status: 'ACTIVE' })).rejects.toThrow('cannot be edited');
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('records the customer signature, stores an intermediate PDF, and invites the owner through the outbox', async () => {
    const contract = issuedContract();
    mockDb.contract.findFirst.mockResolvedValue(contract);
    mockRepository.findById.mockResolvedValue({ ...contract, status: 'SENT', ownerSignerUserId: 'owner-user' });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('original-pdf'), fileName: 'contract.pdf' });
    jest.spyOn(contractsService as any, 'appendSignaturePdf').mockResolvedValue({ buffer: Buffer.from('signed-pdf'), fileName: 'signed-contract.pdf' });
    const save = jest.spyOn(contractsService as any, 'saveSignedPdf').mockResolvedValue('customer-signed-file');

    const result = await contractsService.signPublicContract(testToken, 'Buyer Person', '203.0.113.1', 'Test Browser');

    expect(result).toEqual({ customerSignedAt: expect.any(Date), awaitingOwner: true });
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', status: 'SENT', signingStatus: { in: ['ISSUED', 'OPENED', 'VIEWED'] }, signingTokenHash: contract.signingTokenHash }),
      data: expect.objectContaining({ signingStatus: 'PROCESSING', signingProcessingAt: expect.any(Date), signingConsentAt: expect.any(Date), signerName: 'Buyer Person' }),
    }));
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', status: 'SENT', signingStatus: 'PROCESSING' }),
      data: expect.objectContaining({ customerSignedAt: result.customerSignedAt, customerSignedFileId: 'customer-signed-file',
        ownerSignerUserId: 'owner-user', ownerSignerEmail: 'owner@example.com', ownerSigningTokenHash: expect.any(String),
        ownerSigningTokenEncrypted: expect.any(String), ownerSigningExpiresAt: expect.any(Date), signingStatus: 'OWNER_ISSUED' }),
    }));
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-1' }), Buffer.from('signed-pdf'), 'signed-contract.pdf', expect.anything(), 'customer-signed');
    expect(mockDb.salesReminderSchedule.updateMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', entityType: 'Contract', entityId: 'contract-1', status: 'SCHEDULED' },
      data: { status: 'CANCELLED', cancelledAt: expect.any(Date) },
    });
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.customerSigned', expect.objectContaining({
      tenantId: 'tenant-1', contractId: 'contract-1', ownerUserId: 'owner-user', signedAt: result.customerSignedAt,
    }), { entityType: 'Contract', entityId: 'contract-1', dedupeKey: 'contract.customerSigned:contract-1' });
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalledWith(mockDb, 'contract.signed', expect.anything(), expect.anything());
  });

  it('keeps an external company signer after the customer signs without requiring a workspace user', async () => {
    const contract = issuedContract({ ownerSignerUserId: null, ownerSignerEmail: 'external-signer@example.com' });
    mockDb.contract.findFirst.mockResolvedValue(contract);
    mockRepository.findById.mockResolvedValue(contract);
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('original-pdf'), fileName: 'contract.pdf' });
    jest.spyOn(contractsService as any, 'appendSignaturePdf').mockResolvedValue({ buffer: Buffer.from('signed-pdf'), fileName: 'signed.pdf' });
    jest.spyOn(contractsService as any, 'saveSignedPdf').mockResolvedValue('customer-signed-file');

    await expect(contractsService.signPublicContract(testToken, 'Buyer Person'))
      .resolves.toEqual({ customerSignedAt: expect.any(Date), awaitingOwner: true });
    expect(mockDb.employee.findFirst).not.toHaveBeenCalled();
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ ownerSignerEmail: 'external-signer@example.com', signingStatus: 'OWNER_ISSUED' }),
    }));
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.customerSigned',
      expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1' }), expect.anything());
  });

  it('passes a placed visual signature into the PDF and preserves its evidence', async () => {
    const contract = issuedContract();
    const visual = { kind: 'TYPED' as const, placement: { page: 1, x: 0.42, y: 0.75, width: 0.32, height: 0.08 } };
    mockDb.contract.findFirst.mockResolvedValue(contract);
    mockRepository.findById.mockResolvedValue({ ...contract, status: 'SENT', ownerSignerUserId: 'owner-user' });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('original-pdf'), fileName: 'contract.pdf' });
    const append = jest.spyOn(contractsService as any, 'appendSignaturePdf').mockResolvedValue({ buffer: Buffer.from('signed-pdf'), fileName: 'signed-contract.pdf' });
    const save = jest.spyOn(contractsService as any, 'saveSignedPdf').mockResolvedValue('signed-file');

    await contractsService.signPublicContract(testToken, 'Buyer Person', '203.0.113.1', 'Test Browser', visual);

    expect(append).toHaveBeenCalledWith(Buffer.from('original-pdf'), expect.anything(), 'Buyer Person', expect.any(Date), expect.any(String), visual);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-1' }), Buffer.from('signed-pdf'), 'signed-contract.pdf',
      expect.objectContaining({ signatureMethod: 'TYPED', signaturePlacement: visual.placement, signatureRequestHash: expect.any(String) }), 'customer-signed');
  });

  it('finalizes only on the Owner signature using the customer-signed PDF', async () => {
    const contract = ownerIssuedContract();
    mockDb.contract.findFirst.mockResolvedValue(contract);
    mockRepository.findById.mockResolvedValue({ ...contract, status: 'ACTIVE', signedAt: new Date(), signedFileId: 'final-file' });
    const read = jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });
    jest.spyOn(contractsService as any, 'appendSignaturePdf').mockResolvedValue({ buffer: Buffer.from('final-pdf'), fileName: 'final.pdf' });
    const save = jest.spyOn(contractsService as any, 'saveSignedPdf').mockResolvedValue('final-file');

    const result = await contractsService.signPublicContract(ownerToken, 'Company Owner');

    expect(result).toEqual({ signedAt: expect.any(Date), fileId: 'final-file' });
    expect(read).toHaveBeenCalledWith('tenant-1', 'customer-signed-file');
    expect(save).toHaveBeenCalledWith(expect.objectContaining({ tenantId: 'tenant-1' }), Buffer.from('final-pdf'), 'final.pdf', expect.anything(), 'signed');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', signingStatus: { in: ['OWNER_ISSUED', 'OWNER_OPENED', 'OWNER_VIEWED'] }, ownerSigningTokenHash: contract.ownerSigningTokenHash }),
      data: expect.objectContaining({ signingStatus: 'OWNER_PROCESSING', ownerSignerName: 'Company Owner', ownerSigningConsentAt: expect.any(Date) }),
    }));
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', status: 'SENT', signingStatus: 'OWNER_PROCESSING' }),
      data: expect.objectContaining({ status: 'ACTIVE', signedFileId: 'final-file', signedPdfChecksum: crypto.createHash('sha256').update('final-pdf').digest('hex'),
        ownerSignedAt: result.signedAt, ownerSignerName: 'Company Owner', signingStatus: 'SIGNED' }),
    }));
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.signed', expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1' }),
      { entityType: 'Contract', entityId: 'contract-1', dedupeKey: 'contract.signed:contract-1' });
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalledWith(mockDb, 'contract.customerSigned', expect.anything(), expect.anything());
    expect(mockDb.salesReminderSchedule.updateMany).not.toHaveBeenCalled();
  });

  it('returns the waiting state on a repeated customer signature without creating another PDF', async () => {
    const signedAt = new Date('2026-05-02T10:30:00.000Z');
    mockDb.contract.findFirst.mockResolvedValue(ownerIssuedContract({ customerSignedAt: signedAt }));

    await expect(contractsService.signPublicContract(testToken, 'Buyer Person')).resolves.toEqual({ customerSignedAt: signedAt, awaitingOwner: true });
    expect(mockDb.contract.updateMany).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('blocks the Owner signature until the customer-signed file exists', async () => {
    mockDb.contract.findFirst.mockResolvedValue(ownerIssuedContract({ customerSignedFileId: null }));

    await expect(contractsService.signPublicContract(ownerToken, 'Company Owner')).rejects.toThrow('customer signature must be completed');
    expect(mockDb.contract.updateMany).not.toHaveBeenCalled();
  });

  it('blocks signing when the sent PDF bytes do not match the stored checksum', async () => {
    mockDb.contract.findFirst.mockResolvedValue(issuedContract());
    mockDb.file.findFirst.mockResolvedValue({ checksum: 'incorrect-checksum' });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('changed-pdf'), fileName: 'contract.pdf' });
    const append = jest.spyOn(contractsService as any, 'appendSignaturePdf');

    await expect(contractsService.signPublicContract(testToken, 'Buyer Person'))
      .rejects.toThrow('failed its integrity check');
    expect(append).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { signingStatus: 'ISSUED', signingProcessingAt: null },
    }));
  });

  it('returns the same signed file for a repeated signing request', async () => {
    mockDb.contract.findFirst.mockResolvedValue(issuedContract({ status: 'ACTIVE', signingStatus: 'SIGNED', signedFileId: 'signed-file', signedAt: new Date() }));
    const result = await contractsService.signPublicContract(testToken, 'Buyer Person');
    expect(result.fileId).toBe('signed-file');
    expect(mockDb.contract.updateMany).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('tracks customer opening separately and emits contract.viewed once when the PDF is viewed', async () => {
    const issued = issuedContract({ ownerSignerUserId: 'owner-user' });
    mockDb.contract.findFirst.mockResolvedValueOnce(issued)
      .mockResolvedValueOnce({ ...issued, signingStatus: 'OPENED' })
      .mockResolvedValueOnce({ ...issued, signingStatus: 'VIEWED' });
    mockDb.contract.updateMany.mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('contract-pdf'), fileName: 'contract.pdf' });

    const first = await contractsService.getPublicSigning(testToken);
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
    await contractsService.getPublicSigningPdf(testToken);
    await contractsService.getPublicSigningPdf(testToken);

    expect(first).toEqual(expect.objectContaining({ role: 'customer', canSign: true, recipientEmail: 'buyer@example.com' }));
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', status: 'SENT', signingStatus: { in: ['ISSUED'] }, customerOpenedAt: null },
      data: { customerOpenedAt: expect.any(Date), signingStatus: 'OPENED' },
    });
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', status: 'SENT', signingStatus: { in: ['ISSUED', 'OPENED'] }, customerViewedAt: null },
      data: { customerViewedAt: expect.any(Date), signingStatus: 'VIEWED' },
    });
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(1);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.viewed', expect.objectContaining({
      tenantId: 'tenant-1', contractId: 'contract-1', ownerUserId: 'owner-user', viewCount: 1,
    }), { entityType: 'Contract', entityId: 'contract-1', dedupeKey: 'contract.viewed:contract-1:customer' });
  });

  it('tracks Owner opening and PDF viewing without a customer-view event', async () => {
    const issued = ownerIssuedContract();
    mockDb.contract.findFirst.mockResolvedValueOnce(issued).mockResolvedValueOnce({ ...issued, signingStatus: 'OWNER_OPENED' });
    const read = jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });

    const view = await contractsService.getPublicSigning(ownerToken);
    const pdf = await contractsService.getPublicSigningPdf(ownerToken);

    expect(view).toEqual(expect.objectContaining({ role: 'owner', canSign: true, recipientEmail: 'owner@example.com', customerSignedAt: expect.any(Date) }));
    expect(pdf.buffer).toEqual(Buffer.from('customer-pdf'));
    expect(read).toHaveBeenCalledWith('tenant-1', 'customer-signed-file');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', status: 'SENT', signingStatus: { in: ['OWNER_ISSUED'] }, ownerOpenedAt: null },
      data: { ownerOpenedAt: expect.any(Date), signingStatus: 'OWNER_OPENED' },
    });
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', status: 'SENT', signingStatus: { in: ['OWNER_ISSUED', 'OWNER_OPENED'] }, ownerViewedAt: null },
      data: { ownerViewedAt: expect.any(Date), signingStatus: 'OWNER_VIEWED' },
    });
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('emails the Owner the intermediate PDF and private signing link once', async () => {
    const contract = ownerIssuedContract({ ownerSigningTokenEncrypted: encryptSecret(ownerToken) });
    mockDb.contract.findFirst.mockResolvedValue(contract);
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });

    await contractsService.emailOwnerForSignature('tenant-1', 'contract-1');

    expect(mockDb.contract.findFirst).toHaveBeenCalledWith({ where: { id: 'contract-1', tenantId: 'tenant-1', status: 'SENT' } });
    expect(automationIdempotencyService.buildKey).toHaveBeenCalledWith('tenant-1', 'contract.customerSigned', 'Contract', 'contract-1', 'owner-signature-email');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', to: 'owner@example.com', subject: 'Company signature requested for CT-00001',
      attachments: [expect.objectContaining({ filename: 'customer.pdf', content: Buffer.from('customer-pdf') })],
    }));
    expect((tenantMailerService.sendTenantEmail as jest.Mock).mock.calls[0][0].text).toContain(`/contract/sign/${ownerToken}`);
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', ownerSigningTokenHash: contract.ownerSigningTokenHash },
      data: { ownerSigningEmailSentAt: expect.any(Date) },
    });

    mockDb.contract.findFirst.mockResolvedValue({ ...contract, ownerSigningEmailSentAt: new Date() });
    await contractsService.emailOwnerForSignature('tenant-1', 'contract-1');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
  });

  it('emails the selected external company signer after customer signing', async () => {
    const contract = ownerIssuedContract({ ownerSignerUserId: null, ownerSignerEmail: 'external-signer@example.com', ownerSigningTokenEncrypted: encryptSecret(ownerToken) });
    mockDb.contract.findFirst.mockResolvedValue(contract);
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });

    await contractsService.emailOwnerForSignature('tenant-1', 'contract-1');

    expect(mockDb.employee.findFirst).not.toHaveBeenCalled();
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', to: 'external-signer@example.com', useSystemSender: true,
    }));
  });

  it('does not mark the Owner invitation sent when delivery fails', async () => {
    mockDb.contract.findFirst.mockResolvedValue(ownerIssuedContract({ ownerSigningTokenEncrypted: encryptSecret(ownerToken) }));
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });
    (tenantMailerService.sendTenantEmail as jest.Mock).mockResolvedValue({ sent: false, error: 'SMTP unavailable' });

    await expect(contractsService.emailOwnerForSignature('tenant-1', 'contract-1')).rejects.toThrow('SMTP unavailable');
    expect(mockDb.contract.updateMany).not.toHaveBeenCalled();
  });

  it('marks an accepted Owner invitation uncertain when its delivery receipt cannot be saved', async () => {
    mockDb.contract.findFirst.mockResolvedValue(ownerIssuedContract({ ownerSigningTokenEncrypted: encryptSecret(ownerToken) }));
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });
    mockDb.contract.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(contractsService.emailOwnerForSignature('tenant-1', 'contract-1'))
      .rejects.toBeInstanceOf(AutomationSideEffectUncertainError);
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(1);
  });

  it('resends a valid company signing link without changing the signed document', async () => {
    const contract = ownerIssuedContract({ ownerSigningTokenEncrypted: encryptSecret(ownerToken), ownerSigningEmailSentAt: new Date() });
    mockDb.contract.findFirst.mockResolvedValue(contract);
    mockRepository.findById.mockResolvedValue(contract);
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-pdf'), fileName: 'customer.pdf' });

    await contractsService.resendOwnerSigningLink('contract-1', 'tenant-1', 'c8865a6b-7094-4ea1-b4fd-e9cf157d9695');

    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', to: 'owner@example.com', text: expect.stringContaining(ownerToken),
    }));
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { ownerSigningEmailSentAt: expect.any(Date) } }));
    expect(mockDb.contract.updateMany).not.toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ signedFileId: expect.anything() }) }));
  });

  it('blocks company signing-link resend across tenants and after signing', async () => {
    mockDb.contract.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce(ownerIssuedContract({ status: 'ACTIVE', ownerSignedAt: new Date() }));
    await expect(contractsService.resendOwnerSigningLink('contract-1', 'tenant-other')).rejects.toThrow('Contract not found');
    await expect(contractsService.resendOwnerSigningLink('contract-1', 'tenant-1')).rejects.toThrow('awaiting the company signature');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('does not resend while the first company invitation is unconfirmed or needs review', async () => {
    const invited = ownerIssuedContract({ ownerSigningTokenEncrypted: encryptSecret(ownerToken) });
    mockDb.contract.findFirst.mockResolvedValueOnce(invited).mockResolvedValueOnce({ ...invited, ownerSigningEmailSentAt: new Date() });
    await expect(contractsService.resendOwnerSigningLink('contract-1', 'tenant-1')).rejects.toThrow('still processing or needs review');
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValueOnce({ id: 'uncertain-owner-mail' });
    await expect(contractsService.resendOwnerSigningLink('contract-1', 'tenant-1')).rejects.toThrow('needs review before it can be resent');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
  });

  it('emails both parties the final PDF and marks each delivery independently', async () => {
    const final = ownerIssuedContract({ status: 'ACTIVE', signingStatus: 'SIGNED', ownerSignedAt: new Date(), signedFileId: 'final-file' });
    mockDb.contract.findFirst.mockResolvedValue(final);
    const read = jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('final-pdf'), fileName: 'final.pdf' });

    await contractsService.emailFinalSignedCopies('tenant-1', 'contract-1');

    expect(mockDb.contract.findFirst).toHaveBeenCalledWith({ where: { id: 'contract-1', tenantId: 'tenant-1', status: 'ACTIVE', signingStatus: 'SIGNED' } });
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenCalledWith('tenant-1', 'final-file');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(2);
    expect((tenantMailerService.sendTenantEmail as jest.Mock).mock.calls.map(([message]) => message.to)).toEqual(['buyer@example.com', 'owner@example.com']);
    for (const [message] of (tenantMailerService.sendTenantEmail as jest.Mock).mock.calls) {
      expect(message).toEqual(expect.objectContaining({
        subject: 'Fully signed contract CT-00001',
        attachments: [expect.objectContaining({ filename: 'final.pdf', content: Buffer.from('final-pdf') })],
      }));
      expect(message.text).not.toContain('/contract/sign/');
    }
    expect(automationIdempotencyService.buildKey).toHaveBeenCalledWith('tenant-1', 'contract.signed', 'Contract', 'contract-1', 'final-pdf-email:customer');
    expect(automationIdempotencyService.buildKey).toHaveBeenCalledWith('tenant-1', 'contract.signed', 'Contract', 'contract-1', 'final-pdf-email:owner');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', signedFileId: 'final-file' },
      data: { finalCustomerEmailSentAt: expect.any(Date) },
    });
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith({
      where: { id: 'contract-1', tenantId: 'tenant-1', signedFileId: 'final-file' },
      data: { finalOwnerEmailSentAt: expect.any(Date) },
    });
  });

  it('retries only the failed final recipient and skips both once marked sent', async () => {
    const final = ownerIssuedContract({ status: 'ACTIVE', signingStatus: 'SIGNED', ownerSignedAt: new Date(), signedFileId: 'final-file' });
    mockDb.contract.findFirst.mockResolvedValue(final);
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('final-pdf'), fileName: 'final.pdf' });
    (tenantMailerService.sendTenantEmail as jest.Mock)
      .mockResolvedValueOnce({ sent: true })
      .mockResolvedValueOnce({ sent: false, error: 'SMTP unavailable' });

    await expect(contractsService.emailFinalSignedCopies('tenant-1', 'contract-1')).rejects.toThrow('SMTP unavailable');
    expect(mockDb.contract.updateMany).toHaveBeenCalledTimes(1);
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { finalCustomerEmailSentAt: expect.any(Date) } }));

    const customerSent = { ...final, finalCustomerEmailSentAt: new Date() };
    mockDb.contract.findFirst.mockResolvedValue(customerSent);
    await contractsService.emailFinalSignedCopies('tenant-1', 'contract-1');
    expect((tenantMailerService.sendTenantEmail as jest.Mock).mock.calls.map(([message]) => message.to)).toEqual([
      'buyer@example.com', 'owner@example.com', 'owner@example.com',
    ]);
    expect(mockDb.contract.updateMany).toHaveBeenCalledTimes(2);
    expect(mockDb.contract.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({ data: { finalOwnerEmailSentAt: expect.any(Date) } }));

    mockDb.contract.findFirst.mockResolvedValue({ ...customerSent, finalOwnerEmailSentAt: new Date() });
    await contractsService.emailFinalSignedCopies('tenant-1', 'contract-1');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledTimes(3);
  });

  it('blocks an expired signing token and a cross-tenant internal link lookup', async () => {
    mockDb.contract.findFirst.mockResolvedValueOnce(issuedContract({ signingExpiresAt: new Date(Date.now() - 1000) })).mockResolvedValueOnce(null);
    await expect(contractsService.getPublicSigning(testToken)).rejects.toThrow('expired');
    await expect(contractsService.getSigningUrlForTenant('tenant-other', 'contract-1')).rejects.toThrow('unavailable');
    expect(mockDb.contract.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'contract-1', tenantId: 'tenant-other', status: 'SENT' } }));
  });

  it('serves a public signing PDF only when its tenant-scoped stored checksum matches', async () => {
    const bytes = Buffer.from('%PDF-1.7\noriginal contract PDF');
    mockDb.contract.findFirst.mockResolvedValue(issuedContract());
    (filesService.download as jest.Mock).mockResolvedValue({ filePath: '/tenant/contract.pdf', fileName: 'contract.pdf' });
    jest.spyOn(fs, 'readFile').mockResolvedValue(bytes as never);
    mockDb.file.findFirst.mockResolvedValue({ checksum: crypto.createHash('sha256').update(bytes).digest('hex') });

    await expect(contractsService.getPublicSigningPdf(testToken)).resolves.toEqual({ buffer: bytes, fileName: 'contract.pdf' });
    expect(filesService.download).toHaveBeenCalledWith('sent-file', 'tenant-1');
    expect(mockDb.file.findFirst).toHaveBeenCalledWith({
      where: { id: 'sent-file', tenantId: 'tenant-1', deletedAt: null }, select: { checksum: true },
    });
  });

  it('blocks a changed public signing PDF or missing checksum metadata', async () => {
    mockDb.contract.findFirst.mockResolvedValue(issuedContract());
    (filesService.download as jest.Mock).mockResolvedValue({ filePath: '/tenant/contract.pdf', fileName: 'contract.pdf' });
    jest.spyOn(fs, 'readFile').mockResolvedValue(Buffer.from('changed bytes') as never);
    mockDb.file.findFirst.mockResolvedValueOnce({ checksum: crypto.createHash('sha256').update('original bytes').digest('hex') })
      .mockResolvedValueOnce(null);

    await expect(contractsService.getPublicSigningPdf(testToken)).rejects.toThrow('failed its integrity check');
    await expect(contractsService.getPublicSigningPdf(testToken)).rejects.toThrow('cannot be verified');
  });

  it('prevents two signers from claiming the same contract', async () => {
    mockDb.contract.findFirst.mockResolvedValue(issuedContract());
    mockDb.contract.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(contractsService.signPublicContract(testToken, 'Buyer Person')).rejects.toThrow('already in use');
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('keeps a failed signing request retryable if the outbox transaction fails', async () => {
    mockDb.contract.findFirst.mockResolvedValue(issuedContract());
    mockRepository.findById.mockResolvedValue({ ...issuedContract(), status: 'SENT', ownerSignerUserId: 'owner-user' });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('original-pdf'), fileName: 'contract.pdf' });
    jest.spyOn(contractsService as any, 'appendSignaturePdf').mockResolvedValue({ buffer: Buffer.from('signed-pdf'), fileName: 'signed-contract.pdf' });
    jest.spyOn(contractsService as any, 'saveSignedPdf').mockResolvedValue('signed-file');
    (domainEventOutbox.enqueue as jest.Mock).mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(contractsService.signPublicContract(testToken, 'Buyer Person')).rejects.toThrow('outbox unavailable');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: { signingStatus: 'ISSUED', signingProcessingAt: null } }));
  });

  it('reuses the original consent time on retry so the signed PDF remains identical', async () => {
    const consentAt = new Date('2026-05-02T10:30:00.000Z');
    mockDb.contract.findFirst.mockResolvedValue(issuedContract({ signerName: 'Buyer Person', signingConsentAt: consentAt }));
    mockRepository.findById.mockResolvedValue({ ...issuedContract(), status: 'SENT', ownerSignerUserId: 'owner-user' });
    jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('original-pdf'), fileName: 'contract.pdf' });
    const append = jest.spyOn(contractsService as any, 'appendSignaturePdf').mockResolvedValue({ buffer: Buffer.from('same-pdf'), fileName: 'signed-contract.pdf' });
    jest.spyOn(contractsService as any, 'saveSignedPdf').mockResolvedValue('signed-file');

    await contractsService.signPublicContract(testToken, 'Buyer Person');

    expect(append).toHaveBeenCalledWith(Buffer.from('original-pdf'), expect.anything(), 'Buyer Person', consentAt, expect.any(String));
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ signingConsentAt: consentAt }) }));
  });

  it('repairs a partially registered signed file without creating another one', async () => {
    mockDb.file.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'partial-file' });
    (documentsService.categories as jest.Mock).mockResolvedValue([{ id: 'contracts-category', name: 'Contracts' }]);
    (documentsService.update as jest.Mock).mockResolvedValue({ id: 'partial-file' });
    mockDb.documentMetadata.updateMany.mockResolvedValue({ count: 1 });

    const fileId = await (contractsService as any).saveSignedPdf(issuedContract(), Buffer.from('pdf'), 'signed-contract.pdf', { signerName: 'Buyer Person' });

    expect(fileId).toBe('partial-file');
    expect(documentsService.update).toHaveBeenCalledWith('partial-file', 'tenant-1', expect.objectContaining({ linkedEntityType: 'Contract', linkedEntityId: 'contract-1' }));
    expect(mockDb.documentMetadata.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-1', fileId: 'partial-file' } }));
  });

  it('atomically declines a sent contract from the CRM and retains read-only link hashes', async () => {
    const issued = issuedContract();
    mockRepository.findById.mockResolvedValueOnce(issued).mockResolvedValueOnce({ ...issued, status: 'CANCELLED', signingStatus: 'DECLINED' });
    await contractsService.decline('contract-1', 'tenant-1', 'employee-1', 'Budget paused');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'contract-1', tenantId: 'tenant-1', status: 'SENT', signingStatus: { in: expect.arrayContaining(['ISSUED', 'OWNER_ISSUED']) } }),
      data: expect.objectContaining({ status: 'CANCELLED', signingStatus: 'DECLINED', declineReason: 'Budget paused', declinedByRole: 'TEAM', declinedByUserId: 'employee-1', signingTokenEncrypted: null, ownerSigningTokenEncrypted: null }),
    }));
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.declined', expect.objectContaining({ tenantId: 'tenant-1', reason: 'Budget paused', declinedByRole: 'TEAM' }), expect.anything());
    expect(mockDb.salesReminderSchedule.updateMany).toHaveBeenCalled();
  });

  it('lets the customer decline before signing and keeps the signing link read-only', async () => {
    const issued = issuedContract();
    mockDb.contract.findFirst.mockResolvedValueOnce(issued).mockResolvedValue({ ...issued, status: 'CANCELLED', signingStatus: 'DECLINED', declinedAt: new Date(), declinedByRole: 'CUSTOMER', declineReason: 'Terms need changes' });
    mockRepository.findById.mockResolvedValue({ ...issued, status: 'CANCELLED', signingStatus: 'DECLINED' });
    await contractsService.declinePublicContract(testToken, 'Terms need changes');
    expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ signingTokenHash: issued.signingTokenHash, status: 'SENT' }),
      data: expect.objectContaining({ status: 'CANCELLED', declinedByRole: 'CUSTOMER', declinedByEmail: 'buyer@example.com', signingStatus: 'DECLINED' }),
    }));
    const view = await contractsService.getPublicSigning(testToken);
    expect(view).toEqual(expect.objectContaining({ canSign: false, canDecline: false, declinedByRole: 'CUSTOMER', declineReason: 'Terms need changes' }));
    await expect(contractsService.signPublicContract(testToken, 'Buyer Person')).rejects.toThrow();
    expect(mockDb.contract.updateMany).toHaveBeenCalledTimes(1);
  });

  it('lets either party decline after the customer has signed but before the company signs', async () => {
    for (const [token, role] of [[testToken, 'CUSTOMER'], [ownerToken, 'OWNER']] as const) {
      jest.clearAllMocks();
      const issued = ownerIssuedContract();
      mockDb.contract.findFirst.mockResolvedValue(issued);
      mockRepository.findById.mockResolvedValue({ ...issued, status: 'CANCELLED', signingStatus: 'DECLINED' });
      mockDb.contract.updateMany.mockResolvedValue({ count: 1 });
      mockDb.$transaction.mockImplementation(async (work) => work(mockDb));
      await contractsService.declinePublicContract(token);
      expect(mockDb.contract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ signingStatus: { in: expect.arrayContaining(['OWNER_ISSUED']) } }),
        data: expect.objectContaining({ declinedByRole: role, declinedByEmail: role === 'OWNER' ? 'owner@example.com' : 'buyer@example.com' }),
      }));
      expect(mockDb.contract.updateMany.mock.calls[0][0].data).not.toHaveProperty('customerSignedFileId');
    }
  });

  it('rejects decline when signing has claimed the contract or it is fully signed', async () => {
    mockDb.contract.findFirst.mockResolvedValueOnce(issuedContract({ signingStatus: 'PROCESSING' }));
    await expect(contractsService.declinePublicContract(testToken)).rejects.toThrow();
    mockDb.contract.findFirst.mockResolvedValueOnce(issuedContract());
    mockDb.contract.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(contractsService.declinePublicContract(testToken)).rejects.toThrow('changed');
    mockDb.contract.findFirst.mockResolvedValueOnce(ownerIssuedContract({ status: 'ACTIVE', signingStatus: 'SIGNED' }));
    await expect(contractsService.declinePublicContract(ownerToken)).rejects.toThrow();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('keeps the customer-signed PDF available to the CRM after decline', async () => {
    mockRepository.findById.mockResolvedValue(ownerIssuedContract({ status: 'CANCELLED', signingStatus: 'DECLINED' }));
    const read = jest.spyOn(contractsService as any, 'readStoredPdf').mockResolvedValue({ buffer: Buffer.from('customer-signed'), fileName: 'customer.pdf' });
    const pdf = await contractsService.generatePdf('contract-1', 'tenant-1');
    expect(pdf.buffer).toEqual(Buffer.from('customer-signed'));
    expect(read).toHaveBeenCalledWith('tenant-1', 'customer-signed-file');
  });

  it('emails the other party after decline without including another signing link', async () => {
    mockDb.contract.findFirst.mockResolvedValue(ownerIssuedContract({ status: 'CANCELLED', signingStatus: 'DECLINED', declinedAt: new Date(), declinedByRole: 'OWNER', declineReason: 'Terms changed' }));
    await contractsService.emailDeclineNotice('tenant-1', 'contract-1');
    expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'buyer@example.com', subject: 'Contract CT-00001 declined',
      text: expect.stringContaining('Terms changed'),
    }));
    expect((tenantMailerService.sendTenantEmail as jest.Mock).mock.calls[0][0].text).not.toContain('/contract/sign/');
  });

  it('does not let the generic draft edit bypass decline evidence', async () => {
    mockRepository.findById.mockResolvedValue(baseContract);
    await expect(contractsService.update('contract-1', 'tenant-1', { status: 'CANCELLED' } as any)).rejects.toThrow('decline action');
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
  });

  it('enqueues expiry and blocks reopening a terminal contract', async () => {
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'EXPIRED' });
    await contractsService.updateStatus('contract-1', 'tenant-1', 'EXPIRED');
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.expired', expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1' }), expect.anything());

    mockRepository.findById.mockResolvedValue({ ...baseContract, status: 'EXPIRED' });
    await expect(contractsService.updateStatus('contract-1', 'tenant-1', 'SENT')).rejects.toThrow('can no longer be sent');
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('blocks a general update from marking a sent contract signed', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, status: 'SENT' });
    await expect(contractsService.update('contract-1', 'tenant-1', { status: 'ACTIVE' } as any)).rejects.toThrow('cannot be edited');
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('does not write a stale unchanged status during an ordinary edit', async () => {
    mockRepository.update.mockResolvedValue({ ...baseContract, title: 'Revised terms' });

    await contractsService.update('contract-1', 'tenant-1', { title: 'Revised terms', status: 'DRAFT' });

    expect(mockRepository.update).toHaveBeenCalledWith('contract-1', 'tenant-1', { title: 'Revised terms' }, mockDb);
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('saveContractPdfToDocuments is idempotent when a contract document already exists', async () => {
    mockRepository.findById.mockResolvedValue(baseContract);
    mockDb.file.findFirst.mockResolvedValue({ id: 'file-1', tenantId: 'tenant-1' });
    (documentsService.get as jest.Mock).mockResolvedValue({ id: 'file-1' });

    const document = await contractsService.saveContractPdfToDocuments('tenant-1', 'contract-1', 'employee-1', 'sent');

    expect(document).toEqual({ id: 'file-1' });
    expect(documentsService.get).toHaveBeenCalledWith('file-1', 'tenant-1');
  });

  it('never manufactures a signed PDF without recipient evidence', async () => {
    await expect(contractsService.saveContractPdfToDocuments('tenant-1', 'contract-1', undefined, 'signed'))
      .rejects.toThrow('no signed document');
    expect(mockDb.file.findFirst).not.toHaveBeenCalled();
  });

  it('returns the actual signed Document and signed PDF from Contracts', async () => {
    mockRepository.findById.mockResolvedValue({ ...issuedContract(), status: 'ACTIVE', signedFileId: 'signed-file' });
    (documentsService.get as jest.Mock).mockResolvedValue({ id: 'signed-file', linkedEntityType: 'Contract' });
    const document = await contractsService.saveContractPdfToDocuments('tenant-1', 'contract-1', undefined, 'signed');
    expect(document).toEqual({ id: 'signed-file', linkedEntityType: 'Contract' });
    expect(documentsService.get).toHaveBeenCalledWith('signed-file', 'tenant-1');
  });

  it('appends a readable signature certificate to the original PDF', async () => {
    const snapshot = { ...issuedContract().signingSnapshot, companyName: 'Acme Workspace' };
    const original = await (contractsService as any).renderContractPdf(snapshot);
    const originalHash = crypto.createHash('sha256').update(original.buffer).digest('hex');
    const signed = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Élodie Chen', new Date('2026-05-02T10:30:00.000Z'), originalHash);
    const { PDFDocument } = await import('pdf-lib');
    const parsed = await PDFDocument.load(signed.buffer);

    expect(parsed.getPageCount()).toBe(2);
    expect(signed.fileName).toBe('signed-contract-CT-00001.pdf');
    expect(signed.buffer.equals(original.buffer)).toBe(false);
  });

  it('places a visible signature on the selected original PDF page and retains the certificate', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const snapshot = { ...issuedContract().signingSnapshot, companyName: 'Acme Workspace' };
    const original = await (contractsService as any).renderContractPdf(snapshot);
    const source = await PDFDocument.load(original.buffer);
    const signed = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person',
      new Date('2026-05-02T10:30:00.000Z'), crypto.createHash('sha256').update(original.buffer).digest('hex'),
      { kind: 'TYPED', placement: { page: 1, x: 0.4, y: 0.7 } });
    const parsed = await PDFDocument.load(signed.buffer);

    expect(parsed.getPageCount()).toBe(source.getPageCount() + 1);
    expect(parsed.getPage(0).node.Contents()?.toString()).not.toBe(source.getPage(0).node.Contents()?.toString());
    expect(signed.buffer.equals(original.buffer)).toBe(false);
  });

  it('embeds the server signing date and optional time on the original PDF page', async () => {
    const { PDFDocument, PDFDict, PDFName } = await import('pdf-lib');
    const snapshot = { ...issuedContract().signingSnapshot, companyName: 'Acme Workspace' };
    const original = await (contractsService as any).renderContractPdf(snapshot);
    const signedAt = new Date('2026-05-02T10:30:00.000Z');
    const hash = crypto.createHash('sha256').update(original.buffer).digest('hex');
    const visual = { kind: 'TYPED', placement: { page: 1, x: 0.4, y: 0.7, width: 0.32, height: 0.08 },
      dateStamp: { placement: { page: 1, x: 0.2, y: 0.55, width: 0.32, height: 0.08 }, includeTime: true, timeZone: 'America/Toronto' } };
    const withDate = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', signedAt, hash, visual);
    const withoutDate = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', signedAt, hash, { kind: visual.kind, placement: visual.placement });
    const parsed = await PDFDocument.load(withDate.buffer);
    const withoutParsed = await PDFDocument.load(withoutDate.buffer);
    expect(parsed.getPageCount()).toBe(2);
    expect(withDate.buffer.equals(withoutDate.buffer)).toBe(false);
    expect(parsed.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)?.keys().length).toBeGreaterThan(
      withoutParsed.getPage(0).node.Resources()?.lookup(PDFName.of('XObject'), PDFDict)?.keys().length || 0);
    expect(withDate.buffer.length).toBeGreaterThan(withoutDate.buffer.length);
  });

  it('uses the selected signature width and height in the final PDF', async () => {
    const snapshot = { ...issuedContract().signingSnapshot, companyName: 'Acme Workspace' };
    const original = await (contractsService as any).renderContractPdf(snapshot);
    const hash = crypto.createHash('sha256').update(original.buffer).digest('hex');
    const signedAt = new Date('2026-05-02T10:30:00.000Z');
    const small = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', signedAt, hash,
      { kind: 'TYPED', placement: { page: 1, x: 0.2, y: 0.7, width: 0.2, height: 0.05 } });
    const large = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', signedAt, hash,
      { kind: 'TYPED', placement: { page: 1, x: 0.2, y: 0.7, width: 0.5, height: 0.2 } });

    expect(small.buffer.equals(large.buffer)).toBe(false);
    await expect((contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', signedAt, hash,
      { kind: 'TYPED', placement: { page: 1, x: 0.7, y: 0.7, width: 0.5, height: 0.2 } })).rejects.toThrow('valid location');
  });

  it('embeds a drawn signature on the chosen PDF page', async () => {
    const sharp = (await import('sharp')).default;
    const { PDFDocument } = await import('pdf-lib');
    const snapshot = { ...issuedContract().signingSnapshot, companyName: 'Acme Workspace' };
    const original = await (contractsService as any).renderContractPdf(snapshot);
    const source = await PDFDocument.load(original.buffer);
    const ink = await sharp(Buffer.from('<svg width="640" height="180"><path d="M40 100 Q200 15 360 110" fill="none" stroke="#192a33" stroke-width="10"/></svg>')).png().toBuffer();
    const signed = await (contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person',
      new Date('2026-05-02T10:30:00.000Z'), crypto.createHash('sha256').update(original.buffer).digest('hex'),
      { kind: 'DRAWN', dataUrl: `data:image/png;base64,${ink.toString('base64')}`, placement: { page: 1, x: 0.4, y: 0.7 } });
    const parsed = await PDFDocument.load(signed.buffer);

    expect(parsed.getPageCount()).toBe(source.getPageCount() + 1);
    expect(parsed.getPage(0).node.Contents()?.toString()).not.toBe(source.getPage(0).node.Contents()?.toString());
  });

  it('rejects an invalid PDF page and an empty drawn signature', async () => {
    const sharp = (await import('sharp')).default;
    const snapshot = { ...issuedContract().signingSnapshot, companyName: 'Acme Workspace' };
    const original = await (contractsService as any).renderContractPdf(snapshot);
    const hash = crypto.createHash('sha256').update(original.buffer).digest('hex');
    const blank = await sharp({ create: { width: 640, height: 180, channels: 4, background: '#00000000' } }).png().toBuffer();
    const white = await sharp({ create: { width: 640, height: 180, channels: 4, background: '#ffffffff' } }).png().toBuffer();

    await expect((contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', new Date(), hash,
      { kind: 'TYPED', placement: { page: 999, x: 0.4, y: 0.7 } })).rejects.toThrow('valid location');
    await expect((contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', new Date(), hash,
      { kind: 'DRAWN', dataUrl: `data:image/png;base64,${blank.toString('base64')}`, placement: { page: 1, x: 0.4, y: 0.7 } })).rejects.toThrow('Draw your signature');
    await expect((contractsService as any).appendSignaturePdf(original.buffer, snapshot, 'Buyer Person', new Date(), hash,
      { kind: 'DRAWN', dataUrl: `data:image/png;base64,${white.toString('base64')}`, placement: { page: 1, x: 0.4, y: 0.7 } })).rejects.toThrow('Draw your signature');
  });

  it('paginates long scope and terms so the contract remains readable', async () => {
    const { PDFDocument } = await import('pdf-lib');
    const original = await (contractsService as any).renderContractPdf({
      ...baseContract,
      clientName: 'Acme',
      companyName: 'Acme Workspace',
      description: 'Implementation scope and deliverables. '.repeat(250),
      terms: 'Service terms and conditions. '.repeat(300),
    });
    const parsed = await PDFDocument.load(original.buffer);

    expect(parsed.getPageCount()).toBeGreaterThan(1);
  });

  it('freezes a custom design in the signing snapshot and renders its page size and sections', async () => {
    const design = {
      version: 1,
      theme: { accentColor: '#287FA0', fontFamily: 'times', pageSize: 'A4', showLogo: false },
      sections: [
        { id: 'scope', type: 'CLAUSE', title: 'Services', body: 'Deliver {{contract.title}} for {{counterparty.name}}.' },
        { id: 'break', type: 'PAGE_BREAK' },
        { id: 'terms', type: 'BULLETS', title: 'Conditions', items: ['First condition', 'Second condition'] },
      ],
    };
    const contract = { ...baseContract, design, clientName: 'Acme', companyName: 'Acme Workspace' };
    const snapshot = (contractsService as any).signingSnapshot(contract);
    expect(snapshot.design).toEqual(design);

    const rendered = await (contractsService as any).renderContractPdf(snapshot);
    const { PDFDocument } = await import('pdf-lib');
    const parsed = await PDFDocument.load(rendered.buffer);
    expect(parsed.getPageCount()).toBe(2);
    expect(parsed.getPage(0).getWidth()).toBeCloseTo(595.28, 0);
    const pdfContent = rendered.buffer.toString('latin1');
    expect(pdfContent).toContain('Deliver Sales Contract for Acme.');
    expect(pdfContent).toContain('First condition');
    expect(pdfContent).not.toContain('Standard terms');
  });

  it('renders formatted clauses, lists, and tables into the contract PDF', async () => {
    const formatted = {
      version: 1,
      theme: { accentColor: '#287FA0', fontFamily: 'helvetica', pageSize: 'A4', showLogo: false },
      sections: [{ id: 'formatted', type: 'CLAUSE', title: 'Terms', body: 'Important scope First milestone Item Price Service 150', richText: {
        type: 'doc', content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Important scope', marks: [{ type: 'bold' }, { type: 'textStyle', attrs: { fontSize: '18px', color: '#1d4ed8', backgroundColor: '#fef08a' } }] }] },
          { type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'First milestone' }] }] }] },
          { type: 'table', content: [
            { type: 'tableRow', content: [{ type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Item' }] }] }, { type: 'tableHeader', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Price' }] }] }] },
            { type: 'tableRow', content: [{ type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Service' }] }] }, { type: 'tableCell', content: [{ type: 'paragraph', content: [{ type: 'text', text: '150' }] }] }] },
          ] },
        ],
      } }],
    };
    const rendered = await (contractsService as any).renderContractPdf({ ...baseContract, design: formatted, clientName: 'Acme' });
    const { PDFDocument } = await import('pdf-lib');
    expect((await PDFDocument.load(rendered.buffer)).getPageCount()).toBe(1);
    const pdfContent = rendered.buffer.toString('latin1');
    expect(pdfContent).toContain('(Important) Tj');
    expect(pdfContent).toContain('(scope) Tj');
    expect(pdfContent).toContain('(milestone) Tj');
    expect(pdfContent).toContain('Service');
    expect(pdfContent).toContain('Price');
    expect(pdfContent).toContain('/F2 13.5 Tf');
    expect(pdfContent).toContain('1. 0.94 0.54 rg');
  });

  it('serves the frozen design on the public signing link even if the draft design changes', async () => {
    const frozenDesign = {
      version: 1,
      theme: { accentColor: '#287FA0', fontFamily: 'times', pageSize: 'A4', showLogo: false },
      sections: [{ id: 'terms', type: 'CLAUSE', title: 'Agreed terms', body: 'Frozen agreement text' }],
    };
    mockDb.contract.findFirst.mockResolvedValue(issuedContract({
      design: { ...frozenDesign, sections: [{ id: 'edited', type: 'CLAUSE', body: 'Later edit' }] },
      signingSnapshot: { ...issuedContract().signingSnapshot, design: frozenDesign },
    }));
    const response = await contractsService.getPublicSigning(testToken);
    expect(response.contract.design).toEqual(frozenDesign);
    expect(JSON.stringify(response.contract)).not.toContain('Later edit');
  });

  it('createInvoiceFromContract creates a tenant-scoped invoice from contract line items once', async () => {
    mockRepository.findById.mockResolvedValue(baseContract);
    (invoicesService.create as jest.Mock).mockResolvedValue({ id: 'invoice-1' });

    await contractsService.createInvoiceFromContract('contract-1', 'tenant-1', { dueInDays: 14 });

    expect(mockDb.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', contractId: 'contract-1' },
    }));
    expect(invoicesService.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      clientId: 'client-1',
      contactId: 'contact-1',
      clientEmail: 'buyer@example.com',
      quoteId: 'quote-1',
      projectId: 'deal-1',
      contractId: 'contract-1',
      notes: 'Contract: CT-00001',
      items: [expect.objectContaining({ description: 'Implementation', amount: 2500 })],
    }), { automationKey: 'contract-invoice:contract-1' });
    const invoiceData = (invoicesService.create as jest.Mock).mock.calls[0][1];
    expect(new Date(invoiceData.dueDate).getTime() - new Date(invoiceData.issueDate).getTime())
      .toBeGreaterThanOrEqual(13 * 24 * 60 * 60 * 1000);
  });

  it('returns a previously linked contract invoice without creating a second one', async () => {
    mockDb.invoice.findMany.mockResolvedValueOnce([{ id: 'invoice-existing', tenantId: 'tenant-1', contractId: 'contract-1' }]);

    const result = await contractsService.createInvoiceFromContract('contract-1', 'tenant-1');

    expect(result.id).toBe('invoice-existing');
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('carries proposal tax and discount into the generated contract invoice', async () => {
    mockRepository.findById.mockResolvedValue({
      ...baseContract,
      quote: {
        ...baseContract.quote,
        subtotal: 2500,
        discountAmount: 100,
        taxRate: 13,
        taxAmount: 312,
        total: 2712,
      },
    });
    (invoicesService.create as jest.Mock).mockResolvedValue({ id: 'invoice-1' });

    await contractsService.createInvoiceFromContract('contract-1', 'tenant-1');

    expect(invoicesService.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      contractId: 'contract-1',
      taxRate: 13,
      discountAmount: 100,
    }), { automationKey: 'contract-invoice:contract-1' });
  });

  it('adopts one exact legacy automation draft without duplicating it', async () => {
    const legacy = { id: 'legacy-invoice', tenantId: 'tenant-1', contractId: null };
    mockDb.invoice.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([legacy]);
    mockDb.invoice.findFirst.mockImplementation(({ where }) => Promise.resolve(where.id === legacy.id ? { ...legacy, contractId: 'contract-1' } : null));

    const result = await contractsService.createInvoiceFromContract('contract-1', 'tenant-1');

    expect(result.contractId).toBe('contract-1');
    expect(mockDb.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-1', contractId: null, clientId: 'client-1',
        notes: 'Draft invoice created from signed contract CT-00001.',
      }),
    }));
    expect(mockDb.invoice.updateMany).toHaveBeenCalledWith({
      where: { id: 'legacy-invoice', tenantId: 'tenant-1', contractId: null, automationKey: null },
      data: { contractId: 'contract-1', automationKey: 'contract-invoice:contract-1' },
    });
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('stops when legacy drafts are ambiguous instead of generating another invoice', async () => {
    mockDb.invoice.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'a' }, { id: 'b' }]);

    await expect(contractsService.createInvoiceFromContract('contract-1', 'tenant-1'))
      .rejects.toThrow('Multiple older draft invoices match this contract');
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('flags a linked invoice alongside an old unlinked draft for manual review', async () => {
    mockDb.invoice.findMany
      .mockResolvedValueOnce([{ id: 'linked-invoice', contractId: 'contract-1' }])
      .mockResolvedValueOnce([{ id: 'legacy-invoice', contractId: null }]);

    await expect(contractsService.createInvoiceFromContract('contract-1', 'tenant-1'))
      .rejects.toThrow('Multiple invoices match this contract');
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('rejects an automation key associated with the wrong contract', async () => {
    mockDb.invoice.findFirst.mockResolvedValueOnce({ id: 'mislinked', contractId: 'contract-other' });

    await expect(contractsService.createInvoiceFromContract('contract-1', 'tenant-1'))
      .rejects.toThrow('linked to a different contract');
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('returns the invoice won by another worker after a unique-key race', async () => {
    let createAttempted = false;
    mockDb.invoice.findFirst.mockImplementation(({ where }) => Promise.resolve(
      where.automationKey && createAttempted
        ? { id: 'winner', tenantId: 'tenant-1', contractId: 'contract-1' }
        : null,
    ));
    (invoicesService.create as jest.Mock).mockImplementation(async () => {
      createAttempted = true;
      throw Object.assign(new Error('Unique constraint'), { code: 'P2002' });
    });

    const result = await contractsService.createInvoiceFromContract('contract-1', 'tenant-1');

    expect(result.id).toBe('winner');
    expect(invoicesService.create).toHaveBeenCalledTimes(1);
    expect(mockDb.invoice.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', automationKey: 'contract-invoice:contract-1' },
    }));
  });

  it('rejects a contract outside the tenant before looking for invoices', async () => {
    mockRepository.findById.mockResolvedValue(null);

    await expect(contractsService.createInvoiceFromContract('contract-other', 'tenant-1'))
      .rejects.toThrow('Contract not found');
    expect(mockDb.invoice.findFirst).not.toHaveBeenCalled();
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('create rejects cross-tenant linked clients', async () => {
    mockDb.client.findFirst.mockResolvedValue(null);

    await expect(contractsService.create('tenant-1', {
      title: 'Bad Contract',
      clientId: 'client-other',
      value: 100,
      startDate: '2026-05-01',
      endDate: '2026-06-01',
    } as any)).rejects.toThrow('Company does not exist for this tenant.');
  });

  it('creates an individual contractor agreement without a company or sales links', async () => {
    const contractor = { ...baseContract, kind: 'CONTRACTOR', clientId: null, client: null, projectId: null, quoteId: null, contact: { ...baseContract.contact, companyId: null } };
    mockRepository.create.mockResolvedValue(contractor);

    const result = await contractsService.create('tenant-1', {
      kind: 'CONTRACTOR', title: 'Independent contractor agreement', contactId: 'contact-1',
      value: 1500, startDate: '2026-10-18', endDate: '2026-11-18',
    });

    expect(mockDb.contact.findFirst).toHaveBeenCalledWith({ where: { id: 'contact-1', tenantId: 'tenant-1' }, select: { id: true } });
    expect(mockDb.client.findFirst).not.toHaveBeenCalled();
    expect(mockRepository.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ kind: 'CONTRACTOR', projectId: null }), undefined, mockDb);
    expect(result).toEqual(expect.objectContaining({ kind: 'CONTRACTOR', clientId: null, contactId: 'contact-1' }));
  });

  it('rejects a contractor contact owned by another tenant', async () => {
    mockDb.contact.findFirst.mockResolvedValue(null);

    await expect(contractsService.create('tenant-1', {
      kind: 'CONTRACTOR', title: 'Independent contractor agreement', contactId: 'foreign-contact',
      value: 1500, startDate: '2026-10-18', endDate: '2026-11-18',
    })).rejects.toThrow('Contractor contact does not exist for this tenant');
    expect(mockRepository.create).not.toHaveBeenCalled();
  });

  it('does not create a customer invoice from a contractor agreement', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, kind: 'CONTRACTOR', clientId: null, client: null, quoteId: null, projectId: null });

    await expect(contractsService.createInvoiceFromContract('contract-1', 'tenant-1'))
      .rejects.toThrow('Contractor agreements do not create customer invoices');
    expect(invoicesService.create).not.toHaveBeenCalled();
  });

  it('create rejects a contact from another selected company', async () => {
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-other' });

    await expect(contractsService.create('tenant-1', {
      title: 'Bad Contact Contract',
      clientId: 'client-1',
      contactId: 'contact-1',
      value: 100,
      startDate: '2026-05-01',
      endDate: '2026-06-01',
    } as any)).rejects.toThrow('Contact does not belong to the selected company.');
  });

  it('creates a contract with the exact tenant-scoped Deal and Proposal links', async () => {
    mockRepository.create.mockResolvedValue(baseContract);

    const result = await contractsService.create('tenant-1', {
      title: 'Sales Contract',
      clientId: 'client-1',
      contactId: 'contact-1',
      projectId: 'deal-1',
      quoteId: 'quote-1',
      value: 2500,
      startDate: '2026-05-01',
      endDate: '2026-06-01',
    }, 'employee-1');

    expect(mockDb.quote.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'quote-1', tenantId: 'tenant-1' } }));
    expect(mockDb.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null } }));
    expect(mockRepository.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ projectId: 'deal-1', quoteId: 'quote-1' }), 'employee-1', mockDb);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.created', expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1' }), expect.anything());
    expect(result).toEqual(expect.objectContaining({ projectId: 'deal-1', quoteId: 'quote-1' }));
  });

  it('uses the tenant-scoped Proposal mirror Deal when the contract omits it', async () => {
    mockDb.proposal.findMany.mockResolvedValue([{ projectId: 'deal-1', clientId: 'client-1' }]);
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'client-1', quoteId: null });
    mockRepository.create.mockImplementation(async (_tenantId, input) => ({ ...baseContract, projectId: input.projectId }));

    const result = await contractsService.create('tenant-1', {
      title: 'Sales Contract', clientId: 'client-1', quoteId: 'quote-1', value: 2500,
      startDate: '2026-05-01', endDate: '2026-06-01',
    });

    expect(mockDb.proposal.findMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', quoteId: 'quote-1' },
      select: { projectId: true, clientId: true },
      take: 2,
    });
    expect(mockRepository.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ projectId: 'deal-1' }), undefined, mockDb);
    expect(result.projectId).toBe('deal-1');
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.created', expect.objectContaining({ projectId: 'deal-1' }), expect.anything());
  });

  it('rejects a same-company Proposal linked to another Deal', async () => {
    mockDb.proposal.findMany.mockResolvedValue([{ projectId: 'deal-2', clientId: 'client-1' }]);

    await expect(contractsService.create('tenant-1', {
      title: 'Wrong Deal', clientId: 'client-1', projectId: 'deal-1', quoteId: 'quote-1', value: 100,
      startDate: '2026-05-01', endDate: '2026-06-01',
    })).rejects.toThrow('Proposal does not belong to the selected deal.');

    expect(mockRepository.create).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('rejects ambiguous Proposal mirrors before writing the contract', async () => {
    mockDb.proposal.findMany.mockResolvedValue([
      { projectId: 'deal-1', clientId: 'client-1' },
      { projectId: 'deal-2', clientId: 'client-1' },
    ]);

    await expect(contractsService.create('tenant-1', {
      title: 'Ambiguous', clientId: 'client-1', quoteId: 'quote-1', value: 100,
      startDate: '2026-05-01', endDate: '2026-06-01',
    })).rejects.toThrow('ambiguous Deal links');
    expect(mockRepository.create).not.toHaveBeenCalled();
  });

  it('rejects cross-tenant or cross-company proposal and deal links', async () => {
    const input = { title: 'Contract', clientId: 'client-1', projectId: 'deal-1', quoteId: 'quote-1', value: 100, startDate: '2026-05-01', endDate: '2026-06-01' };
    mockDb.project.findFirst.mockResolvedValueOnce(null);
    await expect(contractsService.create('tenant-1', input)).rejects.toThrow('Deal does not exist for this tenant.');

    mockDb.project.findFirst.mockResolvedValueOnce({ id: 'deal-1', clientId: 'client-other', quoteId: 'quote-1' });
    await expect(contractsService.create('tenant-1', input)).rejects.toThrow('Deal does not belong to the selected company.');

    mockDb.project.findFirst.mockResolvedValueOnce({ id: 'deal-1', clientId: 'client-1', quoteId: 'quote-other' });
    await expect(contractsService.create('tenant-1', input)).rejects.toThrow('Proposal does not belong to the selected deal.');

    mockDb.quote.findFirst.mockResolvedValueOnce(null);
    await expect(contractsService.create('tenant-1', input)).rejects.toThrow('Proposal does not exist for this tenant.');

    mockDb.quote.findFirst.mockResolvedValueOnce({ id: 'quote-1', clientId: 'client-other' });
    await expect(contractsService.create('tenant-1', input)).rejects.toThrow('Proposal does not belong to the selected company.');
    expect(mockRepository.create).not.toHaveBeenCalled();
  });

  it('accepts a lead-origin Proposal only when the selected Deal links it to the company', async () => {
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1', clientId: null });
    mockRepository.create.mockResolvedValue(baseContract);

    await contractsService.create('tenant-1', {
      title: 'Converted lead agreement', clientId: 'client-1', projectId: 'deal-1', quoteId: 'quote-1',
      value: 100, startDate: '2026-05-01', endDate: '2026-06-01',
    });
    expect(mockRepository.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ quoteId: 'quote-1', projectId: 'deal-1' }), undefined, mockDb);

    await expect(contractsService.create('tenant-1', {
      title: 'Unlinked agreement', clientId: 'client-1', quoteId: 'quote-1',
      value: 100, startDate: '2026-05-01', endDate: '2026-06-01',
    })).rejects.toThrow('Proposal must be linked to the selected company or deal.');
  });

  it('validates retained links when changing company and persists explicit link edits', async () => {
    mockRepository.findById.mockResolvedValue(baseContract);
    await expect(contractsService.update('contract-1', 'tenant-1', { clientId: 'client-other' }))
      .rejects.toThrow('Contact does not belong to the selected company.');
    expect(mockRepository.update).not.toHaveBeenCalled();

    mockRepository.update.mockResolvedValue({ ...baseContract, quoteId: null, quote: null, projectId: null, project: null });
    const result = await contractsService.update('contract-1', 'tenant-1', { quoteId: null, projectId: null });
    expect(mockRepository.update).toHaveBeenCalledWith('contract-1', 'tenant-1', { quoteId: null, projectId: null }, mockDb);
    expect(result).toEqual(expect.objectContaining({ quoteId: null, projectId: null }));
  });

  it('repairs a missing Contract Deal link on edit when its Proposal has one', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, projectId: null, project: null });
    mockDb.proposal.findMany.mockResolvedValue([{ projectId: 'deal-1', clientId: 'client-1' }]);
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'client-1', quoteId: null });
    mockRepository.update.mockResolvedValue({ ...baseContract, title: 'Revised', projectId: 'deal-1' });

    await contractsService.update('contract-1', 'tenant-1', { title: 'Revised' });

    expect(mockRepository.update).toHaveBeenCalledWith('contract-1', 'tenant-1', { title: 'Revised', projectId: 'deal-1' }, mockDb);
  });
});
