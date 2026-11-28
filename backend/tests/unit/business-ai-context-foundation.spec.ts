jest.mock('../../src/config/database', () => ({ prisma: {
  tenant: { findUniqueOrThrow: jest.fn(), update: jest.fn() }, $transaction: jest.fn(),
} }));
import { prisma } from '../../src/config/database';
import { businessContextController } from '../../src/modules/copilot/business-context.controller';
const db = prisma as any;
let settings: Record<string, any>;
const request = (body: unknown = {}) => ({ body, context: { tenantId: 'tenant-a' }, user: { userId: 'user-a' } } as any);
const response = () => { const res: any = { statusCode: 200, body: null }; res.status = jest.fn((code: number) => { res.statusCode = code; return res; }); res.json = jest.fn((body: unknown) => { res.body = body; return res; }); return res; };
const next = jest.fn();
beforeEach(() => {
  jest.clearAllMocks(); settings = {};
  db.tenant.findUniqueOrThrow.mockImplementation(async ({ where }: any) => { expect(where.id).toBe('tenant-a'); return { settings }; });
  db.tenant.update.mockImplementation(async ({ where, data }: any) => { expect(where.id).toBe('tenant-a'); settings = data.settings; return { settings }; });
  db.$transaction.mockImplementation(async (fn: any) => fn(db));
});
const context = { businessName: 'Roof Co', description: 'Roofing', services: 'Roof repair', idealCustomer: 'Commercial owners', serviceArea: 'Ontario', openingHours: '', frequentlyAskedQuestions: '', agentInstructions: '', escalationInstructions: '', approvedWhatsAppTemplate: '', prospectIndustries: 'Construction', prospectCompanySizes: '10-50', prospectJobTitles: 'Owner', prospectExclusions: 'Competitors', approvedClaims: 'Insured', prospectLanguage: 'English' };
test('saves targeting fields and reports draft readiness with update metadata', async () => {
  const res = response(); await businessContextController.update(request(context), res, next);
  expect(next).not.toHaveBeenCalled();
  expect(res.body.data.automationStatus).toBe('ready_for_drafts');
  expect(settings.businessAiContext.prospectIndustries).toBe('Construction');
  expect(settings.businessAiContextUpdatedBy).toBe('user-a');
  expect(settings.businessAiContextUpdatedAt).toBeTruthy();
  const read = response(); await businessContextController.get(request(), read, next);
  expect(read.body.data.prospectJobTitles).toBe('Owner');
  expect(read.body.data.lastUpdatedAt).toBeTruthy();
});
test('incomplete context is not ready for a draft', async () => {
  settings = { businessAiContext: { services: 'Roof repair' } };
  const res = response(); await businessContextController.get(request(), res, next);
  expect(res.body.data.automationStatus).toBe('needs_business_context');
});
test('unknown or oversized fields cannot be saved', async () => {
  const res = response(); await businessContextController.update(request({ ...context, secret: 'unexpected' }), res, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  expect(db.tenant.update).not.toHaveBeenCalled();
  next.mockClear();
  await businessContextController.update(request({ ...context, services: 'a'.repeat(10001) }), res, next);
  expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
});
