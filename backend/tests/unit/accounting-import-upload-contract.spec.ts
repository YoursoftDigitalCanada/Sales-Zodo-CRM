const mockUpload = jest.fn();
jest.mock('../../src/modules/accounting-engine/api/import-session.service', () => ({
  importSessionService: { uploadAndCreateRawTransactions: mockUpload },
}));
jest.mock('../../src/modules/accounting-engine/transfer-intelligence/transfer-matching.service', () => ({
  transferMatchingService: {},
}));
jest.mock('../../src/modules/accounting-engine/event-store/audit.service', () => ({
  bookkeepingAuditService: {},
}));
jest.mock('../../src/modules/accounting-engine/api/statement-export.service', () => ({
  statementExportService: {},
}));

import { validate } from '../../src/common/middleware/validate.middleware';
import { importSessionController } from '../../src/modules/accounting-engine/api/import-session.controller';
import { uploadFileSchema } from '../../src/modules/accounting-engine/api/import-session.validators';

const accountId = '6f4837e6-1496-4bb2-9b35-4ea8584a7a85';

describe('statement upload HTTP confirmation contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUpload.mockResolvedValue({ uploadedFile: { id: 'file-1' }, provider: 'CREDIT_CARD' });
  });

  it('passes validated account, type, and direction without silent stripping', async () => {
    const request: any = {
      context: { tenantId: 'tenant-1' }, user: { userId: 'reviewer-1' },
      params: { sessionId: 'session-1' }, query: {},
      body: { fileContent: 'Date,Description,Amount\n2026-09-01,Purchase,12.00',
        fileName: 'statement.csv', accountId, statementType: 'CREDIT_CARD', cardPurchaseSide: 'CREDIT' },
    };
    const response: any = { json: jest.fn() };
    const next = jest.fn();

    await validate(uploadFileSchema)(request, response, next);
    expect(next).toHaveBeenCalledWith();
    await importSessionController.uploadFile(request, response, next);
    expect(mockUpload).toHaveBeenCalledWith(
      'session-1', 'tenant-1', request.body.fileContent, 'statement.csv', accountId, 'reviewer-1',
      { statementType: 'CREDIT_CARD', bankInflowSide: undefined, cardPurchaseSide: 'CREDIT' },
    );
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
  });

  it.each([
    [{ statementType: 'BANK' }, 'accountId'],
    [{ accountId, bankInflowSide: 'CREDIT' }, 'statementType'],
    [{ accountId, statementType: 'BANK', cardPurchaseSide: 'CREDIT' }, 'cardPurchaseSide'],
    [{ accountId, statementType: 'CREDIT_CARD', bankInflowSide: 'DEBIT' }, 'bankInflowSide'],
    [{ accountId, statementType: 'BANK', inflowSide: 'CREDIT' }, ''],
  ])('rejects incomplete or misspelled confirmation fields', (fields, path) => {
    const parsed = uploadFileSchema.safeParse({ body: {
      fileContent: 'Date,Description,Amount\n2026-09-01,Purchase,12.00', fileName: 'statement.csv', ...fields,
    } });
    expect(parsed.success).toBe(false);
    if (!parsed.success && path) expect(parsed.error.issues.some((issue) => issue.path.includes(path))).toBe(true);
  });
});
