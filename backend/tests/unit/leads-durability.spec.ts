const mockPrisma = {
  $transaction: jest.fn(),
  lead: { findFirst: jest.fn(), findMany: jest.fn() },
  leadActivity: { create: jest.fn() },
  domainEventOutbox: { findMany: jest.fn(), updateMany: jest.fn() },
};
const mockEmit = jest.fn();
const mockDispatchDurable = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: mockEmit, dispatchDurable: mockDispatchDurable },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/common/services/client-lifecycle.service', () => ({
  clientLifecycleService: { progressTo: jest.fn() },
}));

import { LeadsService } from '../../src/modules/leads/leads.service';
import { DomainEventOutboxService } from '../../src/common/events/domain-event-outbox.service';

type State = { leads: Record<string, any>; deals: any[]; tasks: any[]; events: any[] };
let state: State;
let turn: Promise<void>;
let failEnqueue = false;
let beforeDealCreate: (() => Promise<void>) | undefined;
const delivered: Array<{ name: string; payload: any }> = [];

function lead(id = 'lead-a', tenantId = 'tenant-a') {
  return {
    id, tenantId, firstName: 'Ava', lastName: 'Chen', status: 'NEW', lifecycleStage: 'LEAD',
    email: 'ava@example.com', companyName: 'Northstar', assignedToId: 'employee-a',
    assignedTo: { id: 'employee-a', userId: 'user-a', user: { firstName: 'Owner', lastName: 'One', email: 'owner@example.com' } },
    convertedToClientId: 'client-a', convertedToContactId: 'contact-a', convertedToDealId: null,
    tags: [], leadSource: null, createdBy: null, createdAt: new Date(0), updatedAt: new Date(0),
  };
}

function matchesLead(row: any, where: any): boolean {
  if (where.AND) return where.AND.every((part: any) => matchesLead(row, part));
  if (where.id && (typeof where.id === 'string' ? row.id !== where.id : !where.id.in.includes(row.id))) return false;
  if (where.tenantId && row.tenantId !== where.tenantId) return false;
  return true;
}

function transactionClient(snapshot: State) {
  return {
    lead: {
      findFirst: jest.fn(async ({ where }: any) => Object.values(snapshot.leads).find((row) => matchesLead(row, where)) || null),
      findMany: jest.fn(async ({ where }: any) => Object.values(snapshot.leads).filter((row) => matchesLead(row, where))),
      update: jest.fn(async ({ where, data }: any) => {
        const id = where.id_tenantId?.id || where.id;
        const row = snapshot.leads[id];
        if (!row || (where.id_tenantId && row.tenantId !== where.id_tenantId.tenantId) ||
          (where.tenantId && row.tenantId !== where.tenantId)) throw new Error('Lead not found');
        snapshot.leads[id] = { ...row, ...data, updatedAt: new Date() };
        return snapshot.leads[id];
      }),
    },
    leadTag: { deleteMany: jest.fn(), createMany: jest.fn() },
    project: {
      findFirst: jest.fn(async ({ where }: any) => snapshot.deals.find((deal) =>
        deal.tenantId === where.tenantId &&
        (where.id ? deal.id === where.id : where.leadId ? deal.leadId === where.leadId :
          deal.projectNumber.startsWith(where.projectNumber.startsWith))) || null),
      create: jest.fn(async ({ data }: any) => {
        if (beforeDealCreate) await beforeDealCreate();
        const deal = { ...data, id: `deal-${snapshot.deals.length + 1}`, deletedAt: null };
        snapshot.deals.push(deal);
        return deal;
      }),
    },
    contactDeal: { create: jest.fn(async () => ({})) },
    task: {
      findFirst: jest.fn(async ({ where }: any) => snapshot.tasks.find((task) =>
        task.tenantId === where.tenantId && task.projectId === where.projectId &&
        task.referenceDocname === where.referenceDocname) || null),
      create: jest.fn(async ({ data }: any) => {
        const task = { ...data, id: `task-${snapshot.tasks.length + 1}` };
        snapshot.tasks.push(task);
        return task;
      }),
    },
    domainEventOutbox: {
      upsert: jest.fn(async ({ where, create }: any) => {
        if (failEnqueue) throw new Error('outbox unavailable');
        const key = where.tenantId_dedupeKey;
        const existing = snapshot.events.find((event) => event.tenantId === key.tenantId && event.dedupeKey === key.dedupeKey);
        if (existing) return existing;
        const event = {
          ...create, id: `event-${snapshot.events.length + 1}`,
          status: 'PENDING', attemptCount: 0, maxAttempts: 5,
          deliveredHandlerKeys: [], nextAttemptAt: new Date(0),
          createdAt: new Date(), updatedAt: new Date(), claimToken: null,
          processingStartedAt: null, lastError: null,
        };
        snapshot.events.push(event);
        return event;
      }),
    },
  };
}

function matchesEvent(row: any, where: any): boolean {
  if (where.id && row.id !== where.id) return false;
  if (where.tenantId && row.tenantId !== where.tenantId) return false;
  if (where.status && row.status !== where.status) return false;
  if (where.claimToken !== undefined && row.claimToken !== where.claimToken) return false;
  if (where.attemptCount !== undefined && row.attemptCount !== where.attemptCount) return false;
  if (where.nextAttemptAt?.lte && row.nextAttemptAt > where.nextAttemptAt.lte) return false;
  if (where.processingStartedAt?.lte && row.processingStartedAt > where.processingStartedAt.lte) return false;
  return true;
}

describe('durable lead lifecycle transitions', () => {
  const service = new LeadsService();

  beforeEach(() => {
    jest.clearAllMocks();
    state = { leads: { 'lead-a': lead() }, deals: [], tasks: [], events: [] };
    turn = Promise.resolve();
    failEnqueue = false;
    beforeDealCreate = undefined;
    delivered.length = 0;
    mockPrisma.lead.findFirst.mockImplementation(async ({ where }: any) =>
      Object.values(state.leads).find((row) => matchesLead(row, where)) || null);
    mockPrisma.lead.findMany.mockImplementation(async ({ where }: any) =>
      Object.values(state.leads).filter((row) => matchesLead(row, where)));
    mockPrisma.leadActivity.create.mockResolvedValue({ id: 'activity-a' });
    mockPrisma.$transaction.mockImplementation(async (callback: any) => {
      let release!: () => void;
      const next = new Promise<void>((resolve) => { release = resolve; });
      const previous = turn;
      turn = next;
      await previous;
      const snapshot = structuredClone(state);
      try {
        const result = await callback(transactionClient(snapshot));
        state = snapshot;
        return result;
      } finally {
        release();
      }
    });
    mockPrisma.domainEventOutbox.findMany.mockImplementation(async () => state.events.filter((row) =>
      (row.status === 'PENDING' || row.status === 'FAILED') && row.nextAttemptAt <= new Date()));
    mockPrisma.domainEventOutbox.updateMany.mockImplementation(async ({ where, data }: any) => {
      const row = state.events.find((event) => matchesEvent(event, where));
      if (!row) return { count: 0 };
      Object.assign(row, data);
      if (data.attemptCount?.increment) row.attemptCount = where.attemptCount + data.attemptCount.increment;
      return { count: 1 };
    });
    mockDispatchDurable.mockImplementation(async (name: string, payload: any, completed: Set<string>, acknowledge: (key: string) => Promise<void>) => {
      if (completed.has('lead-test-handler')) return;
      delivered.push({ name, payload });
      await acknowledge('lead-test-handler');
      completed.add('lead-test-handler');
    });
  });

  it('replays committed contacted events after the request process stops', async () => {
    const response = await service.updateStatus('lead-a', 'tenant-a', 'CONTACTED');
    expect(response.status).toBe('CONTACTED');
    expect(state.leads['lead-a'].lifecycleStage).toBe('LEAD');
    expect(mockEmit).not.toHaveBeenCalled();
    expect(state.events.map((event) => event.eventName)).toEqual(['lead.statusChanged', 'lead.contacted']);
    expect(delivered).toHaveLength(0);

    const restartedWorker = new DomainEventOutboxService();
    expect(await restartedWorker.processDue()).toBe(2);
    expect(delivered.map((event) => event.name)).toEqual(['lead.statusChanged', 'lead.contacted']);
    expect(delivered[0].payload).toMatchObject({ tenantId: 'tenant-a', oldStatus: 'NEW', newStatus: 'CONTACTED' });
    expect(state.events.every((event) => event.status === 'DELIVERED')).toBe(true);
    expect(await restartedWorker.processDue()).toBe(0);
  });

  it('rolls status back when its outbox write fails', async () => {
    failEnqueue = true;
    await expect(service.updateStatus('lead-a', 'tenant-a', 'CONTACTED')).rejects.toThrow('outbox unavailable');
    expect(state.leads['lead-a'].status).toBe('NEW');
    expect(state.events).toHaveLength(0);
  });

  it('rolls back the qualified Deal and task when its event cannot be enqueued', async () => {
    failEnqueue = true;
    await expect(service.updateStatus('lead-a', 'tenant-a', 'QUALIFIED')).rejects.toThrow('outbox unavailable');
    expect(state.leads['lead-a'].status).toBe('NEW');
    expect(state.leads['lead-a'].convertedToDealId).toBeNull();
    expect(state.deals).toHaveLength(0);
    expect(state.tasks).toHaveLength(0);
    expect(state.events).toHaveLength(0);
  });

  it('does not enqueue a repeated status and emits once under concurrent requests', async () => {
    const [first, second] = await Promise.all([
      service.updateStatus('lead-a', 'tenant-a', 'CONTACTED'),
      service.updateStatus('lead-a', 'tenant-a', 'CONTACTED'),
    ]);
    expect(first.status).toBe('CONTACTED');
    expect(second.status).toBe('CONTACTED');
    expect(state.events.map((event) => event.eventName)).toEqual(['lead.statusChanged', 'lead.contacted']);
    await service.updateStatus('lead-a', 'tenant-a', 'CONTACTED');
    expect(state.events).toHaveLength(2);
  });

  it('commits a qualified Deal before any qualified event is claimable, even with a second request', async () => {
    let entered!: () => void;
    let resume!: () => void;
    const inCreate = new Promise<void>((resolve) => { entered = resolve; });
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    beforeDealCreate = async () => { entered(); await paused; };
    const first = service.updateStatus('lead-a', 'tenant-a', 'QUALIFIED');
    await inCreate;
    const second = service.updateStatus('lead-a', 'tenant-a', 'QUALIFIED');
    expect(await new DomainEventOutboxService().processDue()).toBe(0);
    expect(state.leads['lead-a'].status).toBe('NEW');
    resume();
    const responses = await Promise.all([first, second]);
    expect(responses.map((response) => response.convertedToDealId)).toEqual(['deal-1', 'deal-1']);
    expect(state.deals).toHaveLength(1);
    expect(state.events.map((event) => event.eventName)).toEqual(['deal.created', 'lead.statusChanged', 'lead.qualified']);
    expect(state.events[0].payload).toMatchObject({ tenantId: 'tenant-a', dealId: 'deal-1', clientId: 'client-a', contactId: 'contact-a' });

    mockDispatchDurable.mockImplementation(async (name: string, payload: any, completed: Set<string>, acknowledge: (key: string) => Promise<void>) => {
      if (name === 'lead.qualified') {
        expect(state.leads[payload.leadId].convertedToDealId).toBe('deal-1');
        expect(state.deals[0].leadId).toBe(payload.leadId);
      }
      await acknowledge('lead-test-handler');
      completed.add('lead-test-handler');
    });
    expect(await new DomainEventOutboxService().processDue()).toBe(3);
  });

  it('does not redispatch an acknowledged handler after an outbox replay', async () => {
    await service.updateStatus('lead-a', 'tenant-a', 'CONTACTED');
    const worker = new DomainEventOutboxService();
    expect(await worker.processDue()).toBe(2);
    expect(delivered).toHaveLength(2);

    state.events[0].status = 'FAILED';
    state.events[0].nextAttemptAt = new Date(0);
    expect(await new DomainEventOutboxService().processDue()).toBe(1);
    expect(delivered).toHaveLength(2);
    expect(state.events[0].status).toBe('DELIVERED');
  });

  it('retries a concurrent Deal-number collision without duplicating the transition', async () => {
    mockPrisma.$transaction.mockRejectedValueOnce({
      code: 'P2002', meta: { target: ['tenantId', 'projectNumber'] },
    });
    const result = await service.updateStatus('lead-a', 'tenant-a', 'QUALIFIED');
    expect(result.convertedToDealId).toBe('deal-1');
    expect(state.deals).toHaveLength(1);
    expect(state.events.map((event) => event.eventName)).toEqual(['deal.created', 'lead.statusChanged', 'lead.qualified']);
  });

  it('keeps tenant isolation and persists a disqualification reason', async () => {
    await expect(service.updateStatus('lead-a', 'tenant-b', 'CONTACTED')).rejects.toThrow('Lead not found');
    expect(state.events).toHaveLength(0);
    const result = await service.updateStatusWithReason('lead-a', 'tenant-a', {
      status: 'UNQUALIFIED', closureReason: 'Outside target market',
    });
    expect(result.status).toBe('UNQUALIFIED');
    expect(state.events.map((event) => event.eventName)).toEqual(['lead.statusChanged', 'lead.disqualified']);
    expect(state.events[1].payload).toMatchObject({ tenantId: 'tenant-a', reason: 'Outside target market' });
  });

  it('durably handles status changes via general update and bulk update', async () => {
    await service.update('lead-a', 'tenant-a', { status: 'CONTACTED' } as any);
    expect(state.events.map((event) => event.eventName)).toEqual(['lead.statusChanged', 'lead.contacted', 'lead.updated']);
    state.leads['lead-b'] = lead('lead-b', 'tenant-a');
    expect(await service.bulkUpdateStatus(['lead-a', 'lead-b'], 'tenant-a', 'PROPOSAL')).toBe(2);
    expect(state.events.filter((event) => event.eventName === 'lead.statusChanged')).toHaveLength(3);
    expect(state.events.every((event) => event.tenantId === 'tenant-a')).toBe(true);
  });

  it('keeps lifecycle progression with a qualified status change through general update', async () => {
    const result = await service.update('lead-a', 'tenant-a', { status: 'QUALIFIED' } as any);
    expect(result.status).toBe('QUALIFIED');
    expect(state.leads['lead-a'].lifecycleStage).toBe('MQL');
    expect(state.leads['lead-a'].convertedToDealId).toBe('deal-1');
    expect(state.events.map((event) => event.eventName)).toEqual(['deal.created', 'lead.statusChanged', 'lead.qualified', 'lead.updated']);
  });

  it('persists changed-field automation with the edit and skips a repeated no-op edit', async () => {
    await service.update('lead-a', 'tenant-a', { notes: 'Schedule a product demo' } as any);
    expect(state.events).toHaveLength(1);
    expect(state.events[0]).toMatchObject({
      eventName: 'lead.updated', tenantId: 'tenant-a',
      payload: { tenantId: 'tenant-a', leadId: 'lead-a', changedFields: ['notes'] },
    });
    expect(mockEmit).not.toHaveBeenCalled();
    await service.update('lead-a', 'tenant-a', { notes: 'Schedule a product demo' } as any);
    expect(state.events).toHaveLength(1);
    expect(await new DomainEventOutboxService().processDue()).toBe(1);
    expect(delivered[0].name).toBe('lead.updated');
  });

  it('rolls back an ordinary lead edit when its update event cannot be enqueued', async () => {
    failEnqueue = true;
    await expect(service.update('lead-a', 'tenant-a', { notes: 'Call next week' } as any))
      .rejects.toThrow('outbox unavailable');
    expect(state.leads['lead-a'].notes).toBeUndefined();
    expect(state.events).toHaveLength(0);
  });

  it('clears stale closure state when a lead is reactivated', async () => {
    state.leads['lead-a'] = {
      ...state.leads['lead-a'], status: 'LOST', closedAt: new Date('2026-01-01'),
      closureReason: 'No budget', duplicateOfLeadId: 'lead-b', reactivateAt: new Date('2026-02-01'),
    };
    const result = await service.updateStatus('lead-a', 'tenant-a', 'CONTACTED');
    expect(result.status).toBe('CONTACTED');
    expect(state.leads['lead-a']).toMatchObject({
      closedAt: null, closureReason: null, duplicateOfLeadId: null, reactivateAt: null,
    });
    expect(state.events.map((event) => event.eventName)).toEqual(['lead.statusChanged', 'lead.contacted']);
  });

  it('enqueues estimation changes once without racing a missing Deal', async () => {
    state.leads['lead-a'].status = 'QUALIFIED';
    const first = await service.setEstimationMethod('lead-a', 'tenant-a', 'AI_ESTIMATION');
    expect(first.convertedToDealId).toBe('deal-1');
    expect(state.events.map((event) => event.eventName)).toEqual(['deal.created', 'lead.qualified']);
    await service.setEstimationMethod('lead-a', 'tenant-a', 'AI_ESTIMATION');
    expect(state.events).toHaveLength(2);
  });
});
