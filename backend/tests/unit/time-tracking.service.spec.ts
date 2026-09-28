const mockDb = {
  project: { findFirst: jest.fn() },
  task: { findFirst: jest.fn() },
  timeEntry: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

import { crewService } from '../../src/modules/crew/crew.service';

describe('time tracking service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.project.findFirst.mockResolvedValue({ id: 'project-1' });
    mockDb.task.findFirst.mockResolvedValue({ id: 'task-1', projectId: 'project-1' });
    mockDb.timeEntry.create.mockImplementation(async ({ data }: any) => ({ id: 'entry-1', ...data }));
    mockDb.timeEntry.update.mockImplementation(async ({ data }: any) => ({ id: 'entry-1', ...data }));
  });

  it('creates a completed manual entry with server-calculated duration and tenant ownership', async () => {
    const result = await crewService.createManualTimeEntry('employee-1', 'tenant-1', {
      description: 'Proposal review',
      startTime: '2026-09-05T09:00:00.000Z',
      endTime: '2026-09-05T10:30:00.000Z',
      projectId: 'project-1',
      taskId: 'task-1',
      billable: true,
      hourlyRate: 125,
    });

    expect(mockDb.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        id: 'project-1',
        tenantId: 'tenant-1',
        members: { some: { employeeId: 'employee-1' } },
      }),
    }));
    expect(mockDb.task.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'task-1', tenantId: 'tenant-1' } }));
    expect(mockDb.timeEntry.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ employeeId: 'employee-1', tenantId: 'tenant-1', duration: 90, status: 'COMPLETED' }),
    }));
    expect(result.duration).toBe(90);
  });

  it('rejects a task linked to a different selected project', async () => {
    mockDb.task.findFirst.mockResolvedValue({ id: 'task-1', projectId: 'project-2' });

    await expect(crewService.createManualTimeEntry('employee-1', 'tenant-1', {
      startTime: '2026-09-05T09:00:00.000Z',
      endTime: '2026-09-05T10:00:00.000Z',
      projectId: 'project-1',
      taskId: 'task-1',
    })).rejects.toThrow('does not belong to the selected project');
    expect(mockDb.timeEntry.create).not.toHaveBeenCalled();
  });

  it('rejects invalid and overlong manual entries', async () => {
    await expect(crewService.createManualTimeEntry('employee-1', 'tenant-1', {
      startTime: '2026-09-05T10:00:00.000Z',
      endTime: '2026-09-05T09:00:00.000Z',
    })).rejects.toThrow('End time must be after start time');

    await expect(crewService.createManualTimeEntry('employee-1', 'tenant-1', {
      startTime: '2026-09-05T09:00:00.000Z',
      endTime: '2026-09-06T10:00:00.000Z',
    })).rejects.toThrow('cannot be longer than 24 hours');
  });

  it('prevents editing or deleting another employee time entry', async () => {
    mockDb.timeEntry.findFirst.mockResolvedValue(null);
    const input = { startTime: '2026-09-05T09:00:00.000Z', endTime: '2026-09-05T10:00:00.000Z' };

    await expect(crewService.updateManualTimeEntry('entry-other', 'employee-1', 'tenant-1', input)).rejects.toThrow('Time entry not found');
    await expect(crewService.deleteManualTimeEntry('entry-other', 'employee-1', 'tenant-1')).rejects.toThrow('Time entry not found');
    expect(mockDb.timeEntry.update).not.toHaveBeenCalled();
    expect(mockDb.timeEntry.delete).not.toHaveBeenCalled();
  });
});
