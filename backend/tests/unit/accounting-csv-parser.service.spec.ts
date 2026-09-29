import { csvParserService } from '../../src/modules/accounting-engine/api/csv-parser.service';

describe('CsvParserService', () => {
  it('parses BOM-prefixed Canadian credit-card exports', () => {
    const csv = [
      '\uFEFFAccount Type,Account Number,Transaction Date,Cheque Number,Description 1,Description 2,CAD$,USD$',
      'MasterCard,5526125501392533,1/3/2025,,UBER CANADA/UBERTRIP TORONTO,,-16.74,',
      'MasterCard,5526125501392533,1/4/2025,,CUSTOMER REFUND,,25.00,',
    ].join('\n');

    const parsed = csvParserService.parse(csv, 'download-transactions.csv');

    expect(parsed.headers[0]).toBe('Account Type');
    expect(parsed.provider).toBe('CREDIT_CARD');
    expect(parsed.normalized).toEqual([
      expect.objectContaining({
        date: '2025-01-03',
        amount: 16.74,
        type: 'DEBIT',
        accountType: 'MasterCard',
        accountNumber: '2533',
      }),
      expect.objectContaining({
        date: '2025-01-04',
        amount: 25,
        type: 'CREDIT',
      }),
    ]);
  });

  it('QA-20260928-agent5 parses unambiguous day-first dates without changing ambiguous bank dates', () => {
    const csv = [
      'Date,Description,Amount',
      '31/05/2026,Month end deposit,100.00',
      '1/3/2025,Ambiguous bank date,50.00',
    ].join('\n');

    const parsed = csvParserService.parse(csv, 'QA-20260928-agent5-bank.csv');

    expect(parsed.normalized.map((row) => row.date)).toEqual(['2026-05-31', '2025-01-03']);
  });

  it('QA-20260928-agent5 rejects impossible calendar dates instead of rolling them forward', () => {
    const csv = [
      'Date,Description,Amount',
      '2026-02-31,Impossible ISO date,100.00',
      '02/31/2026,Impossible bank date,50.00',
    ].join('\n');

    const parsed = csvParserService.parse(csv, 'QA-20260928-agent5-invalid-dates.csv');

    expect(parsed.normalized).toEqual([]);
  });

  it('keeps an equal debit and credit distinct for duplicate detection', () => {
    const parsed = csvParserService.parse([
      'Date,Description,Debit,Credit',
      '2026-09-28,Payment correction,100,',
      '2026-09-28,Payment correction,,100',
    ].join('\n'), 'bank.csv');
    expect(parsed.normalized).toHaveLength(2);
    expect(csvParserService.generateHash(parsed.normalized[0], 'bank-1'))
      .not.toBe(csvParserService.generateHash(parsed.normalized[1], 'bank-1'));
  });
});
