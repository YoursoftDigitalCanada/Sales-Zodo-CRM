const mockDb: any = {
  importSession: { findFirst: jest.fn(), update: jest.fn() },
  uploadedFile: { findFirst: jest.fn(), create: jest.fn(), update: jest.fn() },
  bookkeepingAccount: { findFirst: jest.fn(), create: jest.fn() },
  bookkeepingTransaction: { findFirst: jest.fn(), create: jest.fn() },
  rawTransaction: { findFirst: jest.fn(), createMany: jest.fn(), update: jest.fn() },
  $transaction: jest.fn(),
};
const mockAudit = { log: jest.fn() };

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/modules/accounting-engine/ai-brain/ai-categorization.service', () => ({ aiCategorizationService: {} }));
jest.mock('../../src/modules/accounting-engine/transfer-intelligence/transfer-matching.service', () => ({ transferMatchingService: {} }));
jest.mock('../../src/modules/accounting-engine/event-store/audit.service', () => ({ bookkeepingAuditService: mockAudit }));
jest.mock('../../src/modules/accounting-engine/ledger/bookkeeping.service', () => ({ bookkeepingService: {} }));

import { importSessionService } from '../../src/modules/accounting-engine/api/import-session.service';

const signed = [
  'Date,Description,Amount',
  '2026-09-01,Purchase,+12.00',
  '2026-09-02,Payment,-12.00',
].join('\n');
const columns = [
  'Date,Description,Debit,Credit,Balance',
  '2026-09-01,Withdrawal,12.00,,88.00',
  '2026-09-02,Deposit,,12.00,100.00',
].join('\n');

describe('ambiguous statement account and direction confirmation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.importSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', status: 'DRAFT' });
    mockDb.uploadedFile.findFirst.mockResolvedValue(null);
    mockDb.uploadedFile.create.mockImplementation(async ({ data }: any) => ({ id: 'file-1', ...data }));
    mockDb.importSession.update.mockResolvedValue({});
    mockDb.uploadedFile.update.mockResolvedValue({});
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValue(null);
    mockDb.rawTransaction.findFirst.mockResolvedValue(null);
    mockDb.rawTransaction.createMany.mockResolvedValue({ count: 1 });
    mockDb.$transaction.mockImplementation((work: (client: typeof mockDb) => Promise<unknown>) => work(mockDb));
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'bank-1', tenantId: 'tenant-1', type: 'ASSET', subtype: 'CHECKING',
      isBankAccount: true, isActive: true, currency: 'CAD',
    });
  });

  it('rejects UNKNOWN headers even with a selected account until the statement type is confirmed', async () => {
    await expect(importSessionService.uploadFile('session-1', 'tenant-1', columns, 'statement.csv', 'bank-1'))
      .rejects.toThrow('explicit bank or credit-card type confirmation');
    await expect(importSessionService.uploadFile('session-1', 'tenant-1', signed, 'statement.csv'))
      .rejects.toThrow('selected account');
    expect(mockDb.bookkeepingAccount.create).not.toHaveBeenCalled();
    expect(mockDb.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('rejects a statement with conflicting debit and credit values before any upload write', async () => {
    await expect(importSessionService.uploadFile(
      'session-1', 'tenant-1', [
        'Date,Description,Debit,Credit,Balance',
        '2026-09-01,Purchase,12.00,,88.00',
        '2026-09-02,Conflicting row,12.00,12.00,88.00',
      ].join('\n'), 'statement.csv', 'bank-1', undefined, { statementType: 'BANK' },
    )).rejects.toThrow('partial imports are not allowed');
    expect(mockDb.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('accepts UNKNOWN two-column bank data only with selected account and matching type', async () => {
    const { uploadedFile } = await importSessionService.uploadFile(
      'session-1', 'tenant-1', columns, 'statement.csv', 'bank-1', undefined,
      { statementType: 'BANK' },
    );
    expect(uploadedFile).toMatchObject({ provider: 'BANK', accountId: 'bank-1' });
    expect(uploadedFile.metadata).toMatchObject({
      detectedProvider: 'UNKNOWN', directionFormat: 'DEBIT_CREDIT_COLUMNS',
      accountConfirmed: true, statementTypeConfirmed: 'BANK', directionConfirmed: true,
    });
    expect(mockDb.bookkeepingAccount.create).not.toHaveBeenCalled();
  });

  it('stages signed bank data without direction permission until the inflow side is confirmed', async () => {
    const unconfirmed = await importSessionService.uploadFile(
      'session-1', 'tenant-1', signed, 'statement.csv', 'bank-1', undefined,
      { statementType: 'BANK' },
    );
    expect(unconfirmed.uploadedFile.metadata).toMatchObject({
      directionFormat: 'SIGNED_AMOUNT', directionConfirmed: false,
    });

    const confirmed = await importSessionService.uploadFile(
      'session-1', 'tenant-1', signed, 'statement.csv', 'bank-1', undefined,
      { statementType: 'BANK', bankInflowSide: 'DEBIT' },
    );
    expect(confirmed.uploadedFile.metadata).toMatchObject({
      directionConfirmed: true, bankInflowSide: 'DEBIT',
    });
  });

  it('requires card purchase direction for posting permission and rejects account/type conflicts', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'card-1', tenantId: 'tenant-1', type: 'LIABILITY', subtype: 'CREDIT_CARD',
      name: 'Credit Card', isSystem: false, isActive: true, currency: 'CAD',
    });
    const cardCsv = [
      'Account Type,Date,Description,Amount',
      'MasterCard,2026-09-01,Purchase,+12.00',
    ].join('\n');
    const unconfirmed = await importSessionService.uploadFile('session-1', 'tenant-1', cardCsv, 'statement.csv', 'card-1');
    expect(unconfirmed.uploadedFile.metadata).toMatchObject({ directionConfirmed: false });

    const confirmed = await importSessionService.uploadFile(
      'session-1', 'tenant-1', cardCsv, 'statement.csv', 'card-1', undefined,
      { statementType: 'CREDIT_CARD', cardPurchaseSide: 'CREDIT' },
    );
    expect(confirmed.uploadedFile.metadata).toMatchObject({
      accountConfirmed: true, statementTypeConfirmed: 'CREDIT_CARD',
      cardPurchaseSide: 'CREDIT', directionConfirmed: true,
    });

    mockDb.uploadedFile.create.mockClear();
    await expect(importSessionService.uploadFile(
      'session-1', 'tenant-1', cardCsv, 'statement.csv', 'card-1', undefined,
      { statementType: 'BANK' },
    )).rejects.toThrow('conflicts with the detected file type');
    expect(mockDb.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('accepts a generic two-column card only with explicit selected account, type, and purchase side', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValue({
      id: 'card-1', tenantId: 'tenant-1', type: 'LIABILITY', subtype: 'CREDIT_CARD',
      name: 'Credit Card', isSystem: false, isActive: true, currency: 'CAD',
    });
    const { uploadedFile } = await importSessionService.uploadFile(
      'session-1', 'tenant-1', columns, 'statement.csv', 'card-1', undefined,
      { statementType: 'CREDIT_CARD', cardPurchaseSide: 'DEBIT' },
    );
    expect(uploadedFile).toMatchObject({ provider: 'CREDIT_CARD', accountId: 'card-1' });
    expect(uploadedFile.metadata).toMatchObject({
      detectedProvider: 'UNKNOWN', directionFormat: 'DEBIT_CREDIT_COLUMNS',
      statementTypeConfirmed: 'CREDIT_CARD', cardPurchaseSide: 'DEBIT', directionConfirmed: true,
    });

    mockDb.uploadedFile.create.mockClear();
    await expect(importSessionService.uploadFile(
      'session-1', 'tenant-1', columns, 'statement.csv', 'card-1', undefined,
      { statementType: 'BANK' },
    )).rejects.toThrow('does not match');
    expect(mockDb.uploadedFile.create).not.toHaveBeenCalled();
  });

  it('holds a directionless legacy fingerprint for review rather than silently posting or skipping it', async () => {
    mockDb.bookkeepingTransaction.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'legacy-transaction' });
    const result = await importSessionService.uploadAndCreateRawTransactions(
      'session-1', 'tenant-1', [
        'Date,Description,Amount',
        '2026-09-28,Card payment,50.00',
      ].join('\n'), 'statement.csv', 'bank-1', undefined,
      { statementType: 'BANK', bankInflowSide: 'CREDIT' },
    );
    expect(mockDb.bookkeepingTransaction.findFirst).toHaveBeenCalledWith({
      where: { tenantId: 'tenant-1', hash: '83a3ef6168c3e6753a7aae13a198079b94dd668947fd98b5339040713db538b5' },
    });
    expect(mockDb.rawTransaction.createMany).toHaveBeenCalledWith({ data: [expect.objectContaining({
      duplicateScore: 90, duplicateMatchedBy: 'LEGACY_HASH', status: 'PENDING',
    })] });
    expect(result.duplicates).toBe(0);
    expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
  });

  it('keeps equal debit and credit distinct while skipping repeated debit rows within one file', async () => {
    await importSessionService.uploadAndCreateRawTransactions(
      'session-1', 'tenant-1', [
        'Date,Description,Debit,Credit',
        '2026-09-28,Correction,50,',
        '2026-09-28,Correction,,50',
        '2026-09-28,Correction,50,',
      ].join('\n'), 'statement.csv', 'bank-1', undefined,
      { statementType: 'BANK', bankInflowSide: 'CREDIT' },
    );
    const rows = mockDb.rawTransaction.createMany.mock.calls[0][0].data;
    expect(rows.map((row: any) => row.duplicateScore)).toEqual([0, 0, 100]);
    expect(rows[0].hash).not.toBe(rows[1].hash);
    expect(rows[0].hash).toBe(rows[2].hash);
  });

  it('stages file, rows, and counters inside one transaction and does not audit a failed upload', async () => {
    mockDb.rawTransaction.createMany.mockRejectedValueOnce(new Error('raw row write failed'));

    await expect(importSessionService.uploadAndCreateRawTransactions(
      'session-1', 'tenant-1', columns, 'statement.csv', 'bank-1', undefined,
      { statementType: 'BANK' },
    )).rejects.toThrow('raw row write failed');

    expect(mockDb.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      isolationLevel: 'Serializable', timeout: 30000,
    });
    expect(mockDb.uploadedFile.create).toHaveBeenCalled();
    expect(mockDb.rawTransaction.createMany).toHaveBeenCalled();
    expect(mockDb.uploadedFile.update).not.toHaveBeenCalled();
    expect(mockAudit.log).not.toHaveBeenCalled();
  });

  it('does not permit a review edit while the import is posting', async () => {
    mockDb.rawTransaction.findFirst.mockResolvedValue({ id: 'raw-1', status: 'NEEDS_REVIEW', manualOverrides: {} });
    mockDb.importSession.findFirst.mockResolvedValue({ id: 'session-1', tenantId: 'tenant-1', status: 'PROCESSING' });

    await expect(importSessionService.updateRawTransaction('session-1', 'raw-1', 'tenant-1', {
      category: 'Software', transactionType: 'EXPENSE',
    })).rejects.toThrow('Import session is closed');

    expect(mockDb.rawTransaction.update).not.toHaveBeenCalled();
    expect(mockAudit.log).not.toHaveBeenCalled();
  });

  it('stages a recognized processor upload for review without bank direction permission', async () => {
    mockDb.bookkeepingAccount.findFirst.mockResolvedValueOnce(null);
    mockDb.bookkeepingAccount.create.mockImplementation(async ({ data }: any) => ({
      id: 'processor-account', ...data, isActive: true,
    }));
    const { uploadedFile } = await importSessionService.uploadFile(
      'session-1', 'tenant-1', signed, 'stripe-export.csv',
    );
    expect(uploadedFile).toMatchObject({ provider: 'STRIPE', accountId: 'processor-account' });
    expect(uploadedFile.metadata).toMatchObject({
      detectedProvider: 'STRIPE', directionFormat: 'SIGNED_AMOUNT', directionConfirmed: false,
      postingHoldReason: expect.stringContaining('review-only'),
    });
  });

  it.each(['STRIPE', 'PAYPAL'] as const)(
    'keeps a confirmed %s processor upload review-only and reports the hold to the API caller',
    async (processor) => {
      const result = await importSessionService.uploadAndCreateRawTransactions(
        'session-1', 'tenant-1', signed, `${processor.toLowerCase()}-export.csv`, 'bank-1', undefined,
        { statementType: 'BANK', bankInflowSide: 'CREDIT' },
      );
      expect(result).toMatchObject({
        provider: processor,
        postingHoldReason: expect.stringContaining('cannot be auto-posted'),
      });
      expect(result.uploadedFile.metadata).toMatchObject({
        detectedProvider: processor, accountConfirmed: true, statementTypeConfirmed: 'BANK',
        bankInflowSide: 'CREDIT', directionConfirmed: true,
        postingHoldReason: result.postingHoldReason,
      });
      expect(mockDb.bookkeepingAccount.create).not.toHaveBeenCalled();
      expect(mockDb.rawTransaction.createMany).toHaveBeenCalled();
      expect(mockDb.bookkeepingTransaction.create).not.toHaveBeenCalled();
    },
  );
});
