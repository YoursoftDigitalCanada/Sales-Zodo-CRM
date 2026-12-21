import { paymentSearchWhere } from '../../src/modules/billing/billing-payment-search';

describe('payments list search (document linking, UX-563)', () => {
  it('adds no filter for an empty search', () => {
    expect(paymentSearchWhere(undefined)).toEqual({});
    expect(paymentSearchWhere('   ')).toEqual({});
  });

  it('matches payment number, reference, invoice number or customer name, case-insensitively', () => {
    const contains = { contains: 'INV-7', mode: 'insensitive' };
    expect(paymentSearchWhere(' INV-7 ')).toEqual({
      OR: [
        { paymentNumber: contains },
        { reference: contains },
        { invoice: { invoiceNumber: contains } },
        { client: { clientName: contains } },
      ],
    });
  });
});
