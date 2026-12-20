const mockRepository = {
  create: jest.fn(),
  findById: jest.fn(),
  findMany: jest.fn(),
  update: jest.fn(),
  recordPayment: jest.fn(),
  delete: jest.fn(),
};

const mockDb = {
  tenant: { findUnique: jest.fn() },
  client: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  contact: { findFirst: jest.fn() },
  project: { findFirst: jest.fn() },
  quote: { findFirst: jest.fn() },
  contract: { findFirst: jest.fn() },
  tenantSettings: { findUnique: jest.fn() },
  invoice: { findFirst: jest.fn(), update: jest.fn(), count: jest.fn() },
  invoicePayment: { findFirst: jest.fn(), update: jest.fn(), findMany: jest.fn() },
  customerSubscription: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
};

jest.mock('../../src/modules/invoices/invoices.repository', () => ({
  invoicesRepository: mockRepository,
}));

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

jest.mock('../../src/modules/accounting-engine', () => ({
  bookkeepingService: {
    setupIfEmpty: jest.fn(),
    syncInvoicePayment: jest.fn(),
    createInvoicePaymentReversal: jest.fn(),
  },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({
  domainEventOutbox: { enqueue: jest.fn() },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

jest.mock('../../src/common/services/client-lifecycle.service', () => ({
  clientLifecycleService: {
    progressTo: jest.fn(),
    reinforceEngagement: jest.fn(),
  },
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: {
    getTenantSender: jest.fn(),
    sendTenantEmail: jest.fn(),
    getPrivilegedTenantSender: jest.fn(),
    sendPrivilegedTenantEmail: jest.fn(),
  },
}));

jest.mock('../../src/modules/communication-logs/communication-log.service', () => ({
  communicationLogService: { createSafe: jest.fn() },
}));

import { invoicesService } from '../../src/modules/invoices/invoices.service';
import { eventBus } from '../../src/common/events/event-bus';
import { domainEventOutbox } from '../../src/common/events/domain-event-outbox.service';
import { activityLogger } from '../../src/common/services/activity-logger.service';
import { bookkeepingService } from '../../src/modules/accounting-engine';
import { tenantMailerService } from '../../src/common/services/tenant-mailer.service';
import { communicationLogService } from '../../src/modules/communication-logs/communication-log.service';
import { CreateInvoiceSchema } from '../../../packages/contracts/invoice';

const baseInvoice = {
  id: 'invoice-1',
  tenantId: 'tenant-1',
  invoiceNumber: 'INV-1',
  status: 'DRAFT',
  clientId: 'client-1',
  contactId: 'contact-1',
  quoteId: 'quote-1',
  projectId: 'deal-1',
  contractId: 'contract-1',
  issueDate: new Date('2026-05-25T00:00:00.000Z'),
  dueDate: new Date('2026-06-24T00:00:00.000Z'),
  paidAt: null,
  sentAt: null,
  viewedAt: null,
  currency: 'CAD',
  subtotal: 1000,
  taxRate: 0,
  taxAmount: 0,
  discountAmount: 0,
  total: 1000,
  amountPaid: 0,
  amountDue: 1000,
  notes: null,
  terms: null,
  client: { id: 'client-1', clientName: 'Acme', primaryEmail: 'billing@example.com' },
  contact: { id: 'contact-1', contactName: 'Buyer', email: 'buyer@example.com', officePhone: null, mobilePhone: null },
  quote: { id: 'quote-1', quoteNumber: 'PR-1' },
  project: { id: 'deal-1', name: 'Expansion', projectNumber: 'D-1' },
  contract: { id: 'contract-1', contractNumber: 'CT-1', title: 'Services Contract' },
  items: [{ description: 'Implementation', quantity: 1, unitPrice: 1000, amount: 1000, taxRate: null, sortOrder: 0 }],
  payments: [],
  createdAt: new Date('2026-05-25T00:00:00.000Z'),
  updatedAt: new Date('2026-05-25T00:00:00.000Z'),
};

describe('InvoicesService Sales CRM readiness', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockDb.client.updateMany.mockResolvedValue({ count: 1 });
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-1' });
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'client-1', contactId: 'contact-1' });
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1', clientId: 'client-1' });
    mockDb.contract.findFirst.mockResolvedValue({ id: 'contract-1', clientId: 'client-1', contactId: 'contact-1', quoteId: 'quote-1', projectId: 'deal-1' });
    mockDb.tenantSettings.findUnique.mockResolvedValue({ tenant: { name: 'Acme CRM', logo: null }, integrations: {} });
    mockRepository.create.mockImplementation(async (_tenantId, _data, onCreated) => {
      if (onCreated) await onCreated({ domainEventOutbox: {} }, baseInvoice);
      return baseInvoice;
    });
    mockRepository.findById.mockResolvedValue(baseInvoice);
    mockRepository.update.mockImplementation((_id, _tenantId, data) => Promise.resolve({ ...baseInvoice, ...data }));
    mockDb.invoice.findFirst.mockResolvedValue(baseInvoice);
    mockDb.invoice.update.mockResolvedValue(baseInvoice);
    mockDb.invoicePayment.findMany.mockResolvedValue([]);
    (bookkeepingService.setupIfEmpty as jest.Mock).mockResolvedValue(undefined);
    (tenantMailerService.getPrivilegedTenantSender as jest.Mock).mockResolvedValue({
      senderName: 'Acme CRM',
      senderEmail: 'billing@example.com',
    });
    (tenantMailerService.sendPrivilegedTenantEmail as jest.Mock).mockResolvedValue({ sent: true });
    (tenantMailerService.getTenantSender as jest.Mock).mockResolvedValue({ senderName: 'Acme CRM', senderEmail: 'billing@example.com' });
    (tenantMailerService.sendTenantEmail as jest.Mock).mockResolvedValue({ sent: true });
    (communicationLogService.createSafe as jest.Mock).mockResolvedValue(undefined);
  });

  it('returns only the current tenant invoice defaults, including due-on-receipt terms', async () => {
    mockDb.tenant.findUnique.mockResolvedValue({
      id: 'tenant-1',
      settings: { financePreferences: { paymentTermsDays: 0 } },
      tenantSettings: { invoicePrefix: 'ACME-', invoiceTerms: 'Payment due on receipt.', currency: 'CAD' },
    });

    mockDb.invoice.count.mockResolvedValue(4);
    mockDb.invoice.findFirst.mockResolvedValueOnce({ id: 'taken' }).mockResolvedValueOnce(null);

    await expect(invoicesService.getCreationDefaults('tenant-1')).resolves.toEqual({
      invoicePrefix: 'ACME-', nextInvoiceNumber: 'ACME-00006', paymentTermsDays: 0, terms: 'Payment due on receipt.', currency: 'CAD',
    });
    expect(mockDb.invoice.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
    expect(mockDb.invoice.findFirst).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', invoiceNumber: 'ACME-00005' }, select: { id: true } });
    expect(mockDb.tenant.findUnique).toHaveBeenCalledWith({
      where: { id: 'tenant-1' }, include: { tenantSettings: true },
    });
  });

  it('creates invoices with tenant-validated company, contact, deal, proposal, and contract links', async () => {
    await invoicesService.create('tenant-1', {
      invoiceNumber: 'INV-1',
      clientId: 'client-1',
      contactId: 'contact-1',
      projectId: 'deal-1',
      quoteId: 'quote-1',
      contractId: 'contract-1',
      dueDate: '2026-06-24T00:00:00.000Z',
      currency: 'CAD',
      items: [{ description: 'Implementation', quantity: 1, unitPrice: 1000, amount: 1000 }],
    } as any);

    expect(mockRepository.create).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      clientId: 'client-1',
      contactId: 'contact-1',
      projectId: 'deal-1',
      quoteId: 'quote-1',
      contractId: 'contract-1',
    }), expect.any(Function), undefined);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(expect.objectContaining({ domainEventOutbox: {} }), 'invoice.created', expect.objectContaining({
      tenantId: 'tenant-1',
      invoiceId: 'invoice-1',
      contactId: 'contact-1',
      contractId: 'contract-1',
    }), expect.objectContaining({ entityType: 'Invoice', entityId: 'invoice-1' }));
  });

  it('accepts browser string discount amounts and normalizes them before service use', () => {
    const parsed = CreateInvoiceSchema.safeParse({
      invoiceNumber: 'INV-DISCOUNT-1',
      clientId: '11111111-1111-4111-8111-111111111111',
      dueDate: '2026-06-24T00:00:00.000Z',
      currency: 'CAD',
      discountAmount: '25.50',
      items: [{ description: 'Implementation', quantity: 1, unitPrice: 1000, amount: 1000 }],
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.discountAmount).toBe(25.5);
    }
  });

  it('includes a personal message in invoice email HTML and text content', () => {
    const content = (invoicesService as any).buildInvoiceEmailContent({
      invoice: baseInvoice,
      company: { companyName: 'Acme CRM' },
      recipientName: 'Buyer',
      supportingAttachmentCount: 0,
      personalMessage: 'Please review before Friday.\nThanks!',
    });

    expect(content.html).toContain('Please review before Friday.');
    expect(content.html).toContain('Thanks!');
    expect(content.text).toContain('Message: Please review before Friday.\nThanks!');
  });

  it('rejects a billing contact that belongs to another company', async () => {
    mockDb.contact.findFirst.mockResolvedValue({ id: 'contact-1', companyId: 'client-other' });

    await expect(invoicesService.create('tenant-1', {
      invoiceNumber: 'INV-1',
      clientId: 'client-1',
      contactId: 'contact-1',
      dueDate: '2026-06-24T00:00:00.000Z',
      items: [{ description: 'Implementation', quantity: 1, unitPrice: 1000, amount: 1000 }],
    } as any)).rejects.toThrow('Contact does not belong to the selected company');
  });

  it.each([
    ['contract', { contractId: 'contract-1' }, 'contract', 'Contract'],
    ['deal', { projectId: 'deal-1' }, 'project', 'Deal'],
    ['proposal', { quoteId: 'quote-1' }, 'quote', 'Proposal'],
  ])('rejects a %s linked to a different billed company on create', async (_name, links, model, label) => {
    mockDb[model as 'contract' | 'project' | 'quote'].findFirst.mockResolvedValue({
      id: Object.values(links)[0],
      clientId: 'client-other',
    });

    await expect(invoicesService.create('tenant-1', {
      invoiceNumber: 'INV-2', clientId: 'client-1', dueDate: '2026-06-24T00:00:00.000Z',
      items: [{ description: 'Implementation', quantity: 1, unitPrice: 1000, amount: 1000 }],
      ...links,
    } as any)).rejects.toThrow(`${label} does not belong to the selected company`);
    expect(mockRepository.create).not.toHaveBeenCalled();
  });

  it('validates retained links when the billed company changes on update', async () => {
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-other' });

    await expect(invoicesService.update('invoice-1', 'tenant-1', {
      clientId: 'client-other',
    } as any)).rejects.toThrow('Contract does not belong to the selected company');
    expect(mockRepository.update).not.toHaveBeenCalled();
  });

  it('rejects a cross-tenant retained deal when updating an invoice', async () => {
    mockDb.project.findFirst.mockResolvedValue(null);

    await expect(invoicesService.update('invoice-1', 'tenant-1', { notes: 'Updated' } as any))
      .rejects.toThrow('Deal does not belong to this tenant');
    expect(mockRepository.update).not.toHaveBeenCalled();
  });

  it('accepts a lead-only proposal linked through the billed customer deal', async () => {
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1', clientId: null });
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1', clientId: 'client-1', quoteId: 'quote-1', contactId: null });

    await invoicesService.create('tenant-1', {
      invoiceNumber: 'INV-2', clientId: 'client-1', projectId: 'deal-1', quoteId: 'quote-1',
      dueDate: '2026-06-24T00:00:00.000Z',
      items: [{ description: 'Implementation', quantity: 1, unitPrice: 1000, amount: 1000 }],
    } as any);

    expect(mockRepository.create).toHaveBeenCalledTimes(1);
  });

  it.each(['PAID', 'PARTIALLY_PAID', 'REFUNDED'])('does not allow invoice PUT to set %s', async (status) => {
    await expect(invoicesService.update('invoice-1', 'tenant-1', { status } as any))
      .rejects.toThrow('Payment status is managed through invoice payments');
    expect(mockRepository.update).not.toHaveBeenCalled();
  });

  it('does not allow an issued invoice to become a deletable draft', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseInvoice, status: 'SENT' });

    await expect(invoicesService.update('invoice-1', 'tenant-1', { status: 'DRAFT' } as any))
      .rejects.toThrow('Issued invoices cannot return to draft');
    expect(mockRepository.update).not.toHaveBeenCalled();
  });

  it('does not email a paid invoice before rejecting its status change', async () => {
    mockRepository.findById.mockResolvedValue({
      ...baseInvoice, status: 'PAID', amountPaid: 1000, amountDue: 0,
      payments: [{ id: 'payment-1', status: 'SUCCESSFUL' }],
    });

    await expect(invoicesService.sendInvoice('invoice-1', 'tenant-1', 'buyer@example.com'))
      .rejects.toThrow('Invoices with payments or a closed status cannot be sent');
    expect(mockDb.invoice.findFirst).not.toHaveBeenCalled();
    expect(mockRepository.update).not.toHaveBeenCalled();
  });

  it('sends a linked contact invoice to the contact when the organization has no email', async () => {
    mockDb.invoice.findFirst.mockResolvedValue({
      ...baseInvoice,
      client: { ...baseInvoice.client, primaryEmail: null },
    });
    const pdf = jest.spyOn(invoicesService as any, 'generatePdf').mockResolvedValue({
      buffer: Buffer.from('%PDF-1.4'), fileName: 'INV-1.pdf',
    });
    try {
      await invoicesService.sendInvoice('invoice-1', 'tenant-1');
      expect(tenantMailerService.sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
        tenantId: 'tenant-1', to: 'buyer@example.com', relatedEntityType: 'Invoice', relatedEntityId: 'invoice-1',
      }));
    } finally {
      pdf.mockRestore();
    }
  });

  it.each([
    ['a sent invoice', { status: 'SENT' }],
    ['an invoice with an issue timestamp', { sentAt: new Date() }],
    ['an invoice with a payment, even if it remains a draft', { payments: [{ id: 'payment-1', status: 'FAILED' }] }],
  ])('does not delete %s or log a successful deletion', async (_description, changes) => {
    mockRepository.findById.mockResolvedValue({ ...baseInvoice, ...changes });

    await expect(invoicesService.delete('invoice-1', 'tenant-1'))
      .rejects.toThrow('Only draft invoices without payments can be deleted');
    expect(mockRepository.delete).not.toHaveBeenCalled();
    expect(activityLogger.log).not.toHaveBeenCalled();
  });

  it('logs deletion only after a draft invoice was deleted', async () => {
    mockRepository.delete.mockRejectedValueOnce(new Error('delete failed'));
    await expect(invoicesService.delete('invoice-1', 'tenant-1')).rejects.toThrow('delete failed');
    expect(activityLogger.log).not.toHaveBeenCalled();

    mockRepository.delete.mockResolvedValueOnce(baseInvoice);
    await invoicesService.delete('invoice-1', 'tenant-1');
    expect(mockRepository.delete).toHaveBeenCalledWith('invoice-1', 'tenant-1');
    expect(activityLogger.log).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', entityType: 'Invoice', entityId: 'invoice-1', action: 'DELETE',
    }));
  });

  it('partial refunds recalculate invoice totals and create a bookkeeping reversal', async () => {
    const payment = {
      id: 'payment-1',
      tenantId: 'tenant-1',
      invoiceId: 'invoice-1',
      clientId: 'client-1',
      amount: 500,
      refundAmount: 0,
      status: 'SUCCESSFUL',
      invoice: baseInvoice,
    };
    mockDb.invoicePayment.findFirst.mockResolvedValue(payment);
    mockDb.invoicePayment.update.mockResolvedValue({ ...payment, status: 'PARTIALLY_REFUNDED', refundAmount: 125, updatedAt: new Date('2026-05-26T00:00:00.000Z') });
    mockDb.invoicePayment.findMany.mockResolvedValue([{ ...payment, status: 'PARTIALLY_REFUNDED', refundAmount: 125 }]);

    await invoicesService.updatePaymentStatus('invoice-1', 'payment-1', 'tenant-1', { status: 'PARTIALLY_REFUNDED', refundAmount: 125 }, 'user-1');

    expect(bookkeepingService.createInvoicePaymentReversal).toHaveBeenCalledWith('tenant-1', 'payment-1', 125, 'PARTIALLY_REFUNDED', 'user-1');
    expect(mockDb.client.updateMany).toHaveBeenCalledWith({
      where: { id: 'client-1', tenantId: 'tenant-1' },
      data: { totalRevenue: { increment: '-125.00' } },
    });
    expect(mockDb.invoice.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'invoice-1', tenantId: 'tenant-1' } },
      data: expect.objectContaining({ amountPaid: '375.00', amountDue: '625.00', status: 'PARTIALLY_PAID' }),
    }));
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(mockDb, 'payment.partiallyRefunded', expect.objectContaining({
      tenantId: 'tenant-1',
      paymentId: 'payment-1',
      refundAmount: 125,
    }), expect.objectContaining({ entityType: 'InvoicePayment', entityId: 'payment-1' }));
  });

  it('rejects a cancelled invoice before initializing bookkeeping or recording a payment', async () => {
    mockRepository.findById.mockResolvedValue({ ...baseInvoice, status: 'CANCELLED' });

    await expect(invoicesService.recordPayment('invoice-1', 'tenant-1', {
      amount: 250,
      paymentMethod: 'BANK_TRANSFER',
    } as any)).rejects.toThrow('Cancelled invoices cannot accept payments');

    expect(bookkeepingService.setupIfEmpty).not.toHaveBeenCalled();
    expect(mockRepository.recordPayment).not.toHaveBeenCalled();
  });

  it('records revenue and bookkeeping through the invoice payment transaction callback', async () => {
    const transactionClient = {
      client: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const payment = {
      id: 'payment-1',
      tenantId: 'tenant-1',
      invoiceId: 'invoice-1',
      clientId: 'client-1',
      amount: 250,
      refundAmount: 0,
      status: 'SUCCESSFUL',
    };
    mockRepository.recordPayment.mockImplementation(async (_id, _tenantId, _data, onRecorded) => {
      await onRecorded(transactionClient, payment, { ...baseInvoice, status: 'PARTIALLY_PAID' }, baseInvoice);
      return {
        ...baseInvoice,
        status: 'PARTIALLY_PAID',
        amountPaid: 250,
        amountDue: 750,
        recordedPayment: payment,
      };
    });
    mockDb.customerSubscription.findFirst.mockResolvedValue(null);

    await invoicesService.recordPayment('invoice-1', 'tenant-1', {
      amount: 250,
      paymentMethod: 'BANK_TRANSFER',
    } as any, 'user-1');

    expect(transactionClient.client.updateMany).toHaveBeenCalledWith({
      where: { id: 'client-1', tenantId: 'tenant-1' },
      data: { totalRevenue: { increment: '250.00' } },
    });
    expect(bookkeepingService.syncInvoicePayment).toHaveBeenCalledWith('tenant-1', 'payment-1', transactionClient);
    expect(domainEventOutbox.enqueue).toHaveBeenCalledWith(transactionClient, 'payment.received', expect.objectContaining({
      tenantId: 'tenant-1', paymentId: 'payment-1', invoiceId: 'invoice-1',
    }), expect.objectContaining({ dedupeKey: 'payment.received:payment-1' }));
    expect(tenantMailerService.sendPrivilegedTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      preferredUserId: 'user-1',
      to: 'billing@example.com',
      subject: expect.stringContaining('INV-1'),
      text: expect.stringContaining('remaining balance is $750.00'),
    }));
    expect(communicationLogService.createSafe).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      type: 'EMAIL',
      direction: 'OUTBOUND',
      to: 'billing@example.com',
    }));
  });

  it('does not repeat revenue, events, lifecycle changes, or mail for an exact keyed replay', async () => {
    const key = '11111111-1111-4111-8111-111111111111';
    mockRepository.recordPayment.mockResolvedValue({
      ...baseInvoice, status: 'PAID', amountPaid: 1000, amountDue: 0,
      paymentWasCreated: false,
      recordedPayment: { id: 'payment-1', amount: 1000, status: 'SUCCESSFUL' },
    });

    await invoicesService.recordPayment('invoice-1', 'tenant-1', {
      amount: 1000, paymentMethod: 'BANK_TRANSFER',
    } as any, 'user-1', key);

    expect(mockRepository.recordPayment).toHaveBeenCalledWith(
      'invoice-1', 'tenant-1', expect.objectContaining({ amount: 1000 }), expect.any(Function), key,
    );
    expect(mockDb.client.updateMany).not.toHaveBeenCalled();
    expect(bookkeepingService.syncInvoicePayment).not.toHaveBeenCalled();
    expect(domainEventOutbox.enqueue).not.toHaveBeenCalled();
    expect(tenantMailerService.sendPrivilegedTenantEmail).not.toHaveBeenCalled();
    expect(activityLogger.log).not.toHaveBeenCalled();
  });

  it('rejects a refund decrease or restoration without changing financial records', async () => {
    mockDb.invoicePayment.findFirst.mockResolvedValue({
      id: 'payment-1', invoiceId: 'invoice-1', tenantId: 'tenant-1', clientId: 'client-1',
      amount: 500, refundAmount: 125, status: 'PARTIALLY_REFUNDED', invoice: baseInvoice,
    });

    await expect(invoicesService.updatePaymentStatus('invoice-1', 'payment-1', 'tenant-1', {
      status: 'PARTIALLY_REFUNDED', refundAmount: 100,
    })).rejects.toThrow('A refund cannot be reduced');
    await expect(invoicesService.updatePaymentStatus('invoice-1', 'payment-1', 'tenant-1', {
      status: 'SUCCESSFUL',
    })).rejects.toThrow('A refund cannot be reduced');

    expect(mockDb.invoicePayment.update).not.toHaveBeenCalled();
    expect(mockDb.client.updateMany).not.toHaveBeenCalled();
    expect(bookkeepingService.createInvoicePaymentReversal).not.toHaveBeenCalled();
  });
});
