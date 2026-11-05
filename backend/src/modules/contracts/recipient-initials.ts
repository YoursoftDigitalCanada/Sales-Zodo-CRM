import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';

export function recipientInitials(name: string): string {
    const words = name.trim().split(/\s+/).filter(Boolean);
    if (!words.length) return '';
    return (words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[words.length - 1][0]}`).toUpperCase();
}

export async function addRecipientInitials(original: Buffer, name: string, side: 'left' | 'right'): Promise<Buffer> {
    const initials = recipientInitials(name);
    if (!initials || !['left', 'right'].includes(side)) throw new Error('Recipient name and footer side are required.');
    const pdf = await PDFDocument.load(original);
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const label = `Recipient initials: ${initials}`;
    const size = 8;
    const labelWidth = font.widthOfTextAtSize(label, size);
    for (const page of pdf.getPages()) {
        const { width, height } = page.getSize();
        const rotation = ((page.getRotation().angle % 360) + 360) % 360;
        if (![0, 90, 180, 270].includes(rotation)) throw new Error('Unsupported PDF page rotation.');
        const displayWidth = rotation === 90 || rotation === 270 ? height : width;
        const displayHeight = rotation === 90 || rotation === 270 ? width : height;
        if (displayWidth < labelWidth + 36 || displayHeight < 36) throw new Error('PDF page is too small for recipient initials.');
        const left = side === 'left' ? 18 : displayWidth - labelWidth - 18;
        const bottom = 18;
        const origin = rotation === 90 ? { x: bottom, y: left }
            : rotation === 180 ? { x: width - left, y: bottom }
                : rotation === 270 ? { x: width - bottom, y: height - left }
                    : { x: left, y: bottom };
        page.drawText(label, { ...origin, size, font, rotate: degrees(rotation), color: rgb(0.25, 0.31, 0.34) });
    }
    return Buffer.from(await pdf.save());
}
