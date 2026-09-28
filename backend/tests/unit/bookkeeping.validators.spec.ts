import {
  createAccountSchema,
  createJournalEntrySchema,
  createTransactionSchema,
  createVendorSchema,
  listQuerySchema,
  reportQuerySchema,
  updateReconciliationSchema,
} from '../../src/modules/accounting-engine/api/bookkeeping.validators';
import { importBookkeepingPayloadSchema } from '../../src/modules/accounting-engine/api/bookkeeping.import.dto';

describe('bookkeeping.validators', () => {
  it('rejects reconciliation status changes through the edit endpoint', () => {
    expect(() => updateReconciliationSchema.parse({ body: { status: 'RECONCILED' } })).toThrow();
  });

  it('accepts normal Sales CRM vendor details', () => {
    const result = createVendorSchema.parse({
      body: {
        name: 'Test',
        email: 'saintlucifer00210@gmail.com',
        phone: '+1 203 940 3049',
        website: 'www.zodo.ca',
        taxId: '123456778nk',
      },
    });

    expect(result.body).toMatchObject({
      name: 'Test',
      email: 'saintlucifer00210@gmail.com',
      phone: '+1 203 940 3049',
      website: 'www.zodo.ca',
      taxId: '123456778nk',
    });
  });

  it('turns blank optional vendor fields into null', () => {
    const result = createVendorSchema.parse({
      body: {
        name: 'Blank Optional Fields',
        email: '',
        phone: '   ',
        website: '',
        taxId: '',
      },
    });

    expect(result.body).toMatchObject({
      email: null,
      phone: null,
      website: null,
      taxId: null,
    });
  });

  it('rejects impossible dates and unapproved sort fields', () => {
    expect(reportQuerySchema.safeParse({ query: { dateFrom: '2026-02-31' } }).success).toBe(false);
    expect(listQuerySchema.safeParse({ query: { sortBy: 'tenantId' } }).success).toBe(false);
    expect(listQuerySchema.safeParse({ query: { accountId: 'not-a-uuid' } }).success).toBe(false);
  });

  it('rejects impossible CSV import dates instead of rolling them into another month', () => {
    const payload = {
      body: {
        transactions: [{
          description: 'Imported payment', amount: 25, type: 'INCOME',
          accountId: 'cash-account', transactionDate: '2026-02-31',
        }],
      },
    };
    expect(importBookkeepingPayloadSchema.safeParse(payload).success).toBe(false);
    payload.body.transactions[0].transactionDate = '2026-02-31T00:00:00.000Z';
    expect(importBookkeepingPayloadSchema.safeParse(payload).success).toBe(false);
    payload.body.transactions[0].transactionDate = '2026-02-28';
    expect(importBookkeepingPayloadSchema.safeParse(payload).success).toBe(true);
  });

  it('QA-20260928-agent5 treats blank legacy filters as omitted while preserving strict nonblank validation', () => {
    const list = listQuerySchema.parse({
      query: { search: '', dateFrom: '', dateTo: '', accountId: '', categoryId: '', vendorId: '', limit: '5000' },
    });
    const report = reportQuerySchema.parse({ query: { dateFrom: '', dateTo: '', accountId: '' } });

    expect(list.query).toEqual(expect.objectContaining({ limit: 5000 }));
    expect(list.query.dateFrom).toBeUndefined();
    expect(list.query.accountId).toBeUndefined();
    expect(report.query).toEqual({});
    expect(reportQuerySchema.safeParse({ query: { accountId: 'not-a-uuid' } }).success).toBe(false);
  });

  it('prevents direct create/update payloads from manufacturing reconciled or void records', () => {
    const base = {
      type: 'INCOME',
      description: 'QA-20260928-agent5-manual-income',
      amount: 10,
      transactionDate: '2026-09-28',
    };

    expect(createTransactionSchema.safeParse({ body: { ...base, status: 'POSTED' } }).success).toBe(true);
    expect(createTransactionSchema.safeParse({ body: { ...base, status: 'RECONCILED' } }).success).toBe(false);
    expect(createTransactionSchema.safeParse({ body: { ...base, status: 'VOID' } }).success).toBe(false);
  });

  it('preserves precise decimal strings and rejects fractional cents', () => {
    const money = createTransactionSchema.parse({ body: {
      type: 'INCOME', description: 'Large receipt', amount: '9007199254740.13', transactionDate: '2026-09-28',
    } });
    expect(money.body.amount).toBe('9007199254740.13');
    expect(createTransactionSchema.safeParse({ body: {
      type: 'INCOME', description: 'Fractional cent', amount: '0.001', transactionDate: '2026-09-28',
    } }).success).toBe(false);
    expect(createJournalEntrySchema.safeParse({ body: {
      description: 'Invalid precision', entryDate: '2026-09-28', lines: [
        { accountId: '00000000-0000-4000-8000-000000000001', debit: '0.001' },
        { accountId: '00000000-0000-4000-8000-000000000002', credit: 1 },
      ],
    } }).success).toBe(false);
    expect(createAccountSchema.safeParse({ body: {
      name: 'Checking', type: 'ASSET', openingBalance: '123.45', openingBalanceDate: '2026-09-15',
    } }).success).toBe(true);
  });
});
