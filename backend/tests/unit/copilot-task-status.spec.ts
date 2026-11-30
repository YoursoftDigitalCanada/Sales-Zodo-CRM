jest.mock('../../src/config/database', () => ({ prisma: { task: { findMany: jest.fn(), findFirst: jest.fn() } } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { updateStatus: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { copilotTaskStatusService, isTaskStatusIntent } from '../../src/modules/copilot/copilot-task-status.service';

const taskId = '11111111-1111-4111-8111-111111111111';
const employeeId = '44444444-4444-4444-8444-444444444444';
const req = { context: { tenantId: 'tenant-a' }, employee: { id: employeeId, role: { name: 'Sales', isSystemRole: false } }, user: { userId: 'actor-user' } } as any;
const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const update = tasksService.updateStatus as jest.Mock;
function access(view = true, canUpdate = true) {
  return new CopilotAccess({ ...req, tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'tasks'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(view ? [PERMISSIONS.TASKS_VIEW] : []), ...(canUpdate ? [PERMISSIONS.TASKS_UPDATE] : [])],
    dataAccess: { hasFullAccess: false, employeeId, allowedClientIds: [], allowedProjectIds: [] },
  } as any);
}
describe('task status dialogue', () => {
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
    (prisma.task.findMany as jest.Mock).mockResolvedValue([{ id: taskId, title: 'Call client', status: 'TODO' }]);
    (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: taskId, status: 'TODO' });
    update.mockResolvedValue({ id: taskId });
  });
  async function preview(scope = access()) {
    await copilotTaskStatusService.tryHandle(req, 'update task status', scope);
    await copilotTaskStatusService.tryHandle(req, 'Call client', scope);
    return copilotTaskStatusService.tryHandle(req, 'in progress', scope);
  }
  it('previews and changes one accessible task once with actor and expected status', async () => {
    const scope = access();
    expect((await preview(scope))?.answer).toContain('IN_PROGRESS');
    expect(update).not.toHaveBeenCalled();
    expect((await copilotTaskStatusService.tryHandle(req, 'yes', scope))?.answer).toContain('/tasks?taskId=');
    expect(update).toHaveBeenCalledWith(taskId, 'tenant-a', 'IN_PROGRESS', 'actor-user', 'TODO');
    await copilotTaskStatusService.tryHandle(req, 'yes', scope);
    expect(update).toHaveBeenCalledTimes(1);
  });
  it('enforces view and update permissions at start and confirmation', async () => {
    await expect(copilotTaskStatusService.tryHandle(req, 'update task status', access(false))).rejects.toMatchObject({ statusCode: 403 });
    await expect(copilotTaskStatusService.tryHandle(req, 'update task status', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    await preview();
    await expect(copilotTaskStatusService.tryHandle(req, 'yes', access(true, false))).rejects.toMatchObject({ statusCode: 403 });
    expect(update).not.toHaveBeenCalled();
  });
  it('requires exact task match and valid status', async () => {
    const scope = access();
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: taskId, title: 'Call client' }, { id: employeeId, title: 'Call client' }]);
    await copilotTaskStatusService.tryHandle(req, 'update task status', scope);
    expect((await copilotTaskStatusService.tryHandle(req, 'Call client', scope))?.answer).toContain('Several tasks');
    await copilotTaskStatusService.tryHandle(req, taskId, scope);
    expect((await copilotTaskStatusService.tryHandle(req, 'bad', scope))?.answer).toContain('valid status');
    expect(update).not.toHaveBeenCalled();
  });
  it('blocks stale, inaccessible, cancelled, and expired drafts', async () => {
    const scope = access(); await preview(scope);
    (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce({ id: taskId, status: 'REVIEW' });
    expect((await copilotTaskStatusService.tryHandle(req, 'yes', scope))?.answer).toContain('changed since the preview');
    await preview(scope); (prisma.task.findFirst as jest.Mock).mockResolvedValueOnce(null);
    expect((await copilotTaskStatusService.tryHandle(req, 'yes', scope))?.answer).toContain('no longer accessible');
    await preview(scope); expect((await copilotTaskStatusService.tryHandle(req, 'cancel', scope))?.answer).toContain('Nothing was changed');
    await preview(scope); state.pendingAction.createdAt = Date.now() - 16 * 60 * 1000;
    expect((await copilotTaskStatusService.tryHandle(req, 'yes', scope))?.answer).toContain('expired');
    expect(update).not.toHaveBeenCalled();
  });
  it('recognizes status requests and rejects negated requests', () => {
    expect(isTaskStatusIntent('mark task complete')).toBe(true);
    expect(isTaskStatusIntent('update task status')).toBe(true);
    expect((isTaskStatusIntent("don't mark task complete"))).toBe(true);
  });
});
