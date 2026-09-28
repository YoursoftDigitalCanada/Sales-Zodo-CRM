const calendarFindFirst = jest.fn();
const calendarFindMany = jest.fn();
const calendarCount = jest.fn();
const calendarUpdate = jest.fn();
const calendarDelete = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    calendarEvent: {
      findFirst: calendarFindFirst,
      findMany: calendarFindMany,
      count: calendarCount,
      update: calendarUpdate,
      delete: calendarDelete,
    },
  },
}));

import { CalendarRepository } from '../../src/modules/calendar/calendar.repository';

describe('CalendarRepository private-event visibility', () => {
  const repository = new CalendarRepository();

  beforeEach(() => {
    jest.clearAllMocks();
    calendarFindMany.mockResolvedValue([]);
    calendarCount.mockResolvedValue(0);
  });

  it('limits staff lists to public, created, or attended events in the current tenant', async () => {
    await repository.findMany('tenant-1', {}, {
      employeeId: 'employee-1',
      canViewAllPrivateEvents: false,
    });

    const expectedWhere = {
      AND: [
        { tenantId: 'tenant-1' },
        {
          OR: [
            { isPrivate: false },
            { createdById: 'employee-1' },
            { attendees: { some: { tenantId: 'tenant-1', employeeId: 'employee-1' } } },
          ],
        },
      ],
    };
    expect(calendarFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expectedWhere }));
    expect(calendarCount).toHaveBeenCalledWith({ where: expectedWhere });
  });

  it('allows an authorized manager to list all private events within the tenant only', async () => {
    await repository.findMany('tenant-1', {}, {
      employeeId: 'manager-1',
      canViewAllPrivateEvents: true,
    });

    expect(calendarFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1' },
    }));
    expect(calendarCount).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1' } });
  });

  it('applies tenant-scoped organization and lead filters at the repository query', async () => {
    await repository.findMany('tenant-1', {
      clientId: 'client-1',
      leadId: 'lead-1',
    }, {
      employeeId: 'manager-1',
      canViewAllPrivateEvents: true,
    });

    expect(calendarFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        tenantId: 'tenant-1',
        clientId: 'client-1',
        leadId: 'lead-1',
      },
    }));
    expect(calendarCount).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant-1',
        clientId: 'client-1',
        leadId: 'lead-1',
      },
    });
  });

  it('shows only public events when no employee identity is available', async () => {
    await repository.findMany('tenant-1', {}, {
      canViewAllPrivateEvents: false,
    });

    expect(calendarFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        AND: [
          { tenantId: 'tenant-1' },
          { isPrivate: false },
        ],
      },
    }));
  });

  it('returns no private event by ID to an unrelated employee', async () => {
    calendarFindFirst.mockResolvedValue(null);

    await expect(repository.findById('private-event-1', 'tenant-1', {
      employeeId: 'employee-2',
      canViewAllPrivateEvents: false,
    })).resolves.toBeNull();

    expect(calendarFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        AND: [
          { tenantId: 'tenant-1', id: 'private-event-1' },
          {
            OR: [
              { isPrivate: false },
              { createdById: 'employee-2' },
              { attendees: { some: { tenantId: 'tenant-1', employeeId: 'employee-2' } } },
            ],
          },
        ],
      },
    }));
  });

  it('blocks mutation when the private event is not visible to the employee', async () => {
    calendarFindFirst.mockResolvedValue(null);

    await expect(repository.update('private-event-1', 'tenant-1', { title: 'Changed' }, {
      employeeId: 'employee-2',
      canViewAllPrivateEvents: false,
    })).rejects.toThrow('Calendar event not found');

    expect(calendarUpdate).not.toHaveBeenCalled();
  });

  it('permits a visible attendee mutation while retaining tenant-qualified update keys', async () => {
    calendarFindFirst.mockResolvedValue({ id: 'private-event-1' });
    calendarUpdate.mockResolvedValue({ id: 'private-event-1' });

    await repository.update('private-event-1', 'tenant-1', { title: 'Changed' }, {
      employeeId: 'employee-1',
      canViewAllPrivateEvents: false,
    });

    expect(calendarUpdate).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'private-event-1', tenantId: 'tenant-1' } },
      data: expect.objectContaining({ title: 'Changed' }),
    }));
  });
});
