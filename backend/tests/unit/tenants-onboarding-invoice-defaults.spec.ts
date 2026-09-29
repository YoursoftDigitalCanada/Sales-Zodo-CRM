const mockDb: any = {
  tenant: { findUnique: jest.fn() },
  $transaction: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));

import { tenantsService } from '../../src/modules/tenants/tenants.service';

describe('tenant onboarding invoice defaults', () => {
  beforeEach(() => jest.clearAllMocks());

  it('persists the selected prefix and payment terms for the current tenant', async () => {
    const tenant = {
      id: 'tenant-1', name: 'Acme', slug: 'acme', subscriptionTier: 'basic',
      settings: {}, tenantSettings: null, subscription: null,
    };
    const tx = {
      tenant: { update: jest.fn(), findUnique: jest.fn() },
      tenantSettings: { upsert: jest.fn() },
      projectStage: { upsert: jest.fn() },
    };
    mockDb.tenant.findUnique.mockResolvedValue(tenant);
    mockDb.$transaction.mockImplementation((work: (client: typeof tx) => Promise<unknown>) => work(tx));
    tx.tenant.findUnique.mockResolvedValue(tenant);

    await tenantsService.completeOnboarding('tenant-1', {
      modules: ['finance'],
      settings: { currency: 'CAD', timezone: 'America/Toronto', dateFormat: 'DD/MM/YYYY' },
      financePreferences: { invoicePrefix: 'ACME-', paymentTermsDays: 0 },
      teamInvites: [],
    } as any);

    expect(tx.tenantSettings.upsert).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1' },
      create: expect.objectContaining({ invoicePrefix: 'ACME-', invoiceTerms: 'Payment due on receipt.' }),
      update: expect.objectContaining({ invoicePrefix: 'ACME-', invoiceTerms: 'Payment due on receipt.' }),
    }));
    expect(tx.tenant.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'tenant-1' },
      data: expect.objectContaining({ settings: expect.objectContaining({
        financePreferences: { invoicePrefix: 'ACME-', paymentTermsDays: 0 },
      }) }),
    }));
  });

  it('does not overwrite an existing prefix when finance preferences are omitted', async () => {
    const tenant = {
      id: 'tenant-1', name: 'Acme', slug: 'acme', subscriptionTier: 'basic',
      settings: {}, tenantSettings: { invoicePrefix: 'EXISTING-' }, subscription: null,
    };
    const tx = {
      tenant: { update: jest.fn(), findUnique: jest.fn().mockResolvedValue(tenant) },
      tenantSettings: { upsert: jest.fn() },
      projectStage: { upsert: jest.fn() },
    };
    mockDb.tenant.findUnique.mockResolvedValue(tenant);
    mockDb.$transaction.mockImplementation((work: (client: typeof tx) => Promise<unknown>) => work(tx));

    await tenantsService.completeOnboarding('tenant-1', {
      modules: ['finance'],
      settings: { currency: 'CAD', timezone: 'America/Toronto', dateFormat: 'DD/MM/YYYY' },
      teamInvites: [],
    } as any);

    expect(tx.tenantSettings.upsert.mock.calls[0][0].update).not.toHaveProperty('invoicePrefix');
    expect(tx.tenantSettings.upsert.mock.calls[0][0].update).not.toHaveProperty('invoiceTerms');
  });
});
