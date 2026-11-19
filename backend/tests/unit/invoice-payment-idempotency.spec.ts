jest.mock('../../src/modules/invoices/invoices.service', () => ({
  invoicesService: { recordPayment: jest.fn() },
}));
jest.mock('../../src/modules/billing/billing.service', () => ({
  billingService: { recordPayment: jest.fn() },
}));
jest.mock('../../src/common/utils/responseFormatter', () => ({
  sendSuccess: jest.fn(),
  sendCreated: jest.fn(),
}));
jest.mock('../../src/common/utils/sanitize-body', () => ({
  sanitizeBody: (body: unknown) => body,
}));

import { invoicesController } from '../../src/modules/invoices/invoices.controller';
import { billingController } from '../../src/modules/billing/billing.controller';
import { invoicesService } from '../../src/modules/invoices/invoices.service';
import { billingService } from '../../src/modules/billing/billing.service';
import { sendCreated, sendSuccess } from '../../src/common/utils/responseFormatter';
import { parsePaymentIdempotencyKey, paymentRequestFingerprint } from '../../src/modules/invoices/payment-idempotency';

const invoiceRecord = invoicesService.recordPayment as jest.Mock;
const billingRecord = billingService.recordPayment as jest.Mock;

describe('invoice payment idempotency contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    invoiceRecord.mockResolvedValue({ id: 'invoice-1' });
    billingRecord.mockResolvedValue({ payment: { id: 'payment-1' } });
  });

  it('forwards the optional HTTP header and context tenant on the invoice route', async () => {
    const key = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    const body = { amount: 10, paymentMethod: 'CASH' };
    const req = {
      params: { id: 'invoice-1' }, context: { tenantId: 'tenant-1' }, user: { userId: 'actor-1' }, body,
      get: jest.fn().mockReturnValue(key),
    } as any;
    const res = {} as any;
    const next = jest.fn();

    await invoicesController.recordPayment(req, res, next);

    expect(req.get).toHaveBeenCalledWith('Idempotency-Key');
    expect(invoiceRecord).toHaveBeenCalledWith('invoice-1', 'tenant-1', body, 'actor-1', key.toLowerCase());
    expect(sendSuccess).toHaveBeenCalledWith(res, { id: 'invoice-1' }, 'Invoice payment recorded');
    expect(next).not.toHaveBeenCalled();
  });

  it('forwards the same header on the billing record-payment route', async () => {
    const key = 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA';
    const body = { invoiceId: 'invoice-1', amount: 10, paymentMethod: 'CASH' };
    const req = {
      context: { tenantId: 'tenant-1' }, user: { userId: 'actor-1' }, dataAccess: { hasFullAccess: true }, body,
      get: jest.fn().mockReturnValue(key),
    } as any;
    const res = {} as any;
    const next = jest.fn();

    await billingController.recordPayment(req, res, next);

    expect(req.get).toHaveBeenCalledWith('Idempotency-Key');
    expect(billingRecord).toHaveBeenCalledWith('tenant-1', body, 'actor-1', key.toLowerCase());
    expect(sendCreated).toHaveBeenCalledWith(res, { payment: { id: 'payment-1' } }, 'Payment recorded');
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects an invalid key before calling either payment service', async () => {
    const req = { params: { id: 'invoice-1' }, context: { tenantId: 'tenant-1' }, dataAccess: { hasFullAccess: true }, body: {}, get: () => 'retry-me' } as any;
    const next = jest.fn();

    await invoicesController.recordPayment(req, {} as any, next);
    await billingController.recordPayment(req, {} as any, next);

    expect(next).toHaveBeenCalledTimes(2);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 400 });
    expect(next.mock.calls[1][0]).toMatchObject({ statusCode: 400 });
    expect(invoiceRecord).not.toHaveBeenCalled();
    expect(billingRecord).not.toHaveBeenCalled();
  });

  it('keeps amount, date, and reference normalization stable but detects changed details', () => {
    const first = paymentRequestFingerprint('invoice-1', {
      amount: 10, paymentMethod: 'CASH', paymentDate: '2026-09-29T10:00:00.000Z', reference: ' BANK-1 ',
    });
    const replay = paymentRequestFingerprint('invoice-1', {
      amount: '10.00', paymentMethod: 'CASH', paymentDate: new Date('2026-09-29T10:00:00.000Z'), reference: 'BANK-1',
    });
    expect(replay).toBe(first);
    expect(paymentRequestFingerprint('invoice-1', {
      amount: 10, paymentMethod: 'CASH', paymentDate: '2026-09-29T10:00:00.000Z', reference: 'BANK-2',
    })).not.toBe(first);
    expect(paymentRequestFingerprint('invoice-2', {
      amount: 10, paymentMethod: 'CASH', paymentDate: '2026-09-29T10:00:00.000Z', reference: 'BANK-1',
    })).not.toBe(first);
  });

  it('accepts missing keys without inventing a collision rule', () => {
    expect(parsePaymentIdempotencyKey(undefined)).toBeUndefined();
  });
});
