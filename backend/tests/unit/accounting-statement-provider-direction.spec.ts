import { createHash } from 'crypto';
import { csvParserService } from '../../src/modules/accounting-engine/api/csv-parser.service';

describe('statement provider and observed direction', () => {
  it('does not mistake generic Debit/Credit/Balance columns for a credit card or bank', () => {
    const parsed = csvParserService.parse([
      'Date,Description,Debit,Credit,Balance',
      '2026-09-01,Purchase,12.00,,88.00',
      '2026-09-02,Payment,,12.00,100.00',
    ].join('\n'), 'statement.csv');

    expect(parsed.provider).toBe('UNKNOWN');
    expect(parsed.directionFormat).toBe('DEBIT_CREDIT_COLUMNS');
    expect(parsed.normalized.map((row) => [row.type, row.amount])).toEqual([
      ['DEBIT', 12], ['CREDIT', 12],
    ]);
  });

  it('leaves generic signed Amount files UNKNOWN with their signs intact', () => {
    const parsed = csvParserService.parse([
      'Date,Description,Amount',
      '2026-09-01,Purchase,+12.00',
      '2026-09-02,Payment,-12.00',
    ].join('\n'), 'statement.csv');

    expect(parsed.provider).toBe('UNKNOWN');
    expect(parsed.directionFormat).toBe('SIGNED_AMOUNT');
    expect(parsed.normalized.map((row) => row.type)).toEqual(['CREDIT', 'DEBIT']);
  });

  it('keeps accounting-negative and trailing-minus payments negative', () => {
    const parsed = csvParserService.parse([
      'Date,Description,Amount',
      '2026-09-01,Parenthesized payment,(12.00)',
      '2026-09-02,Trailing-minus payment,12.00-',
    ].join('\n'), 'statement.csv');
    expect(parsed.normalized.map((row) => [row.type, row.amount])).toEqual([
      ['DEBIT', 12], ['DEBIT', 12],
    ]);
  });

  it('does not reinterpret a lone Debit Amount column as signed CREDIT values', () => {
    const parsed = csvParserService.parse([
      'Date,Description,Debit Amount',
      '2026-09-01,Purchase,12.00',
    ].join('\n'), 'statement.csv');
    expect(parsed.provider).toBe('UNKNOWN');
    expect(parsed.directionFormat).toBe('UNKNOWN');
    expect(parsed.normalized).toEqual([]);
  });

  it('uses specific account evidence, not generic Debit/Credit or Balance headings', () => {
    const bank = csvParserService.parse([
      'Bank Account,Date,Description,Debit,Credit,Balance',
      'Checking,2026-09-01,Deposit,,12.00,100.00',
    ].join('\n'), 'statement.csv');
    const card = csvParserService.parse([
      'Card Number,Date,Description,Debit,Credit,Balance',
      '1234,2026-09-01,Purchase,12.00,,88.00',
    ].join('\n'), 'statement.csv');
    expect(bank.provider).toBe('BANK');
    expect(card.provider).toBe('CREDIT_CARD');
  });

  it.each([
    ['positive purchase', '+12.00', '-12.00', ['CREDIT', 'DEBIT']],
    ['negative purchase', '-12.00', '+12.00', ['DEBIT', 'CREDIT']],
  ])('keeps %s card convention as observed sides, not posting types', (_name, purchase, payment, sides) => {
    const parsed = csvParserService.parse([
      'Account Type,Date,Description,Amount',
      `MasterCard,2026-09-01,Purchase,${purchase}`,
      `MasterCard,2026-09-02,Payment,${payment}`,
    ].join('\n'), 'statement.csv');

    expect(parsed.provider).toBe('CREDIT_CARD');
    expect(parsed.directionFormat).toBe('SIGNED_AMOUNT');
    expect(parsed.normalized.map((row) => row.type)).toEqual(sides);
  });

  it('keeps the legacy reimport fingerprint stable', () => {
    const normalized = csvParserService.parse([
      'Date,Description,Amount',
      '2026-09-28,Card payment,50.00',
    ].join('\n'), 'statement.csv').normalized[0];
    const legacy = createHash('sha256').update('2026-09-28|50.00|cardpayment|card-1').digest('hex');

    expect(csvParserService.generateLegacyHash(normalized, 'card-1')).toBe(legacy);
    expect(csvParserService.generateHash(normalized, 'card-1')).not.toBe(legacy);
  });
});
