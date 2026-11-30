jest.mock('../../src/config/database', () => ({ prisma: { task: {
  findFirst: jest.fn(), findFirstOrThrow: jest.fn(), updateMany: jest.fn(), update: jest.fn(),
} } }));
import { prisma } from '../../src/config/database';
import { tasksRepository } from '../../src/modules/tasks/tasks.repository';
it('updates status only when the previewed status still matches', async () => {
  (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: 'task-a', status: 'TODO' });
  (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 1 });
  await tasksRepository.updateStatus('task-a', 'tenant-a', 'COMPLETED', 'TODO');
  expect(prisma.task.updateMany).toHaveBeenCalledWith({ where: { id: 'task-a', tenantId: 'tenant-a', parentTaskId: null, status: 'TODO' },
    data: { status: 'COMPLETED', completedAt: expect.any(Date) } });
  expect(prisma.task.update).not.toHaveBeenCalled();
});
it('signals a concurrent status change without overwriting it', async () => {
  (prisma.task.findFirst as jest.Mock).mockResolvedValue({ id: 'task-a', status: 'TODO' });
  (prisma.task.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
  expect(await tasksRepository.updateStatus('task-a', 'tenant-a', 'COMPLETED', 'TODO')).toBeNull();
  expect(prisma.task.update).not.toHaveBeenCalled();
});
