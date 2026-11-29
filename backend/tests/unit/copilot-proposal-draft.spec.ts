jest.mock('../../src/config/database', () => ({ prisma: {
  project: { findFirst: jest.fn() }, client: { findFirst: jest.fn() }, contact: { findFirst: jest.fn() },
} }));
jest.mock('../../src/modules/quotes/quotes.service', () => ({ quotesService: { create: jest.fn() } }));
jest.mock('../../src/modules/automation/legacy-automation.guard', () => ({ isLegacyRoofingAutomationEnabled: jest.fn() }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { copilotProposalDraftService } from '../../src/modules/copilot/copilot-proposal-draft.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { prisma } from '../../src/config/database';
import { quotesService } from '../../src/modules/quotes/quotes.service';
import { isLegacyRoofingAutomationEnabled } from '../../src/modules/automation/legacy-automation.guard';

const accountId = '11111111-1111-4111-8111-111111111111';
const contactId = '22222222-2222-4222-8222-222222222222';
const dealId = '44444444-4444-4444-8444-444444444444';
const req = { employee: { id: 'employee-a' } } as any;
let state: any;

function access(full: boolean, grants: string[] = []) {
  return new CopilotAccess({
    ...req, context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'finance', 'projects', 'clients', 'contacts'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...grants],
    dataAccess: { hasFullAccess: full, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a' },
  } as any);
}

async function say(message: string, full = true, grants = [PERMISSIONS.QUOTES_CREATE, PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.CLIENTS_VIEW, PERMISSIONS.CONTACTS_VIEW]) {
  return copilotProposalDraftService.tryHandle(req, message, access(full, grants));
}

beforeEach(() => {
  jest.clearAllMocks();
  state = {};
  (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
  (copilotSessionService.setState as jest.Mock).mockImplementation(async (_tenant, _employee, next) => { state = next; });
  (copilotSessionService.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
  (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async (_tenant, _employee, kind, nonce) => {
    if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
    state = {};
    return true;
  });
  (isLegacyRoofingAutomationEnabled as jest.Mock).mockResolvedValue(false);
  (prisma.project.findFirst as jest.Mock).mockResolvedValue({ id: dealId, name: 'Acme CRM', clientId: accountId, contactId, dealStatus: 'Proposal Sent' });
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ id: accountId });
  (prisma.contact.findFirst as jest.Mock).mockResolvedValue({ id: contactId });
  (quotesService.create as jest.Mock).mockResolvedValue({ id: 'proposal-a', quoteNumber: 'P-100' });
});

it('creates a draft through the proposal lifecycle only after confirmation', async () => {
  expect((await say('Prepare proposal'))?.answer).toContain('deal ID');
  await say(dealId);
  await say('Roofer CRM Annual Plan');
  await say('Annual subscription');
  await say('1200');
  await say('CAD');
  expect((await say('2099-12-01'))?.answer).toContain('does not email anyone');
  expect(quotesService.create).not.toHaveBeenCalled();
  expect((await say('yes'))?.answer).toContain('Created draft proposal');
  expect(quotesService.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ dealId, clientId: accountId, contactId, items: [{ description: 'Annual subscription', quantity: 1, unitPrice: 1200, total: 1200 }] }), 'employee-a');
  expect(await say('yes')).toBeNull();
});

it('allows restricted users to prepare a draft when granted create and deal access', async () => {
  expect((await say('Prepare proposal', false))?.answer).toContain('deal ID');
  expect(quotesService.create).not.toHaveBeenCalled();
});

it('rechecks linked deal and permissions before saving', async () => {
  await say('Draft proposal');
  await say(dealId);
  await say('Annual plan');
  await say('Subscription');
  await say('1200');
  await say('CAD');
  await say('2099-12-01');
  await expect(say('yes', true, [PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.CLIENTS_VIEW, PERMISSIONS.CONTACTS_VIEW])).rejects.toMatchObject({ statusCode: 403 });
  (prisma.project.findFirst as jest.Mock).mockResolvedValueOnce({ id: dealId, name: 'Acme CRM', clientId: accountId, contactId: null, dealStatus: 'Proposal Sent' });
  expect((await say('yes'))?.answer).toContain('changed');
  expect(quotesService.create).not.toHaveBeenCalled();
});

it('refuses the legacy roofing quote flow', async () => {
  (isLegacyRoofingAutomationEnabled as jest.Mock).mockResolvedValue(true);
  expect((await say('Prepare proposal'))?.answer).toContain('unavailable');
  expect(quotesService.create).not.toHaveBeenCalled();
});
