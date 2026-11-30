jest.mock('../../src/config/database', () => ({ prisma: {
  task: { findMany: jest.fn(), findFirst: jest.fn() }, employee: { findMany: jest.fn() },
} }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { assign: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { copilotTaskReassignService, isTaskReassignIntent } from '../../src/modules/copilot/copilot-task-reassign.service';

const taskId = '11111111-1111-4111-8111-111111111111';
const oldId = '22222222-2222-4222-8222-222222222222';
const newId = '33333333-3333-4333-8333-333333333333';
const employeeId = '44444444-4444-4444-8444-444444444444';
const req = { context: { tenantId: 'tenant-a' }, employee: { id: employeeId, role: { name: 'Sales', isSystemRole: false } }, user: { userId: 'actor-user' } } as any;
const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const assign = tasksService.assign as jest.Mock;

function access(view = true, canAssign = true) {
  return new CopilotAccess({ ...req,
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'tasks'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(view ? [PERMISSIONS.TASKS_VIEW] : []), ...(canAssign ? [PERMISSIONS.TASKS_ASSIGN] : [])],
    dataAccess: { hasFullAccess: false, employeeId, allowedClientIds: [], allowedProjectIds: [] },
  } as any);
}

describe('task reassignment dialogue', () => {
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
    (prisma.task.findMany as jest.Mock).mockResolvedValue([{
      id: taskId, title: 'Call client', assignedToId: oldId,
      assignedTo: { user: { firstName: 'Old', lastName: 'Owner' } },
    }]);
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: taskId, assignedToId: oldId });
    (prisma.employee.findMany as jest.Mock).mockResolvedValue([{
      id: newId, user: { firstName: 'New', lastName: 'Owner', email: 'new@example.ca' },
    }]);
    assign.mockResolvedValue({ id: taskId, title: 'Call client' });
  });

  async function preview(scope = access()) {
    await copilotTaskReassignService.tryHandle(req, 'Reassign task', scope);
    await copilotTaskReassignService.tryHandle(req, 'Call client', scope);
    return copilotTaskReassignService.tryHandle(req, 'new@example.ca', scope);
  }

  it('selects an accessible task, previews old and new owners, then assigns once', async () => {
    const scope = access();
    const proposed = await preview(scope);
    expect(proposed?.answer).toContain('Old Owner');
    expect(proposed?.answer).toContain('New Owner');
    expect(assign).not.toHaveBeenCalled();
    expect(prisma.task.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ AND: expect.arrayContaining([expect.objectContaining({ tenantId: 'tenant-a' })]) }),
    }));
    const done = await copilotTaskReassignService.tryHandle(req, 'yes', scope);
    expect(done?.answer).toContain('/tasks?taskId=');
    expect(assign).toHaveBeenCalledWith(taskId, 'tenant-a', newId, oldId, 'actor-user');
    await copilotTaskReassignService.tryHandle(req, 'yes', scope);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it('requires task visibility and separate assign permission', async () => {
    await expect(copilotTaskReassignService.tryHandle(req, 'Reassign task', access(false))).rejects.toMatchObject({ statusCode: 403 });
    await expect(copilotTaskReassignService.tryHandle(req, 'Reassign task', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    await preview();
    await expect(copilotTaskReassignService.tryHandle(req, 'yes', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    expect(assign).not.toHaveBeenCalled();
  });

  it('does not pick a duplicate title or ambiguous employee', async () => {
    const scope = access();
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: taskId, title: 'Call client' }, { id: newId, title: 'Call client' }]);
    await copilotTaskReassignService.tryHandle(req, 'Reassign task', scope);
    const duplicate = await copilotTaskReassignService.tryHandle(req, 'Call client', scope);
    expect(duplicate?.answer).toContain('Several tasks');
    expect(state.pendingAction.nextField).toBe('task');
    await copilotTaskReassignService.tryHandle(req, taskId, scope);
    (prisma.employee.findMany as jest.Mock).mockResolvedValueOnce([
      { id: newId, user: { email: 'new@example.ca' } }, { id: employeeId, user: { email: 'other@example.ca' } },
    ]);
    const ambiguous = await copilotTaskReassignService.tryHandle(req, 'New Owner', scope);
    expect(ambiguous?.answer).toContain('Several employees');
    expect(state.pendingAction.nextField).toBe('assignee');
    expect(assign).not.toHaveBeenCalled();
  });

  it('stops if assignment changed after preview or task access was lost', async () => {
    const scope = access();
    await preview(scope);
    (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce({ id: taskId, assignedToId: employeeId });
    const stale = await copilotTaskReassignService.tryHandle(req, 'yes', scope);
    expect(stale?.answer).toContain('changed since the preview');
    expect(assign).not.toHaveBeenCalled();
    await preview(scope);
    (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce(null);
    const inaccessible = await copilotTaskReassignService.tryHandle(req, 'yes', scope);
    expect(inaccessible?.answer).toContain('no longer accessible');
    expect(assign).not.toHaveBeenCalled();
  });

  it('supports cancellation and expires stale drafts', async () => {
    const scope = access();
    await preview(scope);
    const cancelled = await copilotTaskReassignService.tryHandle(req, 'cancel', scope);
    expect(cancelled?.answer).toContain('Nothing was changed');
    await preview(scope);
    state.pendingAction.createdAt = Date.now() - 16 * 60 * 1000;
    const expired = await copilotTaskReassignService.tryHandle(req, 'yes', scope);
    expect(expired?.answer).toContain('expired');
    expect(assign).not.toHaveBeenCalled();
  });

  it('does not treat negation as reassignment', () => {
    expect(isTaskReassignIntent('reassign task')).toBe(true);
    expect(isTaskReassignIntent("don't reassign task")).toBe(false);
  });
});
