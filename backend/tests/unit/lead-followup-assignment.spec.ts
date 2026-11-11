const mockDb = {
  $transaction: jest.fn(),
  employee: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn(), findMany: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  leadActivity: { create: jest.fn() },
  task: { updateMany: jest.fn() },
  domainEventOutbox: { upsert: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() } }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));

import { LeadsService } from '../../src/modules/leads/leads.service';

type LeadRow = Record<string, any>;
type TaskRow = Record<string, any>;

let leads: LeadRow[];
let tasks: TaskRow[];

const assignee = (id: string) => ({
  id,
  userId: `user-${id}`,
  user: { firstName: 'Sales', lastName: id, email: `${id}@example.com` },
});

const lead = (id: string, tenantId = 'tenant-a', assignedToId: string | null = null) => ({
  id, tenantId, firstName: 'Ava', lastName: 'Buyer', status: 'NEW', temperature: 'WARM',
  assignedToId, assignedTo: assignedToId ? assignee(assignedToId) : null,
  leadOwnerType: 'COMPANY', leadOwnerEmployeeId: null, tags: [],
  convertedToClientId: 'account-a', convertedToContactId: 'contact-a', convertedToDealId: null,
});

const task = (id: string, leadId: string, overrides: Record<string, any> = {}) => ({
  id, tenantId: 'tenant-a', leadId, title: 'Follow up new lead: Ava Buyer',
  referenceDoctype: 'Lead', referenceDocname: leadId, status: 'TODO', assignedToId: null,
  parentTaskId: null,
  ...overrides,
});

function matchesTask(row: TaskRow, where: Record<string, any>): boolean {
  const matches = (value: string, expected: string | { in: string[] }) =>
    typeof expected === 'string' ? value === expected : expected.in.includes(value);
  return row.tenantId === where.tenantId
    && matches(row.leadId, where.leadId)
    && row.referenceDoctype === where.referenceDoctype
    && matches(row.referenceDocname, where.referenceDocname)
    && row.title.startsWith(where.title.startsWith)
    && row.parentTaskId === where.parentTaskId
    && !where.status.notIn.includes(row.status);
}

describe('lead follow-up task assignment', () => {
  const service = new LeadsService();

  beforeEach(() => {
    jest.clearAllMocks();
    leads = [lead('lead-a'), lead('lead-b'), lead('lead-c', 'tenant-b')];
    tasks = [
      task('followup-a', 'lead-a'),
      task('manual-a', 'lead-a', { title: 'Prepare demo' }),
      task('completed-a', 'lead-a', { status: 'COMPLETED' }),
      task('child-a', 'lead-a', { parentTaskId: 'followup-a' }),
      task('foreign-a', 'lead-a', { tenantId: 'tenant-b' }),
      task('followup-b', 'lead-b'),
    ];
    mockDb.$transaction.mockImplementation((work) => work(mockDb));
    mockDb.employee.findFirst.mockResolvedValue({ id: 'employee-a' });
    mockDb.lead.findFirst.mockImplementation(async ({ where }) =>
      leads.find((row) => row.id === where.id && row.tenantId === where.tenantId) || null);
    mockDb.lead.findMany.mockImplementation(async ({ where }) =>
      leads.filter((row) => row.tenantId === where.tenantId && where.id.in.includes(row.id)));
    mockDb.lead.update.mockImplementation(async ({ where, data }) => {
      const index = leads.findIndex((item) => item.id === where.id_tenantId.id && item.tenantId === where.id_tenantId.tenantId);
      const row = leads[index];
      if (!row) throw new Error('Lead not found');
      const updated = { ...row, ...data };
      if (data.assignedToId !== undefined) updated.assignedTo = data.assignedToId ? assignee(data.assignedToId) : null;
      leads[index] = updated;
      return updated;
    });
    mockDb.lead.updateMany.mockImplementation(async ({ where, data }) => {
      const selected = leads.filter((row) => row.tenantId === where.tenantId && where.id.in.includes(row.id));
      selected.forEach((row) => Object.assign(row, data));
      return { count: selected.length };
    });
    mockDb.task.updateMany.mockImplementation(async ({ where, data }) => {
      const selected = tasks.filter((row) => matchesTask(row, where));
      selected.forEach((row) => Object.assign(row, data));
      return { count: selected.length };
    });
    mockDb.leadActivity.create.mockResolvedValue({ id: 'activity-a' });
    mockDb.domainEventOutbox.upsert.mockResolvedValue({ id: 'event-a' });
  });

  it('assigns only the open generated follow-up when a lead is assigned', async () => {
    await service.assign('lead-a', 'tenant-a', 'employee-a');

    expect(leads[0].assignedToId).toBe('employee-a');
    expect(tasks.find((row) => row.id === 'followup-a')?.assignedToId).toBe('employee-a');
    expect(tasks.filter((row) => row.id !== 'followup-a').every((row) => row.assignedToId === null)).toBe(true);
  });

  it('clears the generated follow-up assignee when the lead is unassigned', async () => {
    leads[0] = lead('lead-a', 'tenant-a', 'employee-a');
    tasks[0].assignedToId = 'employee-a';

    await service.assign('lead-a', 'tenant-a', null);

    expect(tasks[0].assignedToId).toBeNull();
  });

  it('keeps follow-up assignment in sync through the lead edit form', async () => {
    await service.update('lead-a', 'tenant-a', { assignedToId: 'employee-a' });

    expect(tasks[0].assignedToId).toBe('employee-a');
  });

  it('assigns generated follow-ups for bulk-assigned leads in the tenant', async () => {
    await service.bulkAssign(['lead-a', 'lead-b'], 'tenant-a', 'employee-a');

    expect(tasks.find((row) => row.id === 'followup-a')?.assignedToId).toBe('employee-a');
    expect(tasks.find((row) => row.id === 'followup-b')?.assignedToId).toBe('employee-a');
    expect(tasks.find((row) => row.id === 'foreign-a')?.assignedToId).toBeNull();
  });
});
