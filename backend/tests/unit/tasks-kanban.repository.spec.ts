const mockTaskFindMany = jest.fn();
const mockTaskCount = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    task: {
      findMany: mockTaskFindMany,
      count: mockTaskCount,
    },
  },
}));

import { TaskStatus } from '@prisma/client';
import { TasksRepository } from '../../src/modules/tasks/tasks.repository';

describe('TasksRepository Kanban status grouping', () => {
  const repository = new TasksRepository();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('represents every TaskStatus exactly once across the four Kanban groups', async () => {
    const allStatuses = Object.values(TaskStatus);
    mockTaskFindMany.mockResolvedValue(
      allStatuses.map((status) => ({ id: `task-${status}`, status })),
    );

    const groups = await repository.getKanban('tenant-1');

    expect(groups.map((group) => group.status)).toEqual([
      TaskStatus.TODO,
      TaskStatus.IN_PROGRESS,
      TaskStatus.REVIEW,
      TaskStatus.DONE,
    ]);
    expect(groups.map((group) => ({
      status: group.status,
      members: group.tasks.map((task) => task.status),
    }))).toEqual([
      { status: TaskStatus.TODO, members: [TaskStatus.TODO, TaskStatus.PENDING] },
      { status: TaskStatus.IN_PROGRESS, members: [TaskStatus.IN_PROGRESS] },
      { status: TaskStatus.REVIEW, members: [TaskStatus.REVIEW, TaskStatus.BLOCKED] },
      {
        status: TaskStatus.DONE,
        members: [TaskStatus.COMPLETED, TaskStatus.DONE, TaskStatus.CANCELLED],
      },
    ]);

    const representedStatuses = groups.flatMap((group) =>
      group.tasks.map((task) => task.status),
    );
    expect(representedStatuses).toHaveLength(allStatuses.length);
    expect(new Set(representedStatuses).size).toBe(allStatuses.length);
    expect(representedStatuses).toEqual(expect.arrayContaining(allStatuses));
  });

  it('groups legacy statuses consistently and excludes terminal work from overdue totals', async () => {
    mockTaskCount
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(3)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(2)
      .mockResolvedValueOnce(4)
      .mockResolvedValueOnce(1);

    await expect(repository.getStatistics('tenant-1')).resolves.toEqual({
      total: 12,
      todo: 3,
      inProgress: 2,
      review: 2,
      done: 4,
      overdue: 1,
    });

    const countWheres = mockTaskCount.mock.calls.map(([call]) => call.where);
    expect(countWheres[1]).toMatchObject({ tenantId: 'tenant-1', status: { in: ['TODO', 'PENDING'] } });
    expect(countWheres[3]).toMatchObject({ tenantId: 'tenant-1', status: { in: ['REVIEW', 'BLOCKED'] } });
    expect(countWheres[4]).toMatchObject({ tenantId: 'tenant-1', status: { in: ['DONE', 'COMPLETED'] } });
    expect(countWheres[5]).toMatchObject({
      tenantId: 'tenant-1',
      status: { notIn: ['DONE', 'COMPLETED', 'CANCELLED'] },
      dueDate: { lt: expect.any(Date) },
    });
  });
});
