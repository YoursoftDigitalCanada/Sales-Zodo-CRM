const calendarCreate = jest.fn();
const calendarFindById = jest.fn();
const calendarUpdate = jest.fn();
const employeeFindFirst = jest.fn();
const employeeFindMany = jest.fn();
const clientFindFirst = jest.fn();
const leadFindFirst = jest.fn();
const sendTenantEmail = jest.fn();

jest.mock('../../src/modules/calendar/calendar.repository', () => ({
  calendarRepository: {
    create: calendarCreate,
    findById: calendarFindById,
    update: calendarUpdate,
  },
}));

jest.mock('../../src/config/database', () => ({
  prisma: {
    employee: { findFirst: employeeFindFirst, findMany: employeeFindMany },
    client: { findFirst: clientFindFirst },
    lead: { findFirst: leadFindFirst },
  },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail },
}));

jest.mock('../../src/modules/notifications/notifications.manager', () => ({
  notificationManager: { createNotification: jest.fn().mockResolvedValue({}) },
}));

import { calendarService } from '../../src/modules/calendar/calendar.service';
import { calendarEventStatusUpdateSchema, createCalendarEventSchema } from '../../src/modules/calendar/calendar.validators';

const eventFixture = {
  id: 'event-1',
  title: 'Product demo',
  description: null,
  location: null,
  eventType: 'MEETING',
  status: 'SCHEDULED',
  color: null,
  startTime: new Date('2026-10-01T14:00:00.000Z'),
  endTime: new Date('2026-10-01T15:00:00.000Z'),
  isAllDay: false,
  timezone: 'UTC',
  recurrence: 'NONE',
  recurrenceRule: null,
  recurrenceEndDate: null,
  reminderMinutes: null,
  attending: 'Yes',
  referenceDoctype: null,
  referenceDocname: null,
  meetingLink: null,
  priority: 'MEDIUM',
  isPrivate: false,
  notes: null,
  category: null,
  clientId: null,
  leadId: null,
  attendees: [],
  createdBy: null,
  createdAt: new Date('2026-09-28T00:00:00.000Z'),
  updatedAt: new Date('2026-09-28T00:00:00.000Z'),
};

const createInput = {
  title: 'Product demo',
  startTime: '2026-10-01T14:00:00.000Z',
  endTime: '2026-10-01T15:00:00.000Z',
};

describe('CalendarService tenant relationship validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    employeeFindFirst.mockResolvedValue({ id: 'employee-creator' });
    employeeFindMany.mockResolvedValue([]);
    clientFindFirst.mockResolvedValue(null);
    leadFindFirst.mockResolvedValue(null);
    calendarCreate.mockResolvedValue(eventFixture);
    calendarFindById.mockResolvedValue(eventFixture);
    calendarUpdate.mockResolvedValue(eventFixture);
    sendTenantEmail.mockResolvedValue({ sent: true });
  });

  it('blocks an attendee that is not owned by the current tenant before creating an event', async () => {
    await expect(calendarService.create('tenant-1', {
      ...createInput,
      attendeeIds: ['employee-other-tenant'],
    }, 'employee-creator')).rejects.toThrow('calendar attendees do not belong to this tenant');

    expect(employeeFindMany).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', id: { in: ['employee-other-tenant'] } },
      select: { id: true },
    });
    expect(calendarCreate).not.toHaveBeenCalled();
  });

  it.each([
    ['organization', { clientId: 'client-other-tenant' }, clientFindFirst, 'Linked organization'],
    ['lead', { leadId: 'lead-other-tenant' }, leadFindFirst, 'Linked lead'],
  ])('blocks a foreign %s relationship', async (_label, relationship, finder, message) => {
    finder.mockResolvedValue(null);

    await expect(calendarService.create('tenant-1', {
      ...createInput,
      ...relationship,
    }, 'employee-creator')).rejects.toThrow(`${message} does not belong to this tenant`);

    expect(calendarCreate).not.toHaveBeenCalled();
  });

  it('blocks foreign relationships before updating an existing tenant event', async () => {
    leadFindFirst.mockResolvedValue(null);

    await expect(calendarService.update('event-1', 'tenant-1', {
      leadId: 'lead-other-tenant',
    })).rejects.toThrow('Linked lead does not belong to this tenant');

    expect(calendarUpdate).not.toHaveBeenCalled();
  });

  it('allows valid same-tenant relationships and deduplicates attendee IDs', async () => {
    employeeFindMany.mockResolvedValue([{ id: 'employee-1' }]);
    clientFindFirst.mockResolvedValue({ id: 'client-1' });
    leadFindFirst.mockResolvedValue({ id: 'lead-1' });

    await expect(calendarService.create('tenant-1', {
      ...createInput,
      attendeeIds: ['employee-1', 'employee-1'],
      clientId: 'client-1',
      leadId: 'lead-1',
    }, 'employee-creator')).resolves.toMatchObject({ id: 'event-1' });

    expect(calendarCreate).toHaveBeenCalledWith('tenant-1', expect.objectContaining({
      attendeeIds: ['employee-1'],
      clientId: 'client-1',
      leadId: 'lead-1',
    }), 'employee-creator');
  });

  it('rejects create and partial update ranges whose end is not after the start', async () => {
    await expect(calendarService.create('tenant-1', {
      ...createInput,
      endTime: createInput.startTime,
    }, 'employee-creator')).rejects.toThrow('End time must be after start time');

    await expect(calendarService.update('event-1', 'tenant-1', {
      startTime: '2026-10-01T16:00:00.000Z',
    })).rejects.toThrow('End time must be after start time');

    expect(calendarCreate).not.toHaveBeenCalled();
    expect(calendarUpdate).not.toHaveBeenCalled();
  });

  it('sends personalized event mail to the creator, team attendee, lead and client once each', async () => {
    leadFindFirst.mockResolvedValue({ id: 'lead-1', firstName: 'Jane', lastName: 'Buyer', email: 'jane@example.com', assignedTo: null });
    clientFindFirst.mockResolvedValue({ clientName: 'Buyer Co', contactName: 'Sam', primaryEmail: 'sam@example.com' });
    calendarCreate.mockResolvedValue({
      ...eventFixture,
      eventType: 'CALL',
      leadId: 'lead-1',
      clientId: 'client-1',
      createdBy: { userId: 'user-creator', user: { firstName: 'Chris', lastName: 'Owner', email: 'chris@example.com' } },
      attendees: [{ employeeId: 'employee-attendee', employee: { userId: 'user-attendee', user: { firstName: 'Alex', lastName: 'Teammate', email: 'alex@example.com' } } }],
    });

    const result = await calendarService.create('tenant-1', {
      ...createInput,
      eventType: 'CALL',
      leadId: 'lead-1',
      clientId: 'client-1',
    }, 'employee-creator');

    expect(result.mailDelivery).toEqual({ attempted: 4, sent: 4, failed: 0 });
    expect(sendTenantEmail.mock.calls.map(([mail]) => mail.to).sort()).toEqual([
      'alex@example.com', 'chris@example.com', 'jane@example.com', 'sam@example.com',
    ]);
    expect(sendTenantEmail.mock.calls.every(([mail]) => mail.useSystemSender && mail.tenantId === 'tenant-1')).toBe(true);
    expect(sendTenantEmail.mock.calls.find(([mail]) => mail.to === 'chris@example.com')?.[0].html).toContain('Your event');
    expect(sendTenantEmail.mock.calls.find(([mail]) => mail.to === 'jane@example.com')?.[0].html).toContain('You are invited');
  });

  it('reports a failed delivery after saving the event', async () => {
    calendarCreate.mockResolvedValue({ ...eventFixture, createdBy: { userId: 'user-creator', user: { firstName: 'Chris', email: 'chris@example.com' } } });
    sendTenantEmail.mockResolvedValue({ sent: false, error: 'SMTP unavailable' });

    await expect(calendarService.create('tenant-1', createInput, 'employee-creator'))
      .resolves.toMatchObject({ id: 'event-1', mailDelivery: { attempted: 1, sent: 0, failed: 1 } });
  });

  it('sends meeting notices through the system mailbox', async () => {
    leadFindFirst.mockResolvedValue({
      id: 'lead-1', firstName: 'Jane', lastName: 'Buyer', email: 'jane@example.com', assignedTo: null,
    });
    calendarCreate.mockResolvedValue({ ...eventFixture, leadId: 'lead-1' });

    await calendarService.create('tenant-1', {
      ...createInput,
      leadId: 'lead-1',
    }, 'employee-creator');
    await new Promise((resolve) => setImmediate(resolve));

    expect(sendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', useSystemSender: true, to: 'jane@example.com',
    }));
  });

  it('validates reminder bounds, event ordering, and status updates at the route boundary', () => {
    expect(createCalendarEventSchema.safeParse({
      body: { ...createInput, reminderMinutes: -1 },
    }).success).toBe(false);
    expect(createCalendarEventSchema.safeParse({
      body: { ...createInput, endTime: createInput.startTime },
    }).success).toBe(false);
    expect(calendarEventStatusUpdateSchema.safeParse({
      params: { id: '11111111-1111-4111-8111-111111111111' },
      body: { status: 'UNKNOWN' },
    }).success).toBe(false);
    expect(calendarEventStatusUpdateSchema.safeParse({
      params: { id: '11111111-1111-4111-8111-111111111111' },
      body: { status: 'COMPLETED' },
    }).success).toBe(true);
  });
});
