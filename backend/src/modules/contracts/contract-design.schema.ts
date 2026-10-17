import { z } from 'zod';

const plainText = (maxLength: number) => z.string().trim().min(1).max(maxLength)
    .refine((value) => !/[<>\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), 'Use plain text without HTML or control characters');

const supportedTokens = new Set([
    'contract.title', 'contract.number', 'contract.value', 'contract.startDate', 'contract.endDate',
    'counterparty.name', 'company.name',
]);
const designText = (maxLength: number) => plainText(maxLength).refine((value) => {
    let unknownToken = false;
    const remainder = value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, key: string) => {
        if (!supportedTokens.has(key.trim())) unknownToken = true;
        return '';
    });
    return !unknownToken && !/\{\{|\}\}/.test(remainder);
}, 'Use only supported contract tokens');

export const contractDesignSectionSchema = z.object({
    id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, underscores, or hyphens'),
    type: z.enum(['HEADING', 'PARAGRAPH', 'CLAUSE', 'BULLETS', 'PAGE_BREAK']),
    title: designText(200).optional(),
    body: designText(10_000).optional(),
    items: z.array(designText(1_000)).max(40).optional(),
}).strict();

export const contractDesignSchema = z.object({
    version: z.literal(1),
    theme: z.object({
        accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use a six-digit hex color'),
        fontFamily: z.enum(['helvetica', 'times', 'courier']),
        pageSize: z.enum(['A4', 'LETTER']),
        showLogo: z.boolean(),
    }).strict(),
    sections: z.array(contractDesignSectionSchema).max(100),
}).strict().superRefine((design, ctx) => {
    const seen = new Set<string>();
    design.sections.forEach((section, index) => {
        if (seen.has(section.id)) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sections', index, 'id'], message: 'Section IDs must be unique' });
        }
        seen.add(section.id);
    });
    if (Buffer.byteLength(JSON.stringify(design), 'utf8') > 64 * 1024) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sections'], message: 'Design must be 64 KB or less' });
    }
});

export function withoutEmptyImportedContractSections<T extends { sections: Array<{ id: string; type: string; title?: string; body?: string; items?: string[] }> }>(design: T): T {
    const sections = design.sections.filter((section) => !(
        section.type === 'PARAGRAPH'
        && /^import-page-\d+-block-\d+$/.test(section.id)
        && !section.title?.trim()
        && !section.body?.trim()
        && !section.items?.some((item) => item.trim())
    ));
    return sections.length === design.sections.length ? design : { ...design, sections };
}

export const sendableContractDesignSchema = contractDesignSchema.superRefine((design, ctx) => {
    const sections = withoutEmptyImportedContractSections(design).sections;
    const contentSections = sections.filter((section) => section.type !== 'HEADING' && section.type !== 'PAGE_BREAK');
    if (contentSections.length === 0 || sections.some((section) => section.type === 'HEADING' && !section.title)
        || contentSections.some((section) => section.type === 'BULLETS' ? !section.items?.length : !section.body)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sections'], message: 'Complete each document section before sending' });
    }
    sections.forEach((section, index) => {
        if (section.type !== 'PAGE_BREAK') return;
        if (index === 0 || index === sections.length - 1 || sections[index - 1].type === 'PAGE_BREAK') {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sections', index], message: 'Page breaks cannot create blank pages' });
        }
        if (section.title || section.body || section.items?.length) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sections', index], message: 'Page breaks cannot contain document text' });
        }
    });
});

export type ContractDesign = z.infer<typeof contractDesignSchema>;
export const contractPlainText = plainText;
