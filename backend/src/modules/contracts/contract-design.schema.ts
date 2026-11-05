import { z } from 'zod';

export const MAX_CONTRACT_DESIGN_BYTES = 10 * 1024 * 1024;

const plainText = (maxLength: number) => z.string().trim().min(1).max(maxLength)
    .refine((value) => !/[<>\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value), 'Use plain text without HTML or control characters');

const supportedTokens = new Set([
    'contract.title', 'contract.number', 'contract.value', 'contract.startDate', 'contract.endDate',
    'counterparty.name', 'company.name',
]);
const hasSupportedTokens = (value: string) => {
    let unknownToken = false;
    const remainder = value.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, key: string) => {
        if (!supportedTokens.has(key.trim())) unknownToken = true;
        return '';
    });
    return !unknownToken && !/\{\{|\}\}/.test(remainder);
};
const designText = (maxLength: number) => plainText(maxLength)
    .refine(hasSupportedTokens, 'Use only supported contract tokens');

export interface ContractRichTextNode {
    type: string;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
    content?: ContractRichTextNode[];
}

const richNodeTypes = new Set([
    'doc', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'blockquote',
    'text', 'hardBreak', 'horizontalRule', 'table', 'tableRow', 'tableCell', 'tableHeader',
]);
const allowedChildren: Record<string, Set<string>> = {
    doc: new Set(['paragraph', 'heading', 'bulletList', 'orderedList', 'blockquote', 'horizontalRule', 'table']),
    paragraph: new Set(['text', 'hardBreak']),
    heading: new Set(['text', 'hardBreak']),
    bulletList: new Set(['listItem']),
    orderedList: new Set(['listItem']),
    listItem: new Set(['paragraph', 'bulletList', 'orderedList']),
    blockquote: new Set(['paragraph', 'heading', 'bulletList', 'orderedList']),
    table: new Set(['tableRow']),
    tableRow: new Set(['tableCell', 'tableHeader']),
    tableCell: new Set(['paragraph', 'bulletList', 'orderedList']),
    tableHeader: new Set(['paragraph', 'bulletList', 'orderedList']),
};
const richMarkTypes = new Set(['bold', 'italic', 'underline', 'strike', 'link', 'textStyle']);
const safeColor = (value: unknown) => value == null || (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value));
const safeFontSize = (value: unknown) => value == null || (typeof value === 'string'
    && /^(?:[8-9]|[1-3][0-9]|4[0-8])px$/.test(value));
const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === 'object' && !Array.isArray(value);
const safeLink = (value: string) => {
    try {
        const url = new URL(value);
        return ['https:', 'http:', 'mailto:'].includes(url.protocol);
    } catch { return false; }
};

export function richTextPlainText(node: ContractRichTextNode): string {
    if (node.type === 'text') return node.text || '';
    if (node.type === 'hardBreak') return '\n';
    const content = (node.content || []).map(richTextPlainText).join('');
    return ['paragraph', 'heading', 'listItem', 'tableRow'].includes(node.type) ? `${content}\n` : content;
}

function validRichText(value: unknown): value is ContractRichTextNode {
    if (!isRecord(value) || value.type !== 'doc') return false;
    let nodes = 0;
    let textLength = 0;
    const visit = (raw: unknown, depth: number): boolean => {
        if (!isRecord(raw) || depth > 12 || ++nodes > 2_000 || typeof raw.type !== 'string' || !richNodeTypes.has(raw.type)) return false;
        if (Object.keys(raw).some((key) => !['type', 'text', 'attrs', 'marks', 'content'].includes(key))) return false;
        if (raw.attrs !== undefined && !isRecord(raw.attrs)) return false;
        const attrs = (raw.attrs || {}) as Record<string, unknown>;
        if (raw.type === 'text') {
            if (typeof raw.text !== 'string' || !raw.text.length || /[<>\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(raw.text)) return false;
            textLength += raw.text.length;
            if (textLength > 10_000 || raw.content !== undefined || Object.keys(attrs).length) return false;
            if (raw.marks !== undefined && (!Array.isArray(raw.marks) || raw.marks.length > 6 || raw.marks.some((mark) => {
                if (!isRecord(mark) || typeof mark.type !== 'string' || !richMarkTypes.has(mark.type)) return true;
                if (Object.keys(mark).some((key) => !['type', 'attrs'].includes(key))) return true;
                if (mark.type === 'textStyle') {
                    if (!isRecord(mark.attrs)) return true;
                    const attrs = mark.attrs;
                    return Object.keys(attrs).some((key) => !['color', 'backgroundColor', 'fontSize', 'fontFamily', 'lineHeight'].includes(key))
                        || !safeColor(attrs.color) || !safeColor(attrs.backgroundColor) || !safeFontSize(attrs.fontSize)
                        || (attrs.fontFamily != null && !['Arial', 'Times New Roman', 'Courier New'].includes(String(attrs.fontFamily)))
                        || attrs.lineHeight != null;
                }
                if (mark.type !== 'link') return mark.attrs !== undefined && isRecord(mark.attrs) && Object.keys(mark.attrs).length > 0;
                return !isRecord(mark.attrs) || typeof mark.attrs.href !== 'string' || !safeLink(mark.attrs.href);
            }))) return false;
            return true;
        }
        if (raw.text !== undefined || raw.marks !== undefined) return false;
        if (['hardBreak', 'horizontalRule'].includes(raw.type)) return raw.content === undefined && Object.keys(attrs).length === 0;
        const content = raw.content === undefined ? [] : raw.content;
        if (!Array.isArray(content) || content.length > 200) return false;
        if (['doc', 'bulletList', 'orderedList', 'listItem', 'table', 'tableRow', 'tableCell', 'tableHeader'].includes(raw.type) && content.length === 0) return false;
        if (raw.type === 'listItem' && (!isRecord(content[0]) || content[0].type !== 'paragraph')) return false;
        if (raw.type === 'heading' && (typeof attrs.level !== 'number' || ![1, 2, 3].includes(attrs.level))) return false;
        if (['paragraph', 'heading'].includes(raw.type) && attrs.textAlign != null && !['left', 'center', 'right', 'justify'].includes(String(attrs.textAlign))) return false;
        if (raw.type === 'orderedList' && attrs.start !== undefined && (!Number.isInteger(attrs.start) || Number(attrs.start) < 1)) return false;
        if (['tableCell', 'tableHeader'].includes(raw.type) && ((attrs.colspan !== undefined && attrs.colspan !== 1) || (attrs.rowspan !== undefined && attrs.rowspan !== 1))) return false;
        if (raw.type === 'table' && content.length > 50) return false;
        if (raw.type === 'tableRow' && content.length > 12) return false;
        return content.every((child) => isRecord(child) && typeof child.type === 'string'
            && allowedChildren[raw.type as string]?.has(child.type) && visit(child, depth + 1));
    };
    return visit(value, 0);
}

const richTextSchema = z.custom<ContractRichTextNode>(validRichText, {
    message: 'Use supported text formatting and safe links only',
});

export const contractDesignSectionSchema = z.object({
    id: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'Use letters, numbers, underscores, or hyphens'),
    type: z.enum(['HEADING', 'PARAGRAPH', 'CLAUSE', 'BULLETS', 'PAGE_BREAK']),
    title: designText(200).optional(),
    body: designText(10_000).optional(),
    richText: richTextSchema.optional(),
    items: z.array(designText(1_000)).max(40).optional(),
}).strict().superRefine((section, ctx) => {
    if (!section.richText) return;
    if (!['PARAGRAPH', 'CLAUSE'].includes(section.type) || !section.body ||
        richTextPlainText(section.richText).replace(/\s+/g, ' ').trim() !== section.body.replace(/\s+/g, ' ').trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['richText'], message: 'Formatted text must match the section text' });
    }
});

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
    if (Buffer.byteLength(JSON.stringify(design), 'utf8') > MAX_CONTRACT_DESIGN_BYTES) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['sections'], message: 'Design must be 10 MB or less' });
    }
});

// Uploaded PDFs are attached by the server-only upload action, never by a create/update body.
export const uploadedContractPdfSchema = z.object({
    version: z.literal(2),
    sourceFileId: z.string().uuid(),
    fileName: z.string().min(1).max(255),
    checksum: z.string().regex(/^[a-f0-9]{64}$/),
    recipient: z.object({
        name: z.string().min(1).max(200),
        email: z.string().email(),
        initials: z.string().min(1).max(4),
        side: z.enum(['left', 'right']),
        preparedFileId: z.string().uuid(),
        preparedChecksum: z.string().regex(/^[a-f0-9]{64}$/),
    }).optional(),
}).strict();

export type UploadedContractPdf = z.infer<typeof uploadedContractPdfSchema>;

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
