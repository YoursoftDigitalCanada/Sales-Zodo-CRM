import { z } from 'zod';
import { NotificationType } from '@prisma/client';

export const notificationQuerySchema = z.object({
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    isRead: z.enum(['true', 'false']).transform((val) => val === 'true').optional(),
    type: z.nativeEnum(NotificationType).optional(),
  }),
});

export const markReadSchema = z.object({
  body: z.object({
    notificationIds: z.array(z.string().uuid()).optional(),
    ids: z.array(z.string().uuid()).optional(),
  }).refine((body) => {
    const ids = body.notificationIds || body.ids || [];
    return ids.length > 0;
  }, {
    message: 'At least one notification ID required',
    path: ['notificationIds'],
  }),
});

export const notificationIdSchema = z.object({
  params: z.object({
    id: z.string().uuid('Invalid notification ID'),
  }),
});

export type NotificationQueryInput = z.infer<typeof notificationQuerySchema>['query'];
export type MarkReadInput = z.infer<typeof markReadSchema>['body'];
