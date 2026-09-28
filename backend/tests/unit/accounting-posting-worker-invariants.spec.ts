const mockCreateWorker = jest.fn((_queue: string, handler: (job: any) => Promise<void>) => handler);
const mockProjectionAdd = jest.fn();
const mockProcessAndPost = jest.fn();
const mockAppendEvent = jest.fn();
const mockDb = {
  rawTransaction: { findUnique: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/accounting-engine/queues/queue-factory', () => ({
  QueueManager: { createWorker: mockCreateWorker },
  QUEUES: { POSTING: 'posting' },
  projectionQueue: { add: mockProjectionAdd },
}));
jest.mock('../../src/modules/accounting-engine/deterministic-engine/deterministic-accounting.service', () => ({
  deterministicAccountingEngine: { processAndPost: mockProcessAndPost },
}));
jest.mock('../../src/modules/accounting-engine/event-store/event-store.service', () => ({
  eventStoreService: { appendEvent: mockAppendEvent },
}));
jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn() } }));

import { postingWorker } from '../../src/modules/accounting-engine/queues/workers/posting.worker';

const job = { data: { tenantId: 'tenant-1', rawTransactionId: 'raw-1', version: 1 } };

describe('accounting posting worker invariants', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.rawTransaction.findUnique.mockResolvedValue({ id: 'raw-1', tenantId: 'tenant-1', status: 'MATCHED', transactionId: null });
  });

  it('leaves a review-needed raw row unposted and does not emit a posting event', async () => {
    mockProcessAndPost.mockResolvedValue(false);

    await (postingWorker as any)(job);

    expect(mockProcessAndPost).toHaveBeenCalledWith('raw-1', 'tenant-1');
    expect(mockDb.rawTransaction.update).not.toHaveBeenCalled();
    expect(mockAppendEvent).not.toHaveBeenCalled();
    expect(mockProjectionAdd).not.toHaveBeenCalled();
  });

  it('uses the finalized bookkeeping transaction ID, not the raw row ID', async () => {
    mockProcessAndPost.mockResolvedValue(true);
    mockDb.rawTransaction.findFirst.mockResolvedValue({ transactionId: 'ledger-1' });

    await (postingWorker as any)(job);

    expect(mockDb.rawTransaction.findFirst).toHaveBeenCalledWith({
      where: { id: 'raw-1', tenantId: 'tenant-1', status: 'FINALIZED' },
      select: { transactionId: true },
    });
    expect(mockAppendEvent).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', eventType: 'TransactionPostedToLedger',
      payload: { transactionId: 'ledger-1', version: 1 },
    }));
    expect(mockProjectionAdd).toHaveBeenCalledTimes(1);
    expect(mockDb.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('does not post a raw row from another tenant', async () => {
    mockDb.rawTransaction.findUnique.mockResolvedValue({ id: 'raw-1', tenantId: 'tenant-2', status: 'MATCHED' });

    await (postingWorker as any)(job);

    expect(mockProcessAndPost).not.toHaveBeenCalled();
    expect(mockAppendEvent).not.toHaveBeenCalled();
  });
});
