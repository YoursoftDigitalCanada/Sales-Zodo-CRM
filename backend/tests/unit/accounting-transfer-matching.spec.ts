const mockDb: any = {
  rawTransaction: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
  bookkeepingTransaction: { findFirst: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

import { transferMatchingService } from '../../src/modules/accounting-engine/transfer-intelligence/transfer-matching.service';

function row(id: string, fileId: string, type: 'DEBIT' | 'CREDIT', description: string, reference?: string) {
  return {
    id, tenantId: 'tenant-1', sessionId: 'session-1', uploadedFileId: fileId,
    status: 'CATEGORIZED', duplicateScore: 0,
    normalizedData: { date: '2026-09-28', amount: 100, type, description, reference },
  };
}

describe('statement transfer matching', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.rawTransaction.update.mockResolvedValue({});
    mockDb.rawTransaction.findFirst.mockImplementation(async ({ where }: any) =>
      (await mockDb.rawTransaction.findMany.mock.results[0].value).find((item: any) => item.id === where.id) || null);
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);
    mockDb.$transaction.mockImplementation(async (operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it('does not match unrelated opposite-side rows merely because amount and date agree', async () => {
    mockDb.rawTransaction.findMany.mockResolvedValue([
      row('expense-1', 'checking-file', 'DEBIT', 'Utility bill'),
      row('income-1', 'savings-file', 'CREDIT', 'Customer invoice'),
    ]);

    const result = await transferMatchingService.matchSession('session-1', 'tenant-1');

    expect(result.totalMatched).toBe(0);
    expect(result.matches).toEqual([]);
    expect(mockDb.$transaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('does not auto-match unrelated rows even when their reference happens to agree', async () => {
    mockDb.rawTransaction.findMany.mockResolvedValue([
      row('expense-1', 'checking-file', 'DEBIT', 'Utility bill', 'SHARED-1234'),
      row('income-1', 'savings-file', 'CREDIT', 'Customer invoice', 'SHARED-1234'),
    ]);

    const result = await transferMatchingService.matchSession('session-1', 'tenant-1');

    expect(result.totalMatched).toBe(0);
    expect(result.matches[0].classification).toBe('POSSIBLE_MATCH');
    expect(mockDb.$transaction).not.toHaveBeenCalled();
  });

  it('keeps an isolated e-transfer as a hint, not a forced transfer classification', async () => {
    mockDb.rawTransaction.findMany.mockResolvedValue([
      row('expense-1', 'checking-file', 'DEBIT', 'Interac e-Transfer to contractor'),
    ]);

    await transferMatchingService.matchSession('session-1', 'tenant-1');

    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'expense-1' }, data: { transferScore: 60 },
    });
  });

  it('holds a plausible pair without a shared reference for explicit review', async () => {
    mockDb.rawTransaction.findMany.mockResolvedValue([
      row('out-1', 'checking-file', 'DEBIT', 'Internal transfer to savings'),
      row('in-1', 'savings-file', 'CREDIT', 'Internal transfer from checking'),
    ]);

    const result = await transferMatchingService.matchSession('session-1', 'tenant-1');

    expect(result.totalMatched).toBe(0);
    expect(result.matches[0].classification).toBe('POSSIBLE_MATCH');
    expect(mockDb.$transaction).not.toHaveBeenCalled();
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'out-1' },
      data: expect.objectContaining({ status: 'NEEDS_REVIEW', matchedRawTxId: 'in-1' }),
    });
    expect(mockDb.rawTransaction.update.mock.calls[0][0].data.transferType).toBeUndefined();
  });

  it('auto-matches an opposite-side pair with the same substantive reference', async () => {
    mockDb.rawTransaction.findMany.mockResolvedValue([
      row('out-1', 'checking-file', 'DEBIT', 'Transfer to savings', 'XFER-1234'),
      row('in-1', 'savings-file', 'CREDIT', 'Transfer from checking', 'XFER-1234'),
    ]);

    const result = await transferMatchingService.matchSession('session-1', 'tenant-1');

    expect(result.totalMatched).toBe(1);
    expect(result.matches[0]).toEqual(expect.objectContaining({ classification: 'MATCHED', transferType: 'BANK_TRANSFER' }));
    expect(mockDb.rawTransaction.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'out-1' }, data: expect.objectContaining({ status: 'MATCHED', matchedRawTxId: 'in-1' }),
    }));
    expect(mockDb.rawTransaction.update).toHaveBeenCalledTimes(2);
  });
});
