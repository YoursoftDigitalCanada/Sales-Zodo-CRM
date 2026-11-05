import { PDFDocument, degrees } from 'pdf-lib';
import { addRecipientInitials, recipientInitials } from '../../src/modules/contracts/recipient-initials';

describe('recipient PDF footer', () => {
    it('derives initials from the recipient name', () => {
        expect(recipientInitials('Abhishek Rai')).toBe('AR');
        expect(recipientInitials('  Abhishek  Kumar Rai ')).toBe('AR');
    });

    it('keeps every original page and supports rotated pages', async () => {
        const source = await PDFDocument.create();
        source.addPage([612, 792]);
        source.addPage([612, 792]).setRotation(degrees(90));
        const original = Buffer.from(await source.save());
        const prepared = await addRecipientInitials(original, 'Abhishek Rai', 'right');
        const result = await PDFDocument.load(prepared);
        expect(result.getPageCount()).toBe(2);
        expect(result.getPage(0).getSize()).toEqual({ width: 612, height: 792 });
        expect(result.getPage(1).getRotation().angle).toBe(90);
        expect(prepared.equals(original)).toBe(false);
    });
});
