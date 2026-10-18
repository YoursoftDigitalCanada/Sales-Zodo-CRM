const mockChatCreate = jest.fn();
const mockGetInfo = jest.fn();
const mockGetText = jest.fn();
const mockDestroy = jest.fn();
const mockExtractRawText = jest.fn();
const mockConfig = { ai: { openaiApiKey: 'test-key', openaiModel: 'gpt-4o-mini' } };

jest.mock('../../src/config', () => ({ config: mockConfig }));
jest.mock('openai', () => ({
  __esModule: true,
  default: jest.fn().mockImplementation(() => ({ chat: { completions: { create: mockChatCreate } } })),
}));
jest.mock('pdf-parse', () => ({
  PDFParse: jest.fn().mockImplementation(() => ({ getInfo: mockGetInfo, getText: mockGetText, destroy: mockDestroy })),
}));
jest.mock('mammoth', () => ({ __esModule: true, default: { extractRawText: mockExtractRawText } }));

import { contractImportService } from '../../src/modules/contracts/contract-import.service';
import { sendableContractDesignSchema } from '../../src/modules/contracts/contract-design.schema';
import { MAX_CONTRACT_IMPORT_BYTES } from '../../src/modules/contracts/contract-import.middleware';

const validText = 'This agreement covers software implementation planning and weekly progress reports.';
const aiDraft = {
  design: {
    version: 1,
    theme: { accentColor: '#1d4ed8', fontFamily: 'helvetica', pageSize: 'A4', showLogo: true },
    sections: [{ id: 'scope', type: 'CLAUSE', title: 'Scope', body: validText, items: null }],
  },
  fields: {
    title: 'Implementation Agreement', kind: 'CONTRACTOR', value: 1500, currency: 'CAD',
    startDate: '2026-10-18', endDate: null,
  },
};

function file(name = 'agreement.txt', buffer = Buffer.from(validText), mimetype = 'text/plain') {
  return { originalname: name, buffer, mimetype } as Express.Multer.File;
}

function longPdfPages() {
  return Array.from({ length: 25 }, (_, index) => ({
    text: `Page ${index + 1} terms\n` + 'The contractor performs the described work under this agreement. '.repeat(29),
  }));
}

describe('contract import draft', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig.ai.openaiApiKey = 'test-key';
    mockGetInfo.mockResolvedValue({ total: 2 });
    mockGetText.mockResolvedValue({ text: validText });
    mockDestroy.mockResolvedValue(undefined);
    mockExtractRawText.mockResolvedValue({ value: validText, messages: [] });
    mockChatCreate.mockResolvedValue({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(aiDraft) } }] });
  });

  it('returns a review-only design and optional fields with no linked IDs or writes', async () => {
    const result = await contractImportService.importDraft('tenant-a', file());
    expect(result).toEqual({ data: {
      design: { ...aiDraft.design, sections: [{ ...aiDraft.design.sections[0], items: undefined }] },
      fields: { title: 'Implementation Agreement', kind: 'CONTRACTOR', value: 1500, currency: 'CAD', startDate: '2026-10-18' },
      warnings: expect.any(Array), reviewRequired: true, sourceFileName: 'agreement.txt',
    } });
    expect(result.data).not.toHaveProperty('id');
    expect(result.data.fields).not.toHaveProperty('clientId');
    expect(mockChatCreate).toHaveBeenCalledWith(expect.objectContaining({
      response_format: expect.objectContaining({ type: 'json_schema' }),
      messages: expect.arrayContaining([expect.objectContaining({ role: 'system', content: expect.stringContaining('untrusted data') })]),
    }));
  });

  it('rejects unsupported formats, spoofed types, and oversized files before AI', async () => {
    await expect(contractImportService.importDraft('tenant-a', file('contract.doc'))).rejects.toMatchObject({ statusCode: 400 });
    await expect(contractImportService.importDraft('tenant-a', file('contract.docx', Buffer.from(validText), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'))).rejects.toThrow('valid DOCX');
    await expect(contractImportService.importDraft('tenant-a', file('contract.pdf', Buffer.from(validText), 'application/pdf'))).rejects.toMatchObject({ statusCode: 400 });
    await expect(contractImportService.importDraft('tenant-a', file('contract.txt', Buffer.from(validText), 'image/png'))).rejects.toMatchObject({ statusCode: 400 });
    await expect(contractImportService.importDraft('tenant-a', file('large.txt', Buffer.alloc(MAX_CONTRACT_IMPORT_BYTES + 1)))).rejects.toMatchObject({ code: 'CONTRACT_FILE_TOO_LARGE' });
    expect(mockChatCreate).not.toHaveBeenCalled();
  });

  it('imports DOCX wording as an editable draft without accepting AI-authored clauses', async () => {
    mockChatCreate.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ fields: aiDraft.fields }) } }] });
    const buffer = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.from('word-document')]);
    const result = await contractImportService.importDraft('tenant-a', file('agreement.docx', buffer,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
    expect(mockExtractRawText).toHaveBeenCalledWith({ buffer });
    expect(result.data.design.sections.map((section) => section.body || '').join('\n')).toContain(validText);
    expect(result.data.sourceFileName).toBe('agreement.docx');
    expect(result.data.warnings).toEqual(expect.arrayContaining([expect.stringContaining('Word document')]));
    expect(mockChatCreate).toHaveBeenCalledWith(expect.objectContaining({
      response_format: expect.objectContaining({ json_schema: expect.objectContaining({ name: 'contract_import_fields' }) }),
    }));
  });

  it('rejects non-UTF-8, scanned PDFs, malformed/encrypted PDFs, and excessive pages', async () => {
    await expect(contractImportService.importDraft('tenant-a', file('bad.txt', Buffer.from([0xff, 0xfe])))).rejects.toThrow('valid UTF-8');
    mockGetText.mockResolvedValueOnce({ text: ' ' });
    await expect(contractImportService.importDraft('tenant-a', file('scan.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'))).rejects.toThrow('Scanned PDFs need OCR');
    mockGetInfo.mockRejectedValueOnce(new Error('PasswordException'));
    await expect(contractImportService.importDraft('tenant-a', file('locked.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'))).rejects.toThrow('malformed or encrypted');
    mockGetInfo.mockResolvedValueOnce({ total: 51 });
    await expect(contractImportService.importDraft('tenant-a', file('long.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'))).rejects.toThrow('50 pages or fewer');
    expect(mockDestroy).toHaveBeenCalledTimes(3);
    expect(mockChatCreate).not.toHaveBeenCalled();
  });

  it('uses AI formatting cues to arrange a 25-page PDF without changing extracted wording', async () => {
    const pages = longPdfPages();
    expect(pages.map((page) => page.text).join('\n').length).toBeGreaterThan(40_000);
    mockGetInfo.mockResolvedValueOnce({ total: pages.length });
    mockGetText.mockResolvedValueOnce({ pages, text: pages.map((page) => page.text).join('\n') });
    mockChatCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ fields: aiDraft.fields }) } }],
    });
    for (let start = 0; start < pages.length; start += 5) {
      mockChatCreate.mockResolvedValueOnce({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          pages: pages.slice(start, start + 5).map((_, index) => ({
            page: start + index + 1, headingLine: 1, paragraphBreakLine: null,
          })),
        }) } }],
      });
    }

    const result = await contractImportService.importDraft('tenant-a', file('agreement.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'));
    expect(result.data.design.sections.filter((section) => section.type === 'HEADING').map((section) => section.title))
      .toEqual(pages.map((_, index) => `Page ${index + 1} terms`));
    expect(result.data.design.sections.filter((section) => section.type === 'PARAGRAPH').map((section) => section.body))
      .toEqual(pages.map((page) => page.text.split('\n')[1].trim()));
    expect(result.data.design.sections.filter((section) => section.type === 'PAGE_BREAK')).toHaveLength(24);
    expect(sendableContractDesignSchema.safeParse(result.data.design).success).toBe(true);
    expect(result.data.design.sections.some((section) => section.type === 'PARAGRAPH' && !section.body?.trim())).toBe(false);
    expect(result.data.fields).toMatchObject({ title: 'Implementation Agreement', kind: 'CONTRACTOR' });
    expect(result.data.warnings).toEqual(expect.arrayContaining([expect.stringContaining('AI identified formatting cues')]));
    expect(mockChatCreate).toHaveBeenCalledWith(expect.objectContaining({
      response_format: expect.objectContaining({ json_schema: expect.objectContaining({ name: 'contract_import_fields' }) }),
    }));
    expect(mockChatCreate).toHaveBeenCalledWith(expect.objectContaining({
      response_format: expect.objectContaining({ json_schema: expect.objectContaining({ name: 'contract_import_layout' }) }),
    }));
  });

  it('preserves the exact extracted wording of a short PDF instead of accepting AI-authored sections', async () => {
    const pages = [
      { text: 'Services Agreement\nThe provider will deliver the listed services.' },
      { text: 'Payment Terms\nPayment is due after the work is accepted.' },
    ];
    mockGetInfo.mockResolvedValueOnce({ total: pages.length });
    mockGetText.mockResolvedValueOnce({ pages, text: pages.map((page) => page.text).join('\n') });
    mockChatCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ fields: aiDraft.fields }) } }],
    }).mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        pages: pages.map((_, index) => ({ page: index + 1, headingLine: 1, paragraphBreakLine: null })),
      }) } }],
    });

    const result = await contractImportService.importDraft('tenant-a', file('agreement.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'));
    expect(result.data.design.sections.filter((section) => section.type === 'HEADING').map((section) => section.title))
      .toEqual(['Services Agreement', 'Payment Terms']);
    expect(result.data.design.sections.filter((section) => section.type === 'PARAGRAPH').map((section) => section.body))
      .toEqual(['The provider will deliver the listed services.', 'Payment is due after the work is accepted.']);
    expect(result.data.design.sections.filter((section) => section.type === 'PAGE_BREAK')).toHaveLength(1);
    expect(sendableContractDesignSchema.safeParse(result.data.design).success).toBe(true);
    expect(mockChatCreate).toHaveBeenCalledWith(expect.objectContaining({
      response_format: expect.objectContaining({ json_schema: expect.objectContaining({ name: 'contract_import_fields' }) }),
    }));
    expect(mockChatCreate).not.toHaveBeenCalledWith(expect.objectContaining({
      response_format: expect.objectContaining({ json_schema: expect.objectContaining({ name: 'contract_import_draft' }) }),
    }));
  });

  it('keeps every PDF line when AI layout is invalid or a batch fails', async () => {
    const pages = longPdfPages();
    mockGetInfo.mockResolvedValue({ total: pages.length });
    mockGetText.mockResolvedValue({ pages, text: pages.map((page) => page.text).join('\n') });
    const fieldsResponse = { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ fields: aiDraft.fields }) } }] };
    mockChatCreate.mockResolvedValueOnce(fieldsResponse);
    for (let start = 0; start < pages.length; start += 5) {
      mockChatCreate.mockResolvedValueOnce({
        choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
          pages: pages.slice(start, start + 5).map((_, index) => ({
            page: start + index + 1, headingLine: 999, paragraphBreakLine: null,
          })),
        }) } }],
      });
    }
    const incomplete = await contractImportService.importDraft('tenant-a', file('agreement.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'));
    expect(incomplete.data.design.sections.filter((section) => section.type === 'CLAUSE').map((section) => section.body))
      .toEqual(pages.map((page) => page.text.trim()));
    expect(incomplete.data.warnings).toEqual(expect.arrayContaining([expect.stringContaining('could not safely arrange')]));

    mockChatCreate.mockResolvedValueOnce(fieldsResponse).mockRejectedValueOnce(new Error('layout unavailable'));
    for (let index = 1; index < 5; index++) mockChatCreate.mockRejectedValueOnce(new Error('layout unavailable'));
    const failed = await contractImportService.importDraft('tenant-a', file('agreement.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'));
    expect(failed.data.design.sections.filter((section) => section.type === 'CLAUSE')).toHaveLength(25);
    expect(failed.data.warnings).toEqual(expect.arrayContaining([expect.stringContaining('could not safely arrange')]));
  });

  it('uses available AI hints but still includes every line when other page batches fail', async () => {
    const pages = longPdfPages();
    mockGetInfo.mockResolvedValueOnce({ total: pages.length });
    mockGetText.mockResolvedValueOnce({ pages, text: pages.map((page) => page.text).join('\n') });
    mockChatCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ fields: aiDraft.fields }) } }],
    }).mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({
        pages: pages.slice(0, 5).map((_, index) => ({ page: index + 1, headingLine: 1, paragraphBreakLine: null })),
      }) } }],
    });
    for (let index = 1; index < 5; index++) mockChatCreate.mockRejectedValueOnce(new Error('layout unavailable'));

    const result = await contractImportService.importDraft('tenant-a', file('agreement.pdf', Buffer.from('%PDF-1.7'), 'application/pdf'));
    for (let index = 0; index < pages.length; index++) {
      const lines = result.data.design.sections
        .filter((section) => section.id.startsWith(`import-page-${index + 1}-`))
        .flatMap((section) => (section.title || section.body || '').split('\n'));
      expect(lines).toEqual(pages[index].text.trim().split('\n').map((line) => line.trim()));
    }
    expect(result.data.warnings).toEqual(expect.arrayContaining([expect.stringContaining('AI identified formatting cues')]));
  });

  it('preserves longer TXT input and rejects text beyond the supported limit before AI', async () => {
    const longText = 'Legal clause with terms and conditions. '.repeat(700);
    mockChatCreate.mockResolvedValueOnce({
      choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ fields: aiDraft.fields }) } }],
    });
    const result = await contractImportService.importDraft('tenant-a', file('long.txt', Buffer.from(longText)));
    expect(result.data.design.sections.filter((section) => section.type === 'CLAUSE').map((section) => section.body).join(' '))
      .toBe(longText.trim());
    mockChatCreate.mockClear();
    await expect(contractImportService.importDraft('tenant-a', file('too-long.txt', Buffer.from('Long contract text. '.repeat(4000)))))
      .rejects.toThrow('Contract text exceeds 60,000 characters');
    expect(mockChatCreate).not.toHaveBeenCalled();
  });

  it('clearly fails without configured AI, without fabricating a draft', async () => {
    mockConfig.ai.openaiApiKey = '';
    await expect(contractImportService.importDraft('tenant-a', file())).rejects.toMatchObject({ statusCode: 503 });
    expect(mockChatCreate).not.toHaveBeenCalled();
  });

  it('rejects provider failures and invalid or unsafe AI output', async () => {
    mockChatCreate.mockRejectedValueOnce(new Error('timeout'));
    await expect(contractImportService.importDraft('tenant-a', file())).rejects.toMatchObject({ statusCode: 503 });
    mockChatCreate.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: '{' } }] });
    await expect(contractImportService.importDraft('tenant-a', file())).rejects.toMatchObject({ code: 'CONTRACT_IMPORT_INVALID_OUTPUT' });
    mockChatCreate.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...aiDraft, fields: { ...aiDraft.fields, clientId: 'tenant-b-record' } }) } }] });
    await expect(contractImportService.importDraft('tenant-a', file())).rejects.toMatchObject({ code: 'CONTRACT_IMPORT_INVALID_OUTPUT' });
    mockChatCreate.mockResolvedValueOnce({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ ...aiDraft, design: { ...aiDraft.design, sections: [{ ...aiDraft.design.sections[0], body: '{{invalid.token}}' }] } }) } }] });
    await expect(contractImportService.importDraft('tenant-a', file())).rejects.toMatchObject({ code: 'CONTRACT_IMPORT_INVALID_OUTPUT' });
  });

  it('requires trusted tenant context and never takes it from uploaded data', async () => {
    await expect(contractImportService.importDraft('', file())).rejects.toMatchObject({ statusCode: 400 });
    expect(mockChatCreate).not.toHaveBeenCalled();
  });
});
