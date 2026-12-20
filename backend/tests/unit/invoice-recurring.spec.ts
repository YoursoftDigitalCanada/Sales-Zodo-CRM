const mockDb: any = {
  invoice: { findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn(), count: jest.fn() },
  tenantSettings: { findUnique: jest.fn() },
  communicationLog: { findFirst: jest.fn() },
};
const mockCreateInvoice = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/invoices/invoices.service', () => ({
  invoicesService: { create: (...args: unknown[]) => mockCreateInvoice(...args) },
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendPrivilegedTenantEmail: jest.fn() },
}));
jest.mock('../../src/modules/communication-logs/communication-log.service', () => ({
  communicationLogService: { createSafe: jest.fn() },
}));

import {
  addRecurringInterval,
  initialNextRecurringAt,
  recurrenceCreateData,
  recurrenceUpdateData,
} from '../../src/modules/invoices/invoice-recurrence';
import { InvoiceRecurringService, recurringAutomationKey } from '../../src/modules/invoices/invoice-recurring.service';
import { invoiceReminderService } from '../../src/modules/invoices/invoice-reminder.service';

const d = (iso: string) => new Date(iso);

describe('recurring invoice date math', () => {
  it('adds one period for each frequency', () => {
    const start = d('2026-01-15T00:00:00.000Z');
    expect(addRecurringInterval(start, 'weekly').toISOString()).toBe('2026-01-22T00:00:00.000Z');
    expect(addRecurringInterval(start, 'biweekly').toISOString()).toBe('2026-01-29T00:00:00.000Z');
    expect(addRecurringInterval(start, 'monthly').getMonth()).toBe(1);
    expect(addRecurringInterval(start, 'quarterly').getMonth()).toBe(3);
    expect(addRecurringInterval(start, 'yearly').getFullYear()).toBe(2027);
  });

  it('clamps month-end dates instead of rolling into the next month', () => {
    const jan31 = new Date(2026, 0, 31, 12);
    const feb = addRecurringInterval(jan31, 'monthly');
    expect([feb.getMonth(), feb.getDate()]).toEqual([1, 28]);
    const leapDay = new Date(2028, 1, 29, 12);
    const nextYear = addRecurringInterval(leapDay, 'yearly');
    expect([nextYear.getFullYear(), nextYear.getMonth(), nextYear.getDate()]).toEqual([2029, 1, 28]);
  });

  it('schedules the first run one period after the issue date', () => {
    const issue = d('2026-12-01T00:00:00.000Z');
    expect(initialNextRecurringAt(issue, 'weekly', d('2026-12-01T10:00:00.000Z')).toISOString()).toBe('2026-12-08T00:00:00.000Z');
  });

  it('skips periods already in the past for a backdated invoice (no catch-up burst)', () => {
    const issue = d('2026-01-01T00:00:00.000Z');
    const next = initialNextRecurringAt(issue, 'weekly', d('2026-03-01T00:00:00.000Z'));
    expect(next.toISOString()).toBe('2026-03-05T00:00:00.000Z');
  });

  it('anchors to the issue date so a month-end invoice does not drift', () => {
    const issue = new Date(2026, 0, 31, 12);
    const afterFeb = initialNextRecurringAt(issue, 'monthly', new Date(2026, 1, 28, 12));
    expect([afterFeb.getMonth(), afterFeb.getDate()]).toEqual([2, 31]);
  });
});

describe('recurring settings on create and update', () => {
  const now = d('2026-12-01T00:00:00.000Z');
  const issue = d('2026-12-01T00:00:00.000Z');

  it('defaults to reminders on and not recurring', () => {
    expect(recurrenceCreateData({}, issue, now)).toEqual({
      sendReminder: true, isRecurring: false, recurringFrequency: null, nextRecurringAt: null,
    });
  });

  it('sets nextRecurringAt when recurring is turned on at create', () => {
    expect(recurrenceCreateData({ sendReminder: false, isRecurring: true, recurringFrequency: 'monthly' }, issue, now)).toEqual({
      sendReminder: false, isRecurring: true, recurringFrequency: 'monthly', nextRecurringAt: addRecurringInterval(issue, 'monthly'),
    });
  });

  it('requires a frequency for a recurring invoice', () => {
    expect(() => recurrenceCreateData({ isRecurring: true }, issue, now)).toThrow(/how often/);
    expect(() => recurrenceUpdateData({ isRecurring: true }, { issueDate: issue }, issue, now)).toThrow(/how often/);
  });

  it('turning recurring off clears the schedule', () => {
    const result = recurrenceUpdateData(
      { isRecurring: false, recurringFrequency: null },
      { isRecurring: true, recurringFrequency: 'monthly', nextRecurringAt: d('2027-01-01T00:00:00.000Z'), issueDate: issue },
      issue,
      now,
    );
    expect(result).toEqual({ isRecurring: false, recurringFrequency: null, nextRecurringAt: null });
  });

  it('keeps the schedule when the settings are re-saved unchanged, and reschedules on a new frequency', () => {
    const existing = { isRecurring: true, recurringFrequency: 'monthly', nextRecurringAt: d('2027-01-01T00:00:00.000Z'), issueDate: issue };
    expect(recurrenceUpdateData({ isRecurring: true, recurringFrequency: 'monthly', sendReminder: true }, existing, issue, now))
      .toEqual({ sendReminder: true, isRecurring: true, recurringFrequency: 'monthly' });
    expect(recurrenceUpdateData({ isRecurring: true, recurringFrequency: 'weekly' }, existing, issue, now))
      .toEqual({ isRecurring: true, recurringFrequency: 'weekly', nextRecurringAt: d('2026-12-08T00:00:00.000Z') });
  });

  it('leaves recurrence alone when the update does not mention it', () => {
    expect(recurrenceUpdateData({}, { isRecurring: true, recurringFrequency: 'monthly', issueDate: issue }, issue, now)).toEqual({});
  });
});

describe('recurring invoice generator', () => {
  const scheduledFor = d('2026-12-01T00:00:00.000Z');
  const now = d('2026-12-01T06:00:00.000Z');
  const template = () => ({
    id: 'template-1',
    tenantId: 'tenant-1',
    invoiceNumber: 'INV-00001',
    clientId: 'client-1',
    contactId: null,
    projectId: null,
    contractId: null,
    quoteId: 'quote-1',
    issueDate: d('2026-11-01T00:00:00.000Z'),
    dueDate: d('2026-11-15T00:00:00.000Z'),
    currency: 'CAD',
    taxRate: '13.00',
    taxRates: [{ name: 'HST', rate: 13 }],
    discountAmount: '0.00',
    notes: 'Monthly retainer',
    terms: null,
    sendReminder: false,
    isRecurring: true,
    recurringFrequency: 'monthly',
    nextRecurringAt: scheduledFor,
    items: [{ itemName: 'Retainer', description: 'Retainer', details: null, quantity: '1', unitPrice: '500.00', taxRate: null, sortOrder: 0 }],
  });

  let service: InvoiceRecurringService;

  beforeEach(() => {
    jest.resetAllMocks();
    service = new InvoiceRecurringService();
    mockDb.tenantSettings.findUnique.mockResolvedValue({ invoicePrefix: 'INV-' });
    mockDb.invoice.count.mockResolvedValue(1);
    mockDb.invoice.findFirst.mockResolvedValue(null);
    mockDb.invoice.updateMany.mockResolvedValue({ count: 1 });
    mockCreateInvoice.mockResolvedValue({ id: 'copy-1' });
  });

  it('creates a DRAFT copy (via the normal create flow) dated for the period and advances the schedule', async () => {
    mockDb.invoice.findMany.mockResolvedValue([template()]);

    const result = await service.processDueRecurringInvoices(now);

    expect(result).toEqual({ created: 1, skipped: 0 });
    expect(mockDb.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ isRecurring: true, nextRecurringAt: { lte: now } }),
    }));
    expect(mockCreateInvoice).toHaveBeenCalledTimes(1);
    const [tenantId, payload, options] = mockCreateInvoice.mock.calls[0];
    expect(tenantId).toBe('tenant-1');
    expect(options).toEqual({ automationKey: recurringAutomationKey('template-1', scheduledFor) });
    expect(payload).toEqual(expect.objectContaining({
      invoiceNumber: 'INV-00002',
      clientId: 'client-1',
      issueDate: '2026-12-01T00:00:00.000Z',
      dueDate: '2026-12-15T00:00:00.000Z',
      sendReminder: false,
      isRecurring: false,
      recurringParentId: 'template-1',
      taxRate: 13,
      items: [expect.objectContaining({ itemName: 'Retainer', quantity: 1, unitPrice: 500 })],
    }));
    expect(payload).not.toHaveProperty('status');
    expect(payload).not.toHaveProperty('quoteId');
    expect(mockDb.invoice.updateMany).toHaveBeenCalledWith({
      where: { id: 'template-1', tenantId: 'tenant-1', isRecurring: true, nextRecurringAt: scheduledFor },
      data: { nextRecurringAt: initialNextRecurringAt(d('2026-11-01T00:00:00.000Z'), 'monthly', scheduledFor) },
    });
  });

  it('does not create a second copy when the period was already generated (re-run or crash recovery)', async () => {
    mockDb.invoice.findMany.mockResolvedValue([template()]);
    mockDb.invoice.findFirst.mockResolvedValue({ id: 'copy-1' });

    const result = await service.processDueRecurringInvoices(now);

    expect(result).toEqual({ created: 0, skipped: 1 });
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    // The schedule still moves on so the template stops being due.
    expect(mockDb.invoice.updateMany).toHaveBeenCalledTimes(1);
  });

  it('treats a unique-key race on the period key as already done', async () => {
    mockDb.invoice.findMany.mockResolvedValue([template()]);
    mockDb.invoice.findFirst
      .mockResolvedValueOnce(null) // pre-check: not yet created
      .mockResolvedValueOnce(null) // invoice-number probe
      .mockResolvedValueOnce({ id: 'copy-from-other-run' }); // after P2002: the other run won
    mockCreateInvoice.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
    mockDb.invoice.updateMany.mockResolvedValue({ count: 0 });

    const result = await service.processDueRecurringInvoices(now);

    expect(result).toEqual({ created: 0, skipped: 1 });
    expect(mockCreateInvoice).toHaveBeenCalledTimes(1);
  });

  it('running twice produces exactly one copy', async () => {
    // A tiny in-memory store so the second run sees what the first one wrote.
    const store = template();
    const copies: string[] = [];
    mockDb.invoice.findMany.mockImplementation(async ({ where }: any) =>
      (store.isRecurring && store.nextRecurringAt.getTime() <= where.nextRecurringAt.lte.getTime() ? [{ ...store }] : []));
    mockDb.invoice.findFirst.mockImplementation(async ({ where }: any) =>
      (where.automationKey && copies.includes(where.automationKey) ? { id: 'copy' } : null));
    mockCreateInvoice.mockImplementation(async (_tenantId: string, _payload: unknown, options: { automationKey: string }) => {
      if (copies.includes(options.automationKey)) throw Object.assign(new Error('dup'), { code: 'P2002' });
      copies.push(options.automationKey);
      return { id: 'copy' };
    });
    mockDb.invoice.updateMany.mockImplementation(async ({ where, data }: any) => {
      if (store.nextRecurringAt.getTime() !== where.nextRecurringAt.getTime()) return { count: 0 };
      store.nextRecurringAt = data.nextRecurringAt;
      return { count: 1 };
    });

    await Promise.all([service.processDueRecurringInvoices(now), service.processDueRecurringInvoices(now)]);
    await service.processDueRecurringInvoices(now);

    expect(copies).toEqual([recurringAutomationKey('template-1', scheduledFor)]);
    expect(store.nextRecurringAt.getTime()).toBeGreaterThan(now.getTime());
  });

  it('skips templates that are not yet due or have no valid frequency', async () => {
    await expect(service.generateNext({ ...template(), nextRecurringAt: d('2027-01-01T00:00:00.000Z') }, now)).resolves.toBe(false);
    await expect(service.generateNext({ ...template(), recurringFrequency: 'daily' }, now)).resolves.toBe(false);
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    expect(mockDb.invoice.updateMany).not.toHaveBeenCalled();
  });
});

describe('legacy invoice reminder poller', () => {
  it('only looks at invoices with Payment Reminders on', async () => {
    mockDb.invoice.findMany.mockResolvedValue([]);
    await (invoiceReminderService as any).processDueReminders();
    expect(mockDb.invoice.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ sendReminder: true }),
    }));
  });
});
