import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { parseLeadImportFile } from '../../src/modules/leads/lead-import-file.service';

describe('lead import file parsing', () => {
  it('preserves quoted commas and line breaks in CSV cells', async () => {
    const result = await parseLeadImportFile({
      originalname: 'leads.csv',
      buffer: Buffer.from('Name,Company,Notes\n"Ava Patel","Roof, Inc","Asked for a demo\nnext week"\n'),
    });

    expect(result.format).toBe('csv');
    expect(result.headers).toEqual(['Name', 'Company', 'Notes']);
    expect(result.rows).toEqual([{ Name: 'Ava Patel', Company: 'Roof, Inc', Notes: 'Asked for a demo\nnext week' }]);
  });

  it('reads the first populated sheet of an Excel workbook', async () => {
    const workbook = new ExcelJS.Workbook();
    workbook.addWorksheet('Empty');
    const sheet = workbook.addWorksheet('Leads');
    sheet.addRow(['Full Name', 'Email', 'Company']);
    sheet.addRow(['Sam Lee', 'sam@example.com', 'Sam Roofing']);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());

    const result = await parseLeadImportFile({ originalname: 'leads.xlsx', buffer });

    expect(result.format).toBe('xlsx');
    expect(result.headers).toEqual(['Full Name', 'Email', 'Company']);
    expect(result.rows).toEqual([{ 'Full Name': 'Sam Lee', Email: 'sam@example.com', Company: 'Sam Roofing' }]);
  });

  it('rejects unsupported legacy Excel files rather than treating them as CSV', async () => {
    await expect(parseLeadImportFile({ originalname: 'leads.xls', buffer: Buffer.from('not an xlsx') }))
      .rejects.toThrow(/xlsx/i);
  });

  it('rejects malformed CSV with a client error', async () => {
    await expect(parseLeadImportFile({ originalname: 'leads.csv', buffer: Buffer.from('Name,Email\n"Unclosed,test@example.com') }))
      .rejects.toThrow(/CSV file could not be read/i);
  });

  it('rejects extra CSV values instead of silently dropping them', async () => {
    await expect(parseLeadImportFile({ originalname: 'leads.csv', buffer: Buffer.from('Name,Email\nSam,sam@example.com,unexpected') }))
      .rejects.toThrow(/more values/i);
  });

  it('rejects nested JSON values that cannot map to lead fields', async () => {
    await expect(parseLeadImportFile({ originalname: 'leads.json', buffer: Buffer.from('[{"Name":{"first":"Sam"}}]') }))
      .rejects.toThrow(/plain text/i);
  });

  it('reads both text and scanned PDF pages', async () => {
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const textPage = pdf.addPage([612, 792]);
    textPage.drawText('Name: Sam Lee. Company: Sam Roofing. Email: sam@example.com. Phone: 4165551234.', { x: 40, y: 700, font, size: 12 });
    pdf.addPage([612, 792]);
    const result = await parseLeadImportFile({ originalname: 'leads.pdf', buffer: Buffer.from(await pdf.save()) });
    expect(result.pages).toHaveLength(2);
    expect(result.pages?.[0].text).toContain('Sam Lee');
    expect(result.pages?.[0].imageUrl).toBeUndefined();
    expect(result.pages?.[1].imageUrl).toMatch(/^data:image\//);
  });

  it('rejects an Excel workbook above the row limit', async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Leads');
    sheet.addRow(['Name']);
    for (let index = 0; index < 1001; index += 1) sheet.addRow([`Lead ${index}`]);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    await expect(parseLeadImportFile({ originalname: 'leads.xlsx', buffer })).rejects.toThrow(/at most 1000/i);
  });
});
