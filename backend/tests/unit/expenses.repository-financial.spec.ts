const mockDb: any = {
  expense: { create: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  expenseBudget: { findFirst: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

import { expensesRepository } from '../../src/modules/expenses/expenses.repository';

describe('expense budget ownership', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockDb.expense.findFirst.mockResolvedValue({ id: 'expense-1', tenantId: 'tenant-1' });
    mockDb.expenseBudget.findFirst.mockResolvedValue(null);
  });

  it('rejects a foreign budget before inserting a new expense', async () => {
    await expect(expensesRepository.create('tenant-1', {
      title: 'Hosting', category: 'SOFTWARE', amount: 10, currency: 'CAD',
      paymentMethod: 'CREDIT_CARD', paymentDate: '2026-09-29', budgetId: 'foreign-budget',
    } as any, 'employee-1', mockDb)).rejects.toThrow('Expense budget does not belong to this tenant');

    expect(mockDb.expenseBudget.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-budget', tenantId: 'tenant-1' }, select: { id: true },
    });
    expect(mockDb.expense.create).not.toHaveBeenCalled();
  });

  it('rejects a foreign budget before relinking an expense', async () => {
    await expect(expensesRepository.update('expense-1', 'tenant-1', {
      budgetId: 'foreign-budget',
    } as any, mockDb)).rejects.toThrow('Expense budget does not belong to this tenant');
    expect(mockDb.expense.update).not.toHaveBeenCalled();
  });
});
