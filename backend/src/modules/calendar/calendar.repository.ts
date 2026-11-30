import { Prisma } from '@prisma/client';
import { CreateCalendarEventDto, UpdateCalendarEventDto, CalendarEventQueryDto, CalendarVisibilityContext } from './calendar.dto';
import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
const calendarEventInclude = (tenantId: string) => ({
    attendees: {
        where: {
            tenantId,
            employee: { tenantId },
        },
        include: {
            employee: {
                include: {
                    user: {
                        select: {
                            id: true,
                            firstName: true,
                            lastName: true,
                            email: true,
                            avatar: true,
                        },
                    },
                },
            },
        },
    },
    createdBy: {
        select: {
            id: true,
            tenantId: true,
            user: { select: { firstName: true, lastName: true, email: true } },
        },
    },
});

function privateEventVisibilityWhere(
    tenantId: string,
    visibility?: CalendarVisibilityContext
): Prisma.CalendarEventWhereInput {
    if (visibility?.canViewAllPrivateEvents) return {};

    if (!visibility?.employeeId) {
        return { isPrivate: false };
    }

    return {
        OR: [
            { isPrivate: false },
            { createdById: visibility.employeeId },
            {
                attendees: {
                    some: {
                        tenantId,
                        employeeId: visibility.employeeId,
                    },
                },
            },
        ],
    };
}

function scopedEventWhere(
    tenantId: string,
    base: Prisma.CalendarEventWhereInput,
    visibility?: CalendarVisibilityContext
): Prisma.CalendarEventWhereInput {
    const resourceWhere = visibility?.requiredEventType
        ? { ...base, eventType: visibility.requiredEventType }
        : base;
    const visibilityWhere = privateEventVisibilityWhere(tenantId, visibility);
    if (Object.keys(visibilityWhere).length === 0) return { tenantId, ...resourceWhere };
    return { AND: [{ tenantId, ...resourceWhere }, visibilityWhere] };
}

function scopedUniqueEventWhere(
    id: string,
    tenantId: string,
    visibility?: CalendarVisibilityContext,
): Prisma.CalendarEventWhereUniqueInput {
    return {
        id_tenantId: { id, tenantId },
        ...(visibility?.requiredEventType && { eventType: visibility.requiredEventType }),
    };
}

export class CalendarRepository {
    async create(tenantId: string, data: CreateCalendarEventDto, createdById?: string) {
        return prisma.calendarEvent.create({
            data: {
                tenantId,
                title: data.title,
                description: data.description,
                location: data.location,
                eventType: data.eventType || 'MEETING',
                color: data.color,
                startTime: new Date(data.startTime),
                endTime: new Date(data.endTime),
                isAllDay: data.isAllDay || false,
                timezone: data.timezone || 'UTC',
                recurrence: data.recurrence || 'NONE',
                recurrenceRule: data.recurrenceRule,
                recurrenceEndDate: data.recurrenceEndDate ? new Date(data.recurrenceEndDate) : null,
                reminderMinutes: data.reminderMinutes,
                attending: data.attending || 'Yes',
                referenceDoctype: data.referenceDoctype || null,
                referenceDocname: data.referenceDocname || null,
                meetingLink: data.meetingLink,
                priority: data.priority || 'MEDIUM',
                isPrivate: data.isPrivate || false,
                notes: data.notes,
                category: data.category,
                clientId: data.clientId || null,
                leadId: data.leadId || null,
                createdById,
                ...(data.attendeeIds?.length && {
                    attendees: {
                        create: data.attendeeIds.map((employeeId) => ({
                            tenantId,
                            employeeId,
                        })),
                    },
                }),
            },
            include: calendarEventInclude(tenantId),
        });
    }

    async findById(id: string, tenantId: string, visibility?: CalendarVisibilityContext) {
        return prisma.calendarEvent.findFirst({
            where: scopedEventWhere(tenantId, { id }, visibility),
            include: calendarEventInclude(tenantId),
        });
    }

    async findMany(tenantId: string, query: CalendarEventQueryDto, visibility?: CalendarVisibilityContext) {
        const { page = 1, limit = 50, startDate, endDate, eventType, category, priority, referenceDoctype, referenceDocname, clientId, leadId, sortBy = 'startTime', sortOrder = 'asc' } = query;
        const baseWhere: Prisma.CalendarEventWhereInput = {
            ...(eventType && { eventType }),
            ...(category && { category }),
            ...(priority && { priority }),
            ...(referenceDoctype && { referenceDoctype }),
            ...(referenceDocname && { referenceDocname }),
            ...(clientId && { clientId }),
            ...(leadId && { leadId }),
            ...(startDate && { startTime: { gte: new Date(startDate) } }),
            ...(endDate && { endTime: { lte: new Date(endDate) } }),
        };
        const where = scopedEventWhere(tenantId, baseWhere, visibility);
        const [data, total] = await Promise.all([
            prisma.calendarEvent.findMany({ where, include: calendarEventInclude(tenantId), orderBy: { [sortBy]: sortOrder }, skip: (page - 1) * limit, take: limit }),
            prisma.calendarEvent.count({ where }),
        ]);
        return { data, total };
    }

    async update(id: string, tenantId: string, data: UpdateCalendarEventDto, visibility?: CalendarVisibilityContext) {
        const existing = await prisma.calendarEvent.findFirst({
            where: scopedEventWhere(tenantId, { id }, visibility),
            select: { id: true },
        });
        if (!existing) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);

        return prisma.calendarEvent.update({
            where: scopedUniqueEventWhere(id, tenantId, visibility),
            data: {
                ...(data.title !== undefined && { title: data.title }),
                ...(data.description !== undefined && { description: data.description }),
                ...(data.location !== undefined && { location: data.location }),
                ...(data.eventType !== undefined && { eventType: data.eventType }),
                ...(data.color !== undefined && { color: data.color }),
                ...(data.startTime !== undefined && { startTime: new Date(data.startTime) }),
                ...(data.endTime !== undefined && { endTime: new Date(data.endTime) }),
                ...(data.isAllDay !== undefined && { isAllDay: data.isAllDay }),
                ...(data.timezone !== undefined && { timezone: data.timezone }),
                ...(data.recurrence !== undefined && { recurrence: data.recurrence }),
                ...(data.recurrenceRule !== undefined && { recurrenceRule: data.recurrenceRule }),
                ...(data.recurrenceEndDate !== undefined && { recurrenceEndDate: data.recurrenceEndDate ? new Date(data.recurrenceEndDate) : null }),
                ...(data.reminderMinutes !== undefined && { reminderMinutes: data.reminderMinutes }),
                ...(data.attending !== undefined && { attending: data.attending }),
                ...(data.referenceDoctype !== undefined && { referenceDoctype: data.referenceDoctype }),
                ...(data.referenceDocname !== undefined && { referenceDocname: data.referenceDocname }),
                ...(data.meetingLink !== undefined && { meetingLink: data.meetingLink }),
                ...(data.priority !== undefined && { priority: data.priority }),
                ...(data.isPrivate !== undefined && { isPrivate: data.isPrivate }),
                ...(data.notes !== undefined && { notes: data.notes }),
                ...(data.category !== undefined && { category: data.category }),
                ...(data.clientId !== undefined && { clientId: data.clientId || null }),
                ...(data.leadId !== undefined && { leadId: data.leadId || null }),
                ...(data.attendeeIds && {
                    attendees: {
                        deleteMany: {},
                        create: data.attendeeIds.map((employeeId) => ({
                            tenantId,
                            employeeId,
                        })),
                    },
                }),
            },
            include: calendarEventInclude(tenantId),
        });
    }

    async updateStatus(
        id: string,
        tenantId: string,
        status: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED',
        visibility?: CalendarVisibilityContext
    ) {
        const existing = await prisma.calendarEvent.findFirst({
            where: scopedEventWhere(tenantId, { id }, visibility),
            select: { id: true },
        });
        if (!existing) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);

        return prisma.calendarEvent.update({
            where: scopedUniqueEventWhere(id, tenantId, visibility),
            data: { status },
            include: calendarEventInclude(tenantId),
        });
    }

    async delete(id: string, tenantId: string, visibility?: CalendarVisibilityContext) {
        const existing = await prisma.calendarEvent.findFirst({
            where: scopedEventWhere(tenantId, { id }, visibility),
            select: { id: true },
        });
        if (!existing) throw new NotFoundError('Calendar event not found', ErrorCodes.RESOURCE_NOT_FOUND);

        return prisma.calendarEvent.delete({ where: scopedUniqueEventWhere(id, tenantId, visibility) });
    }
}

export const calendarRepository = new CalendarRepository();
