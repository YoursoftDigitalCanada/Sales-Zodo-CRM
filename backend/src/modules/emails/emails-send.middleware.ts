import fs from 'fs/promises';
import { NextFunction, Request, Response } from 'express';

type EmailAddress = { email: string; name?: string };

function parseAddressList(value: unknown): EmailAddress[] {
    if (Array.isArray(value)) {
        return value
            .map((entry) => {
                if (typeof entry === 'string') {
                    return { email: entry.trim() };
                }

                if (entry && typeof entry === 'object' && typeof (entry as any).email === 'string') {
                    return {
                        email: (entry as any).email.trim(),
                        name: typeof (entry as any).name === 'string' ? (entry as any).name.trim() : undefined,
                    };
                }

                return null;
            })
            .filter((entry): entry is EmailAddress => Boolean(entry?.email));
    }

    if (typeof value !== 'string') {
        return [];
    }

    const trimmed = value.trim();
    if (!trimmed) {
        return [];
    }

    try {
        return parseAddressList(JSON.parse(trimmed));
    } catch {
        return trimmed
            .split(/[,;]/)
            .map((email) => email.trim())
            .filter(Boolean)
            .map((email) => ({ email }));
    }
}

function parseOptionalString(value: unknown): string | undefined {
    return typeof value === 'string' ? value : undefined;
}

/**
 * Forwarded-attachment references arrive as an array (JSON bodies) or as a JSON
 * string (multipart bodies). Anything malformed is passed through for the
 * validator to reject; an absent value stays absent.
 */
function parseForwardAttachments(value: unknown): unknown {
    if (value === undefined || value === null || value === '') return undefined;
    const parseEntry = (entry: unknown) => {
        if (typeof entry !== 'string') return entry;
        try {
            return JSON.parse(entry);
        } catch {
            return entry;
        }
    };
    if (Array.isArray(value)) {
        // Repeated multipart fields: each entry may be one reference or a JSON array of them.
        return value.flatMap((entry) => {
            const parsed = parseEntry(entry);
            return Array.isArray(parsed) ? parsed : [parsed];
        });
    }
    return parseEntry(value);
}

export function normalizeSendEmailBody(req: Request, _res: Response, next: NextFunction): void {
    const files = ((req as any).files as Express.Multer.File[] | undefined) || [];
    const forwardAttachments = parseForwardAttachments(req.body?.forwardAttachments);

    req.body = {
        mailAccountId: parseOptionalString(req.body?.mailAccountId),
        toAddresses: parseAddressList(req.body?.toAddresses),
        ccAddresses: parseAddressList(req.body?.ccAddresses),
        bccAddresses: parseAddressList(req.body?.bccAddresses),
        subject: parseOptionalString(req.body?.subject) || '',
        bodyText: parseOptionalString(req.body?.bodyText),
        bodyHtml: parseOptionalString(req.body?.bodyHtml),
        clientId: parseOptionalString(req.body?.clientId),
        leadId: parseOptionalString(req.body?.leadId),
        scheduledFor: parseOptionalString(req.body?.scheduledFor),
        attachmentsCount: files.length,
        ...(forwardAttachments !== undefined ? { forwardAttachments } : {}),
    };

    next();
}

export async function cleanupUploadedEmailFilesOnError(error: Error, req: Request, _res: Response, next: NextFunction): Promise<void> {
    const files = ((req as any).files as Express.Multer.File[] | undefined) || [];

    await Promise.all(files.map(async (file) => {
        try {
            await fs.unlink(file.path);
        } catch {
            // Ignore best-effort cleanup failures on aborted email sends.
        }
    }));

    next(error);
}
