const mockCreateTransaction = jest.fn();
const mockDb: any = {
  rawTransaction: { findFirst: jest.fn(), update: jest.fn() },
  bookkeepingCategory: { findFirst: jest.fn(), create: jest.fn() },
  bookkeepingVendor: { findFirst: jest.fn(), create: jest.fn() },
  bookkeepingAccount: { findFirst: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/accounting-engine/ledger/bookkeeping.service', () => ({
  bookkeepingService: { createTransaction: mockCreateTransaction },
}));
jest.mock('../../src/modules/accounting-engine/ai-brain/ai-categorization.service', () => ({
  aiCategorizationService: { generateSimpleJournal: jest.fn().mockReturnValue([]) },
}));

import { deterministicAccountingEngine } from '../../src/modules/accounting-engine/deterministic-engine/deterministic-accounting.service';

describe('fresh credit-card statement payment credit', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.rawTransaction.findFirst.mockResolvedValue({
      id: 'raw-new-payment', tenantId: 'tenant-1', sessionId: 'session-new', uploadedFileId: 'file-new',
      status: 'CATEGORIZED', duplicateScore: 0, requiresReview: false, aiTransactionType: null,
      aiCategory: null, aiVendor: null, transferType: null, manualOverrides: {},
      normalizedData: { date: '2026-09-28', description: 'Card payment credit', amount: 50,
        type: 'CREDIT', currency: 'CAD' },
      uploadedFile: { accountId: 'card', provider: 'CREDIT_CARD', metadata: {
        accountConfirmed: true, statementTypeConfirmed: 'CREDIT_CARD', directionConfirmed: true,
        directionFormat: 'SIGNED_AMOUNT', cardPurchaseSide: 'DEBIT',
      } },
    });
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({
      id: 'uncategorized-income', tenantId: 'tenant-1', type: 'INCOME', isActive: true, accountId: null,
    });
    mockDb.rawTransaction.update.mockResolvedValue({});
  });

  afterEach(() => jest.restoreAllMocks());

  it('holds the card credit before it can be labeled or posted as revenue', async () => {
    expect(await deterministicAccountingEngine.processAndPost('raw-new-payment', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.bookkeepingCategory.findFirst).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'raw-new-payment' },
      data: expect.objectContaining({
        status: 'NEEDS_REVIEW', requiresReview: true,
        validationStatus: [expect.stringContaining('payment, refund, or reward')],
      }),
    });
  });
});
