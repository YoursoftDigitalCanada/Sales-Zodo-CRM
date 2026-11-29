jest.mock('../../src/config/database', () => ({ prisma: { employee: { findMany: jest.fn() } } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { copilotTaskCreateService, isTaskCreateIntent } from '../../src/modules/copilot/copilot-task-create.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const createTask = tasksService.create as jest.Mock;
const employeeId = '11111111-1111-4111-8111-111111111111';
const req = { context: { tenantId: 'tenant-a' }, employee: { id: employeeId, role: { name: 'Sales', isSystemRole: false } } } as any;

function access(canCreate = true, canAssign = true) {
  return new CopilotAccess({ ...req,
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'tasks'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(canCreate ? [PERMISSIONS.TASKS_CREATE] : []), ...(canAssign ? [PERMISSIONS.TASKS_ASSIGN] : [])],
    dataAccess: { hasFullAccess: false, employeeId, allowedClientIds: [], allowedProjectIds: [] },
  } as any);
}

describe('conversational task creation', () => {
  let state: any;
  beforeEach(() => {
    jest.clearAllMocks(); state = {};
    (session.getState as jest.Mock).mockImplementation(async () => state);
    (session.setState as jest.Mock).mockImplementation(async (_t, _e, value) => { state = value; });
    (session.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
    (session.consumePendingAction as jest.Mock).mockImplementation(async (_t, _e, kind, nonce) => {
      if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
      const action = state.pendingAction; state = {}; return action;
    });
    createTask.mockResolvedValue({ id: 'task-new', title: 'Call customer' });
  });

  async function draft(scope = access(), owner = 'me') {
    await copilotTaskCreateService.tryHandle(req, 'Create a task', scope);
    await copilotTaskCreateService.tryHandle(req, 'Call customer', scope);
    await copilotTaskCreateService.tryHandle(req, owner, scope);
    await copilotTaskCreateService.tryHandle(req, 'none', scope);
    return copilotTaskCreateService.tryHandle(req, 'high', scope);
  }

  it('asks each field, previews, then creates one assigned task after confirmation', async () => {
    const scope = access();
    const preview = await draft(scope);
    expect(preview?.answer).toContain('Please review this task');
    expect(createTask).not.toHaveBeenCalled();
    const result = await copilotTaskCreateService.tryHandle(req, 'yes', scope);
    expect(result?.answer).toContain('/tasks?taskId=task-new');
    expect(createTask).toHaveBeenCalledWith('tenant-a', expect.objectContaining({
      title: 'Call customer', assignedToId: employeeId, dueDate: null, priority: 'HIGH', status: 'TODO',
    }), employeeId);
    await copilotTaskCreateService.tryHandle(req, 'yes', scope);
    expect(createTask).toHaveBeenCalledTimes(1);
  });

  it('rejects create and assign without their separate permissions', async () => {
    await expect(copilotTaskCreateService.tryHandle(req, 'Create a task', access(false))).rejects.toMatchObject({ statusCode: 403 });
    await copilotTaskCreateService.tryHandle(req, 'Create a task', access(true, false));
    await copilotTaskCreateService.tryHandle(req, 'Call customer', access(true, false));
    await expect(copilotTaskCreateService.tryHandle(req, 'me', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    expect(createTask).not.toHaveBeenCalled();
  });

  it('allows an unassigned task without assignment permission', async () => {
    const scope = access(true, false);
    await draft(scope, 'unassigned');
    await copilotTaskCreateService.tryHandle(req, 'yes', scope);
    expect(createTask).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ assignedToId: null }), employeeId);
  });

  it('resolves an exact employee email and rejects ambiguous names', async () => {
    const scope = access();
    await copilotTaskCreateService.tryHandle(req, 'Create a task', scope);
    await copilotTaskCreateService.tryHandle(req, 'Call customer', scope);
    (prisma.employee.findMany as jest.Mock).mockResolvedValueOnce([
      { id: 'a', user: { firstName: 'Sam', lastName: 'Lee', email: 'sam.one@example.ca' } },
      { id: 'b', user: { firstName: 'Sam', lastName: 'Lee', email: 'sam.two@example.ca' } },
    ]).mockResolvedValueOnce([{ id: 'a', user: { firstName: 'Sam', lastName: 'Lee', email: 'sam.one@example.ca' } }]);
    const ambiguous = await copilotTaskCreateService.tryHandle(req, 'Sam Lee', scope);
    expect(ambiguous?.answer).toContain('Several employees');
    expect(state.pendingAction.nextField).toBe('assignee');
    await copilotTaskCreateService.tryHandle(req, 'sam.one@example.ca', scope);
    expect(state.pendingAction.values.assignedToId).toBe('a');
    expect(prisma.employee.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-a', isActive: true }) }));
  });

  it('does not save invalid date, cancelled, expired, or permission-revoked drafts', async () => {
    const scope = access();
    await copilotTaskCreateService.tryHandle(req, 'Create a task', scope);
    await copilotTaskCreateService.tryHandle(req, 'Call customer', scope);
    await copilotTaskCreateService.tryHandle(req, 'me', scope);
    const badDate = await copilotTaskCreateService.tryHandle(req, 'tomorrow', scope);
    expect(badDate?.answer).toContain('date and time');
    expect(state.pendingAction.nextField).toBe('dueDate');
    await copilotTaskCreateService.tryHandle(req, 'cancel', scope);
    expect(createTask).not.toHaveBeenCalled();
    await draft(scope);
    await expect(copilotTaskCreateService.tryHandle(req, 'yes', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    expect(createTask).not.toHaveBeenCalled();
    state.pendingAction.createdAt = Date.now() - 16 * 60 * 1000;
    const expired = await copilotTaskCreateService.tryHandle(req, 'yes', scope);
    expect(expired?.answer).toContain('expired');
    expect(createTask).not.toHaveBeenCalled();
  });

  it('does not interpret negated task creation as an action', () => {
    expect(isTaskCreateIntent('create a task')).toBe(true);
    expect(isTaskCreateIntent("don't create a task")).toBe(false);
  });
});
