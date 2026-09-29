// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { recordInvoicePayment } from './invoice-service';
import { recordPayment } from '../../billing/services/billing-service';

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock('@/lib/axios', () => ({ default: { post } }));

describe('payment request idempotency', () => {
  beforeEach(() => {
    post.mockReset();
    const values = new Map<string, string>();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => values.set(key, value),
        removeItem: (key: string) => values.delete(key),
      },
    });
  });

  it('reuses the invoice payment key on retry after a timeout', async () => {
    const payload: Parameters<typeof recordInvoicePayment>[1] = { amount: 50, paymentMethod: 'BANK_TRANSFER' };
    post.mockRejectedValueOnce(new Error('timeout'));
    post.mockResolvedValueOnce({ data: { data: { id: 'invoice-1' } } });

    await expect(recordInvoicePayment('invoice-1', payload)).rejects.toThrow('timeout');
    await recordInvoicePayment('invoice-1', payload);

    expect(post).toHaveBeenCalledWith('/invoices/invoice-1/payments', payload, {
      headers: { 'Idempotency-Key': expect.any(String) },
    });
    expect(post.mock.calls[0][2].headers['Idempotency-Key'])
      .toBe(post.mock.calls[1][2].headers['Idempotency-Key']);
  });

  it('uses an idempotency key for billing payments', async () => {
    post.mockResolvedValue({ data: { data: { id: 'payment-1' } } });
    const payload = { invoiceId: 'billing-invoice-1', amount: 50 };
    await recordPayment(payload);
    expect(post).toHaveBeenCalledWith('/billing/payments', payload, {
      headers: { 'Idempotency-Key': expect.any(String) },
    });
  });
});
