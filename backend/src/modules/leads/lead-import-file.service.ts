import ExcelJS from 'exceljs';
import { parse } from 'csv-parse/sync';
import { PDFParse } from 'pdf-parse';
import { BadRequestError } from '../../common/errors/HttpErrors';

export const MAX_LEAD_IMPORT_BYTES = 10 * 1024 * 1024;
export const MAX_LEAD_IMPORT_ROWS = 1000;
export const MAX_LEAD_IMPORT_PAGES = 10;

type ImportFormat = 'csv' | 'json' | 'xlsx' | 'pdf';

export type ParsedLeadFile = {
  format: ImportFormat;
  headers: string[];
  rows: Record<string, string>[];
  pages?: Array<{ number: number; text: string; imageUrl?: string }>;
};

const cellText = (value: unknown): string => String(value ?? '').trim();

function rowsFromGrid(grid: string[][], format: ImportFormat): ParsedLeadFile {
  const [headerRow, ...dataRows] = grid;
  const headers = (headerRow || []).map(cellText);
  if (!headers.length || headers.some((header) => !header)) {
    throw new BadRequestError('The file needs a complete header row.', 'LEAD_IMPORT_HEADERS_REQUIRED');
  }
  if (new Set(headers.map((header) => header.toLowerCase())).size !== headers.length) {
    throw new BadRequestError('Column names must be unique.', 'LEAD_IMPORT_DUPLICATE_HEADERS');
  }
  if (dataRows.some((row) => row.length > headers.length)) {
    throw new BadRequestError('A row has more values than the header row has columns.', 'LEAD_IMPORT_EXTRA_COLUMNS');
  }
  const nonblankRows = dataRows.filter((row) => row.some((value) => cellText(value)));
  if (!nonblankRows.length) {
    throw new BadRequestError('No lead rows were found.', 'LEAD_IMPORT_EMPTY');
  }
  if (nonblankRows.length > MAX_LEAD_IMPORT_ROWS) {
    throw new BadRequestError(`Import at most ${MAX_LEAD_IMPORT_ROWS} leads at once.`, 'LEAD_IMPORT_TOO_MANY_ROWS');
  }
  return {
    format,
    headers,
    rows: nonblankRows.map((row) => Object.fromEntries(headers.map((header, index) => [header, cellText(row[index])]))),
  };
}

export async function parseLeadImportFile(file: { originalname: string; buffer: Buffer }): Promise<ParsedLeadFile> {
  const extension = file.originalname.toLowerCase().split('.').pop();
  if (!file.buffer.length || file.buffer.length > MAX_LEAD_IMPORT_BYTES) {
    throw new BadRequestError('Lead import files must be between 1 byte and 10 MB.', 'LEAD_IMPORT_FILE_SIZE');
  }

  if (extension === 'csv') {
    let grid: string[][];
    try {
      grid = parse(file.buffer.toString('utf8'), {
        bom: true,
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
      }) as string[][];
    } catch {
      throw new BadRequestError('The CSV file could not be read. Check its quotes and delimiters.', 'LEAD_IMPORT_INVALID_CSV');
    }
    return rowsFromGrid(grid, 'csv');
  }

  if (extension === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(file.buffer.toString('utf8'));
    } catch {
      throw new BadRequestError('The JSON file is invalid.', 'LEAD_IMPORT_INVALID_JSON');
    }
    if (!Array.isArray(parsed) || parsed.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
      throw new BadRequestError('JSON imports need an array of lead objects.', 'LEAD_IMPORT_INVALID_JSON');
    }
    if (parsed.some((row) => Object.values(row as Record<string, unknown>).some(
      (value) => value !== null && !['string', 'number', 'boolean'].includes(typeof value),
    ))) {
      throw new BadRequestError('JSON lead fields must contain plain text, numbers, or booleans.', 'LEAD_IMPORT_NESTED_JSON');
    }
    const headers = [...new Set(parsed.flatMap((row) => Object.keys(row as Record<string, unknown>)))];
    return rowsFromGrid([headers, ...parsed.map((row) => headers.map((header) => cellText((row as Record<string, unknown>)[header])))], 'json');
  }

  if (extension === 'xlsx') {
    if (file.buffer.subarray(0, 4).toString('hex') !== '504b0304') {
      throw new BadRequestError('This is not a valid XLSX workbook.', 'LEAD_IMPORT_INVALID_XLSX');
    }
    const workbook = new ExcelJS.Workbook();
    try {
      await workbook.xlsx.load(file.buffer as never);
    } catch {
      throw new BadRequestError('The XLSX workbook could not be read.', 'LEAD_IMPORT_INVALID_XLSX');
    }
    const sheet = workbook.worksheets.find((worksheet) => worksheet.actualRowCount > 0);
    if (!sheet) throw new BadRequestError('The XLSX workbook has no populated sheet.', 'LEAD_IMPORT_EMPTY');
    const grid: string[][] = [];
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (grid.length > MAX_LEAD_IMPORT_ROWS + 1) return;
      const values = Array.from({ length: row.cellCount }, (_, index) => row.getCell(index + 1).text);
      grid.push(values);
    });
    return rowsFromGrid(grid, 'xlsx');
  }

  if (extension === 'pdf') {
    if (!file.buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      throw new BadRequestError('This is not a valid PDF.', 'LEAD_IMPORT_INVALID_PDF');
    }
    const parser = new PDFParse({ data: new Uint8Array(file.buffer) });
    try {
      const info = await parser.getInfo();
      if (info.total > MAX_LEAD_IMPORT_PAGES) {
        throw new BadRequestError(`PDF imports are limited to ${MAX_LEAD_IMPORT_PAGES} pages.`, 'LEAD_IMPORT_TOO_MANY_PAGES');
      }
      const textResult = await parser.getText();
      const pages: NonNullable<ParsedLeadFile['pages']> = [];
      for (const page of textResult.pages) {
        const text = page.text.trim();
        if (text.length > 12000) {
          throw new BadRequestError(`PDF page ${page.num} has too much text for one import. Split it into smaller files.`, 'LEAD_IMPORT_PDF_PAGE_TOO_DENSE');
        }
        if (text.length >= 50) {
          pages.push({ number: page.num, text });
        } else {
          const screenshot = await parser.getScreenshot({ partial: [page.num], desiredWidth: 1400, imageBuffer: false });
          pages.push({ number: page.num, text, imageUrl: screenshot.pages[0]?.dataUrl });
        }
      }
      return { format: 'pdf', headers: [], rows: [], pages };
    } catch (error) {
      if (error instanceof BadRequestError) throw error;
      throw new BadRequestError('The PDF could not be read.', 'LEAD_IMPORT_INVALID_PDF');
    } finally {
      await parser.destroy();
    }
  }

  throw new BadRequestError('Use CSV, JSON, XLSX, or PDF. Save legacy XLS files as XLSX first.', 'LEAD_IMPORT_UNSUPPORTED_FILE');
}
