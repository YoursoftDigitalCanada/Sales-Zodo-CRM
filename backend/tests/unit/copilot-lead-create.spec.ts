jest.mock('../../src/config/database', () => ({ prisma: {} }));
jest.mock('../../src/modules/leads/leads.service', () => ({
  DuplicateLeadError: class DuplicateLeadError extends Error {},
}));
jest.mock('../../src/modules/leads/leads.manager', () => ({
  leadsManager: { createLead: jest.fn() },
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

const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const duplicates = duplicateDetectionService.findDuplicates as jest.Mock;
const createLead = leadsManager.createLead as jest.Mock;
const req = { employee: { id: 'employee-a', role: { name: 'Sales', isSystemRole: false } } } as any;

function access(canCreate = true) {
  return new CopilotAccess({
    ...req,
    context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'leads'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(canCreate ? [PERMISSIONS.LEADS_CREATE] : [])],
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
    return copilotLeadCreateService.tryHandle(req, 'Acme Roofing', scope);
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

  it('validates a correction before confirmation and saves the corrected value', async () => {
    const scope = access();
    await completeDraft(scope);
    const invalid = await copilotLeadCreateService.tryHandle(req, 'email: invalid', scope);
    expect(invalid?.answer).toContain('email');
    expect(state.pendingAction.values.email).toBe('jane@example.ca');
    const revised = await copilotLeadCreateService.tryHandle(req, 'email: jane.new@example.ca', scope);
    expect(revised?.answer).toContain('jane.new@example.ca');
    await copilotLeadCreateService.tryHandle(req, 'yes', scope);
    expect(createLead).toHaveBeenCalledWith(req, 'tenant-a', expect.objectContaining({
      email: 'jane.new@example.ca',
    }), 'employee-a');
  });

  it('accepts several lead fields in one message and asks only for missing fields', async () => {
    const scope = access();
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    const next = await copilotLeadCreateService.tryHandle(req, 'Jane, Doe, +1 604 555 0101', scope);
    expect(next?.answer).toContain('work email');
    expect(state.pendingAction.values).toMatchObject({ firstName: 'Jane', lastName: 'Doe', phone: '+1 604 555 0101' });
    const preview = await copilotLeadCreateService.tryHandle(req, 'email: jane@example.ca, company: Acme Roofing', scope);
    expect(preview?.answer).toContain('Please review');
    expect(preview?.answer).toContain('Acme Roofing');
  });

  it('accepts a complete lead after the create command without saving before yes', async () => {
    const scope = access();
    const preview = await copilotLeadCreateService.tryHandle(req,
      'Create a lead: Jane Doe, jane@example.ca, +1 604 555 0101, Acme Roofing', scope);
    expect(preview?.answer).toContain('Please review');
    expect(createLead).not.toHaveBeenCalled();
    await copilotLeadCreateService.tryHandle(req, 'yes', scope);
    expect(createLead).toHaveBeenCalledTimes(1);
  });

  it('does not save partial fields when a multi-field message is invalid', async () => {
    const scope = access();
    await copilotLeadCreateService.tryHandle(req, 'Create a lead', scope);
    const answer = await copilotLeadCreateService.tryHandle(req, 'Jane Doe, bad-email, 6045550101, Acme Roofing', scope);
    expect(answer?.answer).toContain('email');
    expect(state.pendingAction.values).toEqual({});
    expect(state.pendingAction.nextField).toBe('fullName');
  });

  it('expires an old draft before saving', async () => {
    await completeDraft();
    state.pendingAction.createdAt = Date.now() - 16 * 60 * 1000;
    const result = await copilotLeadCreateService.tryHandle(req, 'yes', access());
    expect(result?.answer).toContain('expired');
    expect(createLead).not.toHaveBeenCalled();
  });
});
