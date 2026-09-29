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
  client: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  quote: { findFirst: jest.fn() },
  proposal: { findMany: jest.fn() },
  project: { findFirst: jest.fn() },
  invoice: { count: jest.fn(), findFirst: jest.fn(), findMany: jest.fn(), updateMany: jest.fn() },
  file: { findFirst: jest.fn() },
  documentMetadata: { updateMany: jest.fn() },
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
  filesService: { create: jest.fn() },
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
import { automationIdempotencyService } from '../../src/modules/automation/automation-idempotency.service';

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

describe('ContractsService Sales CRM readiness', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1', clientId: 'client-1' });
    mockDb.proposal.findMany.mockResolvedValue([]);
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'client-1', quoteId: 'quote-1' });
    mockDb.invoice.count.mockResolvedValue(7);
    mockDb.invoice.findFirst.mockResolvedValue(null);
    mockDb.invoice.findMany.mockResolvedValue([]);
    mockDb.invoice.updateMany.mockResolvedValue({ count: 1 });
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

  it('send emails through the tenant mailer and enqueues contract.sent with tenant-scoped context', async () => {
    mockRepository.findById.mockResolvedValue(baseContract);
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'SENT' });
    jest.spyOn(contractsService, 'generatePdf').mockResolvedValueOnce({
      buffer: Buffer.from('contract-pdf'),
      fileName: 'contract-CT-00001.pdf',
    });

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

  it('does not send again when the contract was already sent', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, status: 'SENT' });

    const result = await contractsService.send('contract-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('SENT');
    expect(tenantMailerService.sendTenantEmail).not.toHaveBeenCalled();
    expect(automationIdempotencyService.runOnce).not.toHaveBeenCalled();
  });

  it('does not mark SENT or enqueue when the tenant mailer rejects delivery', async () => {
    (tenantMailerService.sendTenantEmail as jest.Mock).mockResolvedValue({ sent: false, error: 'SMTP unavailable' });
    jest.spyOn(contractsService, 'generatePdf').mockResolvedValueOnce({ buffer: Buffer.from('pdf'), fileName: 'contract.pdf' });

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
    jest.spyOn(contractsService, 'generatePdf').mockResolvedValueOnce({ buffer: Buffer.from('pdf'), fileName: 'contract.pdf' });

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

  it('sign and decline emit the correct automation events once per action call', async () => {
    mockRepository.findById
      .mockResolvedValueOnce(baseContract)
      .mockResolvedValueOnce({ ...baseContract, status: 'SENT' });
    mockRepository.updateIfStatus
      .mockResolvedValueOnce({ ...baseContract, status: 'ACTIVE', signedAt: new Date('2026-05-02T00:00:00.000Z') })
      .mockResolvedValueOnce({ ...baseContract, status: 'CANCELLED' });

    await contractsService.sign('contract-1', 'tenant-1', 'employee-1');
    await contractsService.decline('contract-1', 'tenant-1', 'employee-1', 'Budget paused');

    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.signed', expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1' }), expect.anything());
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.declined', expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1', reason: 'Budget paused' }), expect.anything());
  });

  it('does not update or emit signed automation again when the contract is already active', async () => {
    mockRepository.findById.mockResolvedValue({
      ...baseContract,
      status: 'ACTIVE',
      signedAt: new Date('2026-05-02T00:00:00.000Z'),
    });

    const result = await contractsService.sign('contract-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('ACTIVE');
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
    expect(mockActivityLogger.log).not.toHaveBeenCalled();
  });

  it('only enqueues once when a concurrent signing loses the status compare-and-swap', async () => {
    const active = { ...baseContract, status: 'ACTIVE', signedAt: new Date('2026-05-02T00:00:00.000Z') };
    mockRepository.findById
      .mockResolvedValueOnce(baseContract)
      .mockResolvedValueOnce(baseContract)
      .mockResolvedValueOnce(active);
    mockRepository.updateIfStatus.mockResolvedValueOnce(active).mockResolvedValueOnce(null);

    const first = await contractsService.sign('contract-1', 'tenant-1');
    const second = await contractsService.sign('contract-1', 'tenant-1');

    expect(first.status).toBe('ACTIVE');
    expect(second.status).toBe('ACTIVE');
    expect(mockRepository.updateIfStatus).toHaveBeenNthCalledWith(1, 'contract-1', 'tenant-1', 'DRAFT', { status: 'ACTIVE' }, mockDb);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('rolls back the status write when the outbox enqueue fails', async () => {
    let stored = { ...baseContract };
    mockDb.$transaction.mockImplementation(async (work) => {
      const before = stored;
      try {
        return await work(mockDb);
      } catch (error) {
        stored = before;
        throw error;
      }
    });
    mockRepository.findById.mockImplementation(async () => stored);
    mockRepository.updateIfStatus.mockImplementation(async () => {
      stored = { ...stored, status: 'ACTIVE' };
      return stored;
    });
    (domainEventOutbox.enqueue as jest.Mock).mockRejectedValueOnce(new Error('outbox unavailable'));

    await expect(contractsService.sign('contract-1', 'tenant-1')).rejects.toThrow('outbox unavailable');
    expect(stored.status).toBe('DRAFT');
    expect(mockActivityLogger.log).not.toHaveBeenCalled();
  });

  it('refuses a different tenant and does not enqueue an event', async () => {
    mockRepository.findById.mockResolvedValue(null);

    await expect(contractsService.sign('contract-1', 'tenant-other')).rejects.toThrow('Contract not found');
    expect(mockRepository.findById).toHaveBeenCalledWith('contract-1', 'tenant-other', mockDb);
    expect(mockRepository.updateIfStatus).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('enqueues expiry and blocks reopening a terminal contract', async () => {
    mockRepository.updateIfStatus.mockResolvedValue({ ...baseContract, status: 'EXPIRED' });
    await contractsService.updateStatus('contract-1', 'tenant-1', 'EXPIRED');
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.expired', expect.objectContaining({ tenantId: 'tenant-1', contractId: 'contract-1' }), expect.anything());

    mockRepository.findById.mockResolvedValue({ ...baseContract, status: 'EXPIRED' });
    await expect(contractsService.updateStatus('contract-1', 'tenant-1', 'SENT')).rejects.toThrow('can no longer be sent');
    expect(domainEventOutbox.enqueue).toHaveBeenCalledTimes(1);
  });

  it('enqueues the matching automation event when a general update changes contract status', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseContract, status: 'SENT' });
    mockRepository.updateIfStatus.mockResolvedValue({
      ...baseContract,
      status: 'ACTIVE',
      signedAt: new Date('2026-05-02T00:00:00.000Z'),
    });

    await contractsService.update('contract-1', 'tenant-1', { status: 'ACTIVE' } as any);

    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'contract.signed', expect.objectContaining({
      tenantId: 'tenant-1',
      contractId: 'contract-1',
      clientId: 'client-1',
      projectId: 'deal-1',
      quoteId: 'quote-1',
    }), expect.anything());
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
