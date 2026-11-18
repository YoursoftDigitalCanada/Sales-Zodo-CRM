jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findMany: jest.fn(), findFirst: jest.fn(), update: jest.fn() },
    client: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn(), update: jest.fn() },
    contact: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn(), update: jest.fn() },
    project: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
    projectTask: { count: jest.fn() },
    invoice: { findMany: jest.fn(), findFirst: jest.fn() },
    quote: { findMany: jest.fn(), findFirst: jest.fn() },
  },
}));

jest.mock('../../src/modules/analytics/ai-context.service', () => ({
  tenantAIContextService: { buildContext: jest.fn() },
}));

jest.mock('../../src/modules/analytics/analytics.repository', () => ({
  analyticsRepository: {
    getPipelineHealth: jest.fn(),
    getClientStats: jest.fn(),
    getProjectStats: jest.fn(),
    getTaskStats: jest.fn(),
    getRevenueStats: jest.fn(),
    getExpenseStats: jest.fn(),
    getBookingStats: jest.fn(),
  },
}));

jest.mock('../../src/modules/copilot/copilot-session.service', () => ({
  copilotSessionService: { getState: jest.fn(), setState: jest.fn() },
}));

jest.mock('../../src/modules/copilot/copilot-action-parser.service', () => ({
  copilotActionParserService: { parse: jest.fn() },
}));

jest.mock('../../src/modules/leads/leads.service', () => ({ leadsService: { update: jest.fn() } }));
jest.mock('../../src/modules/clients/clients.service', () => ({ clientsService: { update: jest.fn() } }));
jest.mock('../../src/modules/contacts/contacts.service', () => ({ contactsService: { update: jest.fn() } }));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn() },
}));

import { prisma } from '../../src/config/database';
import { tenantAIContextService } from '../../src/modules/analytics/ai-context.service';
import { analyticsRepository } from '../../src/modules/analytics/analytics.repository';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { copilotActionParserService } from '../../src/modules/copilot/copilot-action-parser.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { contextResolverService } from '../../src/modules/copilot/context-resolver.service';
import { copilotCRMActionService } from '../../src/modules/copilot/copilot-crm-action.service';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { leadsService } from '../../src/modules/leads/leads.service';

const db = prisma as jest.Mocked<typeof prisma>;
const buildContext = tenantAIContextService.buildContext as jest.Mock;
const getPipelineHealth = analyticsRepository.getPipelineHealth as jest.Mock;
const getState = copilotSessionService.getState as jest.Mock;
const setState = copilotSessionService.setState as jest.Mock;
const parseAction = copilotActionParserService.parse as jest.Mock;
const updateLead = leadsService.update as jest.Mock;

function access(
  permissions: string[],
  enabledModules = ['ai-assistant', 'leads', 'clients', 'projects', 'finance'],
  contextTenantId = 'tenant-a',
  loadedTenantId = 'tenant-a',
  fullAccess = true,
) {
  return new CopilotAccess({
    context: { tenantId: contextTenantId },
    tenant: { id: loadedTenantId, settings: { enabledModules } },
    permissions,
    employee: { role: { name: 'Sales', isSystemRole: false } },
    dataAccess: {
      hasFullAccess: fullAccess, canAccessAllLeads: false,
      allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-1', roleName: 'Sales',
    },
  } as any);
}

describe('copilot authorization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (db.lead.findMany as jest.Mock).mockResolvedValue([]);
    (db.client.findMany as jest.Mock).mockResolvedValue([]);
    (db.project.findMany as jest.Mock).mockResolvedValue([]);
    (db.invoice.findMany as jest.Mock).mockResolvedValue([]);
    (db.quote.findMany as jest.Mock).mockResolvedValue([]);
    getPipelineHealth.mockResolvedValue({ total: 7, stages: [] });
    setState.mockResolvedValue(undefined);
  });

  it('requires the assistant grant and a trusted enabled tenant', () => {
    expect(() => access([PERMISSIONS.LEADS_VIEW])).toThrow('sales_assistant.view');
    expect(() => access([PERMISSIONS.SALES_ASSISTANT_VIEW], ['leads'])).toThrow('AI assistant module');
    expect(() => access([PERMISSIONS.SALES_ASSISTANT_VIEW], ['ai-assistant'], 'tenant-a', 'tenant-b'))
      .toThrow('Tenant module context');
  });

  it('does not expose tenant-wide metrics or finance documents to a restricted employee', async () => {
    const scope = access([
      PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW,
      PERMISSIONS.INVOICES_VIEW, PERMISSIONS.PAYMENTS_VIEW,
    ], undefined, 'tenant-a', 'tenant-a', false);

    expect(scope.can('invoices')).toBe(false);
    expect(scope.canBuildAggregate()).toBe(false);
    const result = await contextResolverService.resolve('tenant-a', 'leads', undefined, 'Show leads', scope);
    expect(result.metricLines).toEqual([]);
    expect(getPipelineHealth).not.toHaveBeenCalled();
    expect(buildContext).not.toHaveBeenCalled();
  });

  it('limits inferred lead search to records assigned to the employee', async () => {
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW], undefined, 'tenant-a', 'tenant-a', false);
    await contextResolverService.resolve('tenant-a', undefined, undefined, 'Tell me about lead Jane', scope);

    expect(db.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [expect.objectContaining({ tenantId: 'tenant-a' }), { assignedToId: 'employee-1' }] },
    }));
  });

  it('rechecks record assignment before confirming a saved update', async () => {
    getState.mockResolvedValue({ pendingAction: {
      kind: 'crm_update', entityType: 'lead', entityId: 'lead-1', displayName: 'Jane',
      field: 'phone', oldValue: '111', newValue: '222',
    } });
    (db.lead.findFirst as jest.Mock).mockResolvedValue(null);
    const scope = access([
      PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.LEADS_UPDATE,
    ], undefined, 'tenant-a', 'tenant-a', false);

    const result = await copilotCRMActionService.tryHandle('tenant-a', 'employee-1', 'yes', scope);
    expect(result?.answer).toContain('no longer available');
    expect(db.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { AND: [{ id: 'lead-1', tenantId: 'tenant-a' }, { assignedToId: 'employee-1' }] },
    }));
    expect(db.lead.update).not.toHaveBeenCalled();
  });

  it('does not read or aggregate an inferred invoice when context.module is omitted', async () => {
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW]);

    await expect(contextResolverService.resolve('tenant-a', undefined, undefined, 'Show invoice INV-123', scope))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(db.invoice.findMany).not.toHaveBeenCalled();
    expect(db.invoice.findFirst).not.toHaveBeenCalled();
    expect(buildContext).not.toHaveBeenCalled();
  });

  it('searches only granted modules from a general question and suppresses aggregate metrics', async () => {
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW]);
    const result = await contextResolverService.resolve('tenant-a', undefined, undefined, 'Tell me about Jane Doe', scope);

    expect(result.hasMetrics).toBe(false);
    expect(result.metricLines).toEqual(['Pipeline: 7 leads.']);
    expect(getPipelineHealth).toHaveBeenCalledWith('tenant-a');
    expect(db.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-a' }) }));
    expect(db.client.findMany).not.toHaveBeenCalled();
    expect(db.project.findMany).not.toHaveBeenCalled();
    expect(db.invoice.findMany).not.toHaveBeenCalled();
    expect(db.quote.findMany).not.toHaveBeenCalled();
    expect(buildContext).not.toHaveBeenCalled();
  });

  it('does not treat invoices.view as a quote grant', async () => {
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.INVOICES_VIEW]);

    await expect(contextResolverService.resolve('tenant-a', 'finance', undefined, 'Show quote Q-123', scope))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(db.quote.findMany).not.toHaveBeenCalled();
    expect(db.invoice.findMany).not.toHaveBeenCalled();
  });

  it('does not read a disabled tenant module even with its view grant', async () => {
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW], ['ai-assistant']);

    await expect(contextResolverService.resolve('tenant-a', 'leads', undefined, 'Show leads', scope))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it('keeps unsupported UI contexts data-free without throwing a server error', async () => {
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW]);

    const result = await contextResolverService.resolve('tenant-a', 'hr', undefined, 'hello world', scope);

    expect(result.entityData).toBeUndefined();
    expect(result.metricLines).toEqual([]);
    expect(buildContext).not.toHaveBeenCalled();
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it('rejects an explicit CRM read without that entity view grant', async () => {
    getState.mockResolvedValue({});
    parseAction.mockResolvedValue({
      action: 'get_record', entityType: 'lead', filters: { name: 'Jane' },
      update: { field: '', value: '' },
    });
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW]);

    await expect(copilotCRMActionService.tryHandle('tenant-a', 'employee-1', 'find lead Jane', scope))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(db.lead.findMany).not.toHaveBeenCalled();
  });

  it('scopes direct entity hydration to the tenant and never returns a foreign record', async () => {
    (db.lead.findFirst as jest.Mock).mockImplementation(async ({ where }) =>
      where.tenantId === 'tenant-b' ? { id: where.id, firstName: 'Foreign', lastName: 'Lead' } : null);
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW]);

    const result = await contextResolverService.resolve('tenant-a', 'leads', 'foreign-id', undefined, scope);

    expect(result.entityData).toBeUndefined();
    expect(db.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'foreign-id', tenantId: 'tenant-a' } }));
    expect(buildContext).not.toHaveBeenCalled();
  });

  it('re-authorizes the saved lead on confirmation and never writes without leads.update', async () => {
    getState.mockResolvedValue({ pendingAction: {
      kind: 'crm_update', entityType: 'lead', entityId: 'lead-1', displayName: 'Jane',
      field: 'phone', oldValue: '111', newValue: '222',
    } });
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW]);

    await expect(copilotCRMActionService.tryHandle('tenant-a', 'employee-1', 'yes', scope))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(db.lead.findFirst).not.toHaveBeenCalled();
    expect(db.lead.update).not.toHaveBeenCalled();
  });

  it('does not update a foreign or removed record at confirmation', async () => {
    getState.mockResolvedValue({ pendingAction: {
      kind: 'crm_update', entityType: 'lead', entityId: 'foreign-id', displayName: 'Foreign',
      field: 'phone', oldValue: '111', newValue: '222',
    } });
    (db.lead.findFirst as jest.Mock).mockResolvedValue(null);
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.LEADS_UPDATE]);

    const result = await copilotCRMActionService.tryHandle('tenant-a', 'employee-1', 'yes', scope);

    expect(result?.answer).toContain('no longer available');
    expect(db.lead.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'foreign-id', tenantId: 'tenant-a' } }));
    expect(db.lead.update).not.toHaveBeenCalled();
  });

  it('rejects confirmation when the lead module was disabled after the intent', async () => {
    getState.mockResolvedValue({ pendingAction: {
      kind: 'crm_update', entityType: 'lead', entityId: 'lead-1', displayName: 'Jane',
      field: 'phone', oldValue: '111', newValue: '222',
    } });
    const scope = access(
      [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.LEADS_UPDATE],
      ['ai-assistant'],
    );

    await expect(copilotCRMActionService.tryHandle('tenant-a', 'employee-1', 'yes', scope))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(db.lead.update).not.toHaveBeenCalled();
  });

  it('uses a tenant-qualified write after re-authorizing an existing lead', async () => {
    getState.mockResolvedValue({ pendingAction: {
      kind: 'crm_update', entityType: 'lead', entityId: 'lead-1', displayName: 'Jane',
      field: 'phone', oldValue: '6045550100', newValue: '6045550101',
    } });
    (db.lead.findFirst as jest.Mock)
      .mockResolvedValueOnce({ id: 'lead-1', firstName: 'Jane', lastName: 'Doe', phone: '6045550100' })
      .mockResolvedValueOnce({ id: 'lead-1', firstName: 'Jane', lastName: 'Doe', phone: '6045550101' });
    const scope = access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.LEADS_UPDATE]);

    const result = await copilotCRMActionService.tryHandle('tenant-a', 'employee-1', 'yes', scope);

    expect(result?.answer).toContain('Updated');
    expect(updateLead).toHaveBeenCalledWith('lead-1', 'tenant-a', { phone: '6045550101' }, 'employee-1');
    expect(db.lead.update).not.toHaveBeenCalled();
  });
});
