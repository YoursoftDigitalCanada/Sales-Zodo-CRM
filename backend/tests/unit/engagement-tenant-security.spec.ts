const employeeFindFirst = jest.fn();
const employeeFindMany = jest.fn();
const leadFindFirst = jest.fn();
const contactFindFirst = jest.fn();
const projectFindFirst = jest.fn();
const quoteFindFirst = jest.fn();
const clientFindFirst = jest.fn();
const sequenceCreate = jest.fn();
const sequenceFindFirst = jest.fn();
const sequenceUpdateMany = jest.fn();
const enrollmentUpsert = jest.fn();
const enrollmentUpdateMany = jest.fn();
const enrollmentFindMany = jest.fn();
const callCreate = jest.fn();
const callFindFirst = jest.fn();
const callUpdateMany = jest.fn();
const callDeleteMany = jest.fn();
const calendarCreate = jest.fn();
const calendarFindFirst = jest.fn();
const calendarUpdate = jest.fn();
const taskFindFirst = jest.fn();
const taskCreate = jest.fn();
const taskUpdateMany = jest.fn();
const projectNoteCreate = jest.fn();
const emailTemplateFindFirst = jest.fn();
const emailTemplateFindMany = jest.fn();
const emailTemplateCreateMany = jest.fn();
const emailTemplateUpdate = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    employee: { findFirst: employeeFindFirst, findMany: employeeFindMany },
    lead: { findFirst: leadFindFirst },
    contact: { findFirst: contactFindFirst },
    project: { findFirst: projectFindFirst },
    quote: { findFirst: quoteFindFirst },
    client: { findFirst: clientFindFirst },
    salesSequence: {
      create: sequenceCreate,
      findFirst: sequenceFindFirst,
      updateMany: sequenceUpdateMany,
    },
    salesSequenceEnrollment: {
      upsert: enrollmentUpsert,
      updateMany: enrollmentUpdateMany,
      findMany: enrollmentFindMany,
    },
    salesCall: {
      create: callCreate,
      findFirst: callFindFirst,
      updateMany: callUpdateMany,
      deleteMany: callDeleteMany,
      findMany: jest.fn(),
    },
    calendarEvent: {
      create: calendarCreate,
      findFirst: calendarFindFirst,
      update: calendarUpdate,
    },
    task: { findFirst: taskFindFirst, create: taskCreate, updateMany: taskUpdateMany },
    projectNote: { create: projectNoteCreate },
    emailTemplate: { findMany: emailTemplateFindMany, createMany: emailTemplateCreateMany, create: jest.fn(), findFirst: emailTemplateFindFirst, update: emailTemplateUpdate },
  },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn().mockResolvedValue(undefined) },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: jest.fn() },
}));

import { engagementService } from '../../src/modules/engagement/engagement.service';
import { eventBus } from '../../src/common/events/event-bus';

describe('EngagementService tenant relationship validation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    employeeFindFirst.mockResolvedValue({ id: 'employee-1' });
    employeeFindMany.mockResolvedValue([{ id: 'employee-2' }]);
    leadFindFirst.mockResolvedValue({ id: 'lead-1' });
    contactFindFirst.mockResolvedValue({ id: 'contact-1' });
    projectFindFirst.mockResolvedValue({ id: 'deal-1' });
    clientFindFirst.mockResolvedValue({ id: 'organization-1' });
    sequenceCreate.mockResolvedValue({ id: 'sequence-1', sequenceName: 'Demo follow-up' });
    sequenceUpdateMany.mockResolvedValue({ count: 1 });
    enrollmentUpsert.mockResolvedValue({
      id: 'enrollment-1',
      targetType: 'Lead',
      targetId: 'lead-1',
      startedAt: new Date('2026-09-28T00:00:00Z'),
    });
    enrollmentUpdateMany.mockResolvedValue({ count: 1 });
    enrollmentFindMany.mockResolvedValue([]);
    taskUpdateMany.mockResolvedValue({ count: 1 });
    callCreate.mockImplementation(async ({ data }) => ({ id: 'call-1', ...data }));
    callFindFirst.mockResolvedValue(null);
    callUpdateMany.mockResolvedValue({ count: 1 });
    callDeleteMany.mockResolvedValue({ count: 1 });
    calendarCreate.mockImplementation(async ({ data }) => ({ id: 'meeting-1', ...data }));
    calendarFindFirst.mockResolvedValue({ id: 'meeting-1' });
    calendarUpdate.mockResolvedValue({ id: 'meeting-1', title: 'Demo', leadId: null, clientId: null, createdById: 'employee-1' });
    taskFindFirst.mockResolvedValue(null);
    projectNoteCreate.mockResolvedValue({ id: 'note-1' });
  });

  it('blocks a sequence owner from another tenant', async () => {
    employeeFindFirst.mockResolvedValue(null);

    await expect(engagementService.createSequence('tenant-1', {
      sequenceName: 'Demo follow-up',
      targetType: 'Lead',
      ownerId: 'employee-other-tenant',
      steps: [{ type: 'task', title: 'Call lead', delayDays: 0 }],
    })).rejects.toThrow('Sequence owner does not belong to this tenant');

    expect(sequenceCreate).not.toHaveBeenCalled();
  });

  it('does not restart a proposal sequence when a delayed sent event reaches an accepted quote', async () => {
    engagementService.initializeAutomation();
    const registration = (eventBus.on as jest.Mock).mock.calls.find(([name]) => name === 'proposal.sent');
    expect(registration?.[2]).toBe('engagement.proposal-sent-sequence');
    const handler = registration?.[1];
    const enroll = jest.spyOn(engagementService as any, 'autoEnrollProposalSequence').mockResolvedValue(undefined);
    const event = { tenantId: 'tenant-1', quoteId: 'quote-1', leadId: 'lead-1' };

    quoteFindFirst.mockResolvedValueOnce({ status: 'ACCEPTED' }).mockResolvedValueOnce({ status: 'SENT' });
    await handler(event);
    expect(enroll).not.toHaveBeenCalled();
    await handler(event);
    expect(enroll).toHaveBeenCalledTimes(1);
    expect(quoteFindFirst).toHaveBeenCalledWith({
      where: { id: 'quote-1', tenantId: 'tenant-1' }, select: { status: true },
    });
    enroll.mockRestore();
  });

  it('blocks a foreign sequence target and unsupported target types', async () => {
    sequenceFindFirst.mockResolvedValue({
      id: 'sequence-1',
      sequenceName: 'Demo follow-up',
      targetType: 'Lead',
      status: 'ACTIVE',
      steps: [{ type: 'task', title: 'Call lead', delayDays: 0 }],
      ownerId: null,
      startDate: null,
    });
    leadFindFirst.mockResolvedValue(null);

    await expect(engagementService.startSequence('sequence-1', 'tenant-1', {
      targetType: 'Lead',
      targetId: 'lead-other-tenant',
    })).rejects.toThrow('Linked lead does not belong to this tenant');
    await expect(engagementService.startSequence('sequence-1', 'tenant-1', {
      targetType: 'Invoice',
      targetId: 'invoice-1',
    })).rejects.toThrow('Unsupported engagement target type');

    expect(enrollmentUpsert).not.toHaveBeenCalled();
  });

  it('starts a sequence once the target and owner belong to the tenant', async () => {
    sequenceFindFirst.mockResolvedValue({
      id: 'sequence-1',
      sequenceName: 'Demo follow-up',
      targetType: 'Lead',
      status: 'ACTIVE',
      steps: [{ type: 'task', title: 'Call lead', delayDays: 0 }],
      ownerId: 'employee-1',
      startDate: null,
    });

    await expect(engagementService.startSequence('sequence-1', 'tenant-1', {
      targetType: 'Lead',
      targetId: 'lead-1',
    })).resolves.toMatchObject({ id: 'enrollment-1' });

    expect(leadFindFirst).toHaveBeenCalledWith({
      where: { id: 'lead-1', tenantId: 'tenant-1' },
      select: { id: true },
    });
    expect(enrollmentUpsert).toHaveBeenCalledWith(expect.objectContaining({
      create: expect.objectContaining({ tenantId: 'tenant-1', targetType: 'Lead', targetId: 'lead-1' }),
    }));
    expect(sequenceUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'sequence-1', tenantId: 'tenant-1' },
    }));
  });

  it('rejects email steps rather than recording a successful enrollment with no delivery', async () => {
    await expect(engagementService.createSequence('tenant-1', {
      sequenceName: 'Unsupported email sequence',
      targetType: 'Lead',
      steps: [{ type: 'email', title: 'Send email', delayDays: 0 }],
    })).rejects.toThrow('Email and wait steps are not available');
    expect(sequenceCreate).not.toHaveBeenCalled();
  });

  it('updates only editable email-template fields for a tenant', async () => {
    emailTemplateFindFirst.mockResolvedValue({ id: 'template-1', tenantId: 'tenant-1' });
    emailTemplateUpdate.mockResolvedValue({ id: 'template-1', templateName: 'Follow up' });

    await engagementService.updateTemplate('template-1', 'tenant-1', {
      templateName: 'Follow up', tenantId: 'foreign-tenant', createdAt: '2020-01-01', isActive: false,
    });

    expect(emailTemplateFindFirst).toHaveBeenCalledWith({ where: { id: 'template-1', tenantId: 'tenant-1' } });
    expect(emailTemplateUpdate).toHaveBeenCalledWith({ where: { id: 'template-1' }, data: { templateName: 'Follow up', isActive: false } });
    await expect(engagementService.updateTemplate('template-1', 'tenant-1', { subject: '   ' })).rejects.toThrow('requires a name, subject, and body');
  });

  it('seeds missing templates without duplicating a renamed category or racing another request', async () => {
    emailTemplateFindMany
      .mockResolvedValueOnce([{ templateName: 'Cold Outreach - Sales CRM Demo', category: 'Custom' }])
      .mockResolvedValueOnce([]);

    await engagementService.listTemplates('tenant-1');

    expect(emailTemplateCreateMany).toHaveBeenCalledWith(expect.objectContaining({
      skipDuplicates: true,
      data: expect.not.arrayContaining([expect.objectContaining({ templateName: 'Cold Outreach - Sales CRM Demo' })]),
    }));
    expect(emailTemplateCreateMany.mock.calls[0][0].data.every((item: any) => item.tenantId === 'tenant-1')).toBe(true);
  });

  it('pauses active enrollments and cancels open tasks when status changes through edit', async () => {
    sequenceFindFirst.mockResolvedValue({
      id: 'sequence-1', tenantId: 'tenant-1', sequenceName: 'Demo follow-up', status: 'ACTIVE',
      targetType: 'Lead', steps: [{ type: 'task', title: 'Follow up', delayDays: 1 }], ownerId: null,
    });
    enrollmentFindMany.mockResolvedValue([{ id: 'enrollment-1' }]);

    await engagementService.updateSequence('sequence-1', 'tenant-1', { status: 'PAUSED' });

    expect(enrollmentUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', sequenceId: 'sequence-1', status: 'ACTIVE' },
      data: expect.objectContaining({ status: 'STOPPED' }),
    }));
    expect(taskUpdateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', referenceDocname: { startsWith: 'sequence:enrollment-1:' } }),
      data: { status: 'CANCELLED' },
    }));
    expect(sequenceUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'sequence-1', tenantId: 'tenant-1' }, data: expect.objectContaining({ status: 'PAUSED' }) }));
  });

  it('schedules every follow-up step with cumulative delays and tenant-scoped task keys', async () => {
    sequenceFindFirst.mockResolvedValue({
      id: 'sequence-1', sequenceName: 'Demo follow-up', targetType: 'Lead', status: 'ACTIVE',
      steps: [{ type: 'task', title: 'Prepare demo', delayDays: 1 }, { type: 'call', title: 'Review demo', delayDays: 2 }],
      ownerId: null, startDate: null,
    });
    taskCreate.mockImplementation(async ({ data }) => ({ id: data.referenceDocname, ...data }));

    await engagementService.startSequence('sequence-1', 'tenant-1', { targetType: 'Lead', targetId: 'lead-1' });

    expect(taskCreate).toHaveBeenCalledTimes(2);
    expect(taskCreate).toHaveBeenNthCalledWith(1, expect.objectContaining({ data: expect.objectContaining({ tenantId: 'tenant-1', title: 'Prepare demo', referenceDocname: 'sequence:enrollment-1:0', dueDate: new Date('2026-09-29T00:00:00Z') }) }));
    expect(taskCreate).toHaveBeenNthCalledWith(2, expect.objectContaining({ data: expect.objectContaining({ tenantId: 'tenant-1', title: 'Call: Review demo', referenceDocname: 'sequence:enrollment-1:1', dueDate: new Date('2026-10-01T00:00:00Z') }) }));
  });

  it('stops one enrollment and cancels only its open follow-up tasks', async () => {
    sequenceFindFirst.mockResolvedValue({ id: 'sequence-1' });
    enrollmentFindMany.mockResolvedValue([{ id: 'enrollment-1' }]);

    await engagementService.stopSequence('sequence-1', 'tenant-1', { targetType: 'Lead', targetId: 'lead-1' });

    expect(taskUpdateMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-1', referenceDocname: { startsWith: 'sequence:enrollment-1:' } }), data: { status: 'CANCELLED' } }));
  });

  it('blocks a call linked to a foreign CRM record before creating it', async () => {
    projectFindFirst.mockResolvedValue(null);

    await expect(engagementService.logCall('tenant-1', {
      outcome: 'Connected',
      dealId: 'deal-other-tenant',
    }, 'user-1', 'employee-1')).rejects.toThrow('Linked deal does not belong to this tenant');

    expect(callCreate).not.toHaveBeenCalled();
  });

  it('creates a call when every relation and assignee belongs to the tenant', async () => {
    await expect(engagementService.logCall('tenant-1', {
      outcome: 'Connected',
      leadId: 'lead-1',
      contactId: 'contact-1',
      dealId: 'deal-1',
      accountId: 'organization-1',
    }, 'user-1', 'employee-1')).resolves.toMatchObject({ id: 'call-1' });

    expect(callCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        leadId: 'lead-1',
        contactId: 'contact-1',
        projectId: 'deal-1',
        clientId: 'organization-1',
        callerId: 'employee-1',
      }),
    });
  });

  it('reports a saved call with a warning when only the follow-up reminder fails', async () => {
    calendarFindFirst.mockResolvedValue(null);
    calendarCreate.mockRejectedValueOnce(new Error('calendar down'));

    const result = await engagementService.logCall('tenant-1', {
      outcome: 'Callback Requested',
      followUpDate: '2027-01-05T15:00:00.000Z',
      leadId: 'lead-1',
    }, 'user-1', 'employee-1');

    expect(callCreate).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ id: 'call-1', followUpWarning: expect.stringContaining('call was saved') });
  });

  it('reports no warning when the callback reminder is created', async () => {
    calendarFindFirst.mockResolvedValue(null);

    const result = await engagementService.logCall('tenant-1', {
      outcome: 'Callback Requested',
      followUpDate: '2027-01-05T15:00:00.000Z',
      leadId: 'lead-1',
    }, 'user-1', 'employee-1');

    expect(result).toMatchObject({ id: 'call-1', followUpWarning: null });
  });

  it('records the callback reminder against the employee, not the login user id', async () => {
    calendarFindFirst.mockResolvedValue(null);
    calendarCreate.mockClear();

    await engagementService.logCall('tenant-1', {
      outcome: 'Callback Requested',
      followUpDate: '2027-01-05T15:00:00.000Z',
      leadId: 'lead-1',
    }, 'user-1', 'employee-1');

    expect(calendarCreate).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ createdById: 'employee-1' }),
    }));
    expect(calendarCreate.mock.calls[0][0].data.createdById).not.toBe('user-1');
  });

  it('deletes only a call owned by the current tenant', async () => {
    callFindFirst.mockResolvedValue({
      id: 'call-1',
      tenantId: 'tenant-1',
      outcome: 'Connected',
      leadId: 'lead-1',
      contactId: null,
      clientId: null,
      projectId: null,
    });

    await expect(engagementService.deleteCall('call-1', 'tenant-1', 'user-1')).resolves.toBeUndefined();

    expect(callFindFirst).toHaveBeenCalledWith({ where: { id: 'call-1', tenantId: 'tenant-1' } });
    expect(callDeleteMany).toHaveBeenCalledWith({ where: { id: 'call-1', tenantId: 'tenant-1' } });
  });

  it('does not delete a call owned by another tenant', async () => {
    callFindFirst.mockResolvedValue(null);

    await expect(engagementService.deleteCall('call-other-tenant', 'tenant-1', 'user-1'))
      .rejects.toThrow('Call not found');

    expect(callDeleteMany).not.toHaveBeenCalled();
  });

  it('blocks a meeting with a foreign attendee before creating it', async () => {
    employeeFindMany.mockResolvedValue([]);

    await expect(engagementService.scheduleMeeting('tenant-1', {
      title: 'Product demo',
      startTime: '2026-10-01T14:00:00.000Z',
      attendeeIds: ['employee-other-tenant'],
    }, 'user-1', 'employee-1')).rejects.toThrow('meeting attendees do not belong to this tenant');

    expect(calendarCreate).not.toHaveBeenCalled();
  });

  it('creates a meeting when its owner, attendees, and CRM targets belong to the tenant', async () => {
    await expect(engagementService.scheduleMeeting('tenant-1', {
      title: 'Product demo',
      startTime: '2026-10-01T14:00:00.000Z',
      attendeeIds: ['employee-2'],
      leadId: 'lead-1',
      contactId: 'contact-1',
      dealId: 'deal-1',
      accountId: 'organization-1',
    }, 'user-1', 'employee-1')).resolves.toMatchObject({ id: 'meeting-1' });

    expect(calendarCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        createdById: 'employee-1',
        clientId: 'organization-1',
        leadId: 'lead-1',
        attendees: { create: [{ tenantId: 'tenant-1', employeeId: 'employee-2' }] },
      }),
    });
  });

  it('does not complete a meeting owned by another tenant', async () => {
    calendarFindFirst.mockResolvedValue(null);

    await expect(engagementService.completeMeeting('meeting-other-tenant', 'tenant-1', {}))
      .rejects.toThrow('Meeting not found');

    expect(calendarUpdate).not.toHaveBeenCalled();
  });

  it('does not complete a non-meeting calendar event through the engagement endpoint', async () => {
    calendarFindFirst.mockResolvedValue(null);

    await expect(engagementService.completeMeeting('calendar-task-1', 'tenant-1', {}))
      .rejects.toThrow('Meeting not found');

    expect(calendarFindFirst).toHaveBeenCalledWith({
      where: { id: 'calendar-task-1', tenantId: 'tenant-1', eventType: 'MEETING' },
      select: { id: true },
    });
    expect(calendarUpdate).not.toHaveBeenCalled();
  });
});
