/**
 * QA: AI Sales Rep, Phase 1 Task 8 (worker). Edge cases beyond the builder's spec.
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
const loggerError = jest.fn();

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
  logger: { error: (...a: unknown[]) => loggerError(...a), warn: jest.fn(), info: jest.fn(), debug: jest.fn() },
}));

import { runTick, aiRepWorker } from '../../src/modules/ai-rep/ai-rep.worker';

const MIN = 60 * 1000;
const claimCalls = () => updateMany.mock.calls.filter((c) => c[0].data && 'leaseUntil' in c[0].data);
const bumpCalls = () => updateMany.mock.calls.filter((c) => c[0].data && 'updatedAt' in c[0].data);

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

describe('ai rep worker: query shape', () => {
  it('due branch requires status ACTIVE and nextActionAt <= now; reply branch uses updatedAt <= now - 5 min', async () => {
    const now = new Date('2026-12-10T10:00:00Z');
    await runTick(now);
    // Due read first (ACTIVE and due), then the reply-check read (watched statuses, last checked 5 minutes ago).
    const dueWhere = findMany.mock.calls[0][0].where;
    const where = findMany.mock.calls[1][0].where;
    const json = JSON.stringify(dueWhere) + JSON.stringify(where);
    expect(json).toContain('"status":"ACTIVE"');
    expect(json).toContain(`"nextActionAt":{"lte":"${now.toISOString()}"}`);
    expect(json).toContain(`"updatedAt":{"lte":"${new Date(now.getTime() - 5 * MIN).toISOString()}"}`);
    expect(json).toContain('"leaseUntil":null');
    expect(json).toContain(`"leaseUntil":{"lte":"${now.toISOString()}"}`);
    expect(where.status.in).not.toContain('COMPLETED');
    expect(where.status.in).not.toContain('STOPPED');
  });

  it('claim is a conditional updateMany scoped by id, tenantId and free lease', async () => {
    const now = new Date('2026-12-10T10:00:00Z');
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    await runTick(now);
    const where = claimCalls()[0][0].where;
    expect(where.id).toBe('e1');
    expect(where.tenantId).toBe('t1');
    expect(JSON.stringify(where.OR)).toContain('"leaseUntil":null');
  });

  it('every update (claim and bump) is scoped to the candidate tenant', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't2' }]);
    await runTick();
    for (const c of updateMany.mock.calls) {
      const id = c[0].where.id;
      expect(c[0].where.tenantId).toBe(id === 'e1' ? 't1' : 't2');
    }
  });

  it('an empty candidate list does nothing', async () => {
    expect(await runTick()).toBe(0);
    expect(updateMany).not.toHaveBeenCalled();
    expect(processEnrollment).not.toHaveBeenCalled();
  });
});

describe('ai rep worker: failure isolation', () => {
  it('a throwing claim for one row does not stop the others', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    updateMany.mockRejectedValueOnce(new Error('db hiccup'));
    expect(await runTick()).toBe(1);
    expect(processEnrollment).toHaveBeenCalledTimes(1);
    expect(processEnrollment).toHaveBeenCalledWith('e2', expect.any(Date));
  });

  it('a failing updatedAt bump does not throw or stop the batch', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    updateMany.mockImplementation(async (arg: any) => {
      if ('updatedAt' in arg.data) throw new Error('bump failed');
      return { count: 1 };
    });
    expect(await runTick()).toBe(2);
    expect(processEnrollment).toHaveBeenCalledTimes(2);
  });

  it('updatedAt is bumped even when the engine throws', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    processEnrollment.mockRejectedValueOnce(new Error('boom'));
    expect(await runTick()).toBe(0);
    expect(bumpCalls()).toHaveLength(1);
    expect(loggerError).toHaveBeenCalled();
  });

  it('a lost claim is not bumped and not processed', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    updateMany.mockResolvedValueOnce({ count: 0 });
    expect(await runTick()).toBe(0);
    expect(processEnrollment).not.toHaveBeenCalled();
    expect(bumpCalls()).toHaveLength(0);
  });

  it('a failing findMany rejects but releases the running flag so the next tick runs', async () => {
    findMany.mockRejectedValueOnce(new Error('db down'));
    await expect(runTick()).rejects.toThrow('db down');
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    expect(await runTick()).toBe(1);
  });

  it('a duplicate id returned in one batch is processed once (second claim fails)', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e1', tenantId: 't1' }]);
    updateMany
      .mockResolvedValueOnce({ count: 1 }) // claim #1
      .mockResolvedValueOnce({ count: 1 }) // bump
      .mockResolvedValueOnce({ count: 0 }); // claim #2 (lease held)
    expect(await runTick()).toBe(1);
    expect(processEnrollment).toHaveBeenCalledTimes(1);
  });

  it('processes rows one at a time, never in parallel', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }, { id: 'e3', tenantId: 't1' }]);
    let inFlight = 0;
    let maxInFlight = 0;
    processEnrollment.mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setImmediate(r));
      inFlight--;
      return { outcome: 'sent' };
    });
    expect(await runTick()).toBe(3);
    expect(maxInFlight).toBe(1);
  });
});

describe('ai rep worker: lease timing', () => {
  it('the lease is 5 minutes from the moment of the claim, not from the tick start', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    const start = new Date('2026-12-10T10:00:00Z');
    jest.setSystemTime(start);
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    // First enrollment is slow (e.g. LLM + SMTP): the wall clock moves 6 minutes.
    processEnrollment.mockImplementationOnce(async () => {
      jest.setSystemTime(new Date(start.getTime() + 6 * MIN));
      return { outcome: 'sent' };
    });
    await runTick();
    const secondClaim = claimCalls()[1][0];
    const claimedAt = start.getTime() + 6 * MIN;
    // A lease that is already in the past when it is written lets another worker
    // process (BACKGROUND_JOBS in several processes) claim the same row at once.
    expect((secondClaim.data.leaseUntil as Date).getTime()).toBeGreaterThan(claimedAt);
  });
});

describe('ai rep worker: start / stop', () => {
  it('AI_REP_WORKER=off starts nothing', () => {
    jest.useFakeTimers();
    process.env.AI_REP_WORKER = 'off';
    aiRepWorker.start();
    jest.advanceTimersByTime(10 * MIN);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('AI_REP_WORKER=OFF (any case) starts nothing', () => {
    jest.useFakeTimers();
    process.env.AI_REP_WORKER = 'OFF';
    aiRepWorker.start();
    jest.advanceTimersByTime(10 * MIN);
    expect(findMany).not.toHaveBeenCalled();
  });

  it('ticks every 60 seconds once started', async () => {
    jest.useFakeTimers();
    aiRepWorker.start();
    jest.advanceTimersByTime(60 * 1000);
    await Promise.resolve();
    expect(findMany.mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('start() twice does not create a second interval', () => {
    jest.useFakeTimers();
    aiRepWorker.start();
    aiRepWorker.start();
    expect(jest.getTimerCount()).toBe(2); // one interval + one startup timeout
  });

  it('stop() right after start() cancels everything, including the first delayed tick', () => {
    jest.useFakeTimers();
    aiRepWorker.start();
    aiRepWorker.stop();
    jest.advanceTimersByTime(30 * 1000);
    expect(findMany).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('timers are unref()ed so they do not hold the process open', () => {
    const unref = jest.fn();
    const realSetInterval = global.setInterval;
    const realSetTimeout = global.setTimeout;
    (global as any).setInterval = jest.fn(() => ({ unref }));
    (global as any).setTimeout = jest.fn(() => ({ unref }));
    try {
      aiRepWorker.start();
      expect(unref).toHaveBeenCalledTimes(2);
    } finally {
      (global as any).setInterval = realSetInterval;
      (global as any).setTimeout = realSetTimeout;
      // clearInterval on a fake handle is harmless
      aiRepWorker.stop();
    }
  });
});

describe('ai rep worker: registration', () => {
  it('background-jobs starts and stops the worker', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src = require('fs').readFileSync(require('path').resolve(__dirname, '../../src/background-jobs.ts'), 'utf8');
    const start = src.slice(src.indexOf('export function startBackgroundJobs'), src.indexOf('export function stopBackgroundJobs'));
    const stop = src.slice(src.indexOf('export function stopBackgroundJobs'));
    expect(start).toContain('aiRepWorker.start()');
    expect(stop).toContain('aiRepWorker.stop()');
  });
});
