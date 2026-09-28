const mockPrisma = {
  rawTransaction: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  bookkeepingTransaction: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  transferMatch: {
    findFirst: jest.fn(),
    create: jest.fn(),
    aggregate: jest.fn(),
  },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/accounting-engine/ai-brain/ai-categorization.service', () => ({
  aiCategorizationService: {},
}));
jest.mock('../../src/modules/accounting-engine/event-store/audit.service', () => ({
  bookkeepingAuditService: { log: jest.fn() },
}));
jest.mock('../../src/modules/accounting-engine/ledger/bookkeeping.service', () => ({
  bookkeepingService: {},
}));

import { importSessionService } from '../../src/modules/accounting-engine/api/import-session.service';
import { transferMatchingService } from '../../src/modules/accounting-engine/transfer-intelligence/transfer-matching.service';

describe('QA-20260928-agent5 accounting import tenant isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.rawTransaction.update.mockResolvedValue({ id: 'raw-a' });
    mockPrisma.bookkeepingTransaction.update.mockResolvedValue({});
    mockPrisma.transferMatch.aggregate.mockResolvedValue({ _sum: { matchedAmount: 25 } });
    mockPrisma.$transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it('scopes raw transaction edits to both tenant and import session', async () => {
    mockPrisma.rawTransaction.findFirst.mockResolvedValue(null);

    await expect(importSessionService.updateRawTransaction(
      'session-a',
      'raw-a',
      'tenant-a',
      { category: 'Software' },
    )).rejects.toThrow('Raw transaction not found');

    expect(mockPrisma.rawTransaction.findFirst).toHaveBeenCalledWith({
      where: { id: 'raw-a', sessionId: 'session-a', tenantId: 'tenant-a' },
    });
    expect(mockPrisma.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('rejects a manual match when either transaction is outside the tenant session', async () => {
    mockPrisma.rawTransaction.findFirst
      .mockResolvedValueOnce({ id: 'raw-a', tenantId: 'tenant-a', sessionId: 'session-a' })
      .mockResolvedValueOnce(null);

    await expect(transferMatchingService.confirmMatch(
      'session-a',
      'raw-a',
      'raw-other-tenant',
      'tenant-a',
    )).rejects.toThrow('Transfer match transactions not found');

    expect(mockPrisma.rawTransaction.findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: 'raw-other-tenant', tenantId: 'tenant-a', sessionId: 'session-a' },
    });
    expect(mockPrisma.transferMatch.create).not.toHaveBeenCalled();
    expect(mockPrisma.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('does not duplicate an existing tenant-scoped transfer match', async () => {
    mockPrisma.rawTransaction.findFirst
      .mockResolvedValueOnce({ id: 'raw-a', tenantId: 'tenant-a', sessionId: 'session-a' })
      .mockResolvedValueOnce({ id: 'raw-b', tenantId: 'tenant-a', sessionId: 'session-a' });
    mockPrisma.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'bt-a', tenantId: 'tenant-a', amount: 25 })
      .mockResolvedValueOnce({ id: 'bt-b', tenantId: 'tenant-a', amount: 25 });
    mockPrisma.transferMatch.findFirst.mockResolvedValue({ id: 'match-existing' });

    await transferMatchingService.confirmMatch('session-a', 'raw-a', 'raw-b', 'tenant-a');

    expect(mockPrisma.transferMatch.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a', status: 'ACTIVE' }),
    }));
    expect(mockPrisma.transferMatch.create).not.toHaveBeenCalled();
    expect(mockPrisma.rawTransaction.update).toHaveBeenCalledTimes(2);
  });
});
