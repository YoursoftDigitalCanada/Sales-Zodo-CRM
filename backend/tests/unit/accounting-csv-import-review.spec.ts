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
  aiCategorizationService: { generateSimpleJournal: jest.fn() },
}));

import { BadRequestError } from '../../src/common/errors/HttpErrors';
import { ErrorCodes } from '../../src/common/errors/errorCodes';
import { deterministicAccountingEngine } from '../../src/modules/accounting-engine/deterministic-engine/deterministic-accounting.service';

describe('CSV statement posting review', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.rawTransaction.findFirst.mockResolvedValue({
      id: 'raw-1', tenantId: 'tenant-1', sessionId: 'session-1', uploadedFileId: 'file-1',
      status: 'CATEGORIZED', duplicateScore: 0, requiresReview: false,
      aiCategory: 'Sales', aiTransactionType: 'INCOME',
      normalizedData: { date: '2026-09-28', description: 'Deposit', amount: '40.00', type: 'CREDIT', currency: 'CAD' },
      aiJournal: [{ account: 'Bank Account', debit: 40, credit: 0 }, { account: 'Sales Revenue', debit: 0, credit: 40 }],
      uploadedFile: { accountId: 'bank', provider: 'BANK', metadata: {
        directionFormat: 'DEBIT_CREDIT_COLUMNS', directionConfirmed: true,
      } },
    });
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({ id: 'sales', tenantId: 'tenant-1', type: 'INCOME', accountId: null });
    mockDb.rawTransaction.update.mockResolvedValue({});
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);
    mockDb.$transaction.mockImplementation((work: (client: any) => Promise<unknown>) => work(mockDb));
  });

  afterEach(() => jest.restoreAllMocks());

  it('keeps an unmapped row in review when balanced posting validation fails', async () => {
    jest.spyOn(deterministicAccountingEngine, 'validateJournal').mockResolvedValue({ isValid: true, errors: [] });
    mockCreateTransaction.mockRejectedValue(new BadRequestError(
      'A balanced posting requires a category mapped to an active income or expense account',
      ErrorCodes.INVALID_INPUT,
    ));

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      sourceType: 'CSV_IMPORT', sourceId: 'raw-1', type: 'INCOME', status: 'POSTED',
    }), undefined, mockDb);
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'raw-1' },
      data: {
        status: 'NEEDS_REVIEW', requiresReview: true,
        validationStatus: ['A balanced posting requires a category mapped to an active income or expense account'],
      },
    });
    expect(mockDb.bookkeepingTransaction.update).not.toHaveBeenCalled();
    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
  });
});
