const mockAxiosRequest = jest.fn();
const mockLeadSourceFindUnique = jest.fn();
const mockLeadSourceFindMany = jest.fn();
const mockLeadFindMany = jest.fn();
const mockAssertTenantAccess = jest.fn();
const mockResolveEndpoint = jest.fn();
const mockHttpsAgent = { pinned: true };

jest.mock('axios', () => ({
  __esModule: true,
  default: { request: mockAxiosRequest },
}));
jest.mock('../../src/config/database', () => ({
  prisma: {
    leadSource: {
      findUnique: mockLeadSourceFindUnique,
      findMany: mockLeadSourceFindMany,
      update: jest.fn(),
    },
    lead: {
      findMany: mockLeadFindMany,
    },
  },
}));
jest.mock('../../src/modules/leads/leads.service', () => ({ leadsService: {} }));
jest.mock('../../src/modules/lead-sources/lead-sources.repository', () => ({
  leadSourcesRepository: {
    findById: jest.fn(),
    createLog: jest.fn(),
    updateStats: jest.fn(),
  },
}));
jest.mock('../../src/modules/lead-sources/lead-source-endpoint-security', () => ({
  resolveSafeLeadSourceEndpoint: mockResolveEndpoint,
  createPinnedHttpsAgent: jest.fn(() => mockHttpsAgent),
}));
jest.mock('../../src/modules/lead-sources/tenant-lead-capture-access', () => ({
  assertTenantCanCaptureLeads: mockAssertTenantAccess,
  tenantCanCaptureLeads: (tenant: any) => (
    ['ACTIVE', 'TRIAL'].includes(tenant?.status)
    && Array.isArray(tenant?.settings?.enabledModules)
    && tenant.settings.enabledModules.includes('leads')
  ),
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { LeadSourceSyncService } from '../../src/modules/lead-sources/lead-source-sync.service';

describe('LeadSourceSyncService security', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockAssertTenantAccess.mockResolvedValue(undefined);
    mockResolveEndpoint.mockResolvedValue({
      url: 'https://provider.example.com/leads',
      hostname: 'provider.example.com',
      addresses: [{ address: '93.184.216.34', family: 4 }],
    });
    mockAxiosRequest.mockResolvedValue({ data: { leads: [] } });
  });

  it('pins the validated HTTPS destination and never follows redirects', async () => {
    const service = new LeadSourceSyncService() as any;

    await service.pullFromExternalApi({
      apiEndpoint: 'https://provider.example.com/leads',
      integrationConfig: {},
      lastSyncAt: null,
    });

    expect(mockAxiosRequest).toHaveBeenCalledWith(expect.objectContaining({
      url: 'https://provider.example.com/leads',
      httpsAgent: mockHttpsAgent,
      maxRedirects: 0,
      proxy: false,
    }));
  });

  it('rejects webhooks before ingestion when tenant lead capture is unavailable', async () => {
    const service = new LeadSourceSyncService();
    mockLeadSourceFindUnique.mockResolvedValue({
      id: 'source-1',
      tenantId: 'tenant-1',
      isActive: true,
      status: 'ACTIVE',
      webhookSecret: 'secret',
    });
    mockAssertTenantAccess.mockRejectedValue(new Error('Lead capture disabled'));

    await expect(service.ingestWebhook('source-1', {}, {}, 'secret')).rejects.toThrow('Lead capture disabled');
  });

  it('skips suspended and module-disabled tenants during scheduled sync', async () => {
    const service = new LeadSourceSyncService();
    mockLeadSourceFindMany.mockResolvedValue([
      {
        id: 'eligible-source',
        tenantId: 'tenant-1',
        tenant: { status: 'ACTIVE', settings: { enabledModules: ['leads'] } },
      },
      {
        id: 'suspended-source',
        tenantId: 'tenant-2',
        tenant: { status: 'SUSPENDED', settings: { enabledModules: ['leads'] } },
      },
      {
        id: 'disabled-source',
        tenantId: 'tenant-3',
        tenant: { status: 'ACTIVE', settings: { enabledModules: ['finance'] } },
      },
    ]);
    const syncSpy = jest.spyOn(service, 'syncSourceById').mockResolvedValue({
      sourceId: 'eligible-source',
      imported: 2,
      skipped: 0,
      failed: 0,
      totalReceived: 2,
      errors: [],
    });

    await expect(service.syncConnectedSources()).resolves.toEqual({
      processed: 1,
      succeeded: 1,
      failed: 0,
      imported: 2,
    });
    expect(syncSpy).toHaveBeenCalledTimes(1);
    expect(syncSpy).toHaveBeenCalledWith('eligible-source', 'tenant-1', 'scheduled');
  });

  it('maps generic CRM fields and applies configured transforms', () => {
    const service = new LeadSourceSyncService() as any;
    const mapped = service.mapToCreateLeadDto(
      {
        id: 'source-1',
        name: 'Website form',
        fieldMapping: {},
        defaultValues: {},
        integrationConfig: {
          field_mapping_rows: [
            { form: 'person.first', crm: 'First Name', transform: 'Title Case' },
            { form: 'person.last', crm: 'Last Name', transform: 'Uppercase' },
            { form: 'person.phone', crm: 'Phone', transform: 'Phone Format (E.164)' },
            { form: 'company.industry', crm: 'Industry', transform: 'None' },
            { form: 'request.useCase', crm: 'Use Case / Requirement', transform: 'None' },
          ],
        },
      },
      {
        person: { first: 'jANE', last: 'doe', phone: '(416) 555-0100' },
        company: { industry: 'Software' },
        request: { useCase: 'Automate sales follow-up' },
      },
    );

    expect(mapped).toMatchObject({
      firstName: 'Jane',
      lastName: 'DOE',
      phone: '+14165550100',
      industry: 'Software',
      useCase: 'Automate sales follow-up',
      leadSourceId: 'source-1',
    });
  });

  it('checks duplicate email and phone across the tenant, not only one source', async () => {
    const service = new LeadSourceSyncService() as any;
    mockLeadFindMany.mockResolvedValue([{ id: 'lead-1', email: null, phone: '+1 416 555 0100' }]);

    await expect(service.isDuplicate('tenant-1', 'source-1', {
      firstName: 'QA-20260928-agent2-Jane',
      lastName: 'Customer',
      phone: '(416) 555-0100',
    })).resolves.toBe(true);

    expect(mockLeadFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1' }),
    }));
    expect(JSON.stringify(mockLeadFindMany.mock.calls[0][0])).not.toContain('leadSourceId');
  });
});
