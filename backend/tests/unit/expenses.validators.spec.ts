import { ExpenseCategory, ExpenseStatus, PaymentMethod } from '@prisma/client';
import {
  createExpenseSchema,
  expenseQuerySchema,
  updateExpenseSchema,
} from '../../src/modules/expenses/expenses.validators';

describe('expenses.validators', () => {
  const validBody = {
    title: 'QA-20260928-agent5-Cloud subscription',
    category: ExpenseCategory.SOFTWARE,
    amount: '49.95',
    paymentMethod: PaymentMethod.CREDIT_CARD,
    paymentDate: '2026-09-28',
  };

  it('accepts the fields required by the Expense model and defaults to CAD draft', () => {
    const parsed = createExpenseSchema.parse({ body: validBody });

    expect(parsed.body).toMatchObject({
      title: validBody.title,
      amount: 49.95,
      currency: 'CAD',
      status: ExpenseStatus.DRAFT,
      isReimbursable: false,
    });
  });

  it('rejects the obsolete expense payload contract', () => {
    expect(() => createExpenseSchema.parse({
      body: {
        category: 'Software',
        description: 'Legacy request',
        amount: 20,
        expenseDate: '2026-09-28T00:00:00.000Z',
        status: 'PENDING',
      },
    })).toThrow();
  });

  it('does not permit create or update to bypass the approval route', () => {
    expect(() => createExpenseSchema.parse({
      body: { ...validBody, status: ExpenseStatus.APPROVED },
    })).toThrow();
    expect(() => updateExpenseSchema.parse({
      body: { status: ExpenseStatus.REIMBURSED },
    })).toThrow();
  });

  it('uses model-aligned status, category, and payment-date query values', () => {
    const parsed = expenseQuerySchema.parse({
      query: {
        status: ExpenseStatus.PENDING_APPROVAL,
        category: ExpenseCategory.MARKETING,
      },
    });

    expect(parsed.query.sortBy).toBe('paymentDate');
  });

  it('rejects impossible calendar dates and sub-cent amounts', () => {
    expect(createExpenseSchema.safeParse({ body: { ...validBody, paymentDate: '2026-02-30' } }).success).toBe(false);
    expect(createExpenseSchema.safeParse({ body: { ...validBody, amount: 1.001 } }).success).toBe(false);
    expect(createExpenseSchema.safeParse({ body: { ...validBody, paymentDate: '2028-02-29' } }).success).toBe(true);
  });
});
