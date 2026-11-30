jest.mock('../../src/config/database', () => ({ prisma: { task: {
  findFirst: jest.fn(), updateMany: jest.fn(), update: jest.fn(),
} } }));

import { prisma } from '../../src/config/database';
import { tasksRepository } from '../../src/modules/tasks/tasks.repository';

it('changes assignment only when the previewed owner still matches', async () => {
  (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: 'task-a', assignedToId: 'old-owner' });
  (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  await tasksRepository.assign('task-a', 'tenant-a', 'new-owner', 'old-owner');
  expect(prisma.task.updateMany).toHaveBeenCalledWith({
    where: { id: 'task-a', tenantId: 'tenant-a', parentTaskId: null, assignedToId: 'old-owner' },
    data: { assignedToId: 'new-owner' },
  });
  expect(prisma.task.update).not.toHaveBeenCalled();
});

it('returns a conflict signal when the old owner changed concurrently', async () => {
  (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: 'task-a', assignedToId: 'old-owner' });
  (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  const result = await tasksRepository.assign('task-a', 'tenant-a', 'new-owner', 'old-owner');
  expect(result).toBeNull();
  expect(prisma.task.update).not.toHaveBeenCalled();
});
