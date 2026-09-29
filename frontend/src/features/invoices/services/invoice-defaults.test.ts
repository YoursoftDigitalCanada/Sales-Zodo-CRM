import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getInvoiceCreationDefaults } from './invoice-service';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/axios', () => ({ default: { get } }));

describe('invoice creation defaults', () => {
  beforeEach(() => get.mockReset());

  it('loads tenant defaults from the invoice permission surface', async () => {
    const defaults = { invoicePrefix: 'ACME-', paymentTermsDays: 0, terms: 'Payment due on receipt.', currency: 'CAD' };
    get.mockResolvedValue({ data: { data: defaults } });

    await expect(getInvoiceCreationDefaults()).resolves.toEqual(defaults);
    expect(get).toHaveBeenCalledWith('/invoices/defaults');
  });
});
