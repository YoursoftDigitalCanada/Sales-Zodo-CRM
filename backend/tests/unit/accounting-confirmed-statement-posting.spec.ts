const mockCreateTransaction = jest.fn();
const mockDb: any = {
  rawTransaction: { findFirst: jest.fn(), update: jest.fn() },
  bookkeepingCategory: { findFirst: jest.fn(), create: jest.fn() },
  bookkeepingVendor: { findFirst: jest.fn(), create: jest.fn() },
  bookkeepingTransaction: { findFirst: jest.fn(), update: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/accounting-engine/ledger/bookkeeping.service', () => ({
  bookkeepingService: { createTransaction: mockCreateTransaction },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/modules/accounting-engine/ai-brain/ai-categorization.service', () => ({
  aiCategorizationService: { generateSimpleJournal: jest.fn().mockReturnValue([]) },
}));

import { deterministicAccountingEngine } from '../../src/modules/accounting-engine/deterministic-engine/deterministic-accounting.service';

function statementRow(side: 'DEBIT' | 'CREDIT', provider: 'BANK' | 'CREDIT_CARD' | 'STRIPE' | 'PAYPAL', metadata: Record<string, unknown>,
  overrides: Record<string, unknown> = {}) {
  return {
    id: 'raw-1', tenantId: 'tenant-1', sessionId: 'session-1', uploadedFileId: 'file-1',
    status: 'CATEGORIZED', duplicateScore: 0, requiresReview: false,
    aiTransactionType: 'INCOME', aiCategory: 'Supplies', aiVendor: null, transferType: null,
    manualOverrides: overrides,
    normalizedData: { date: '2026-09-28', description: 'Statement row', amount: 12.34,
      type: side, currency: 'CAD' },
    uploadedFile: { accountId: provider === 'CREDIT_CARD' ? 'card' : 'bank', provider, metadata },
  };
}

describe('confirmed statement direction before deterministic posting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({
      id: 'supplies', tenantId: 'tenant-1', type: 'EXPENSE', accountId: 'expense-account', isActive: true,
    });
    mockDb.rawTransaction.update.mockResolvedValue({});
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);
    mockDb.bookkeepingTransaction.update.mockResolvedValue({});
    mockDb.$transaction.mockImplementation((work: (client: any) => Promise<unknown>) => work(mockDb));
    mockCreateTransaction.mockResolvedValue({ id: 'posted-1' });
    jest.spyOn(deterministicAccountingEngine, 'validateJournal').mockResolvedValue({ isValid: true, errors: [] });
  });

  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['positive signed purchase', 'CREDIT', 'DEBIT', 'SIGNED_AMOUNT'],
    ['negative signed purchase', 'DEBIT', 'CREDIT', 'SIGNED_AMOUNT'],
    ['debit-column purchase', 'DEBIT', 'CREDIT', 'DEBIT_CREDIT_COLUMNS'],
    ['credit-column purchase', 'CREDIT', 'DEBIT', 'DEBIT_CREDIT_COLUMNS'],
  ] as const)('posts only the confirmed %s card purchase side', async (_label, purchaseSide, paymentSide, directionFormat) => {
    const metadata = {
      accountConfirmed: true, statementTypeConfirmed: 'CREDIT_CARD', directionConfirmed: true,
      directionFormat, cardPurchaseSide: purchaseSide,
    };
    mockDb.rawTransaction.findFirst.mockResolvedValueOnce(statementRow(purchaseSide, 'CREDIT_CARD', metadata));
    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      accountId: 'card', type: 'EXPENSE', sourceType: 'CSV_IMPORT', status: 'POSTED',
      metadata: expect.objectContaining({ statementSide: purchaseSide, cardPurchaseSide: purchaseSide,
        aiSuggestedTransactionType: 'INCOME' }),
    }), undefined, mockDb);
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'raw-1' },
      data: expect.objectContaining({ status: 'FINALIZED', transactionId: 'posted-1', aiTransactionType: 'EXPENSE' }),
    });

    mockCreateTransaction.mockClear();
    mockDb.rawTransaction.findFirst.mockResolvedValueOnce(statementRow(paymentSide, 'CREDIT_CARD', metadata,
      { transactionType: 'EXPENSE' }));
    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenLastCalledWith({
      where: { id: 'raw-1' },
      data: expect.objectContaining({ status: 'NEEDS_REVIEW', requiresReview: true,
        validationStatus: [expect.stringContaining('payment, refund, or reward')] }),
    });
  });

  it('blocks a card row without direction confirmation even after manual classification', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue(statementRow('CREDIT', 'CREDIT_CARD', {
      accountConfirmed: true, statementTypeConfirmed: 'CREDIT_CARD', directionConfirmed: false,
    }, { transactionType: 'EXPENSE' }));

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingCategory.findFirst).not.toHaveBeenCalled();
  });

  it('posts the reviewed category without validating a stale AI journal suggestion', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({
      ...statementRow('DEBIT', 'CREDIT_CARD', {
        accountConfirmed: true, statementTypeConfirmed: 'CREDIT_CARD', directionConfirmed: true,
        directionFormat: 'DEBIT_CREDIT_COLUMNS', cardPurchaseSide: 'DEBIT',
      }, { category: 'Software', transactionType: 'EXPENSE' }),
      aiCategory: 'Uncategorized',
      aiJournal: [
        { account: 'Uncategorized', debit: 12.34, credit: 0 },
        { account: 'Checking/Clearing', debit: 0, credit: 12.34 },
      ],
    });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(mockDb.bookkeepingCategory.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', name: { equals: 'Software', mode: 'insensitive' }, type: 'EXPENSE' },
    });
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      categoryId: 'supplies', type: 'EXPENSE', sourceType: 'CSV_IMPORT', sourceId: 'raw-1',
    }), undefined, mockDb);
    expect(deterministicAccountingEngine.validateJournal).not.toHaveBeenCalled();
  });

  it('keeps a category without a mapped ledger account in review', async () => {
    mockDb.bookkeepingCategory.findFirst.mockResolvedValueOnce(null);
    mockDb.rawTransaction.findFirst.mockResolvedValue(statementRow('DEBIT', 'CREDIT_CARD', {
      accountConfirmed: true, statementTypeConfirmed: 'CREDIT_CARD', directionConfirmed: true,
      directionFormat: 'DEBIT_CREDIT_COLUMNS', cardPurchaseSide: 'DEBIT',
    }, { category: 'Unmapped', transactionType: 'EXPENSE' }));

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'raw-1' },
      data: expect.objectContaining({
        status: 'NEEDS_REVIEW', validationStatus: [expect.stringContaining('Map category "Unmapped"')],
      }),
    });
  });

  it('uses a confirmed signed-bank inflow side and blocks contradictory AI types', async () => {
    const metadata = {
      accountConfirmed: true, statementTypeConfirmed: 'BANK', directionConfirmed: true,
      directionFormat: 'SIGNED_AMOUNT', bankInflowSide: 'DEBIT',
    };
    mockDb.rawTransaction.findFirst.mockResolvedValueOnce(statementRow('CREDIT', 'BANK', metadata,
      { transactionType: 'EXPENSE' }));
    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      accountId: 'bank', type: 'EXPENSE', metadata: expect.objectContaining({ bankInflowSide: 'DEBIT' }),
    }), undefined, mockDb);

    mockCreateTransaction.mockClear();
    mockDb.rawTransaction.findFirst.mockResolvedValueOnce(statementRow('CREDIT', 'BANK', metadata));
    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenLastCalledWith({
      where: { id: 'raw-1' },
      data: expect.objectContaining({ validationStatus: [expect.stringContaining('conflicts with the confirmed bank')] }),
    });
  });

  it.each(['STRIPE', 'PAYPAL'] as const)('keeps %s processor rows in review', async (provider) => {
    mockDb.rawTransaction.findFirst.mockResolvedValue(statementRow('CREDIT', provider, {
      detectedProvider: provider, directionFormat: 'SIGNED_AMOUNT', directionConfirmed: false,
    }));
    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'raw-1' },
      data: expect.objectContaining({ status: 'NEEDS_REVIEW', requiresReview: true }),
    });
  });

  it.each(['STRIPE', 'PAYPAL'] as const)(
    'does not auto-post %s even after explicit bank account and direction confirmation', async (provider) => {
      mockDb.rawTransaction.findFirst.mockResolvedValue(statementRow('CREDIT', provider, {
        detectedProvider: provider, accountConfirmed: true, statementTypeConfirmed: 'BANK',
        directionFormat: 'SIGNED_AMOUNT', bankInflowSide: 'CREDIT', directionConfirmed: true,
      }, { transactionType: 'INCOME' }));
      expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
      expect(mockCreateTransaction).not.toHaveBeenCalled();
      expect(mockDb.bookkeepingCategory.findFirst).not.toHaveBeenCalled();
      expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
        where: { id: 'raw-1' },
        data: expect.objectContaining({ status: 'NEEDS_REVIEW', requiresReview: true,
          validationStatus: [expect.stringContaining('Processor CSV imports are review-only')] }),
      });
    },
  );
});
