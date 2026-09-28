import { createPaymentBodySchema, updatePaymentBodySchema } from '../../src/modules/billing/billing.validators';

describe('billing payment HTTP contract', () => {
  const invoiceId = '11111111-1111-4111-8111-111111111111';

  it('retains invoiceId and normalizes payment values for payment creation', () => {
    const parsed = createPaymentBodySchema.parse({
      body: {
        invoiceId,
        amount: '125.50',
        paymentMethod: 'e-transfer',
        paymentDate: '2026-09-28T12:00:00.000Z',
        reference: '  EFT-100  ',
      },
      query: {},
      params: {},
    });

    expect(parsed.body).toEqual(expect.objectContaining({
      invoiceId,
      amount: 125.5,
      paymentMethod: 'E_TRANSFER',
      paymentDate: new Date('2026-09-28T12:00:00.000Z'),
      reference: 'EFT-100',
    }));
  });

  it('rejects a create request without an invoiceId', () => {
    expect(() => createPaymentBodySchema.parse({
      body: { amount: 25, paymentMethod: 'CASH' },
      query: {},
      params: {},
    })).toThrow();
  });

  it('keeps invoiceId out of payment edits so a payment cannot be relinked', () => {
    const parsed = updatePaymentBodySchema.parse({
      body: { invoiceId, amount: 25, paymentMethod: 'CASH' },
      query: {},
      params: {},
    });

    expect(parsed.body).toEqual({ amount: 25, paymentMethod: 'CASH' });
  });
});
