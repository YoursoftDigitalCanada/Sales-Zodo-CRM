const groupsRepositoryMock = {
  findById: jest.fn(),
  addMember: jest.fn(),
  removeMember: jest.fn(),
};

const clientFindMany = jest.fn();

jest.mock('../../src/modules/groups/groups.repository', () => ({
  groupsRepository: groupsRepositoryMock,
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    client: { findMany: clientFindMany },
  },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));

import { groupsService } from '../../src/modules/groups/groups.service';

describe('GroupsService tenant authorization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    groupsRepositoryMock.findById.mockResolvedValue({ id: 'group-1', name: 'Priority' });
  });

  it('rejects the entire add operation when any client is outside the tenant', async () => {
    clientFindMany.mockResolvedValue([{ id: 'client-1' }]);

    await expect(groupsService.addMembers(
      'group-1',
      'tenant-1',
      ['client-1', 'client-other-tenant'],
    )).rejects.toThrow('One or more clients were not found');

    expect(clientFindMany).toHaveBeenCalledWith({
      where: { id: { in: ['client-1', 'client-other-tenant'] }, tenantId: 'tenant-1' },
      select: { id: true },
    });
    expect(groupsRepositoryMock.addMember).not.toHaveBeenCalled();
  });

  it('deduplicates and validates tenant clients before removing memberships', async () => {
    clientFindMany.mockResolvedValue([{ id: 'client-1' }]);

    await groupsService.removeMembers('group-1', 'tenant-1', ['client-1', 'client-1']);

    expect(groupsRepositoryMock.removeMember).toHaveBeenCalledTimes(1);
    expect(groupsRepositoryMock.removeMember).toHaveBeenCalledWith('group-1', 'client-1');
  });
});
