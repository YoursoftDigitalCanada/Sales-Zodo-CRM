import { z } from 'zod';

export const publicContractSignatureSchema = z.object({
    signerName: z.string().trim().min(2).max(120).refine(
        (name) => Array.from(name).every((character) => character.charCodeAt(0) > 31 && character.charCodeAt(0) !== 127),
        'Name contains invalid characters',
    ),
    agreed: z.literal(true),
    placement: z.object({
        page: z.number().int().min(1).max(200),
        x: z.number().min(0).max(0.68),
        y: z.number().min(0).max(0.92),
    }).strict(),
    signature: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('TYPED') }).strict(),
        z.object({ kind: z.literal('DRAWN'), dataUrl: z.string().max(350_000).regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/) }).strict(),
    ]),
}).strict();

export type PublicVisualSignature = z.infer<typeof publicContractSignatureSchema>['signature'] & {
    placement: z.infer<typeof publicContractSignatureSchema>['placement'];
};
