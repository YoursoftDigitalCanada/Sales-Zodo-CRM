import { z } from 'zod';

/*
 * Chat attachments are stored inline (usually as base64 data URLs) in the
 * message JSON, so cap them here instead of letting a huge body hit the
 * generic 10 MB JSON limit. The frontend checks the same numbers before
 * reading the file (frontend/src/features/chat/message-utils.ts).
 */
export const MAX_CHAT_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_CHAT_MESSAGE_ATTACHMENT_BYTES = 7 * 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS = 10;
// base64 turns every 3 bytes into 4 characters; allow room for the "data:<mime>;base64," prefix.
const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4 + 256;
export const MAX_CHAT_ATTACHMENT_URL_LENGTH = base64Length(MAX_CHAT_ATTACHMENT_BYTES);
const MAX_CHAT_MESSAGE_ATTACHMENT_URL_LENGTH = base64Length(MAX_CHAT_MESSAGE_ATTACHMENT_BYTES);

const attachmentSchema = z.object({
    id: z.string().optional(),
    type: z.enum(['file', 'image']),
    url: z.string().min(1).max(MAX_CHAT_ATTACHMENT_URL_LENGTH, 'Each attachment can be up to 5 MB'),
    name: z.string().max(255).optional(),
    size: z.string().max(50).optional(),
});

export const createConversationSchema = z.object({
    body: z.object({
        participantIds: z.array(z.string().uuid()).min(1),
        name: z.string().max(255).optional().nullable(),
        isGroup: z.boolean().default(false),
    }),
});

export const sendMessageSchema = z.object({
    body: z.object({
        content: z.string().trim().max(5000).optional().default(''),
        attachments: z.array(attachmentSchema).max(MAX_CHAT_ATTACHMENTS, `A message can carry up to ${MAX_CHAT_ATTACHMENTS} attachments`).default([]),
    }).superRefine((body, ctx) => {
        const totalLength = body.attachments.reduce((sum, attachment) => sum + attachment.url.length, 0);
        if (totalLength > MAX_CHAT_MESSAGE_ATTACHMENT_URL_LENGTH) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Attachments in one message can be up to 7 MB in total',
                path: ['attachments'],
            });
        }
        if (!body.content.trim() && body.attachments.length === 0) {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Message content or at least one attachment is required',
                path: ['content'],
            });
        }
    }),
});

export const updateMessageSchema = z.object({
    body: z.object({
        content: z.string().trim().min(1).max(5000),
    }),
});

export const conversationSettingsSchema = z.object({
    body: z.object({
        isPinned: z.boolean().optional(),
        isMuted: z.boolean().optional(),
        isArchived: z.boolean().optional(),
    }).refine((value) => Object.values(value).some((entry) => entry !== undefined), {
        message: 'At least one chat setting must be provided',
    }),
});

const booleanQueryValue = z.union([z.boolean(), z.string()]).optional().transform((value) => {
    if (typeof value === 'boolean') {
        return value;
    }

    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (normalized === 'true' || normalized === '1') {
            return true;
        }
        if (normalized === 'false' || normalized === '0' || normalized === '') {
            return false;
        }
    }

    return false;
});

export const conversationQuerySchema = z.object({
    query: z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(100).default(20),
        archived: booleanQueryValue.default(false),
    }),
});

export const messageQuerySchema = z.object({
    query: z.object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(200).default(100),
        before: z.string().datetime().optional(),
    }),
});

export const conversationIdSchema = z.object({
    params: z.object({ id: z.string().uuid() }),
});

export const messageIdSchema = z.object({
    params: z.object({
        id: z.string().uuid(),
        messageId: z.string().uuid(),
    }),
});
