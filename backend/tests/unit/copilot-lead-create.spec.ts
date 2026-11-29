jest.mock('../../src/config/database', () => ({ prisma: {
  leadSource: { findMany: jest.fn(), findFirst: jest.fn() },
  employee: { findMany: jest.fn(), findFirst: jest.fn() },
} }));
jest.mock('../../src/modules/leads/leads.service', () => ({
  DuplicateLeadError: class DuplicateLeadError extends Error {},
}));
jest.mock('../../src/modules/leads/leads.manager', () => ({
  leadsManager: { createLead: jest.fn(), updateLeadStatus: jest.fn() },
}));
jest.mock('../../src/modules/leads/duplicate-detection.service', () => ({
  duplicateDetectionService: { findDuplicates: jest.fn() },
}));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({
  copilotSessionService: {
    getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
  },
}));

import { copilotLeadCreateService } from '../../src/modules/copilot/copilot-lead-create.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { duplicateDetectionService } from '../../src/modules/leads/duplicate-detection.service';
import { leadsManager } from '../../src/modules/leads/leads.manager';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { prisma } from '../../src/config/database';

const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const duplicates = duplicateDetectionService.findDuplicates as jest.Mock;
const createLead = leadsManager.createLead as jest.Mock;
const req = { employee: { id: 'employee-a', role: { name: 'Sales', isSystemRole: false } } } as any;

function access(canCreate = true, grants: string[] = []) {
  return new CopilotAccess({
    ...req,
    context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'leads', 'lead-sources', 'users'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(canCreate ? [PERMISSIONS.LEADS_CREATE] : []), ...grants],
    dataAccess: {
      hasFullAccess: false, canAccessAllLeads: false,
      allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a', roleName: 'Sales',
    },
  } as any);
}

describe('conversational lead creation', () => {
  let state: any;

  beforeEach(() => {
    jest.clearAllMocks();
    state = {};
    (session.getState as jest.Mock).mockImplementation(async () => state);
    (session.setState as jest.Mock).mockImplementation(async (_tenant, _employee, value) => { state = value; });
    (session.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
    (session.consumePendingAction as jest.Mock).mockImplementation(async (_tenant, _employee, kind, nonce) => {
      if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
      const action = state.pendingAction;
      state = {};
      return action;
    });
    duplicates.mockResolvedValue({ hasDuplicates: false, duplicates: [] });
    createLead.mockResolvedValue({ id: 'new-lead-id', fullName: 'Jane Doe' });
  });

  async function completeDraft(scope = access()) {
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    await copilotLeadCreateService.tryHandle(req, 'Jane Doe', scope);
    await copilotLeadCreateService.tryHandle(req, 'jane@example.ca', scope);
    await copilotLeadCreateService.tryHandle(req, '604-555-0101', scope);
    await copilotLeadCreateService.tryHandle(req, 'Acme Roofing', scope);
    await copilotLeadCreateService.tryHandle(req, 'skip', scope);
    await copilotLeadCreateService.tryHandle(req, 'auto', scope);
    await copilotLeadCreateService.tryHandle(req, 'New', scope);
    await copilotLeadCreateService.tryHandle(req, 'skip', scope);
    await copilotLeadCreateService.tryHandle(req, 'skip', scope);
    return copilotLeadCreateService.tryHandle(req, 'skip', scope);
  }

  it('asks for fields, previews, and creates only after confirmation', async () => {
    const scope = access();
    const preview = await completeDraft(scope);
    expect(preview?.answer).toContain('Please review');
    expect(createLead).not.toHaveBeenCalled();
    const result = await copilotLeadCreateService.tryHandle(req, 'yes', scope);
    expect(result?.answer).toContain('/leads/new-lead-id');
    expect(createLead).toHaveBeenCalledWith(req, 'tenant-a', expect.objectContaining({
      firstName: 'Jane', lastName: 'Doe', email: 'jane@example.ca', phone: '604-555-0101', companyName: 'Acme Roofing',
    }), 'employee-a');
    expect(await copilotLeadCreateService.tryHandle(req, 'yes', scope)).toBeNull();
    expect(createLead).toHaveBeenCalledTimes(1);
  });

  it('does not start without leads.create', async () => {
    await expect(copilotLeadCreateService.tryHandle(req, 'Create a lead', access(false)))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(session.setState).not.toHaveBeenCalled();
  });

  it('keeps invalid answers in the same step and supports cancellation', async () => {
    const scope = access();
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    const invalid = await copilotLeadCreateService.tryHandle(req, 'Jane', scope);
    expect(invalid?.answer).toContain('first and last');
    expect(state.pendingAction.nextField).toBe('fullName');
    const cancelled = await copilotLeadCreateService.tryHandle(req, 'cancel', scope);
    expect(cancelled?.answer).toContain('Nothing was saved');
    expect(createLead).not.toHaveBeenCalled();
  });

  it('stops on duplicates without exposing another lead details', async () => {
    duplicates.mockResolvedValue({ hasDuplicates: true, duplicates: [{ leadName: 'Private Person' }] });
    const result = await completeDraft();
    expect(result?.answer).toContain('possible duplicate');
    expect(result?.answer).not.toContain('Private Person');
    expect(state.pendingAction).toBeUndefined();
    expect(createLead).not.toHaveBeenCalled();
  });

  it('rechecks create permission at confirmation', async () => {
    await completeDraft();
    await expect(copilotLeadCreateService.tryHandle(req, 'yes', access(false)))
      .rejects.toMatchObject({ statusCode: 403 });
    expect(createLead).not.toHaveBeenCalled();
  });

  it('expires an old draft before saving', async () => {
    await completeDraft();
    state.pendingAction.createdAt = Date.now() - 16 * 60 * 1000;
    const result = await copilotLeadCreateService.tryHandle(req, 'yes', access());
    expect(result?.answer).toContain('expired');
    expect(createLead).not.toHaveBeenCalled();
  });

  it('rejects ambiguous source names and requires source visibility', async () => {
    const scope = access(true, [PERMISSIONS.LEAD_SOURCES_VIEW]);
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    await copilotLeadCreateService.tryHandle(req, 'Jane Doe', scope);
    await copilotLeadCreateService.tryHandle(req, 'jane@example.ca', scope);
    await copilotLeadCreateService.tryHandle(req, '604-555-0101', scope);
    await copilotLeadCreateService.tryHandle(req, 'Acme Roofing', scope);
    (prisma.leadSource.findMany as jest.Mock).mockResolvedValue([{ id: 'one', name: 'Ads' }, { id: 'two', name: 'Ads' }]);
    expect((await copilotLeadCreateService.tryHandle(req, 'Ads', scope))?.answer).toContain('More than one');
    expect(state.pendingAction.nextField).toBe('source');
    (prisma.leadSource.findMany as jest.Mock).mockResolvedValue([{ id: 'one', name: 'Ads' }]);
    await copilotLeadCreateService.tryHandle(req, 'Ads', scope);
    expect(state.pendingAction.values.leadSourceId).toBe('one');
    expect(prisma.leadSource.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-a', isActive: true }) }));
  });

  it('requires assignment grants and an unambiguous active rep', async () => {
    const scope = access(true, [PERMISSIONS.LEADS_ASSIGN, PERMISSIONS.USERS_VIEW]);
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    await copilotLeadCreateService.tryHandle(req, 'Jane Doe', scope);
    await copilotLeadCreateService.tryHandle(req, 'jane@example.ca', scope);
    await copilotLeadCreateService.tryHandle(req, '604-555-0101', scope);
    await copilotLeadCreateService.tryHandle(req, 'Acme Roofing', scope);
    await copilotLeadCreateService.tryHandle(req, 'skip', scope);
    (prisma.employee.findMany as jest.Mock).mockResolvedValue([{ id: 'one', user: { firstName: 'Alex', lastName: 'A' } }, { id: 'two', user: { firstName: 'Alex', lastName: 'B' } }]);
    expect((await copilotLeadCreateService.tryHandle(req, 'Alex', scope))?.answer).toContain('More than one');
    expect(state.pendingAction.nextField).toBe('assignedRep');
    await expect(copilotLeadCreateService.tryHandle(req, 'Alex', access())).rejects.toMatchObject({ statusCode: 403 });
  });

  it('runs qualified status through the lifecycle manager after creation', async () => {
    const scope = access(true, [PERMISSIONS.LEADS_UPDATE]);
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    await copilotLeadCreateService.tryHandle(req, 'Jane Doe', scope);
    await copilotLeadCreateService.tryHandle(req, 'jane@example.ca', scope);
    await copilotLeadCreateService.tryHandle(req, '604-555-0101', scope);
    await copilotLeadCreateService.tryHandle(req, 'Acme Roofing', scope);
    await copilotLeadCreateService.tryHandle(req, 'skip', scope);
    await copilotLeadCreateService.tryHandle(req, 'auto', scope);
    await copilotLeadCreateService.tryHandle(req, 'Qualified', scope);
    await copilotLeadCreateService.tryHandle(req, '$1,000-$2,000', scope);
    await copilotLeadCreateService.tryHandle(req, '1-3 months', scope);
    await copilotLeadCreateService.tryHandle(req, 'Roofing sales CRM', scope);
    await copilotLeadCreateService.tryHandle(req, 'yes', scope);
    expect(createLead).toHaveBeenCalledWith(req, 'tenant-a', expect.objectContaining({ status: 'NEW', budgetRange: '$1,000-$2,000', purchaseTimeline: '1-3 months', useCase: 'Roofing sales CRM' }), 'employee-a');
    expect(leadsManager.updateLeadStatus).toHaveBeenCalledWith(req, 'new-lead-id', 'tenant-a', 'QUALIFIED');
  });
});
