jest.mock('../../src/config/database', () => ({ prisma: {
  tenant: { findUniqueOrThrow: jest.fn() },
  prospectingCampaign: { upsert: jest.fn() },
} }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));
jest.mock('../../src/modules/audit/audit.service', () => ({ auditService: { logWithContext: jest.fn() } }));
import { prisma } from '../../src/config/database';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { copilotProspectingDraftService } from '../../src/modules/copilot/copilot-prospecting-draft.service';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const db = prisma as any;
const session = copilotSessionService as jest.Mocked<typeof copilotSessionService>;
const state = new Map<string, any>();
const request = (tenantId = 'tenant-a', permissions: string[] = [PERMISSIONS.AUTOMATION_CREATE], enabledModules = ['ai-assistant', 'automation']) => ({
  context: { tenantId }, employee: { id: 'employee-a', role: { name: 'Sales', isSystemRole: false } },
  tenant: { id: tenantId, settings: { enabledModules } }, permissions,
} as any);
const key = (tenantId: string, employeeId: string) => `${tenantId}:${employeeId}`;

beforeEach(() => {
  jest.clearAllMocks(); state.clear();
  (session.getState as jest.Mock).mockImplementation(async (tenant, employee) => state.get(key(tenant, employee)) || {});
  (session.setState as jest.Mock).mockImplementation(async (tenant, employee, value) => { state.set(key(tenant, employee), value); });
  (session.clearState as jest.Mock).mockImplementation(async (tenant, employee) => { state.delete(key(tenant, employee)); });
  (session.consumePendingAction as jest.Mock).mockImplementation(async (tenant, employee, kind, nonce) => {
    const current = state.get(key(tenant, employee))?.pendingAction;
    if (current?.kind !== kind || current?.nonce !== nonce) return null;
    state.delete(key(tenant, employee)); return current;
  });
  db.tenant.findUniqueOrThrow.mockResolvedValue({ settings: { businessAiContext: { services: 'Roof repair', idealCustomer: 'Commercial owners', serviceArea: 'Ontario' } } });
  db.prospectingCampaign.upsert.mockImplementation(async ({ create }: any) => ({ id: 'campaign-a', ...create }));
});
async function collect(req = request()) {
  await copilotProspectingDraftService.tryHandle(req, 'Create prospecting campaign');
  await copilotProspectingDraftService.tryHandle(req, 'Ontario roofing');
  await copilotProspectingDraftService.tryHandle(req, 'Ontario');
  await copilotProspectingDraftService.tryHandle(req, '20');
  return copilotProspectingDraftService.tryHandle(req, '10');
}

test('asks one field at a time, previews, and saves only on yes', async () => {
  const req = request();
  const first = await copilotProspectingDraftService.tryHandle(req, 'Create prospecting campaign');
  expect(first?.answer).toContain('called');
  await copilotProspectingDraftService.tryHandle(req, 'Ontario roofing');
  expect((await copilotProspectingDraftService.tryHandle(req, 'Ontario'))?.answer).toContain('maximum number');
  expect((await copilotProspectingDraftService.tryHandle(req, '20'))?.answer).toContain('provider credit');
  const preview = await copilotProspectingDraftService.tryHandle(req, '10');
  expect(preview?.answer).toContain('No discovery or sending');
  expect(db.prospectingCampaign.upsert).not.toHaveBeenCalled();
  const saved = await copilotProspectingDraftService.tryHandle(req, 'yes');
  expect(saved?.answer).toContain('/ai/prospecting');
  expect(db.prospectingCampaign.upsert).toHaveBeenCalledWith({ create: expect.objectContaining({ tenantId: 'tenant-a', maxCandidates: 20, maxPaidLookups: 0, maxCredits: 10 }), update: {}, where: expect.any(Object) });
  expect((await copilotProspectingDraftService.tryHandle(req, 'yes'))).toBeNull();
  expect(db.prospectingCampaign.upsert).toHaveBeenCalledTimes(1);
});
test('rejects invalid candidate counts and credit budgets without advancing', async () => {
  const req = request();
  await copilotProspectingDraftService.tryHandle(req, 'Create prospecting campaign');
  await copilotProspectingDraftService.tryHandle(req, 'Ontario roofing');
  await copilotProspectingDraftService.tryHandle(req, 'Ontario');
  expect((await copilotProspectingDraftService.tryHandle(req, '201'))?.answer).toContain('1–200');
  await copilotProspectingDraftService.tryHandle(req, '20');
  expect((await copilotProspectingDraftService.tryHandle(req, '-1'))?.answer).toContain('0–10000');
  expect(db.prospectingCampaign.upsert).not.toHaveBeenCalled();
});
test('cancellation and expiration save nothing', async () => {
  const req = request();
  await copilotProspectingDraftService.tryHandle(req, 'Create prospecting campaign');
  expect((await copilotProspectingDraftService.tryHandle(req, 'cancel'))?.answer).toContain('Nothing was saved');
  await copilotProspectingDraftService.tryHandle(req, 'Create prospecting campaign');
  state.get(key('tenant-a', 'employee-a')).pendingAction.createdAt = Date.now() - 16 * 60_000;
  expect((await copilotProspectingDraftService.tryHandle(req, 'anything'))?.answer).toContain('expired');
  expect(db.prospectingCampaign.upsert).not.toHaveBeenCalled();
});
test('requires automation.create and enabled automation module', async () => {
  await expect(copilotProspectingDraftService.tryHandle(request('tenant-a', []), 'Create prospecting campaign')).rejects.toMatchObject({ statusCode: 403 });
  await expect(copilotProspectingDraftService.tryHandle(request('tenant-a', [PERMISSIONS.AUTOMATION_CREATE], ['ai-assistant']), 'Create prospecting campaign')).rejects.toMatchObject({ statusCode: 403 });
});
test('session state stays inside the current workspace', async () => {
  await copilotProspectingDraftService.tryHandle(request('tenant-a'), 'Create prospecting campaign');
  expect(state.has(key('tenant-a', 'employee-a'))).toBe(true);
  expect((await copilotProspectingDraftService.tryHandle(request('tenant-b'), 'Ontario roofing'))).toBeNull();
  expect(state.has(key('tenant-b', 'employee-a'))).toBe(false);
});
test('missing business context blocks confirmation', async () => {
  await collect();
  db.tenant.findUniqueOrThrow.mockResolvedValue({ settings: { businessAiContext: {} } });
  expect((await copilotProspectingDraftService.tryHandle(request(), 'yes'))?.answer).toContain('Complete your business context');
  expect(db.prospectingCampaign.upsert).not.toHaveBeenCalled();
});
test('import request guides permitted user to confirmed CSV flow', async () => {
  const allowed = request('tenant-a', [PERMISSIONS.AUTOMATION_RUN, PERMISSIONS.LEADS_IMPORT]);
  const response = await copilotProspectingDraftService.tryHandle(allowed, 'Import prospects from CSV');
  expect(response?.answer).toContain('/ai/prospecting');
  expect(response?.answer.toLowerCase()).toContain('confirm');
  expect(db.prospectingCampaign.upsert).not.toHaveBeenCalled();
  await expect(copilotProspectingDraftService.tryHandle(request('tenant-a', [PERMISSIONS.AUTOMATION_RUN]), 'Import prospects from CSV')).rejects.toMatchObject({ statusCode: 403 });
});
test('discovery request guides authorized user to People Search review', async () => {
  const allowed = request('tenant-a', [PERMISSIONS.AUTOMATION_RUN, PERMISSIONS.LEADS_IMPORT]);
  const response = await copilotProspectingDraftService.tryHandle(allowed, 'Find prospects for my campaign');
  expect(response?.answer).toContain('People Search');
  expect(response?.answer.toLowerCase()).toContain('confirm');
  expect(db.prospectingCampaign.upsert).not.toHaveBeenCalled();
  await expect(copilotProspectingDraftService.tryHandle(request('tenant-a', [PERMISSIONS.AUTOMATION_RUN]), 'Find prospects')).rejects.toMatchObject({ statusCode: 403 });
});
