import { z } from 'zod';

const calendarEventTypeSchema = z.enum(['MEETING', 'CALL', 'TASK', 'REMINDER', 'OUT_OF_OFFICE', 'OTHER']);
const calendarRecurrenceSchema = z.enum(['NONE', 'DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']);

function validateTimeOrder(
    value: { startTime?: string; endTime?: string },
    ctx: z.RefinementCtx,
): void {
    if (!value.startTime || !value.endTime) return;
    if (new Date(value.endTime).getTime() <= new Date(value.startTime).getTime()) {
        ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['endTime'],
            message: 'End time must be after start time',
        });
    }
}

// ============================================================================
// CALENDAR - Create Event
// ============================================================================

export const createCalendarEventSchema = z.object({
    body: z.object({
        title: z.string().min(1).max(255),
        description: z.string().optional().nullable(),
        isAllDay: z.boolean().default(false),
        startTime: z.string().datetime(),
        endTime: z.string().datetime(),
        eventType: calendarEventTypeSchema.default('MEETING'),
        category: z.string().max(50).optional().nullable(),
        color: z.string().max(20).optional().nullable(),
        location: z.string().max(255).optional().nullable(),
        meetingLink: z.string().max(500).optional().nullable(),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM'),
        isPrivate: z.boolean().default(false),
        notes: z.string().optional().nullable(),
        timezone: z.string().max(50).optional().default('UTC'),
        recurrence: calendarRecurrenceSchema.optional().default('NONE'),
        recurrenceRule: z.string().optional().nullable(),
        recurrenceEndDate: z.string().datetime().optional().nullable(),
        reminderMinutes: z.number().int().min(0).max(525600).optional().nullable(),
        attending: z.enum(['Yes', 'No', 'Maybe']).optional().nullable(),
        referenceDoctype: z.string().max(100).optional().nullable(),
        referenceDocname: z.string().max(255).optional().nullable(),
        attendeeIds: z.array(z.string().uuid()).default([]),
        clientId: z.string().uuid().optional().nullable(),
        leadId: z.string().uuid().optional().nullable(),
    }).superRefine(validateTimeOrder),
});

export const updateCalendarEventSchema = z.object({
    body: z.object({
        title: z.string().min(1).max(255).optional(),
        description: z.string().optional().nullable(),
        isAllDay: z.boolean().optional(),
        startTime: z.string().datetime().optional(),
        endTime: z.string().datetime().optional(),
        eventType: calendarEventTypeSchema.optional(),
        category: z.string().max(50).optional().nullable(),
        color: z.string().max(20).optional().nullable(),
        location: z.string().max(255).optional().nullable(),
        meetingLink: z.string().max(500).optional().nullable(),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
        isPrivate: z.boolean().optional(),
        notes: z.string().optional().nullable(),
        timezone: z.string().max(50).optional(),
        recurrence: calendarRecurrenceSchema.optional(),
        recurrenceRule: z.string().optional().nullable(),
        recurrenceEndDate: z.string().datetime().optional().nullable(),
        reminderMinutes: z.number().int().min(0).max(525600).optional().nullable(),
        attending: z.enum(['Yes', 'No', 'Maybe']).optional().nullable(),
        referenceDoctype: z.string().max(100).optional().nullable(),
        referenceDocname: z.string().max(255).optional().nullable(),
        attendeeIds: z.array(z.string().uuid()).optional(),
        clientId: z.string().uuid().optional().nullable(),
        leadId: z.string().uuid().optional().nullable(),
    }).superRefine(validateTimeOrder),
});

export const calendarEventQuerySchema = z.object({
    query: z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(200).default(50),
        startDate: z.string().datetime().optional(),
        endDate: z.string().datetime().optional(),
        eventType: calendarEventTypeSchema.optional(),
        category: z.string().optional(),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
        referenceDoctype: z.string().optional(),
        referenceDocname: z.string().optional(),
        clientId: z.string().uuid().optional(),
        leadId: z.string().uuid().optional(),
        sortBy: z.enum(['startTime', 'title', 'createdAt']).default('startTime'),
        sortOrder: z.enum(['asc', 'desc']).default('asc'),
    }),
});

export const calendarEventIdSchema = z.object({
    params: z.object({ id: z.string().uuid() }),
});

export const calendarEventStatusUpdateSchema = z.object({
    params: z.object({ id: z.string().uuid() }),
    body: z.object({ status: z.enum(['SCHEDULED', 'COMPLETED', 'CANCELLED']) }),
});
