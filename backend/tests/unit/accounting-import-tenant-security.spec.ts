const mockPrisma = {
  importSession: { findFirst: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
  uploadedFile: { findFirst: jest.fn(), create: jest.fn() },
  bookkeepingAccount: { findFirst: jest.fn(), create: jest.fn() },
  rawTransaction: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  bookkeepingTransaction: {
    findFirst: jest.fn(),
    update: jest.fn(),
  },
  transferMatch: {
    findFirst: jest.fn(),
    create: jest.fn(),
    aggregate: jest.fn(),
  },
  $transaction: jest.fn(),
};
const mockCsvParser = { parse: jest.fn() };

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/accounting-engine/api/csv-parser.service', () => ({ csvParserService: mockCsvParser }));
jest.mock('../../src/modules/accounting-engine/ai-brain/ai-categorization.service', () => ({
  aiCategorizationService: {},
}));
jest.mock('../../src/modules/accounting-engine/event-store/audit.service', () => ({
  bookkeepingAuditService: { log: jest.fn() },
}));
jest.mock('../../src/modules/accounting-engine/ledger/bookkeeping.service', () => ({
  bookkeepingService: {},
}));

import { importSessionService } from '../../src/modules/accounting-engine/api/import-session.service';
import { transferMatchingService } from '../../src/modules/accounting-engine/transfer-intelligence/transfer-matching.service';

describe('QA-20260928-agent5 accounting import tenant isolation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.importSession.findFirst.mockResolvedValue({ id: 'session-a', tenantId: 'tenant-a', status: 'DRAFT' });
    mockPrisma.importSession.update.mockResolvedValue({});
    mockPrisma.importSession.updateMany.mockResolvedValue({ count: 1 });
    mockPrisma.uploadedFile.findFirst.mockResolvedValue(null);
    mockPrisma.uploadedFile.create.mockResolvedValue({ id: 'upload-a', tenantId: 'tenant-a' });
    mockCsvParser.parse.mockReturnValue({ provider: 'CREDIT_CARD', headers: ['Date', 'Amount'], normalized: [
      { date: '2026-09-28', amount: 40, currency: 'CAD', type: 'DEBIT' },
    ] });
    mockPrisma.rawTransaction.update.mockResolvedValue({ id: 'raw-a' });
    mockPrisma.bookkeepingTransaction.update.mockResolvedValue({});
    mockPrisma.transferMatch.aggregate.mockResolvedValue({ _sum: { matchedAmount: 25 } });
    mockPrisma.$transaction.mockImplementation((operations: Promise<unknown>[]) => Promise.all(operations));
  });

  it('rejects a selected statement account from another tenant before storing the upload', async () => {
    mockPrisma.bookkeepingAccount.findFirst.mockResolvedValue(null);
    await expect(importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'card.csv', 'foreign-card'))
      .rejects.toThrow('unavailable for this tenant');
    expect(mockPrisma.bookkeepingAccount.findFirst).toHaveBeenCalledWith({
      where: { id: 'foreign-card', tenantId: 'tenant-a', isActive: true },
    });
    expect(mockPrisma.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('rejects an asset account for a credit-card statement', async () => {
    mockPrisma.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'bank', tenantId: 'tenant-a', type: 'ASSET', isActive: true, isBankAccount: true, currency: 'CAD',
    });
    await expect(importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'card.csv', 'bank'))
      .rejects.toThrow('does not match');
    expect(mockPrisma.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('rejects a selected card account in the wrong currency', async () => {
    mockPrisma.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'card', tenantId: 'tenant-a', type: 'LIABILITY', name: 'Business Visa', subtype: 'CREDIT_CARD',
      isActive: true, isSystem: false, currency: 'USD',
    });
    await expect(importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'card.csv', 'card'))
      .rejects.toThrow('currency does not match');
    expect(mockPrisma.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('rejects mixed-currency statements before resolving an account', async () => {
    mockCsvParser.parse.mockReturnValue({ provider: 'BANK', normalized: [
      { date: '2026-09-28', amount: 40, currency: 'CAD' },
      { date: '2026-09-29', amount: 20, currency: 'USD' },
    ] });
    await expect(importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'mixed.csv', 'bank'))
      .rejects.toThrow('mixed currencies');
    expect(mockPrisma.bookkeepingAccount.findFirst).not.toHaveBeenCalled();
    expect(mockPrisma.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('rejects mixed account numbers and a mismatched selected account before storing the upload', async () => {
    mockCsvParser.parse.mockReturnValueOnce({ provider: 'BANK', normalized: [
      { date: '2026-09-28', amount: 40, currency: 'CAD', accountNumber: '1111', type: 'DEBIT' },
      { date: '2026-09-29', amount: 20, currency: 'CAD', accountNumber: '2222', type: 'CREDIT' },
    ] });
    await expect(importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'mixed.csv', 'bank'))
      .rejects.toThrow('multiple account numbers');
    expect(mockPrisma.uploadedFile.create).not.toHaveBeenCalled();

    mockCsvParser.parse.mockReturnValueOnce({ provider: 'BANK', normalized: [
      { date: '2026-09-28', amount: 40, currency: 'CAD', accountNumber: '2222', type: 'DEBIT' },
    ] });
    mockPrisma.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'bank', tenantId: 'tenant-a', type: 'ASSET', isActive: true,
      isBankAccount: true, accountNumberLast4: '1111', currency: 'CAD',
    });
    await expect(importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'mismatch.csv', 'bank'))
      .rejects.toThrow('does not match the selected account');
    expect(mockPrisma.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('does not reopen a cancelled import session', async () => {
    mockPrisma.importSession.findFirst.mockResolvedValue({ id: 'session-a', tenantId: 'tenant-a', status: 'CANCELLED' });
    await expect(importSessionService.processSession('session-a', 'tenant-a'))
      .rejects.toThrow('Import session is closed');
    await expect(importSessionService.finalizeSession('session-a', 'tenant-a'))
      .rejects.toThrow('Cannot finalize a cancelled session');
    expect(mockPrisma.importSession.updateMany).not.toHaveBeenCalled();
  });

  it('allows only one processing worker to claim a review session', async () => {
    mockPrisma.importSession.findFirst.mockResolvedValue({ id: 'session-a', tenantId: 'tenant-a', status: 'REVIEW' });
    mockPrisma.importSession.updateMany.mockResolvedValue({ count: 0 });
    await expect(importSessionService.processSession('session-a', 'tenant-a'))
      .rejects.toThrow('changed while processing');
    expect(mockPrisma.importSession.updateMany).toHaveBeenCalledWith({
      where: { id: 'session-a', tenantId: 'tenant-a', status: { in: ['DRAFT', 'REVIEW'] } },
      data: { status: 'PROCESSING' },
    });
  });

  it('accepts a tenant-owned card account with matching currency', async () => {
    mockPrisma.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'card', tenantId: 'tenant-a', type: 'LIABILITY', name: 'Business Visa', subtype: 'CREDIT_CARD',
      isActive: true, isSystem: false, currency: 'CAD',
    });
    await importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'card.csv', 'card');
    expect(mockPrisma.uploadedFile.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 'tenant-a', sessionId: 'session-a', accountId: 'card', provider: 'CREDIT_CARD',
    }) });
  });

  it('creates a detected card account in the statement currency', async () => {
    mockCsvParser.parse.mockReturnValue({ provider: 'CREDIT_CARD', headers: ['Date', 'Amount'], normalized: [
      { date: '2026-09-28', amount: 40, currency: 'USD', type: 'DEBIT' },
    ] });
    mockPrisma.bookkeepingAccount.findFirst.mockResolvedValue(null);
    mockPrisma.bookkeepingAccount.create.mockImplementation(async ({ data }) => ({
      id: 'new-card', ...data, isActive: true,
    }));
    await importSessionService.uploadFile('session-a', 'tenant-a', 'csv', 'card.csv');
    expect(mockPrisma.bookkeepingAccount.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 'tenant-a', type: 'LIABILITY', subtype: 'CREDIT_CARD', currency: 'USD',
    }) });
    expect(mockPrisma.uploadedFile.create).toHaveBeenCalledWith({ data: expect.objectContaining({ accountId: 'new-card' }) });
  });

  it('scopes raw transaction edits to both tenant and import session', async () => {
    mockPrisma.rawTransaction.findFirst.mockResolvedValue(null);

    await expect(importSessionService.updateRawTransaction(
      'session-a',
      'raw-a',
      'tenant-a',
      { category: 'Software' },
    )).rejects.toThrow('Raw transaction not found');

    expect(mockPrisma.rawTransaction.findFirst).toHaveBeenCalledWith({
      where: { id: 'raw-a', sessionId: 'session-a', tenantId: 'tenant-a' },
    });
    expect(mockPrisma.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('rejects edits to an unposted row in a finalized session', async () => {
    mockPrisma.rawTransaction.findFirst.mockResolvedValue({
      id: 'raw-a', status: 'NEEDS_REVIEW', manualOverrides: {},
    });
    mockPrisma.importSession.findFirst.mockResolvedValue({
      id: 'session-a', tenantId: 'tenant-a', status: 'FINALIZED',
    });

    await expect(importSessionService.updateRawTransaction('session-a', 'raw-a', 'tenant-a', {
      category: 'Software',
    })).rejects.toThrow('Import session is closed');
    expect(mockPrisma.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('clears an obsolete validation warning when the tenant reviews a row', async () => {
    mockPrisma.rawTransaction.findFirst.mockResolvedValue({
      id: 'raw-a', status: 'NEEDS_REVIEW', manualOverrides: {}, validationStatus: ['Uncategorized'],
    });
    await importSessionService.updateRawTransaction('session-a', 'raw-a', 'tenant-a', {
      category: 'Software',
    });
    expect(mockPrisma.rawTransaction.update).toHaveBeenCalledWith({
      where: { id: 'raw-a' },
      data: expect.objectContaining({ status: 'CATEGORIZED', requiresReview: false, validationStatus: [] }),
    });
  });

  it('rejects a manual match when either transaction is outside the tenant session', async () => {
    mockPrisma.rawTransaction.findFirst
      .mockResolvedValueOnce({ id: 'raw-a', tenantId: 'tenant-a', sessionId: 'session-a' })
      .mockResolvedValueOnce(null);

    await expect(transferMatchingService.confirmMatch(
      'session-a',
      'raw-a',
      'raw-other-tenant',
      'tenant-a',
    )).rejects.toThrow('Transfer match transactions not found');

    expect(mockPrisma.rawTransaction.findFirst).toHaveBeenNthCalledWith(2, {
      where: { id: 'raw-other-tenant', tenantId: 'tenant-a', sessionId: 'session-a' },
    });
    expect(mockPrisma.transferMatch.create).not.toHaveBeenCalled();
    expect(mockPrisma.rawTransaction.update).not.toHaveBeenCalled();
  });

  it('does not duplicate an existing tenant-scoped transfer match', async () => {
    mockPrisma.rawTransaction.findFirst
      .mockResolvedValueOnce({ id: 'raw-a', tenantId: 'tenant-a', sessionId: 'session-a' })
      .mockResolvedValueOnce({ id: 'raw-b', tenantId: 'tenant-a', sessionId: 'session-a' });
    mockPrisma.bookkeepingTransaction.findFirst
      .mockResolvedValueOnce({ id: 'bt-a', tenantId: 'tenant-a', amount: 25 })
      .mockResolvedValueOnce({ id: 'bt-b', tenantId: 'tenant-a', amount: 25 });
    mockPrisma.transferMatch.findFirst.mockResolvedValue({ id: 'match-existing' });

    await transferMatchingService.confirmMatch('session-a', 'raw-a', 'raw-b', 'tenant-a');

    expect(mockPrisma.transferMatch.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a', status: 'ACTIVE' }),
    }));
    expect(mockPrisma.transferMatch.create).not.toHaveBeenCalled();
    expect(mockPrisma.rawTransaction.update).toHaveBeenCalledTimes(2);
  });
});
