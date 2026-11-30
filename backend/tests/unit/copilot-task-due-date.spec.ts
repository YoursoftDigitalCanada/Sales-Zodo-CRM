jest.mock('../../src/config/database', () => ({ prisma: { task: { findMany: jest.fn(), findFirst: jest.fn() } } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { updateDueDate: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { copilotTaskDueDateService, isTaskDueDateIntent } from '../../src/modules/copilot/copilot-task-due-date.service';

const taskId = '11111111-1111-4111-8111-111111111111';
const employeeId = '44444444-4444-4444-8444-444444444444';
const req = { context: { tenantId: 'tenant-a' }, employee: { id: employeeId, role: { name: 'Sales', isSystemRole: false } }, user: { userId: 'actor-user' } } as any;
const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const update = tasksService.updateDueDate as jest.Mock;
function access(view = true, canUpdate = true) {
  return new CopilotAccess({ ...req, tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'tasks'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(view ? [PERMISSIONS.TASKS_VIEW] : []), ...(canUpdate ? [PERMISSIONS.TASKS_UPDATE] : [])],
    dataAccess: { hasFullAccess: false, employeeId, allowedClientIds: [], allowedProjectIds: [] },
  } as any);
}
describe('task follow-up date dialogue', () => {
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
    (prisma.task.findMany as jest.Mock).mockResolvedValue([{ id: taskId, title: 'Call client', dueDate: null }]);
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: taskId, dueDate: null });
    update.mockResolvedValue({ id: taskId });
  });
  async function preview(scope = access()) {
    await copilotTaskDueDateService.tryHandle(req, 'update task follow-up date', scope);
    await copilotTaskDueDateService.tryHandle(req, 'Call client', scope);
    return copilotTaskDueDateService.tryHandle(req, '2026-12-15', scope);
  }
  it('previews and saves a date once with actor and expected old date', async () => {
    const scope = access();
    expect((await preview(scope))?.answer).toContain('2026-12-15');
    expect(update).not.toHaveBeenCalled();
    expect((await copilotTaskDueDateService.tryHandle(req, 'yes', scope))?.answer).toContain('/tasks?taskId=');
    expect(update).toHaveBeenCalledWith(taskId, 'tenant-a', new Date('2026-12-15T12:00:00.000Z'), null, 'actor-user');
    await copilotTaskDueDateService.tryHandle(req, 'yes', scope);
    expect(update).toHaveBeenCalledTimes(1);
  });
  it('validates calendar dates and exact accessible task matches', async () => {
    const scope = access();
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: taskId, title: 'Call client', dueDate: null }, { id: employeeId, title: 'Call client', dueDate: null }]);
    await copilotTaskDueDateService.tryHandle(req, 'update task follow-up date', scope);
    expect((await copilotTaskDueDateService.tryHandle(req, 'Call client', scope))?.answer).toContain('Several tasks');
    await copilotTaskDueDateService.tryHandle(req, taskId, scope);
    expect((await copilotTaskDueDateService.tryHandle(req, '2026-02-30', scope))?.answer).toContain('valid calendar date');
    expect((await copilotTaskDueDateService.tryHandle(req, '2026-13-01', scope))?.answer).toContain('valid calendar date');
    expect(update).not.toHaveBeenCalled();
  });
  it('can clear an existing follow-up date after preview', async () => {
    const scope = access();
    const oldDate = new Date('2026-12-10T12:00:00.000Z');
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: taskId, title: 'Call client', dueDate: oldDate }]);
    (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce({ id: taskId, dueDate: oldDate });
    await copilotTaskDueDateService.tryHandle(req, 'clear task follow-up date', scope);
    await copilotTaskDueDateService.tryHandle(req, taskId, scope);
    expect((await copilotTaskDueDateService.tryHandle(req, 'clear', scope))?.answer).toContain('No follow-up date');
    await copilotTaskDueDateService.tryHandle(req, 'yes', scope);
    expect(update).toHaveBeenCalledWith(taskId, 'tenant-a', null, oldDate, 'actor-user');
  });
  it('rechecks permissions and blocks stale, inaccessible, cancelled and expired drafts', async () => {
    const scope = access();
    await expect(copilotTaskDueDateService.tryHandle(req, 'update task follow-up date', access(false))).rejects.toMatchObject({ statusCode: 403 });
    await preview(scope);
    await expect(copilotTaskDueDateService.tryHandle(req, 'yes', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce({ id: taskId, dueDate: new Date('2026-12-10T12:00:00.000Z') });
    expect((await copilotTaskDueDateService.tryHandle(req, 'yes', scope))?.answer).toContain('changed since the preview');
    await preview(scope); (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce(null);
    expect((await copilotTaskDueDateService.tryHandle(req, 'yes', scope))?.answer).toContain('no longer accessible');
    await preview(scope); expect((await copilotTaskDueDateService.tryHandle(req, 'cancel', scope))?.answer).toContain('Nothing was changed');
    await preview(scope); state.pendingAction.createdAt = Date.now() - 16 * 60 * 1000;
    expect((await copilotTaskDueDateService.tryHandle(req, 'yes', scope))?.answer).toContain('expired');
    expect(update).not.toHaveBeenCalled();
  });
  it('recognizes the action but not a negated request', () => {
    expect(isTaskDueDateIntent('update task follow-up date')).toBe(true);
    expect(isTaskDueDateIntent('change task due date')).toBe(true);
    expect(isTaskDueDateIntent("don't change task due date")).toBe(false);
  });
});
