const mockFindUnique = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    tenant: { findUnique: mockFindUnique },
  },
}));

import {
  assertTenantCanCaptureLeads,
  tenantCanCaptureLeads,
} from '../../src/modules/lead-sources/tenant-lead-capture-access';

describe('tenant lead capture access', () => {
  it('allows active and trial tenants with the Leads module', () => {
    expect(tenantCanCaptureLeads({ status: 'ACTIVE', settings: { enabledModules: ['leads'] } })).toBe(true);
    expect(tenantCanCaptureLeads({ status: 'TRIAL', settings: { enabledModules: ['leads', 'forms'] } })).toBe(true);
  });

  it.each(['SUSPENDED', 'CANCELLED'])('blocks %s tenants', (status) => {
    expect(tenantCanCaptureLeads({ status, settings: { enabledModules: ['leads'] } })).toBe(false);
  });

  it('fails closed when the Leads module configuration is missing or disabled', () => {
    expect(tenantCanCaptureLeads({ status: 'ACTIVE', settings: {} })).toBe(false);
    expect(tenantCanCaptureLeads({ status: 'ACTIVE', settings: { enabledModules: ['forms'] } })).toBe(false);
    expect(tenantCanCaptureLeads({ status: 'ACTIVE', settings: { enabledModules: 'leads' } })).toBe(false);
  });

  it('rejects database-backed access for an ineligible tenant', async () => {
    mockFindUnique.mockResolvedValue({ status: 'SUSPENDED', settings: { enabledModules: ['leads'] } });

    await expect(assertTenantCanCaptureLeads('tenant-1')).rejects.toThrow(
      'Lead capture is not available for this organization.',
    );
  });
});
