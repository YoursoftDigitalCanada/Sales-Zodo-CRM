import { leadsService } from '../../src/modules/leads/leads.service';

describe('lead task handoff', () => {
  const transfer = (leadsService as any).transferLeadTasks.bind(leadsService);

  it('moves only open tasks owned by the previous lead owner and records the handoff', async () => {
    const tx = {
      task: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'task-1', status: 'IN_PROGRESS' },
          { id: 'task-2', status: 'BLOCKED' },
        ]),
        updateMany: jest.fn().mockResolvedValue({ count: 2 }),
      },
      leadActivity: { create: jest.fn().mockResolvedValue({}) },
    };

    await transfer(tx, 'tenant-1', [{ leadId: 'lead-1', previousAssigneeId: 'old-owner' }], 'new-owner', 'actor-1');

    expect(tx.task.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-1', leadId: 'lead-1', assignedToId: 'old-owner',
        status: { notIn: ['DONE', 'COMPLETED', 'CANCELLED'] },
      }),
    }));
    expect(tx.task.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: { assignedToId: 'new-owner' },
      where: expect.objectContaining({ id: { in: ['task-1', 'task-2'] } }),
    }));
    expect(tx.leadActivity.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        leadId: 'lead-1', type: 'TASK_HANDOFF',
        metadata: expect.objectContaining({
          previousAssigneeId: 'old-owner', newAssigneeId: 'new-owner', actorEmployeeId: 'actor-1',
          tasks: [{ id: 'task-1', status: 'IN_PROGRESS' }, { id: 'task-2', status: 'BLOCKED' }],
        }),
      }),
    }));
  });

  it('does not take tasks from a teammate when the lead had no owner', async () => {
    const tx = {
      task: { findMany: jest.fn(), updateMany: jest.fn() },
      leadActivity: { create: jest.fn() },
    };
    await transfer(tx, 'tenant-1', [{ leadId: 'lead-1', previousAssigneeId: null }], 'new-owner');
    expect(tx.task.findMany).not.toHaveBeenCalled();
    expect(tx.task.updateMany).not.toHaveBeenCalled();
  });
});
