const calendarCreate = jest.fn();
const calendarGetMany = jest.fn();
const calendarGetById = jest.fn();
const calendarUpdate = jest.fn();
const calendarDelete = jest.fn();

jest.mock('../../src/modules/calendar/calendar.service', () => ({
  calendarService: {
    create: calendarCreate,
    getMany: calendarGetMany,
    getById: calendarGetById,
    update: calendarUpdate,
    delete: calendarDelete,
  },
}));

import { MeetingsService } from '../../src/modules/meetings/meetings.service';

const visibility = {
  employeeId: 'employee-1',
  canViewAllPrivateEvents: false,
};

const meeting = {
  id: 'meeting-1',
  eventType: 'MEETING',
  title: 'Product demo',
};

describe('MeetingsService', () => {
  const service = new MeetingsService();

  beforeEach(() => {
    jest.clearAllMocks();
    calendarCreate.mockResolvedValue(meeting);
    calendarGetMany.mockResolvedValue({ data: [meeting], meta: { total: 1 } });
    calendarGetById.mockResolvedValue(meeting);
    calendarUpdate.mockResolvedValue(meeting);
    calendarDelete.mockResolvedValue(undefined);
  });

  it('forces meeting type and preserves the trusted tenant on create', async () => {
    await service.create('tenant-1', {
      title: 'Product demo',
      startTime: '2026-10-01T10:00:00.000Z',
      endTime: '2026-10-01T11:00:00.000Z',
      eventType: 'CALL',
    }, 'employee-1');

    expect(calendarCreate).toHaveBeenCalledWith(
      'tenant-1',
      expect.objectContaining({ eventType: 'MEETING' }),
      'employee-1',
    );
  });

  it('filters lists to meetings and carries tenant/private visibility into storage', async () => {
    await service.getMany('tenant-1', { eventType: 'TASK', page: 2 }, visibility);

    expect(calendarGetMany).toHaveBeenCalledWith(
      'tenant-1',
      { eventType: 'MEETING', page: 2 },
      { ...visibility, requiredEventType: 'MEETING' },
    );
  });

  it('denies a non-meeting returned by the shared calendar layer', async () => {
    calendarGetById.mockResolvedValue({ ...meeting, eventType: 'CALL' });

    await expect(service.getById('call-1', 'tenant-1', visibility)).rejects.toThrow('Meeting not found');

    expect(calendarGetById).toHaveBeenCalledWith(
      'call-1',
      'tenant-1',
      { ...visibility, requiredEventType: 'MEETING' },
    );
  });

  it('does not update a non-meeting and forces meeting type on valid updates', async () => {
    calendarGetById.mockResolvedValueOnce({ ...meeting, eventType: 'CALL' });

    await expect(service.update('call-1', 'tenant-1', { title: 'Changed' }, visibility))
      .rejects.toThrow('Meeting not found');
    expect(calendarUpdate).not.toHaveBeenCalled();

    calendarGetById.mockResolvedValueOnce(meeting);
    await service.update('meeting-1', 'tenant-1', { title: 'Changed', eventType: 'OTHER' }, visibility);

    expect(calendarUpdate).toHaveBeenCalledWith(
      'meeting-1',
      'tenant-1',
      { title: 'Changed', eventType: 'MEETING' },
      { ...visibility, requiredEventType: 'MEETING' },
    );
  });

  it('keeps delete tenant-scoped and meeting-scoped', async () => {
    await service.delete('meeting-1', 'tenant-2', visibility);

    expect(calendarDelete).toHaveBeenCalledWith(
      'meeting-1',
      'tenant-2',
      { ...visibility, requiredEventType: 'MEETING' },
    );
  });
});
