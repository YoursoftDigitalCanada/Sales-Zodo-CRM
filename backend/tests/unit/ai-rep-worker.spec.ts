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
  prisma: { aiRepEnrollment: { findMany: (...a: unknown[]) => findMany(...a), updateMany: (...a: unknown[]) => updateMany(...a) } },
}));
jest.mock('../../src/modules/ai-rep/ai-rep.engine', () => ({ processEnrollment: (...a: unknown[]) => processEnrollment(...a) }));

import { runTick } from '../../src/modules/ai-rep/ai-rep.worker';

const claimCalls = () => updateMany.mock.calls.filter((c) => c[0].data.leaseUntil);

beforeEach(() => {
  jest.resetAllMocks();
  updateMany.mockResolvedValue({ count: 1 });
  processEnrollment.mockResolvedValue({ outcome: 'sent' });
});

describe('ai rep worker', () => {
  it('queries due or reply-check rows with a free lease, max 10', async () => {
    findMany.mockResolvedValue([]);
    await runTick(new Date('2026-12-10T10:00:00Z'));
    // Two reads per tick: due ACTIVE rows first, then the reply checks over every watched status.
    const [due, replies] = [findMany.mock.calls[0][0], findMany.mock.calls[1][0]];
    expect(due.take).toBe(10);
    expect(due.where.status).toBe('ACTIVE');
    expect(replies.take).toBe(10);
    expect(replies.where.status.in).toEqual(['ACTIVE', 'PENDING_APPROVAL', 'WAITING_HUMAN', 'PAUSED']);
  });

  it('claims a row with a 5 minute lease before processing', async () => {
    const now = new Date('2026-12-10T10:00:00Z');
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    expect(await runTick(now)).toBe(1);
    expect(claimCalls()[0][0].data.leaseUntil).toEqual(new Date(now.getTime() + 5 * 60 * 1000));
    expect(processEnrollment).toHaveBeenCalledWith('e1', now);
  });

  it('does not process a row whose claim was lost', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    updateMany.mockResolvedValueOnce({ count: 0 });
    await runTick();
    expect(processEnrollment).toHaveBeenCalledTimes(1);
    expect(processEnrollment).toHaveBeenCalledWith('e2', expect.any(Date));
  });

  it('does not overlap ticks', async () => {
    let release: () => void = () => undefined;
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    processEnrollment.mockImplementation(() => new Promise((r) => { release = () => r({ outcome: 'sent' }); }));
    const first = runTick();
    await new Promise((r) => setImmediate(r));
    expect(await runTick()).toBe(0);
    expect(findMany).toHaveBeenCalledTimes(2); // one tick = two reads
    release();
    await first;
    findMany.mockResolvedValue([]);
    await runTick();
    expect(findMany).toHaveBeenCalledTimes(4);
  });

  it('keeps going when one enrollment throws', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }, { id: 'e2', tenantId: 't1' }]);
    processEnrollment.mockRejectedValueOnce(new Error('boom'));
    expect(await runTick()).toBe(1);
    expect(processEnrollment).toHaveBeenCalledTimes(2);
  });

  it('bumps updatedAt on every processed row', async () => {
    candidatesOf([{ id: 'e1', tenantId: 't1' }]);
    await runTick();
    expect(updateMany.mock.calls.some((c) => c[0].data.updatedAt instanceof Date)).toBe(true);
  });
});
