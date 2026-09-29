const mockCreateTransaction = jest.fn();
const mockDb: any = {
  rawTransaction: { findFirst: jest.fn(), update: jest.fn() },
  bookkeepingCategory: { findFirst: jest.fn() },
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

import { deterministicAccountingEngine } from '../../src/modules/accounting-engine/deterministic-engine/deterministic-accounting.service';
import { activityLogger } from '../../src/common/services/activity-logger.service';

function bankRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'raw-1', tenantId: 'tenant-1', sessionId: 'session-1', uploadedFileId: 'file-1',
    status: 'CATEGORIZED', duplicateScore: 0, requiresReview: false,
    aiCategory: 'Office Supplies', aiTransactionType: 'EXPENSE', aiVendor: null,
    transferType: 'BANK_TRANSFER', transferScore: 80, matchedRawTxId: null,
    manualOverrides: overrides,
    normalizedData: { date: '2026-09-28', description: 'Interac e-Transfer to contractor',
      amount: 100, type: 'DEBIT', currency: 'CAD' },
    uploadedFile: { accountId: 'checking', provider: 'BANK', metadata: {
      directionFormat: 'DEBIT_CREDIT_COLUMNS', directionConfirmed: true,
    } },
  };
}

describe('reviewed statement transfer classification and atomic posting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.rawTransaction.findFirst.mockResolvedValue(bankRow());
    mockDb.rawTransaction.update.mockResolvedValue({});
    mockDb.bookkeepingTransaction.update.mockResolvedValue({});
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);
    mockDb.bookkeepingCategory.findFirst.mockResolvedValue({
      id: 'office-supplies', tenantId: 'tenant-1', type: 'EXPENSE', accountId: 'expense-account', isActive: true,
    });
    mockDb.bookkeepingVendor.findFirst.mockResolvedValue(null);
    mockCreateTransaction.mockResolvedValue({ id: 'posted-1' });
    mockDb.$transaction.mockImplementation((work: (client: any) => Promise<unknown>) => work(mockDb));
  });

  it('posts an ordinary e-transfer expense without using transfer clearing', async () => {
    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);

    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      type: 'EXPENSE', metadata: expect.not.objectContaining({ transferDirection: expect.anything() }),
    }), undefined, mockDb);
    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isTransfer: false }),
    }));
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FINALIZED', transactionId: 'posted-1', aiTransactionType: 'EXPENSE' }),
    }));
    expect(activityLogger.log).toHaveBeenCalledWith(expect.objectContaining({
      entityType: 'BookkeepingTransaction', entityId: 'posted-1', action: 'CREATE',
    }));
  });

  it('does not log a second creation while relinking an existing source transaction', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue({ id: 'posted-1' });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(activityLogger.log).not.toHaveBeenCalled();
  });

  it('lets a reviewed expense override an automated matched transfer tag', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({
      ...bankRow({ transactionType: 'EXPENSE', category: 'Office Supplies' }),
      status: 'MATCHED', matchedRawTxId: 'raw-2', aiTransactionType: 'TRANSFER',
    });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ type: 'EXPENSE' }), undefined, mockDb);
    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isTransfer: false }),
    }));
  });

  it('does not let a reviewed type contradict the confirmed bank direction', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue(bankRow({ transactionType: 'INCOME' }));

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'NEEDS_REVIEW' }),
    }));
  });

  it('holds an AI-only transfer without a confirmed pair for review', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({ ...bankRow(), aiTransactionType: 'TRANSFER' });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
  });

  it.each(['NEEDS_REVIEW', 'PENDING'])('holds a %s suggested pair until its match or type is reviewed', async (status) => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({
      ...bankRow(), status, matchedRawTxId: 'raw-2', transferType: null, transferScore: 90,
    });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(false);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ validationStatus: [expect.stringContaining('possible transfer match')] }),
    }));
  });

  it('lets a reviewed expense post despite a suggested unconfirmed pair', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({
      ...bankRow({ transactionType: 'EXPENSE' }), status: 'NEEDS_REVIEW', matchedRawTxId: 'raw-2',
    });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({ type: 'EXPENSE' }), undefined, mockDb);
  });

  it('still posts a confirmed pair as a transfer when no reviewed type overrides it', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({ ...bankRow(), status: 'MATCHED', matchedRawTxId: 'raw-2' });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);
    expect(mockCreateTransaction).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      type: 'TRANSFER', metadata: expect.objectContaining({ transferDirection: 'OUT' }),
    }), undefined, mockDb);
    expect(mockDb.bookkeepingTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ isTransfer: true }),
    }));
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FINALIZED', aiTransactionType: 'TRANSFER' }),
    }));
  });

  it('retries a serialization conflict before posting the same raw row', async () => {
    mockDb.$transaction.mockRejectedValueOnce({ code: 'P2034' });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);

    expect(mockDb.$transaction).toHaveBeenCalledTimes(2);
    expect(mockDb.rawTransaction.findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: 'raw-1', tenantId: 'tenant-1' },
      select: { status: true, transactionId: true },
    });
    expect(mockCreateTransaction).toHaveBeenCalledTimes(1);
    expect(activityLogger.log).toHaveBeenCalledTimes(1);
  });

  it('accepts the winning post after a source uniqueness collision', async () => {
    mockDb.rawTransaction.findFirst
      .mockResolvedValueOnce(bankRow())
      .mockResolvedValueOnce({ status: 'FINALIZED', transactionId: 'posted-by-other-worker' });
    mockDb.$transaction.mockRejectedValueOnce({ code: 'P2002' });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);

    expect(mockDb.$transaction).toHaveBeenCalledTimes(1);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).not.toHaveBeenCalled();
    expect(activityLogger.log).not.toHaveBeenCalled();
  });

  it('retries a source uniqueness collision when no winning post is yet visible', async () => {
    mockDb.$transaction.mockRejectedValueOnce({ code: 'P2002' });

    expect(await deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).toBe(true);

    expect(mockDb.$transaction).toHaveBeenCalledTimes(2);
    expect(mockCreateTransaction).toHaveBeenCalledTimes(1);
  });

  it('stops after bounded serialization retries without marking the row finalized', async () => {
    const conflict = { code: 'P2034' };
    mockDb.$transaction.mockRejectedValue(conflict);

    await expect(deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).rejects.toBe(conflict);

    expect(mockDb.$transaction).toHaveBeenCalledTimes(3);
    expect(mockCreateTransaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).not.toHaveBeenCalled();
    expect(activityLogger.log).not.toHaveBeenCalled();
  });

  it('rolls back the posted ledger and bookkeeping link when final raw linking fails', async () => {
    const committed = { posted: false, bookkeepingLinked: false, rawStatus: 'CATEGORIZED' };
    let staged = { ...committed };
    const transactionClient: any = {
      bookkeepingTransaction: {
        findFirst: jest.fn().mockResolvedValue(null),
        update: jest.fn(async () => { staged.bookkeepingLinked = true; }),
      },
      rawTransaction: { update: jest.fn(async () => { throw new Error('raw link failed'); }) },
    };
    mockDb.$transaction.mockImplementation(async (work: (client: any) => Promise<unknown>) => {
      staged = { ...committed };
      const result = await work(transactionClient);
      Object.assign(committed, staged);
      return result;
    });
    mockCreateTransaction.mockImplementation(async (_tenant: string, _data: any, _actor: any, client: any) => {
      if (client !== transactionClient) throw new Error('ledger posting escaped the transaction');
      staged.posted = true;
      return { id: 'posted-1' };
    });

    await expect(deterministicAccountingEngine.processAndPost('raw-1', 'tenant-1')).rejects.toThrow('raw link failed');

    expect(committed).toEqual({ posted: false, bookkeepingLinked: false, rawStatus: 'CATEGORIZED' });
    expect(transactionClient.bookkeepingTransaction.update).toHaveBeenCalledTimes(1);
    expect(transactionClient.rawTransaction.update).toHaveBeenCalledTimes(1);
    expect(activityLogger.log).not.toHaveBeenCalled();
  });
});
