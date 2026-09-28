const mockGetRedisClient = jest.fn(() => ({ connection: 'redis' }));
const mockQueueAdd = jest.fn().mockResolvedValue({ id: 'job-1' });
const mockQueueClose = jest.fn().mockResolvedValue(undefined);
const mockWorkerClose = jest.fn().mockResolvedValue(undefined);
const mockWorkerOn = jest.fn();
const mockQueue = jest.fn().mockImplementation((name: string, options: unknown) => ({
  name,
  options,
  add: mockQueueAdd,
  close: mockQueueClose,
}));
const mockWorker = jest.fn().mockImplementation((name: string, processor: unknown, options: unknown) => ({
  name,
  processor,
  options,
  on: mockWorkerOn,
  close: mockWorkerClose,
}));
const mockQueueEvents = jest.fn();

jest.mock('../../src/config/redis', () => ({ getRedisClient: mockGetRedisClient }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('bullmq', () => ({
  Queue: mockQueue,
  Worker: mockWorker,
  QueueEvents: mockQueueEvents,
}));

import { importQueue, QueueManager, QUEUES } from '../../src/modules/accounting-engine/queues/queue-factory';

describe('accounting queue factory lifecycle', () => {
  afterEach(async () => {
    await QueueManager.closeAll();
  });

  it('does not access Redis or construct queues when the module is imported', () => {
    expect(mockGetRedisClient).not.toHaveBeenCalled();
    expect(mockQueue).not.toHaveBeenCalled();
    expect(mockWorker).not.toHaveBeenCalled();
  });

  it('constructs an exported queue only when it is first used', async () => {
    await importQueue.add('process-session', { sessionId: 'session-1' });

    expect(mockGetRedisClient).toHaveBeenCalledTimes(1);
    expect(mockQueue).toHaveBeenCalledTimes(1);
    expect(mockQueue).toHaveBeenCalledWith(QUEUES.IMPORT, expect.objectContaining({ prefix: 'queues:accounting' }));
    expect(mockQueueAdd).toHaveBeenCalledWith('process-session', { sessionId: 'session-1' });
  });

  it('closes cached workers and queues once and can be called repeatedly', async () => {
    QueueManager.getQueue(QUEUES.POSTING);
    QueueManager.createWorker(QUEUES.POSTING, async () => undefined);

    await Promise.all([QueueManager.closeAll(), QueueManager.closeAll()]);
    await QueueManager.closeAll();

    expect(mockWorkerClose).toHaveBeenCalledTimes(1);
    expect(mockQueueClose).toHaveBeenCalledTimes(1);
  });
});
