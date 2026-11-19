jest.mock('../../src/config/database', () => ({ prisma: { task: { findMany: jest.fn(), findFirst: jest.fn() } } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { update: jest.fn(), updateStatus: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { copilotTaskActionService } from '../../src/modules/copilot/copilot-task-action.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';

const id = '11111111-1111-4111-8111-111111111111';
const req = { employee: { id: 'employee-a', userId: 'user-a', role: { name: 'Sales', isSystemRole: false } } } as any;
let state: any;

function access(grants: string[]) {
  return new CopilotAccess({
    ...req, context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'tasks'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...grants],
    dataAccess: { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a', roleName: 'Sales' },
  } as any);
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
  (prisma.task.findMany as jest.Mock).mockResolvedValue([{ id, title: 'Call Jane', status: 'TODO', dueDate: null, assignedToId: 'employee-a', leadId: null, clientId: null, referenceDoctype: null, referenceDocname: null }]);
  (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id, title: 'Call Jane' });
});

it('reads only a task in the caller record scope', async () => {
  const result = await copilotTaskActionService.tryHandle(req, 'show task Call Jane', access([PERMISSIONS.TASKS_VIEW]));
  expect(result?.answer).toContain('Call Jane');
  expect(prisma.task.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.any(Array) }) }));
});

it('previews a status update and uses lifecycle service after confirmation', async () => {
  const scope = access([PERMISSIONS.TASKS_VIEW, PERMISSIONS.TASKS_UPDATE]);
  const preview = await copilotTaskActionService.tryHandle(req, `update task ${id} status to Done`, scope);
  expect(preview?.answer).toContain('Reply **yes**');
  expect(tasksService.updateStatus).not.toHaveBeenCalled();
  await copilotTaskActionService.tryHandle(req, 'yes', scope);
  expect(tasksService.updateStatus).toHaveBeenCalledWith(id, 'tenant-a', 'DONE', 'user-a');
  expect(await copilotTaskActionService.tryHandle(req, 'yes', scope)).toBeNull();
});

it('blocks confirmation when permissions or record access change', async () => {
  const grants = [PERMISSIONS.TASKS_VIEW, PERMISSIONS.TASKS_UPDATE];
  await copilotTaskActionService.tryHandle(req, `update task ${id} status to Done`, access(grants));
  await expect(copilotTaskActionService.tryHandle(req, 'yes', access([PERMISSIONS.TASKS_VIEW])))
    .rejects.toMatchObject({ statusCode: 403 });
  (prisma.task.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await copilotTaskActionService.tryHandle(req, 'yes', access(grants)))?.answer).toContain('no longer available');
  expect(tasksService.updateStatus).not.toHaveBeenCalled();
});

it('rejects ambiguous task titles and invalid status', async () => {
  const scope = access([PERMISSIONS.TASKS_VIEW, PERMISSIONS.TASKS_UPDATE]);
  expect((await copilotTaskActionService.tryHandle(req, `update task ${id} status to Magical`, scope))?.answer).toContain('invalid');
  (prisma.task.findMany as jest.Mock).mockResolvedValue([{ id, title: 'Call Jane' }, { id: 'other', title: 'Call Jane' }]);
  expect((await copilotTaskActionService.tryHandle(req, 'show task Call Jane', scope))?.answer).toContain('Several');
  expect(tasksService.updateStatus).not.toHaveBeenCalled();
});
