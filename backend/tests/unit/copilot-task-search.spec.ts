jest.mock('../../src/config/database', () => ({ prisma: {
  task: { findMany: jest.fn(), count: jest.fn() }, employee: { findMany: jest.fn() }, tenantSettings: { findUnique: jest.fn() },
} }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(),
} }));
jest.mock('../../src/modules/copilot/copilot-task-status.service', () => ({ copilotTaskStatusService: { tryHandle: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-task-reassign.service', () => ({ copilotTaskReassignService: { tryHandle: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-task-due-date.service', () => ({ copilotTaskDueDateService: { tryHandle: jest.fn() } }));

import { prisma } from '../../src/config/database';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { copilotTaskStatusService } from '../../src/modules/copilot/copilot-task-status.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { copilotTaskSearchService, dateWindow, isTaskSearchIntent } from '../../src/modules/copilot/copilot-task-search.service';

const tenantId = 'tenant-a', employeeId = 'employee-a';
const req = { context: { tenantId }, employee: { id: employeeId, role: { name: 'Sales', isSystemRole: false } } } as any;
const taskId = '11111111-1111-4111-8111-111111111111';
const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
function access(allowed = true) {
  return new CopilotAccess({ ...req, tenant: { id: tenantId, settings: { enabledModules: ['ai-assistant', 'tasks'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(allowed ? [PERMISSIONS.TASKS_VIEW] : [])],
    dataAccess: { hasFullAccess: false, employeeId, allowedClientIds: [], allowedProjectIds: [] },
  } as any);
}

describe('task search and references', () => {
  let state: any;
  beforeEach(() => {
    jest.clearAllMocks(); state = {};
    (session.getState as jest.Mock).mockImplementation(async () => state);
    (session.setState as jest.Mock).mockImplementation(async (_t, _e, value) => { state = value; });
    (prisma.task.findMany as jest.Mock).mockResolvedValue([{ id: taskId, title: 'Call client', status: 'IN_PROGRESS',
      dueDate: new Date('2026-12-02T12:00:00Z'), assignedTo: { user: { firstName: 'Rakesh', lastName: 'Dhawan' } } }]);
    (prisma.task.count as jest.Mock).mockResolvedValue(1);
    (prisma.tenantSettings.findUnique as jest.Mock).mockResolvedValue({ timezone: 'America/Toronto' });
  });

  it('searches only accessible tasks assigned to me, stores IDs, and returns links', async () => {
    const response = await copilotTaskSearchService.tryHandle(req, 'show my overdue tasks', access());
    expect(response?.answer).toContain(`/tasks?taskId=${taskId}`);
    expect(response?.answer).toContain('Showing 1–1 of 1 accessible tasks');
    const where = (prisma.task.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.AND[0]).toMatchObject({ tenantId, parentTaskId: null, assignedToId: employeeId,
      status: { notIn: ['DONE', 'COMPLETED', 'CANCELLED'] } });
    expect(where.AND[1].OR).toEqual(expect.arrayContaining([{ assignedToId: employeeId }]));
    expect(state.lastTaskResults.ids).toEqual([taskId]);
  });

  it('rejects missing grants and a pending action', async () => {
    await expect(copilotTaskSearchService.tryHandle(req, 'show my tasks', access(false))).rejects.toMatchObject({ statusCode: 403 });
    state.pendingAction = { kind: 'task_create' };
    expect((await copilotTaskSearchService.tryHandle(req, 'show my tasks', access()))?.answer).toContain('Finish or cancel');
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });

  it('resolves named employee exactly and rejects ambiguity', async () => {
    (prisma.employee.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'rakesh-id', user: { email: 'rakesh@example.com' } }]);
    await copilotTaskSearchService.tryHandle(req, 'show tasks for Rakesh', access());
    const where = (prisma.task.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.AND[0].assignedToId).toBe('rakesh-id');
    (prisma.employee.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'a', user: { email: 'a@example.com' } }, { id: 'b', user: { email: 'b@example.com' } }]);
    expect((await copilotTaskSearchService.tryHandle(req, 'show tasks for Rakesh', access()))?.answer).toContain('Several employees');
    expect(prisma.task.findMany).toHaveBeenCalledTimes(1);
  });

  it('supports Hinglish owner wording and bounded title filters', async () => {
    (prisma.employee.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'rakesh-id', user: { email: 'rakesh@example.com' } }]);
    await copilotTaskSearchService.tryHandle(req, 'Rakesh ke tasks', access());
    expect((prisma.task.findMany as jest.Mock).mock.calls[0][0].where.AND[0].assignedToId).toBe('rakesh-id');
    await copilotTaskSearchService.tryHandle(req, 'show tasks containing roof', access());
    expect((prisma.task.findMany as jest.Mock).mock.calls[1][0].where.AND[0].title).toEqual({ contains: 'roof', mode: 'insensitive' });
  });

  it('filters by employee email and refuses malformed owner filters', async () => {
    (prisma.employee.findMany as jest.Mock).mockResolvedValueOnce([{ id: 'rakesh-id', user: { email: 'rakesh@example.com' } }]);
    await copilotTaskSearchService.tryHandle(req, 'show tasks for rakesh@example.com', access());
    expect((prisma.task.findMany as jest.Mock).mock.calls[0][0].where.AND[0].assignedToId).toBe('rakesh-id');
    expect((await copilotTaskSearchService.tryHandle(req, 'show tasks for @@@', access()))?.answer).toContain('exact name');
    expect(prisma.task.findMany).toHaveBeenCalledTimes(1);
  });

  it('clears old ordinal references after a new empty search', async () => {
    state.lastTaskResults = { ids: [taskId], query: 'show my tasks', offset: 0, createdAt: Date.now() };
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([]);
    expect((await copilotTaskSearchService.tryHandle(req, 'show open tasks', access()))?.answer).toContain('No accessible tasks');
    expect(state.lastTaskResults).toBeNull();
    expect((prisma.task.findMany as jest.Mock).mock.calls[0][0].where.AND[0].status).toEqual({ notIn: ['DONE', 'COMPLETED', 'CANCELLED'] });
  });

  it('escapes untrusted task titles in Markdown', async () => {
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([{ id: taskId, title: 'Click](https://bad.example)', status: 'TODO',
      dueDate: null, assignedTo: null }]);
    const answer = (await copilotTaskSearchService.tryHandle(req, 'show my tasks', access()))!.answer;
    expect(answer).not.toContain('Click](https://bad.example)');
    expect(answer).toContain(`/tasks?taskId=${taskId}`);
  });

  it('uses workspace local day boundaries including DST', () => {
    const spring = dateWindow(new Date('2026-03-08T12:00:00Z'), 'America/Toronto', 0);
    expect(spring.start.toISOString()).toBe('2026-03-08T05:00:00.000Z');
    expect(spring.end.toISOString()).toBe('2026-03-09T04:00:00.000Z');
  });

  it('paginates with a cap and expires old results', async () => {
    (prisma.task.count as jest.Mock).mockResolvedValue(11);
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce(Array.from({ length: 11 }, (_, i) => ({ id: `id-${i}`, title: `Task ${i}`,
      status: 'TODO', dueDate: null, assignedTo: null })));
    expect((await copilotTaskSearchService.tryHandle(req, 'show my tasks', access()))?.answer).toContain('Say **more**');
    expect(state.lastTaskResults.ids).toHaveLength(10);
    (prisma.task.findMany as jest.Mock).mockResolvedValueOnce([]);
    expect((await copilotTaskSearchService.tryHandle(req, 'more', access()))?.answer).toContain('No more');
    expect((prisma.task.findMany as jest.Mock).mock.calls[1][0]).toMatchObject({ skip: 10, take: 11 });
    state.lastTaskResults.createdAt = Date.now() - 16 * 60 * 1000;
    expect((await copilotTaskSearchService.tryHandle(req, 'more', access()))?.answer).toContain('expired');
  });

  it('caps deep pagination before querying the database', async () => {
    state.lastTaskResults = { ids: [taskId], query: 'show my tasks', offset: 190, createdAt: Date.now() };
    expect((await copilotTaskSearchService.tryHandle(req, 'more', access()))?.answer).toContain('limited to 200 tasks');
    expect(prisma.task.findMany).not.toHaveBeenCalled();
  });

  it('uses only the latest result ID and starts existing confirmation dialogue', async () => {
    state.lastTaskResults = { ids: [taskId], query: 'show my tasks', offset: 0, createdAt: Date.now() };
    const status = copilotTaskStatusService.tryHandle as jest.Mock;
    status.mockResolvedValueOnce({ answer: 'Which task?' }).mockResolvedValueOnce({ answer: 'What status should it have?' })
      .mockResolvedValueOnce({ answer: 'Please review this status change. Reply yes.' });
    expect((await copilotTaskSearchService.tryHandleReference(req, 'mark first task complete', access()))?.answer).toContain('Reply yes');
    expect(status.mock.calls.map(call => call[1])).toEqual(['update task status', taskId, 'complete']);
    state.lastTaskResults.createdAt = Date.now() - 16 * 60 * 1000;
    expect((await copilotTaskSearchService.tryHandleReference(req, 'mark first task complete', access()))?.answer).toContain('expired');
  });

  it('ignores write and negated read intents', () => {
    expect(isTaskSearchIntent('show my overdue tasks')).toBe(true);
    expect(isTaskSearchIntent('do not show my tasks')).toBe(false);
    expect(isTaskSearchIntent('mark first task complete')).toBe(false);
  });
});
