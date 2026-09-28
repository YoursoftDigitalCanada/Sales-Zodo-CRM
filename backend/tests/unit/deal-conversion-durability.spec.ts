const mockPrisma = {
  lead: { findFirst: jest.fn() },
  employee: { findMany: jest.fn() },
  $transaction: jest.fn(),
};
const mockEmit = jest.fn();
const mockRoofingGuard = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: jest.fn(), emit: mockEmit },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));
jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: jest.fn() },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({
  isLegacyRoofingAutomationEnabled: mockRoofingGuard,
}));

import { DealConversionService } from '../../src/modules/leads/deal-conversion.service';

type State = {
  lead: any;
  clients: any[];
  projects: any[];
  contracts: any[];
  events: any[];
};
let state: State;
let transactionTurn: Promise<void>;
let failOutbox = false;
let beforeProjectCreate: (() => Promise<void>) | undefined;

function event(tenantId = 'tenant-a') {
  return {
    tenantId,
    leadId: 'lead-a',
    leadName: 'Ava Chen',
    dealId: 'deal-a',
    total: 5000,
    ownerUserId: 'owner-a',
  } as any;
}

function transactionClient(snapshot: State) {
  return {
    lead: {
      updateMany: jest.fn(async ({ where, data }: any) => {
        if (snapshot.lead.id !== where.id || snapshot.lead.tenantId !== where.tenantId || snapshot.lead.convertedToClientId !== null) {
          return { count: 0 };
        }
        Object.assign(snapshot.lead, data);
        return { count: 1 };
      }),
      update: jest.fn(async ({ where, data }: any) => {
        if (snapshot.lead.id !== where.id_tenantId?.id || snapshot.lead.tenantId !== where.id_tenantId?.tenantId) {
          throw new Error('Lead not found');
        }
        Object.assign(snapshot.lead, data);
        return snapshot.lead;
      }),
    },
    client: {
      create: jest.fn(async ({ data }: any) => {
        const client = { ...data, id: `client-${snapshot.clients.length + 1}` };
        snapshot.clients.push(client);
        return client;
      }),
    },
    project: {
      count: jest.fn(async () => snapshot.projects.length),
      create: jest.fn(async ({ data }: any) => {
        if (beforeProjectCreate) await beforeProjectCreate();
        const project = { ...data, id: `project-${snapshot.projects.length + 1}` };
        snapshot.projects.push(project);
        return project;
      }),
    },
    contract: {
      count: jest.fn(async () => snapshot.contracts.length),
      create: jest.fn(async ({ data }: any) => {
        const contract = { ...data, id: `contract-${snapshot.contracts.length + 1}` };
        snapshot.contracts.push(contract);
        return contract;
      }),
    },
    domainEventOutbox: {
      upsert: jest.fn(async ({ where, create }: any) => {
        if (failOutbox) throw new Error('outbox unavailable');
        const key = where.tenantId_dedupeKey;
        const existing = snapshot.events.find((entry) => entry.tenantId === key.tenantId && entry.dedupeKey === key.dedupeKey);
        if (existing) return existing;
        const entry = { ...create, id: `event-${snapshot.events.length + 1}` };
        snapshot.events.push(entry);
        return entry;
      }),
    },
  };
}

describe('legacy deal conversion durable event handoff', () => {
  const service = new DealConversionService();

  beforeEach(() => {
    jest.clearAllMocks();
    state = {
      lead: {
        id: 'lead-a', tenantId: 'tenant-a', firstName: 'Ava', lastName: 'Chen',
        companyName: 'Northstar', email: 'ava@example.com', phone: '5551234567',
        assignedToId: 'employee-a', convertedToClientId: null, converted: false,
        leadSource: null,
      },
      clients: [], projects: [], contracts: [], events: [],
    };
    transactionTurn = Promise.resolve();
    failOutbox = false;
    beforeProjectCreate = undefined;
    mockRoofingGuard.mockResolvedValue(true);
    mockPrisma.lead.findFirst.mockImplementation(async ({ where }: any) =>
      state.lead.id === where.id && state.lead.tenantId === where.tenantId ? state.lead : null);
    mockPrisma.employee.findMany.mockResolvedValue([]);
    mockPrisma.$transaction.mockImplementation(async (work: any) => {
      let release!: () => void;
      const next = new Promise<void>((resolve) => { release = resolve; });
      const previous = transactionTurn;
      transactionTurn = next;
      await previous;
      const snapshot = structuredClone(state);
      try {
        const result = await work(transactionClient(snapshot));
        state = snapshot;
        return result;
      } finally {
        release();
      }
    });
  });

  it('does not run the legacy conversion for a Sales CRM tenant', async () => {
    mockRoofingGuard.mockResolvedValue(false);
    await (service as any).handleDealWon(event());
    expect(mockPrisma.lead.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(state.events).toHaveLength(0);
  });

  it('commits client and project events with the conversion, without in-process emission', async () => {
    await (service as any).handleDealWon(event());
    expect(state.lead.convertedToClientId).toBe('client-1');
    expect(state.clients).toHaveLength(1);
    expect(state.projects).toHaveLength(1);
    expect(state.contracts).toHaveLength(1);
    expect(state.events.map((entry) => entry.eventName)).toEqual(['client.created', 'project.created']);
    expect(state.events[0]).toMatchObject({
      tenantId: 'tenant-a', entityType: 'Client', entityId: 'client-1',
      payload: { tenantId: 'tenant-a', clientId: 'client-1', ownerUserId: 'owner-a' },
    });
    expect(state.events[1]).toMatchObject({
      tenantId: 'tenant-a', entityType: 'Project', entityId: 'project-1',
      payload: { tenantId: 'tenant-a', projectId: 'project-1', clientId: 'client-1' },
    });
    expect(mockEmit).not.toHaveBeenCalled();
  });

  it('rolls back all records when event enqueue fails and allows a later retry', async () => {
    failOutbox = true;
    await expect((service as any).handleDealWon(event())).rejects.toThrow('outbox unavailable');
    expect(state.lead.convertedToClientId).toBeNull();
    expect(state.clients).toHaveLength(0);
    expect(state.projects).toHaveLength(0);
    expect(state.contracts).toHaveLength(0);
    expect(state.events).toHaveLength(0);

    failOutbox = false;
    await (service as any).handleDealWon(event());
    expect(state.events).toHaveLength(2);
  });

  it('claims the lead once across concurrent and replayed deliveries', async () => {
    let entered!: () => void;
    let resume!: () => void;
    const inCreate = new Promise<void>((resolve) => { entered = resolve; });
    const paused = new Promise<void>((resolve) => { resume = resolve; });
    beforeProjectCreate = async () => { entered(); await paused; };
    const first = (service as any).handleDealWon(event());
    await inCreate;
    const second = (service as any).handleDealWon(event());
    expect(state.clients).toHaveLength(0);
    expect(state.events).toHaveLength(0);
    resume();
    await Promise.all([first, second]);
    await (service as any).handleDealWon(event());
    expect(state.clients).toHaveLength(1);
    expect(state.projects).toHaveLength(1);
    expect(state.contracts).toHaveLength(1);
    expect(state.events).toHaveLength(2);
  });

  it('does not mutate another tenant when the event lead ID is reused', async () => {
    await (service as any).handleDealWon(event('tenant-b'));
    expect(mockPrisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'lead-a', tenantId: 'tenant-b' },
    }));
    expect(mockPrisma.$transaction).not.toHaveBeenCalled();
    expect(state.clients).toHaveLength(0);
    expect(state.events).toHaveLength(0);
  });
});
