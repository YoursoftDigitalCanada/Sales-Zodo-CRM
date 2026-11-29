jest.mock('../../src/config/database', () => ({ prisma: {
  client: { findFirst: jest.fn(), findMany: jest.fn() },
  lead: { findFirst: jest.fn() },
  project: { findFirst: jest.fn() },
  contact: { findFirst: jest.fn() },
  employee: { findFirst: jest.fn(), findMany: jest.fn() },
} }));
jest.mock('../../src/modules/clients/clients.service', () => ({ clientsService: { create: jest.fn() } }));
jest.mock('../../src/modules/contacts/contacts.service', () => ({ contactsService: { create: jest.fn() } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { copilotRecordCreateService } from '../../src/modules/copilot/copilot-record-create.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { prisma } from '../../src/config/database';
import { clientsService } from '../../src/modules/clients/clients.service';
import { contactsService } from '../../src/modules/contacts/contacts.service';
import { tasksService } from '../../src/modules/tasks/tasks.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const leadId = '22222222-2222-4222-8222-222222222222';
const dealId = '44444444-4444-4444-8444-444444444444';
const employeeId = '33333333-3333-4333-8333-333333333333';
const req = { employee: { id: employeeId, userId: 'user-a', role: { name: 'Sales', isSystemRole: false } } } as any;
let state: any;

function access(grants: string[]) {
  return new CopilotAccess({
    ...req, context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'clients', 'contacts', 'tasks', 'leads', 'projects', 'users'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...grants],
    dataAccess: { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId, roleName: 'Sales' },
  } as any);
}

async function say(message: string, grants: string[]) {
  return copilotRecordCreateService.tryHandle(req, message, access(grants));
}

beforeEach(() => {
  jest.clearAllMocks();
  state = {};
  (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
  (copilotSessionService.setState as jest.Mock).mockImplementation(async (_tenant, _employee, value) => { state = value; });
  (copilotSessionService.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
  (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async (_tenant, _employee, kind, nonce) => {
    if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
    const draft = state.pendingAction;
    state = {};
    return draft;
  });
  (prisma.client.findFirst as jest.Mock).mockResolvedValue(null);
  (prisma.client.findMany as jest.Mock).mockResolvedValue([{ id: accountId, clientName: 'Acme' }]);
  (prisma.employee.findFirst as jest.Mock).mockResolvedValue({ id: employeeId });
  (prisma.employee.findMany as jest.Mock).mockResolvedValue([{ id: employeeId, user: { firstName: 'Sam', lastName: 'Rep' } }]);
  (clientsService.create as jest.Mock).mockResolvedValue({ id: accountId, clientName: 'Acme' });
  (contactsService.create as jest.Mock).mockResolvedValue({ id: 'contact-a', contactName: 'Jane Doe' });
  (tasksService.create as jest.Mock).mockResolvedValue({ id: 'task-a', title: 'Call Jane' });
});

it('creates an account only after review and blocks duplicates', async () => {
  const grants = [PERMISSIONS.CLIENTS_CREATE];
  await say('Create an account', grants);
  await say('Acme', grants);
  await say('sales@acme.ca', grants);
  expect((await say('604-555-0101', grants))?.answer).toContain('review');
  expect(clientsService.create).not.toHaveBeenCalled();
  expect((await say('yes', grants))?.answer).toContain('Created account');
  expect(clientsService.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ clientName: 'Acme', status: 'PROSPECT' }), 'user-a');
  expect(await say('yes', grants)).toBeNull();
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ id: accountId });
  await say('Create account', grants);
  await say('Acme', grants);
  await say('sales@acme.ca', grants);
  expect((await say('604-555-0101', grants))?.answer).toContain('already exists');
});

it('requires an accessible account for a contact and rechecks it on confirmation', async () => {
  const grants = [PERMISSIONS.CONTACTS_CREATE, PERMISSIONS.CLIENTS_VIEW];
  await say('Create contact', grants);
  await say('Jane Doe', grants);
  await say('jane@example.ca', grants);
  await say('604-555-0101', grants);
  expect((await say('Acme', grants))?.answer).toContain('review');
  expect(prisma.client.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.any(Array) }) }));
  expect((await say('yes', grants))?.answer).toContain('no longer available');
  expect(contactsService.create).not.toHaveBeenCalled();
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ clientName: 'Acme' });
  expect((await say('yes', grants))?.answer).toContain('Created contact');
  expect(contactsService.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ companyId: accountId, firstName: 'Jane', lastName: 'Doe' }), expect.anything());
});

it('rejects an inaccessible task link before writing', async () => {
  const grants = [PERMISSIONS.TASKS_CREATE, PERMISSIONS.LEADS_VIEW];
  await say('Create task', grants);
  await say('Call Jane', grants);
  await say('skip', grants);
  expect((await say(`lead ${leadId}`, grants))?.answer).toContain('not available');
  expect(state.pendingAction.index).toBe(2);
  expect(prisma.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.any(Array) }) }));
  expect(tasksService.create).not.toHaveBeenCalled();
});

it('creates a linked task through the task service and enforces assignment grant', async () => {
  const grants = [PERMISSIONS.TASKS_CREATE, PERMISSIONS.LEADS_VIEW, PERMISSIONS.TASKS_ASSIGN];
  (prisma.lead.findFirst as jest.Mock).mockResolvedValue({ firstName: 'Jane', lastName: 'Doe' });
  await say('Create task', grants);
  await say('Call Jane', grants);
  await say('skip', grants);
  await say(`lead ${leadId}`, grants);
  await expect(say('me', [PERMISSIONS.TASKS_CREATE, PERMISSIONS.LEADS_VIEW])).rejects.toMatchObject({ statusCode: 403 });
  expect((await say('me', grants))?.answer).toContain('review');
  expect((await say('yes', grants))?.answer).toContain('Created task');
  expect(tasksService.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ leadId, assignedToId: employeeId }), employeeId);
});

it('links a follow-up task only to an accessible deal', async () => {
  const grants = [PERMISSIONS.TASKS_CREATE, PERMISSIONS.PROJECTS_VIEW];
  await say('Create task', grants);
  await say('Send demo follow-up', grants);
  await say('skip', grants);
  expect((await say(`deal ${dealId}`, grants))?.answer).toContain('not available');
  (prisma.project.findFirst as jest.Mock).mockResolvedValue({ name: 'Acme CRM' });
  await say(`deal ${dealId}`, grants);
  expect((await say('unassigned', grants))?.answer).toContain('review');
  expect((await say('yes', grants))?.answer).toContain('Created task');
  expect(tasksService.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ projectId: dealId }), employeeId);
});
