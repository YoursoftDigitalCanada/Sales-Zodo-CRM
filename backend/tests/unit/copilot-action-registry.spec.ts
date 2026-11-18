import { authorizeCopilotAction } from '../../src/modules/copilot/copilot-action-registry';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';

function access(permissions: string[]) {
  return new CopilotAccess({
    context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'leads', 'clients'] } },
    permissions,
    employee: { role: { name: 'Sales', isSystemRole: false } },
    dataAccess: {
      hasFullAccess: false, canAccessAllLeads: false,
      allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a', roleName: 'Sales',
    },
  } as any);
}

describe('Copilot action allowlist', () => {
  const scope = () => access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.LEADS_UPDATE]);

  it('rejects unknown actions and unexpected fields', () => {
    expect(() => authorizeCopilotAction(scope(), 'lead.delete', { id: 'lead-a' })).toThrow('Unsupported');
    expect(() => authorizeCopilotAction(scope(), 'lead.search', { name: 'Jane', tenantId: 'tenant-b' })).toThrow();
  });

  it('checks the grant for each action', () => {
    expect(() => authorizeCopilotAction(access([PERMISSIONS.SALES_ASSISTANT_VIEW]), 'lead.search', { name: 'Jane' })).toThrow();
    expect(() => authorizeCopilotAction(access([PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW]), 'lead.update', {
      id: 'lead-a', field: 'phone', value: '6045550101',
    })).toThrow();
  });

  it('validates searches and updates', () => {
    expect(authorizeCopilotAction(scope(), 'lead.search', { email: 'jane@example.ca' }))
      .toEqual({ email: 'jane@example.ca' });
    expect(() => authorizeCopilotAction(scope(), 'lead.search', {})).toThrow();
    expect(() => authorizeCopilotAction(scope(), 'lead.update', { id: 'lead-a', field: 'secret', value: 'x' })).toThrow();
  });
});
