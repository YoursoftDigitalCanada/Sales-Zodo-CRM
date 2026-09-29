const transactionClient = { expense: {} };
const mockPrisma = {
  $transaction: jest.fn(),
};
const mockRepository = {
  create: jest.fn(),
  findById: jest.fn(),
  findMany: jest.fn(),
  update: jest.fn(),
  delete: jest.fn(),
  approve: jest.fn(),
};
const mockBookkeeping = {
  setupIfEmpty: jest.fn(),
  syncExpense: jest.fn(),
};
const mockEventBus = { emit: jest.fn() };
const mockOutbox = { enqueue: jest.fn() };

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/expenses/expenses.repository', () => ({ expensesRepository: mockRepository }));
jest.mock('../../src/modules/accounting-engine', () => ({ bookkeepingService: mockBookkeeping }));
jest.mock('../../src/common/events/event-bus', () => ({ eventBus: mockEventBus }));
jest.mock('../../src/common/events/domain-event-outbox.service', () => ({ domainEventOutbox: mockOutbox }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { expensesService } from '../../src/modules/expenses/expenses.service';

const expense = {
  id: 'expense-1',
  tenantId: 'tenant-1',
  title: 'Hosting',
  description: 'Monthly hosting',
  category: 'SOFTWARE',
  amount: 100,
  currency: 'CAD',
  paymentMethod: 'CREDIT_CARD',
  paymentDate: new Date('2026-09-01T00:00:00.000Z'),
  vendor: 'Cloud Co',
  receiptNumber: 'R-1',
  status: 'APPROVED',
  isReimbursable: false,
  createdBy: null,
  approvedBy: null,
  approvedAt: null,
  createdAt: new Date('2026-09-01T00:00:00.000Z'),
  updatedAt: new Date('2026-09-01T00:00:00.000Z'),
};

describe('expense financial mutation integrity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBookkeeping.setupIfEmpty.mockResolvedValue(undefined);
    mockBookkeeping.syncExpense.mockResolvedValue(undefined);
    mockPrisma.$transaction.mockImplementation(async (work: (client: typeof transactionClient) => Promise<unknown>) => work(transactionClient));
    mockRepository.findById.mockResolvedValue(expense);
    mockRepository.update.mockResolvedValue(expense);
    mockRepository.delete.mockResolvedValue(expense);
  });

  it('updates the expense and its bookkeeping projection in the same serializable transaction', async () => {
    await expensesService.update('expense-1', 'tenant-1', { amount: 100 } as any);

    expect(mockPrisma.$transaction).toHaveBeenCalledWith(expect.any(Function), { isolationLevel: 'Serializable' });
    expect(mockRepository.findById).toHaveBeenCalledWith('expense-1', 'tenant-1', transactionClient);
    expect(mockRepository.update).toHaveBeenCalledWith('expense-1', 'tenant-1', { amount: 100 }, transactionClient);
    expect(mockBookkeeping.syncExpense).toHaveBeenCalledWith('tenant-1', 'expense-1', transactionClient);
    expect(mockOutbox.enqueue).toHaveBeenCalledWith(transactionClient, 'expense.updated',
      expect.objectContaining({ tenantId: 'tenant-1', expenseId: 'expense-1' }),
      expect.objectContaining({ entityType: 'Expense', entityId: 'expense-1' }));
    expect(mockRepository.update.mock.invocationCallOrder[0]).toBeLessThan(mockBookkeeping.syncExpense.mock.invocationCallOrder[0]);
    expect(mockBookkeeping.syncExpense.mock.invocationCallOrder[0]).toBeLessThan(mockOutbox.enqueue.mock.invocationCallOrder[0]);
  });

  it('does not publish a delete event when bookkeeping cleanup aborts the transaction', async () => {
    mockBookkeeping.syncExpense.mockRejectedValue(new Error('ledger unavailable'));

    await expect(expensesService.delete('expense-1', 'tenant-1')).rejects.toThrow('ledger unavailable');

    expect(mockRepository.delete).toHaveBeenCalledWith('expense-1', 'tenant-1', transactionClient);
    expect(mockBookkeeping.syncExpense).toHaveBeenCalledWith('tenant-1', 'expense-1', transactionClient);
    expect(mockEventBus.emit).not.toHaveBeenCalledWith('expense.deleted', expect.anything());
    expect(mockOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('does not repost or re-emit approval for an already approved expense', async () => {
    const result = await expensesService.approve('expense-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('APPROVED');
    expect(mockRepository.approve).not.toHaveBeenCalled();
    expect(mockBookkeeping.syncExpense).not.toHaveBeenCalled();
    expect(mockOutbox.enqueue).not.toHaveBeenCalled();
  });

  it('does not demote a reimbursed expense back to approved', async () => {
    mockRepository.findById.mockResolvedValue({ ...expense, status: 'REIMBURSED' });

    await expect(expensesService.approve('expense-1', 'tenant-1', 'employee-1'))
      .rejects.toThrow('Only draft or pending expenses can be approved');
    expect(mockRepository.approve).not.toHaveBeenCalled();
    expect(mockBookkeeping.syncExpense).not.toHaveBeenCalled();
  });

  it('approves a draft and posts its expense in the same transaction', async () => {
    mockRepository.findById.mockResolvedValue({ ...expense, status: 'DRAFT' });
    mockRepository.approve.mockResolvedValue(expense);

    const result = await expensesService.approve('expense-1', 'tenant-1', 'employee-1');

    expect(result.status).toBe('APPROVED');
    expect(mockRepository.approve).toHaveBeenCalledWith('expense-1', 'tenant-1', 'employee-1', transactionClient);
    expect(mockBookkeeping.syncExpense).toHaveBeenCalledWith('tenant-1', 'expense-1', transactionClient);
    expect(mockOutbox.enqueue).toHaveBeenCalledWith(transactionClient, 'expense.approved',
      expect.objectContaining({ expenseId: 'expense-1' }),
      expect.objectContaining({ dedupeKey: 'expense.approved:expense-1' }));
  });

  it('does not demote an approved expense to a non-posted status', async () => {
    await expect(expensesService.update('expense-1', 'tenant-1', { status: 'DRAFT' } as any))
      .rejects.toThrow('Posted expenses cannot return to draft or pending approval');
    expect(mockRepository.update).not.toHaveBeenCalled();
    expect(mockBookkeeping.syncExpense).not.toHaveBeenCalled();
  });
});
