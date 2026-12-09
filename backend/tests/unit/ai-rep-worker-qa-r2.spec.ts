/**
 * QA round 2: AI Sales Rep, Phase 1 Task 8 (worker).
 * Re-verifies T8-BUG-1 (stop() must cancel the startup tick) and T8-BUG-2
 * (lease and engine time come from each claim), and covers the new
 * "updatedAt must match" claim condition added by the fix.
 * Prisma and the engine are mocked; nothing touches a database or the network.
 */
const findMany = jest.fn();
/**
 * A tick reads twice: the due rows first, then the reply checks. The candidates come back from the first read only,
 * so each row is offered once.
 */
const candidatesOf = (rows: unknown) => {
  let n = 0;
  findMany.mockImplementation(async () => (n++ % 2 === 0 ? rows : []));
};
const updateMany = jest.fn();
const processEnrollment = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: {
      findMany: (...a: unknown[]) => findMany(...a),
      updateMany: (...a: unknown[]) => updateMany(...a),
    },
  },
}));
jest.mock('../../src/modules/ai-rep/ai-rep.engine', () => ({
  processEnrollment: (...a: unknown[]) => processEnrollment(...a),
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

import { runTick, aiRepWorker } from '../../src/modules/ai-rep/ai-rep.worker';

const MIN = 60 * 1000;
const claimCalls = () => updateMany.mock.calls.filter((c) => c[0].data && 'leaseUntil' in c[0].data);
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve();
};

beforeEach(() => {
  jest.resetAllMocks();
  updateMany.mockResolvedValue({ count: 1 });
  processEnrollment.mockResolvedValue({ outcome: 'sent' });
  findMany.mockResolvedValue([]);
});

afterEach(() => {
  aiRepWorker.stop();
  jest.useRealTimers();
  delete process.env.AI_REP_WORKER;
});

describe('T8-BUG-1 re-check: stop() cancels the startup tick', () => {
  it('start/stop/start within 20 s queues only one startup tick', async () => {
    jest.useFakeTimers();
    aiRepWorker.start();
    jest.advanceTimersByTime(5 * 1000);
    aiRepWorker.stop();
    aiRepWorker.start();
    expect(jest.getTimerCount()).toBe(2); // one interval + one startup timeout
    jest.advanceTimersByTime(25 * 1000); // past both startup delays, before the first interval
    await flush();
    expect(findMany).toHaveBeenCalledTimes(2); // one tick = two reads (due, then reply checks)
  });

  it('stop() after the startup tick fired also stops the interval', async () => {
    jest.useFakeTimers();
    aiRepWorker.start();
    jest.advanceTimersByTime(21 * 1000);
    await flush();
    expect(findMany).toHaveBeenCalledTimes(2); // one tick = two reads (due, then reply checks)
    aiRepWorker.stop();
    jest.advanceTimersByTime(10 * MIN);
    await flush();
    expect(findMany).toHaveBeenCalledTimes(2); // one tick = two reads (due, then reply checks)
    expect(jest.getTimerCount()).toBe(0);
  });

  it('stop() twice and stop() before start() are harmless', () => {
    jest.useFakeTimers();
    expect(() => aiRepWorker.stop()).not.toThrow();
    aiRepWorker.start();
    aiRepWorker.stop();
    expect(() => aiRepWorker.stop()).not.toThrow();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('can be restarted after stop() and then ticks normally', async () => {
    jest.useFakeTimers();
    aiRepWorker.start();
    aiRepWorker.stop();
    aiRepWorker.start();
    jest.advanceTimersByTime(20 * 1000);
    await flush();
    jest.advanceTimersByTime(60 * 1000);
    await flush();
    expect(findMany.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe('T8-BUG-2 re-check: lease and engine time come from each claim', () => {
  it('the engine gets the claim time, not the tick start', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const start = new Date('2026-12-10T10:00:00Z');
    jest.setSystemTime(start);
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    processEnrollment.mockImplementationOnce(async () => {
      jest.setSystemTime(new Date(start.getTime() + 6 * MIN));
      return { outcome: 'sent' };
    });
    await runTick();
    const claimedAt = start.getTime() + 6 * MIN;
    expect((processEnrollment.mock.calls[1][1] as Date).getTime()).toBe(claimedAt);
    expect((claimCalls()[1][0].data.leaseUntil as Date).getTime()).toBe(claimedAt + 5 * MIN);
    // The claim's "lease free" test uses the claim time too.
    expect(JSON.stringify(claimCalls()[1][0].where.OR)).toContain(new Date(claimedAt).toISOString());
  });

  it('every lease in a slow batch is in the future when it is written', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    let t = new Date('2026-12-10T10:00:00Z').getTime();
    jest.setSystemTime(t);
    candidatesOf(Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, tenantId: 't1' })));
    const writtenAt: number[] = [];
    updateMany.mockImplementation(async (arg: any) => {
      if ('leaseUntil' in arg.data) writtenAt.push(Date.now());
      return { count: 1 };
    });
    processEnrollment.mockImplementation(async () => {
      t += 4 * MIN; // each enrollment takes 4 minutes
      jest.setSystemTime(t);
      return { outcome: 'sent' };
    });
    expect(await runTick()).toBe(10);
    claimCalls().forEach((c, i) => {
      expect((c[0].data.leaseUntil as Date).getTime()).toBe(writtenAt[i] + 5 * MIN);
    });
  });

  it('an explicit time passed to runTick is used as-is for every claim and the engine', async () => {
    const fixed = new Date('2026-12-10T10:00:00Z');
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't2' }]);
    await runTick(fixed);
    for (const c of claimCalls()) expect((c[0].data.leaseUntil as Date).getTime()).toBe(fixed.getTime() + 5 * MIN);
    for (const c of processEnrollment.mock.calls) expect((c[1] as Date).getTime()).toBe(fixed.getTime());
  });
});

describe('claim condition on updatedAt (added with the fix)', () => {
  it('the claim requires updatedAt to equal what findMany read', async () => {
    const seen = new Date('2026-12-10T09:00:00.123Z');
    candidatesOf([{ id: 'e1', tenantId: 't1', updatedAt: seen }]);
    await runTick(new Date('2026-12-10T10:00:00Z'));
    expect(findMany.mock.calls[0][0].select).toEqual(expect.objectContaining({ updatedAt: true }));
    expect(claimCalls()[0][0].where.updatedAt).toEqual(seen);
  });

  it('a row whose updatedAt moved since the read is skipped (claim count 0)', async () => {
    candidatesOf([
      { id: 'e1', tenantId: 't1', updatedAt: new Date('2026-12-10T09:00:00Z') },
      { id: 'e2', tenantId: 't1', updatedAt: new Date('2026-12-10T09:00:00Z') },
    ]);
    updateMany.mockImplementation(async (arg: any) => ({ count: arg.where.id === 'e1' && 'leaseUntil' in arg.data ? 0 : 1 }));
    expect(await runTick(new Date('2026-12-10T10:00:00Z'))).toBe(1);
    expect(processEnrollment).toHaveBeenCalledTimes(1);
    expect(processEnrollment.mock.calls[0][0]).toBe('e2');
  });

  it('the updatedAt bump after processing is scoped by id and tenant only (no lease or updatedAt filter)', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1', updatedAt: new Date('2026-12-10T09:00:00Z') }]);
    await runTick(new Date('2026-12-10T10:00:00Z'));
    const bump = updateMany.mock.calls.find((c) => 'updatedAt' in c[0].data)![0];
    expect(bump.where).toEqual({ id: 'e1', tenantId: 't1' });
  });
});

describe('overlap', () => {
  it('a second runTick while the first is still processing returns 0 and does not query', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    let release!: () => void;
    processEnrollment.mockImplementation(() => new Promise((r) => { release = () => r({ outcome: 'sent' }); }));
    const first = runTick();
    await flush();
    expect(await runTick()).toBe(0);
    expect(findMany).toHaveBeenCalledTimes(2); // one tick = two reads (due, then reply checks)
    release();
    expect(await first).toBe(1);
  });
});
