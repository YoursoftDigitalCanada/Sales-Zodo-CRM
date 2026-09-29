// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPaymentIntentKey, withPaymentIntent } from './payment-intent';

describe('payment intent retries', () => {
  beforeEach(() => {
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

  it('reuses the same key after an uncertain failure, then releases it after success', async () => {
    const payload = { amount: 25, invoiceId: 'invoice-retry' };
    const firstKey = getPaymentIntentKey('invoice:invoice-retry', payload);
    const failedSend = vi.fn().mockRejectedValue(new Error('network timeout'));

    await expect(withPaymentIntent('invoice:invoice-retry', payload, failedSend)).rejects.toThrow('network timeout');
    expect(failedSend).toHaveBeenCalledWith(firstKey);

    const successfulSend = vi.fn().mockResolvedValue({ id: 'payment-1' });
    await expect(withPaymentIntent('invoice:invoice-retry', payload, successfulSend))
      .resolves.toEqual({ id: 'payment-1' });
    expect(successfulSend).toHaveBeenCalledWith(firstKey);
    expect(getPaymentIntentKey('invoice:invoice-retry', payload)).not.toBe(firstKey);
  });

  it('separates different amounts and invoices', () => {
    const first = getPaymentIntentKey('invoice:one', { amount: 25 });
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    expect(getPaymentIntentKey('invoice:one', { amount: 26 })).not.toBe(first);
    expect(getPaymentIntentKey('invoice:two', { amount: 25 })).not.toBe(first);
  });
});
