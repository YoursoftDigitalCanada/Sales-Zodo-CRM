import type { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { richTextPlainText, type ContractRichTextNode } from './contract-design.schema';

type Run = {
    text: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean; link?: string;
    color?: string; backgroundColor?: string; fontSize?: string; fontFamily?: string;
};

const hexRgb = (value: string): [number, number, number] =>
    [1, 3, 5].map((offset) => Number.parseInt(value.slice(offset, offset + 2), 16)) as [number, number, number];

export function renderContractRichTextPdf(doc: jsPDF, root: ContractRichTextNode, options: {
    y: number; margin: number; pageBottom: number; fontFamily: string; accent: [number, number, number];
    resolve: (value: string) => string;
}): number {
    const { margin, pageBottom, fontFamily, accent, resolve } = options;
    const pageWidth = doc.internal.pageSize.getWidth();
    let y = options.y;
    const ensureSpace = (height: number) => {
        if (y + height <= pageBottom) return;
        doc.addPage();
        y = 24;
    };
    const runs = (node: ContractRichTextNode): Run[] => {
        if (node.type === 'hardBreak') return [{ text: '\n', bold: false, italic: false, underline: false, strike: false }];
        if (node.type === 'text') {
            const marks = node.marks || [];
            const textStyle = marks.find((mark) => mark.type === 'textStyle')?.attrs || {};
            return [{
                text: resolve(node.text || ''),
                bold: marks.some((mark) => mark.type === 'bold'),
                italic: marks.some((mark) => mark.type === 'italic'),
                underline: marks.some((mark) => mark.type === 'underline'),
                strike: marks.some((mark) => mark.type === 'strike'),
                link: marks.find((mark) => mark.type === 'link')?.attrs?.href as string | undefined,
                color: typeof textStyle.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(textStyle.color) ? textStyle.color : undefined,
                backgroundColor: typeof textStyle.backgroundColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(textStyle.backgroundColor) ? textStyle.backgroundColor : undefined,
                fontSize: typeof textStyle.fontSize === 'string' && /^(?:[8-9]|[1-3][0-9]|4[0-8])px$/.test(textStyle.fontSize) ? textStyle.fontSize : undefined,
                fontFamily: ['Arial', 'Times New Roman', 'Courier New'].includes(String(textStyle.fontFamily)) ? String(textStyle.fontFamily) : undefined,
            }];
        }
        return (node.content || []).flatMap(runs);
    };
    const writeParagraph = (node: ContractRichTextNode, indent = 0, prefix = '') => {
        const size = node.type === 'heading' ? ({ 1: 16, 2: 13, 3: 11 }[Number(node.attrs?.level) as 1 | 2 | 3] || 11) : 10;
        const contentRuns = runs(node);
        const lineHeight = Math.max(size, ...contentRuns.map((run) => run.fontSize ? Number.parseInt(run.fontSize, 10) * 0.75 : size)) * 0.52 + 1.2;
        const available = pageWidth - margin * 2 - indent;
        const alignment = String(node.attrs?.textAlign || 'left');
        const lines: Array<{ segments: Run[]; width: number }> = [{ segments: [], width: 0 }];
        const current = () => lines[lines.length - 1];
        const runSize = (run: Run) => run.fontSize ? Number.parseInt(run.fontSize, 10) * 0.75 : size;
        const style = (run: Run) => {
            const family = run.fontFamily === 'Times New Roman' ? 'times' : run.fontFamily === 'Courier New' ? 'courier' : run.fontFamily === 'Arial' ? 'helvetica' : fontFamily;
            doc.setFont(family, run.bold && run.italic ? 'bolditalic' : run.bold ? 'bold' : run.italic ? 'italic' : 'normal');
            doc.setFontSize(runSize(run));
        };
        for (const run of contentRuns) {
            style(run);
            for (const token of run.text.match(/\n|[^\s\n]+|[ \t]+/g) || []) {
                if (token === '\n') { lines.push({ segments: [], width: 0 }); continue; }
                if (!current().width && /^\s+$/.test(token)) continue;
                let remaining = token;
                while (remaining) {
                    const room = available - current().width;
                    if (doc.getTextWidth(remaining) <= room) {
                        current().segments.push({ ...run, text: remaining });
                        current().width += doc.getTextWidth(remaining);
                        break;
                    }
                    if (room < 1 && current().width) { lines.push({ segments: [], width: 0 }); continue; }
                    if (/^\s+$/.test(remaining)) break;
                    let length = 1;
                    while (length < remaining.length && doc.getTextWidth(remaining.slice(0, length + 1)) <= room) length++;
                    const part = remaining.slice(0, length);
                    current().segments.push({ ...run, text: part });
                    current().width += doc.getTextWidth(part);
                    remaining = remaining.slice(length);
                    if (remaining) lines.push({ segments: [], width: 0 });
                }
            }
        }
        if (prefix) {
            ensureSpace(lineHeight);
            doc.setFont(fontFamily, 'normal');
            doc.setFontSize(size);
            doc.setTextColor(...accent);
            doc.text(prefix, margin + indent - 5, y);
        }
        for (const line of lines) {
            ensureSpace(lineHeight);
            let x = margin + indent;
            if (alignment === 'center') x += (available - line.width) / 2;
            if (alignment === 'right') x += available - line.width;
            for (const segment of line.segments) {
                style(segment);
                const width = doc.getTextWidth(segment.text);
                if (segment.backgroundColor) {
                    doc.setFillColor(...hexRgb(segment.backgroundColor));
                    doc.rect(x, y - runSize(segment) * 0.33, width, runSize(segment) * 0.43, 'F');
                }
                const ink = segment.color ? hexRgb(segment.color) : segment.link ? accent : [25, 42, 51] as [number, number, number];
                doc.setTextColor(...ink);
                doc.text(segment.text, x, y);
                if (segment.underline || segment.strike) {
                    doc.setDrawColor(...ink);
                    if (segment.underline) doc.line(x, y + 0.5, x + width, y + 0.5);
                    if (segment.strike) doc.line(x, y - runSize(segment) * 0.13, x + width, y - runSize(segment) * 0.13);
                }
                if (segment.link && /^(https?:\/\/|mailto:)/i.test(segment.link)) doc.link(x, y - lineHeight + 1, width, lineHeight, { url: segment.link });
                x += width;
            }
            y += lineHeight;
        }
        y += node.type === 'heading' ? 3 : 2;
    };
    const visit = (node: ContractRichTextNode, indent = 0) => {
        switch (node.type) {
            case 'doc': for (const child of node.content || []) visit(child, indent); break;
            case 'paragraph':
            case 'heading': writeParagraph(node, indent); break;
            case 'bulletList':
            case 'orderedList':
                (node.content || []).forEach((item, index) => {
                    const [first, ...rest] = item.content || [];
                    const prefix = node.type === 'bulletList' ? '\u2022' : `${index + Number(node.attrs?.start || 1)}.`;
                    if (first?.type === 'paragraph') writeParagraph(first, indent + 7, prefix);
                    for (const child of rest) visit(child, indent + 7);
                });
                break;
            case 'blockquote': {
                const start = y;
                for (const child of node.content || []) visit(child, indent + 7);
                doc.setDrawColor(...accent);
                doc.setLineWidth(0.6);
                if (y > start && y <= pageBottom) doc.line(margin + indent + 2, start - 4, margin + indent + 2, y - 2);
                break;
            }
            case 'horizontalRule':
                ensureSpace(6);
                doc.setDrawColor(180, 190, 195);
                doc.line(margin + indent, y, pageWidth - margin, y);
                y += 6;
                break;
            case 'table': {
                const rows = (node.content || []).map((row) => (row.content || []).map((cell) => resolve(richTextPlainText(cell).trim())));
                if (!rows.length) break;
                const firstIsHeader = (node.content?.[0]?.content || []).every((cell) => cell.type === 'tableHeader');
                autoTable(doc, {
                    startY: y, margin: { left: margin + indent, right: margin, top: 24, bottom: margin },
                    head: firstIsHeader ? [rows[0]] : [], body: firstIsHeader ? rows.slice(1) : rows,
                    theme: 'grid', styles: { font: fontFamily, fontSize: 9, cellPadding: 2, overflow: 'linebreak' },
                    headStyles: { fillColor: accent, textColor: [255, 255, 255] },
                });
                y = ((doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || y) + 5;
                break;
            }
            default: break;
        }
    };
    visit(root);
    doc.setFont(fontFamily, 'normal');
    doc.setFontSize(10);
    doc.setTextColor(25, 42, 51);
    return y;
}
