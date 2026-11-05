import { z } from 'zod';

const placementSchema = z.object({
    page: z.number().int().min(1).max(200),
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    width: z.number().min(0.12).max(0.8).default(0.32),
    height: z.number().min(0.04).max(0.4).default(0.08),
}).strict().refine(({ x, y, width, height }) => x + width <= 1 + 1e-9 && y + height <= 1 + 1e-9,
    'Placement must fit within the selected PDF page.');

export const publicContractSignatureSchema = z.object({
    signerName: z.string().trim().min(2).max(120).refine(
        (name) => Array.from(name).every((character) => character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127),
        'Name contains invalid characters',
    ),
    agreed: z.literal(true),
    placement: placementSchema,
    dateStamp: z.object({
        placement: placementSchema,
        includeTime: z.boolean(),
        timeZone: z.string().min(1).max(64).refine((timeZone) => {
            try { new Intl.DateTimeFormat('en-CA', { timeZone }); return true; } catch { return false; }
        }, 'Choose a valid time zone.'),
    }).strict().optional(),
    signature: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('TYPED') }).strict(),
        z.object({ kind: z.literal('DRAWN'), dataUrl: z.string().max(350_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/) }).strict(),
    ]),
}).strict();

export type PublicVisualSignature = z.infer<typeof publicContractSignatureSchema>['signature'] & {
    placement: z.infer<typeof publicContractSignatureSchema>['placement'];
    dateStamp?: z.infer<typeof publicContractSignatureSchema>['dateStamp'];
};
