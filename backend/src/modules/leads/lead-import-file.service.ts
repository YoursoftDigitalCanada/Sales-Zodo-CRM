import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { DOMParser } from '@xmldom/xmldom';
import path from 'path';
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
  headerRowNumber?: number;
};

const cellText = (value: unknown): string => String(value ?? '').trim();

const knownHeaders = new Set([
  'name', 'fullname', 'publiccontact', 'firstname', 'lastname', 'email', 'emailaddress',
  'phone', 'phonenumber', 'phonenumbers', 'company', 'companyname', 'business',
  'organization', 'address', 'businesscategorycategories', 'industry', 'website',
  'source', 'leadsource', 'status', 'notes',
]);

function spreadsheetHeaderIndex(grid: string[][]): number {
  let bestIndex = 0;
  let bestScore = 0;
  for (let index = 0; index < Math.min(grid.length, 20); index++) {
    const labels = grid[index].map((value) => cellText(value).toLowerCase().replace(/[^a-z0-9]/g, ''));
    const score = labels.filter((label) => knownHeaders.has(label)).length;
    if (score > bestScore && labels.filter(Boolean).length >= 2) {
      bestIndex = index;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? bestIndex : 0;
}

function xmlChildren(node: Node, name: string): Element[] {
  return Array.from(node.childNodes).filter((child): child is Element => child.nodeType === 1 && (child as Element).localName === name);
}

function readXml(xml: string): Document {
  let invalid = false;
  const document = new DOMParser({ errorHandler: { warning: () => {}, error: () => { invalid = true; }, fatalError: () => { invalid = true; } } }).parseFromString(xml, 'application/xml');
  if (invalid || !document?.documentElement) throw new Error('Invalid workbook XML');
  return document;
}

async function namespacedXlsxGrid(buffer: Buffer): Promise<string[][]> {
  const zip = await JSZip.loadAsync(buffer, { checkCRC32: true });
  const read = async (name: string): Promise<Document | null> => {
    const entry = zip.file(name);
    if (!entry) return null;
    const xml = await entry.async('string');
    if (xml.length > 8 * 1024 * 1024) throw new Error('Workbook sheet is too large');
    return readXml(xml);
  };
  const workbook = await read('xl/workbook.xml');
  const relationships = await read('xl/_rels/workbook.xml.rels');
  if (!workbook || !relationships) throw new Error('Workbook structure is missing');
  const sheets = xmlChildren(workbook.documentElement, 'sheets');
  const sheet = sheets.flatMap((node) => xmlChildren(node, 'sheet'))[0];
  const relationId = sheet?.getAttribute('r:id') || sheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const relationship = xmlChildren(relationships.documentElement, 'Relationship').find((node) => node.getAttribute('Id') === relationId);
  const target = relationship?.getAttribute('Target');
  if (!target) throw new Error('Worksheet relationship is missing');
  const sheetPath = path.posix.normalize(target.startsWith('/') ? target.slice(1) : path.posix.join('xl', target));
  if (!sheetPath.startsWith('xl/')) throw new Error('Invalid worksheet path');
  const sheetXml = await read(sheetPath);
  if (!sheetXml) throw new Error('Worksheet is missing');
  const sharedXml = await read('xl/sharedStrings.xml');
  const shared = sharedXml ? xmlChildren(sharedXml.documentElement, 'si').map((node) => node.textContent || '') : [];
  const sheetData = xmlChildren(sheetXml.documentElement, 'sheetData')[0];
  const rows = sheetData ? xmlChildren(sheetData, 'row') : [];
  if (rows.length > MAX_LEAD_IMPORT_ROWS + 20) throw new Error('Too many worksheet rows');
  const grid: string[][] = [];
  for (const row of rows) {
    const rowNumber = Number(row.getAttribute('r'));
    if (rowNumber > grid.length && rowNumber <= MAX_LEAD_IMPORT_ROWS + 20) {
      while (grid.length < rowNumber - 1) grid.push([]);
    }
    const values: string[] = [];
    for (const cell of xmlChildren(row, 'c')) {
      const reference = cell.getAttribute('r') || '';
      const letters = /^[A-Z]+/i.exec(reference)?.[0]?.toUpperCase();
      if (!letters) continue;
      const column = [...letters].reduce((value, letter) => value * 26 + letter.charCodeAt(0) - 64, 0) - 1;
      if (column >= 200) throw new Error('Too many worksheet columns');
      const raw = xmlChildren(cell, 'v')[0]?.textContent || '';
      values[column] = cell.getAttribute('t') === 's' ? shared[Number(raw)] || ''
        : cell.getAttribute('t') === 'inlineStr' ? xmlChildren(cell, 'is')[0]?.textContent || '' : raw;
    }
    grid.push(Array.from({ length: values.length }, (_, index) => values[index] || ''));
  }
  return grid;
}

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
    let grid: string[][];
    try {
      await workbook.xlsx.load(file.buffer as never);
      const sheet = workbook.worksheets.find((worksheet) => worksheet.actualRowCount > 0);
      if (!sheet) throw new BadRequestError('The XLSX workbook has no populated sheet.', 'LEAD_IMPORT_EMPTY');
      grid = [];
      sheet.eachRow({ includeEmpty: false }, (row) => {
        if (grid.length > MAX_LEAD_IMPORT_ROWS + 20) return;
        if (row.number <= MAX_LEAD_IMPORT_ROWS + 20) {
          while (grid.length < row.number - 1) grid.push([]);
        }
        grid.push(Array.from({ length: row.cellCount }, (_, index) => row.getCell(index + 1).text));
      });
    } catch {
      try {
        grid = await namespacedXlsxGrid(file.buffer);
      } catch {
        throw new BadRequestError('The XLSX workbook could not be read.', 'LEAD_IMPORT_INVALID_XLSX');
      }
    }
    const headerIndex = spreadsheetHeaderIndex(grid);
    return { ...rowsFromGrid(grid.slice(headerIndex), 'xlsx'), headerRowNumber: headerIndex + 1 };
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
