import { calendarRepository } from './calendar.repository';
import { CreateCalendarEventDto, UpdateCalendarEventDto, CalendarEventQueryDto, CalendarVisibilityContext, toCalendarEventResponseDto } from './calendar.dto';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { eventBus } from '../../common/events/event-bus';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { prisma } from '../../config/database';
import { notificationManager } from '../notifications/notifications.manager';

function escapeCalendarHtml(value: string): string {
    return value.replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]!));
}

function buildCalendarAssignmentEmailHtml(opts: {
    recipientName: string;
    assignedByName: string;
    title: string;
    dateStr: string;
    timeStr: string;
    endTimeStr: string;
    locationOrLink: string;
    meetingLink?: string;
    description?: string;
    notes?: string;
    subjectLabel: string;
    introText?: string;
}): string {
    const escape = escapeCalendarHtml;
    const safeLink = opts.meetingLink && /^https?:\/\//i.test(opts.meetingLink) ? escape(opts.meetingLink) : undefined;
    const joinBtn = safeLink
        ? `<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:8px 0 16px;"><a href="${safeLink}" style="display:inline-block;background:#0891B2;color:#ffffff;padding:12px 32px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px;">Join Meeting</a></td></tr></table>`
        : '';

    const descriptionRow = opts.description
        ? `<tr><td style="padding:8px 0;font-size:13px;color:#64748b;">Description</td><td style="padding:8px 0;font-size:14px;color:#475569;">${escape(opts.description)}</td></tr>`
        : '';

    const notesRow = opts.notes
        ? `<tr><td style="padding:8px 0;font-size:13px;color:#64748b;">Notes</td><td style="padding:8px 0;font-size:14px;color:#475569;">${escape(opts.notes)}</td></tr>`
        : '';

    const locLabel = safeLink ? 'Meeting Link' : 'Location';
    const locValue = safeLink
        ? `<a href="${safeLink}" style="color:#0891B2;text-decoration:none;font-weight:600;">${safeLink}</a>`
        : escape(opts.locationOrLink);

    const timeDisplay = opts.endTimeStr ? `${opts.timeStr} - ${opts.endTimeStr}` : opts.timeStr;

    return [
        '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>',
        '<body style="margin:0;padding:0;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">',
        '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:40px 20px;"><tr><td align="center">',
        '<table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.06);">',
        '<tr><td style="background:linear-gradient(135deg,#0891B2,#06B6D4);padding:32px 40px;text-align:center;">',
        `<h1 style="margin:0;color:#ffffff;font-size:24px;font-weight:700;">${escape(opts.subjectLabel)}</h1>`,
        '<p style="margin:8px 0 0;color:rgba(255,255,255,0.85);font-size:14px;">A calendar event needs your attention</p>',
        '</td></tr>',
        '<tr><td style="padding:32px 40px;">',
        `<p style="margin:0 0 20px;font-size:16px;color:#0F172A;">Hi <strong>${escape(opts.recipientName)}</strong>,</p>`,
        `<p style="margin:0 0 24px;font-size:14px;color:#475569;line-height:1.6;">${opts.introText || `${escape(opts.assignedByName)} assigned you to <strong>${escape(opts.title)}</strong>.`}</p>`,
        '<table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border-radius:12px;border:1px solid #e2e8f0;margin-bottom:24px;">',
        '<tr><td style="padding:24px;">',
        `<h3 style="margin:0 0 16px;font-size:18px;color:#0F172A;">${escape(opts.title)}</h3>`,
        '<table width="100%" cellpadding="0" cellspacing="0">',
        `<tr><td style="padding:8px 0;font-size:13px;color:#64748b;width:120px;">Date</td><td style="padding:8px 0;font-size:14px;color:#0F172A;font-weight:600;">${opts.dateStr}</td></tr>`,
        `<tr><td style="padding:8px 0;font-size:13px;color:#64748b;">Time</td><td style="padding:8px 0;font-size:14px;color:#0F172A;font-weight:600;">${timeDisplay}</td></tr>`,
        `<tr><td style="padding:8px 0;font-size:13px;color:#64748b;">${locLabel}</td><td style="padding:8px 0;font-size:14px;color:#0F172A;">${locValue}</td></tr>`,
        descriptionRow,
        notesRow,
        '</table></td></tr></table>',
        joinBtn,
        '<p style="margin:0;font-size:13px;color:#94a3b8;line-height:1.6;">This is an automated notification from ZODO CRM. Please do not reply to this email.</p>',
        '</td></tr>',
        '<tr><td style="padding:20px 40px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;"><p style="margin:0;font-size:12px;color:#94a3b8;">ZODO CRM - Powered by Yoursoft Digital</p></td></tr>',
        '</table></td></tr></table></body></html>',
    ].join('');
}

function getPersonName(person?: { firstName?: string | null; lastName?: string | null } | null, fallback = 'Team member') {
    const name = `${person?.firstName || ''} ${person?.lastName || ''}`.trim();
    return name || fallback;
}

function formatEventDateTime(
    startTime: Date | string | null | undefined,
    endTime: Date | string | null | undefined,
    timezone?: string | null
) {
    const start = startTime ? new Date(startTime) : null;
    const end = endTime ? new Date(endTime) : null;
    const timeZone = timezone || 'UTC';
    const dateOptions: Intl.DateTimeFormatOptions = {
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone,
    };
    const timeOptions: Intl.DateTimeFormatOptions = {
        hour: '2-digit',
        minute: '2-digit',
        timeZone,
    };

    return {
        dateStr: start ? start.toLocaleDateString('en-US', dateOptions) : 'TBD',
        timeStr: start ? start.toLocaleTimeString('en-US', timeOptions) : 'TBD',
        endTimeStr: end ? end.toLocaleTimeString('en-US', timeOptions) : '',
    };
}

export class CalendarService {
    private validateTiming(
        data: CreateCalendarEventDto | UpdateCalendarEventDto,
        existing?: { startTime: Date | string; endTime: Date | string },
    ): void {
        const startTime = data.startTime ?? existing?.startTime;
        const endTime = data.endTime ?? existing?.endTime;
        if (!startTime || !endTime) return;

        const start = new Date(startTime);
        const end = new Date(endTime);
        if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end.getTime() <= start.getTime()) {
            throw new BadRequestError('End time must be after start time', ErrorCodes.VALIDATION_FAILED);
        }
    }

    private normalizeRelationships<T extends CreateCalendarEventDto | UpdateCalendarEventDto>(data: T): T {
        if (data.attendeeIds === undefined) return data;

        return {
            ...data,
            attendeeIds: [...new Set(data.attendeeIds.filter(Boolean))],
        };
    }

    private async validateRelationships(
        tenantId: string,
        data: CreateCalendarEventDto | UpdateCalendarEventDto
    ): Promise<void> {
        if (data.attendeeIds?.length) {
            const attendees = await prisma.employee.findMany({
                where: { tenantId, id: { in: data.attendeeIds } },
                select: { id: true },
            });
            if (attendees.length !== data.attendeeIds.length) {
                throw new BadRequestError('One or more calendar attendees do not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
            }
        }

        if (data.clientId) {
            const client = await prisma.client.findFirst({
                where: { id: data.clientId, tenantId },
                select: { id: true },
            });
            if (!client) {
                throw new BadRequestError('Linked organization does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
            }
        }

        if (data.leadId) {
            const lead = await prisma.lead.findFirst({
                where: { id: data.leadId, tenantId },
                select: { id: true },
            });
            if (!lead) {
                throw new BadRequestError('Linked lead does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
            }
        }
    }

    private async resolveCreatorEmployeeId(tenantId: string, actorId?: string): Promise<string | undefined> {
        if (!actorId) return undefined;

        const creator = await prisma.employee.findFirst({
            where: {
                tenantId,
                OR: [{ id: actorId }, { userId: actorId }],
            },
            select: { id: true },
        });
        if (!creator) {
            throw new BadRequestError('Calendar event creator does not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
        }
        return creator.id;
    }

    async create(tenantId: string, data: CreateCalendarEventDto, createdById?: string) {
        const normalizedData = this.normalizeRelationships(data);
        this.validateTiming(normalizedData);
        const creatorEmployeeId = await this.resolveCreatorEmployeeId(tenantId, createdById);
        await this.validateRelationships(tenantId, normalizedData);
        const event = await calendarRepository.create(tenantId, normalizedData, creatorEmployeeId);
        const dto = toCalendarEventResponseDto(event);

        activityLogger.log({
            tenantId, entityType: 'CalendarEvent', entityId: dto.id,
            action: 'CREATE', module: 'calendar',
            description: `Created calendar event "${(event as any).title || dto.id}"`,
            userId: createdById,
            metadata: { title: (event as any).title, startDate: (event as any).startDate },
        });

        eventBus.emit('calendar.created', {
            tenantId,
            eventId: dto.id,
            title: (event as any).title || '',
            startDate: (event as any).startTime?.toISOString?.() || undefined,
        });

        const mailDelivery = await this.sendEventNotifications(tenantId, event as any, 'created').catch((error) => {
            console.error('Calendar email preparation failed:', error);
            return { attempted: 0, sent: 0, failed: 1 };
        });
        return { ...dto, mailDelivery };
    }

    private async sendEventNotifications(
        tenantId: string,
        event: any,
        mode: 'created' | 'updated',
        employeeIds?: string[]
    ) {
        const recipients = new Map<string, { email: string; name: string; kind: 'creator' | 'attendee' | 'client' | 'lead' | 'leadOwner' }>();
        const addRecipient = (email: string | null | undefined, name: string, kind: 'creator' | 'attendee' | 'client' | 'lead' | 'leadOwner') => {
            const address = email?.trim();
            if (address) recipients.set(address.toLowerCase(), { email: address, name, kind });
        };
        const isNewAssignment = mode === 'updated' && Boolean(employeeIds?.length);
        const attendeePool = Array.isArray(event.attendees) ? event.attendees : [];
        const attendees = attendeePool.filter((attendee: any) =>
            attendee?.employee?.user?.email && attendee?.employee?.userId
            && (!isNewAssignment || employeeIds!.includes(attendee.employeeId))
        );
        const creatorName = getPersonName(event.createdBy?.user, 'Your team');
        const { dateStr, timeStr, endTimeStr } = formatEventDateTime(event.startTime, event.endTime, event.timezone);

        // New assignments notify only the added teammates; creation notifies everyone involved.
        if (!isNewAssignment) {
            addRecipient(event.createdBy?.user?.email, creatorName, 'creator');
            if (event.clientId) {
                const client = await prisma.client.findFirst({
                    where: { id: event.clientId, tenantId },
                    select: { clientName: true, contactName: true, primaryEmail: true },
                });
                if (client) addRecipient(client.primaryEmail, client.contactName || client.clientName, 'client');
            }
            if (event.leadId) {
                const lead = await prisma.lead.findFirst({
                    where: { id: event.leadId, tenantId },
                    include: { assignedTo: { include: { user: { select: { firstName: true, lastName: true, email: true } } } } },
                });
                if (lead) {
                    addRecipient(lead.email, getPersonName(lead, 'Lead'), 'lead');
                    if (!attendeePool.length && lead.assignedTo?.user) {
                        addRecipient(lead.assignedTo.user.email, getPersonName(lead.assignedTo.user), 'leadOwner');
                    }
                }
            }
        }

        for (const attendee of attendees) {
            addRecipient(attendee.employee.user.email, getPersonName(attendee.employee.user), 'attendee');
        }

        const notifications = attendees.map((attendee: any) => notificationManager.createNotification({
            userId: attendee.employee.userId,
            tenantId,
            title: mode === 'created' ? 'New Calendar Event Assigned' : 'Calendar Event Updated',
            message: `${creatorName} ${mode === 'created' ? 'assigned' : 'updated'} "${event.title}" for you on ${dateStr} at ${timeStr}.`,
            type: 'INFO',
            actionUrl: `/calendar?event=${event.id}`,
            actionLabel: 'View Event',
            metadata: { type: 'calendar_assignment', mode, eventId: event.id, eventTitle: event.title },
        }));
        void Promise.allSettled(notifications).then((results) => results.forEach((result) => {
            if (result.status === 'rejected') console.error('Calendar in-app notification failed:', result.reason);
        }));

        const deliveries = await Promise.allSettled([...recipients.values()].map((recipient) => {
            const title = event.title || 'Calendar Event';
            const meeting = event.eventType === 'MEETING';
            const subject = recipient.kind === 'attendee'
                ? `${mode === 'created' ? 'New Calendar Event' : 'Calendar Event Updated'}: ${title}`
                : `${meeting ? 'Meeting' : 'Event'} ${mode === 'created' ? 'Scheduled' : 'Updated'}: ${title}`;
            const safeTitle = escapeCalendarHtml(title);
            const introText = recipient.kind === 'creator'
                ? `Your ${meeting ? 'meeting' : 'event'} <strong>${safeTitle}</strong> has been ${mode === 'created' ? 'scheduled' : 'updated'}.`
                : recipient.kind === 'attendee'
                    ? undefined
                    : `${mode === 'created' ? 'You are invited to' : 'Details have changed for'} ${meeting ? 'a meeting' : 'an event'}: <strong>${safeTitle}</strong>.`;
            return tenantMailerService.sendTenantEmail({
                tenantId,
                useSystemSender: true,
                preferredUserId: event.createdBy?.userId,
                to: recipient.email,
                subject,
                relatedEntityType: 'CalendarEvent',
                relatedEntityId: event.id,
                html: buildCalendarAssignmentEmailHtml({
                    recipientName: recipient.name,
                    assignedByName: creatorName,
                    title,
                    dateStr,
                    timeStr,
                    endTimeStr,
                    locationOrLink: event.location || 'TBD',
                    meetingLink: event.meetingLink || undefined,
                    description: event.description || undefined,
                    notes: event.notes || undefined,
                    subjectLabel: recipient.kind === 'creator'
                        ? `${meeting ? 'Meeting' : 'Event'} ${mode === 'created' ? 'Confirmation' : 'Updated'}`
                        : recipient.kind === 'attendee'
                            ? mode === 'created' ? 'New Event Assignment' : 'Event Assignment Updated'
                            : mode === 'created' ? 'Calendar Invitation' : 'Calendar Invitation Updated',
                    introText,
                }),
            });
        }));
        const failed = deliveries.filter((delivery) => delivery.status === 'rejected' || !delivery.value.sent);
        for (const failure of failed) {
            console.error('Calendar email delivery failed:', failure.status === 'rejected' ? failure.reason : failure.value.error);
        }
        return { attempted: recipients.size, sent: recipients.size - failed.length, failed: failed.length };
    }

    async getById(id: string, tenantId: string, visibility?: CalendarVisibilityContext) {
        const event = await calendarRepository.findById(id, tenantId, visibility);
        if (!event) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toCalendarEventResponseDto(event);
    }

    async getMany(tenantId: string, query: CalendarEventQueryDto, visibility?: CalendarVisibilityContext) {
        const { data, total } = await calendarRepository.findMany(tenantId, query, visibility);
        const page = query.page || 1, limit = query.limit || 50;
        return {
            data: data.map(toCalendarEventResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    async update(id: string, tenantId: string, data: UpdateCalendarEventDto, visibility?: CalendarVisibilityContext) {
        const existing = await calendarRepository.findById(id, tenantId, visibility);
        if (!existing) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);
        const normalizedData = this.normalizeRelationships(data);
        this.validateTiming(normalizedData, existing);
        await this.validateRelationships(tenantId, normalizedData);
        const previousAttendeeIds = new Set((existing as any).attendees?.map((attendee: any) => attendee.employeeId) || []);
        const event = await calendarRepository.update(id, tenantId, normalizedData, visibility);
        const dto = toCalendarEventResponseDto(event);

        activityLogger.log({
            tenantId, entityType: 'CalendarEvent', entityId: dto.id,
            action: 'UPDATE', module: 'calendar',
            description: `Updated calendar event "${(event as any).title || dto.id}"`,
            metadata: { updatedFields: Object.keys(normalizedData) },
        });

        const newlyAssignedEmployeeIds = normalizedData.attendeeIds
            ? ((event as any).attendees || [])
                .map((attendee: any) => attendee.employeeId)
                .filter((employeeId: string) => !previousAttendeeIds.has(employeeId))
            : [];
        const detailsChanged = ['title', 'startTime', 'endTime', 'location', 'meetingLink', 'description', 'leadId', 'clientId']
            .some((field) => normalizedData[field as keyof UpdateCalendarEventDto] !== undefined);
        if (!detailsChanged && !newlyAssignedEmployeeIds.length) return dto;
        const mailDelivery = await this.sendEventNotifications(
            tenantId, event as any, 'updated', detailsChanged ? undefined : newlyAssignedEmployeeIds,
        ).catch((error) => {
            console.error('Calendar email update preparation failed:', error);
            return { attempted: 0, sent: 0, failed: 1 };
        });
        return { ...dto, mailDelivery };
    }

    async delete(id: string, tenantId: string, visibility?: CalendarVisibilityContext) {
        const existing = await calendarRepository.findById(id, tenantId, visibility);
        if (!existing) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);

        activityLogger.log({
            tenantId, entityType: 'CalendarEvent', entityId: id,
            action: 'DELETE', module: 'calendar',
            description: `Deleted calendar event "${(existing as any).title || id}"`,
        });

        await calendarRepository.delete(id, tenantId, visibility);
    }

    async updateStatus(
        id: string,
        tenantId: string,
        status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED',
        visibility?: CalendarVisibilityContext
    ) {
        const existing = await calendarRepository.findById(id, tenantId, visibility);
        if (!existing) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);

        const event = await calendarRepository.updateStatus(id, tenantId, status, visibility);
        const dto = toCalendarEventResponseDto(event);

        activityLogger.log({
            tenantId, entityType: 'CalendarEvent', entityId: dto.id,
            action: 'UPDATE', module: 'calendar',
            description: `Marked calendar event "${(event as any).title || dto.id}" as ${status}`,
            metadata: { status },
        });

        // Emit calendar.completed for automation engine
        if (status === 'COMPLETED') {
            eventBus.emit('calendar.completed', {
                tenantId,
                eventId: dto.id,
                title: (event as any).title || '',
                eventType: (event as any).eventType || '',
                category: (event as any).category,
                leadId: (event as any).leadId || undefined,
                clientId: (event as any).clientId || undefined,
                createdById: (event as any).createdById || undefined,
                createdByUserId: (event as any).createdBy?.userId || undefined,
                description: (event as any).description || undefined,
            });
        }

        return dto;
    }
}

export const calendarService = new CalendarService();
