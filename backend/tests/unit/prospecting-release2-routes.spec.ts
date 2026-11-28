import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';

jest.mock('../../src/config/database', () => ({ prisma: {
  prospectingCampaign: { findFirst: jest.fn() }, prospectingCandidate: { count: jest.fn(), findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
  prospectingRun: { findUnique: jest.fn(), findMany: jest.fn() }, prospectingProviderCredential: { findUnique: jest.fn() }, $transaction: jest.fn(),
  contact: { findFirst: jest.fn() }, client: { findFirst: jest.fn() },
} }));
jest.mock('../../src/common/middleware/auth.middleware', () => ({ loadEmployee: (_req: any, _res: any, next: any) => next() }));
jest.mock('../../src/modules/audit/audit.service', () => ({ auditService: { logWithContext: jest.fn() } }));
jest.mock('../../src/modules/leads/leads.manager', () => ({ leadsManager: { createLead: jest.fn() } }));
jest.mock('../../src/modules/leads/duplicate-detection.service', () => ({ duplicateDetectionService: { findDuplicates: jest.fn() } }));
jest.mock('../../src/modules/prospecting/apollo-source', () => {
  const actual = jest.requireActual('../../src/modules/prospecting/apollo-source');
  return { ...actual, searchApolloPeople: jest.fn() };
});
import routes from '../../src/modules/prospecting/prospecting-release2.routes';
import { prisma } from '../../src/config/database';
import { leadsManager } from '../../src/modules/leads/leads.manager';
import { duplicateDetectionService } from '../../src/modules/leads/duplicate-detection.service';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { searchApolloPeople } from '../../src/modules/prospecting/apollo-source';
const db = prisma as any;
const campaignId = '3990eab8-3e50-4632-9341-28115e8bf434';
const candidateId = 'f4d624e4-fc3f-4397-aa18-e4a32839557c';
const key = 'd7f2e13c-0eee-48fa-94a9-aa314df37d18';
const file = 'firstName,lastName,companyName,email,phone,region\nAda,Lovelace,Acme,ada@example.com,4165551212,Ontario\n';
const permissions = [PERMISSIONS.AUTOMATION_VIEW, PERMISSIONS.AUTOMATION_RUN, PERMISSIONS.LEADS_VIEW, PERMISSIONS.LEADS_IMPORT, PERMISSIONS.LEADS_CREATE];
let server: Server; let base: string;
async function post(path: string, options: { tenant?: string; permissions?: string[]; csv?: boolean; token?: string; body?: unknown } = {}) {
  const form = new FormData(); form.append('file', new Blob([file], { type: 'text/csv' }), 'prospects.csv');
  if (options.token) { form.append('previewToken', options.token); form.append('idempotencyKey', key); }
  const response = await fetch(`${base}/prospecting${path}`, { method: 'POST', headers: { 'x-tenant': options.tenant || 'tenant-a', 'x-permissions': (options.permissions || permissions).join(','), ...(options.csv ? {} : { 'content-type': 'application/json' }) }, body: options.csv ? form : JSON.stringify(options.body || {}) });
  return { status: response.status, body: await response.json() as any };
}
async function patch(path: string, body: unknown) {
  const response = await fetch(`${base}/prospecting${path}`, { method: 'PATCH', headers: { 'x-tenant': 'tenant-a', 'x-permissions': permissions.join(','), 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as any };
}
beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use((req: any, _res, next) => { req.context = { tenantId: req.headers['x-tenant'] || 'tenant-a' }; req.tenant = { id: req.context.tenantId, settings: { enabledModules: ['automation', 'ai-assistant'] } }; req.employee = { id: 'employee-a', role: { name: 'Sales', isSystemRole: false } }; req.user = { employeeId: 'employee-a' }; req.permissions = String(req.headers['x-permissions'] || '').split(','); next(); });
  app.use('/prospecting', routes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }); app.use(errors);
  server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); }); base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  jest.clearAllMocks();
  db.prospectingCampaign.findFirst.mockImplementation(async ({ where }: any) => where.tenantId === 'tenant-a' && where.id === campaignId ? { id: campaignId, tenantId: 'tenant-a', status: 'DRAFT', maxCandidates: 20, criteria: { regions: ['Ontario'] }, name: 'Ontario' } : null);
  db.prospectingCandidate.count.mockResolvedValue(0);
  db.prospectingCandidate.findFirst.mockResolvedValue(null);
  db.prospectingProviderCredential.findUnique.mockResolvedValue({ provider: 'apollo', apiKeyEncrypted: 'test-apollo-key' });
  db.contact.findFirst.mockResolvedValue(null); db.client.findFirst.mockResolvedValue(null);
  (duplicateDetectionService.findDuplicates as jest.Mock).mockResolvedValue({ hasDuplicates: false, duplicates: [] });
});
test('People Search preview requires permissions and an Apollo key', async () => {
  (searchApolloPeople as jest.Mock).mockResolvedValue([{ id: 'person123', firstName: 'Ada', lastName: 'Lovelace', company: 'Acme', title: 'Owner', region: 'Ontario', industry: '', website: '' }]);
  expect((await post(`/campaigns/${campaignId}/discovery/preview`, { body: { region: 'Ontario' }, permissions: [PERMISSIONS.AUTOMATION_RUN] })).status).toBe(403);
  const result = await post(`/campaigns/${campaignId}/discovery/preview`, { body: { region: 'Ontario' } });
  expect(result).toMatchObject({ status: 200, body: { data: { costCredits: 0, capacityLeft: 20 } } });
  expect(result.body.data.results).toHaveLength(1);
  db.prospectingProviderCredential.findUnique.mockResolvedValue({ provider: 'bettercontact', apiKeyEncrypted: 'another-key' });
  expect((await post(`/campaigns/${campaignId}/discovery/preview`, { body: { region: 'Ontario' } })).status).toBe(400);
});
test('discovery confirmation stores only signed preview data', async () => {
  (searchApolloPeople as jest.Mock).mockResolvedValue([{ id: 'person123', firstName: 'Ada', lastName: 'Lovelace', company: 'Acme', title: 'Owner', region: 'Ontario', industry: '', website: '' }]);
  const preview = (await post(`/campaigns/${campaignId}/discovery/preview`, { body: { region: 'Ontario' } })).body.data;
  const body = { ...preview, idempotencyKey: key };
  expect((await post(`/campaigns/${campaignId}/discovery/confirm`, { body: { ...body, results: [{ ...body.results[0], company: 'Tampered' }] } })).status).toBe(400);
  const inserted: any[] = [];
  db.prospectingRun.findUnique.mockResolvedValue(null);
  db.$transaction.mockImplementation(async (callback: any) => callback({
    $queryRaw: async () => [{ id: campaignId }],
    prospectingCandidate: { count: async () => 0, createMany: async ({ data }: any) => { inserted.push(...data); return { count: data.length }; } },
    prospectingRun: { create: async ({ data }: any) => ({ id: 'run-discovery', ...data }), update: async ({ data }: any) => ({ id: 'run-discovery', ...data }) },
  }));
  const result = await post(`/campaigns/${campaignId}/discovery/confirm`, { body });
  expect(result.status).toBe(200);
  expect(inserted).toMatchObject([{ sourceRecordKey: 'apollo:person123', status: 'PENDING' }]);
  expect(inserted[0].email).toBeUndefined();
  expect(searchApolloPeople).toHaveBeenCalledTimes(1);
});
test('approved discovered person needs valid manually supplied contact details', async () => {
  db.prospectingCandidate.findFirst.mockResolvedValue({ id: candidateId, campaignId, tenantId: 'tenant-a', status: 'APPROVED', createdLeadId: null,
    run: { sourceType: 'APOLLO_PEOPLE' }, proposedFields: { firstName: 'Ada', lastName: 'Lovelace', companyName: 'Acme' } });
  db.prospectingCandidate.updateMany.mockResolvedValue({ count: 1 });
  expect((await patch(`/campaigns/${campaignId}/candidates/${candidateId}/contact-details`, { email: 'bad', phone: '4165551212' })).status).toBe(400);
  const result = await patch(`/campaigns/${campaignId}/candidates/${candidateId}/contact-details`, { email: 'ada@example.com', phone: '4165551212' });
  expect(result).toMatchObject({ status: 200, body: { data: { readyForLead: true } } });
  expect(db.prospectingCandidate.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ email: 'ada@example.com', phone: '4165551212' }) }));
});
test('CSV preview returns zero cost and a scoped confirmation token', async () => {
  const result = await post(`/campaigns/${campaignId}/imports/preview`, { csv: true });
  expect(result).toMatchObject({ status: 200, body: { data: { acceptedCount: 1, rejectedCount: 0, costCredits: 0 } } });
  expect(result.body.data.previewToken).toMatch(/^\d+\.[a-f0-9]{64}$/);
});
test('import cannot run without preview token or permission', async () => {
  expect((await post(`/campaigns/${campaignId}/imports`, { csv: true })).status).toBe(400);
  expect((await post(`/campaigns/${campaignId}/imports/preview`, { csv: true, permissions: [PERMISSIONS.AUTOMATION_RUN] })).status).toBe(403);
  expect((await post(`/campaigns/${campaignId}/imports/preview`, { csv: true, tenant: 'tenant-b' })).status).toBe(404);
});
test('unapproved candidate cannot become a CRM lead', async () => {
  db.prospectingCandidate.findFirst.mockResolvedValue({ id: candidateId, tenantId: 'tenant-a', campaignId, status: 'PENDING' });
  const result = await post(`/campaigns/${campaignId}/candidates/${candidateId}/create-lead`);
  expect(result.status).toBe(409);
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
test('a previously created candidate returns its existing CRM lead', async () => {
  db.prospectingCandidate.findFirst.mockResolvedValue({ id: candidateId, tenantId: 'tenant-a', campaignId, status: 'APPROVED', createdLeadId: 'lead-a' });
  const result = await post(`/campaigns/${campaignId}/candidates/${candidateId}/create-lead`);
  expect(result).toMatchObject({ status: 200, body: { data: { leadId: 'lead-a', alreadyCreated: true } } });
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
test('confirmed CSV import creates a zero-cost run and review candidate exactly once', async () => {
  const preview = await post(`/campaigns/${campaignId}/imports/preview`, { csv: true });
  const token = preview.body.data.previewToken;
  const createdCandidates: any[] = [];
  const run = { id: 'run-a', campaignId, tenantId: 'tenant-a', fileHash: '', sourceType: 'CSV', acceptedCount: 1, rejectedCount: 0 };
  db.prospectingRun.findUnique.mockResolvedValue(null);
  db.$transaction.mockImplementation(async (callback: any) => callback({
    $queryRaw: async () => [{ id: campaignId }],
    prospectingCandidate: { count: async () => 0, createMany: async ({ data }: any) => { createdCandidates.push(...data); return { count: data.length }; } },
    prospectingRun: { create: async ({ data }: any) => Object.assign(run, data), update: async ({ data }: any) => Object.assign(run, data) },
    lead: { findMany: async () => [] }, contact: { findMany: async () => [] }, client: { findMany: async () => [] },
  }));
  const result = await post(`/campaigns/${campaignId}/imports`, { csv: true, token });
  expect(result.status).toBe(200);
  expect(result.body.data).toMatchObject({ acceptedCount: 1, rejectedCount: 0, sourceType: 'CSV' });
  expect(createdCandidates).toMatchObject([{ tenantId: 'tenant-a', campaignId, status: 'PENDING', email: 'ada@example.com' }]);
});
test('approved candidate creates a lead through CRM service and claims it atomically', async () => {
  db.prospectingCandidate.findFirst.mockResolvedValue({ id: candidateId, tenantId: 'tenant-a', campaignId, status: 'APPROVED',
    email: 'ada@example.com', phone: '4165551212', proposedFields: { firstName: 'Ada', lastName: 'Lovelace', companyName: 'Acme', email: 'ada@example.com', phone: '4165551212' } });
  const claim = jest.fn().mockResolvedValue({ count: 1 });
  (leadsManager.createLead as jest.Mock).mockImplementation(async (_req, _tenant, _input, _actor, options) => {
    await options.onCreated({ $queryRaw: async (parts: TemplateStringsArray) => parts[0].includes('"ProspectingCampaign"') ? [{ id: campaignId }] : [], contact: { findFirst: async () => null }, client: { findFirst: async () => null }, prospectingCandidate: { updateMany: claim } }, { id: 'lead-a' });
    return { id: 'lead-a' };
  });
  const result = await post(`/campaigns/${campaignId}/candidates/${candidateId}/create-lead`);
  expect(result).toMatchObject({ status: 200, body: { data: { leadId: 'lead-a', alreadyCreated: false } } });
  expect(leadsManager.createLead).toHaveBeenCalledWith(expect.anything(), 'tenant-a', expect.objectContaining({ firstName: 'Ada', leadSourceUTM: 'Prospecting CSV' }), 'employee-a', expect.anything());
  expect(claim).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ createdLeadId: null }) }));
});
test('batch review returns per-candidate outcomes and never approves outside the campaign', async () => {
  const updateMany = jest.fn().mockResolvedValueOnce({ count: 1 }).mockResolvedValueOnce({ count: 0 });
  db.prospectingCandidate.updateMany = updateMany;
  const other = '7a97060c-236b-4980-84ff-694717797f85';
  const result = await post(`/campaigns/${campaignId}/candidates/batch-review`, { body: { candidateIds: [candidateId, other], status: 'APPROVED' } });
  expect(result).toMatchObject({ status: 200, body: { data: { results: [{ candidateId, reviewed: true }, { candidateId: other, reviewed: false }] } } });
  expect(updateMany).toHaveBeenCalledWith({ where: expect.objectContaining({ tenantId: 'tenant-a', campaignId, status: 'PENDING' }), data: expect.anything() });
});
test('existing contact prevents creating another CRM lead', async () => {
  db.prospectingCandidate.findFirst.mockResolvedValue({ id: candidateId, tenantId: 'tenant-a', campaignId, status: 'APPROVED',
    email: 'ada@example.com', phone: '4165551212', proposedFields: { firstName: 'Ada', lastName: 'Lovelace', companyName: 'Acme', email: 'ada@example.com', phone: '4165551212' } });
  db.contact.findFirst.mockResolvedValue({ id: 'contact-a' });
  const result = await post(`/campaigns/${campaignId}/candidates/${candidateId}/create-lead`);
  expect(result.status).toBe(409);
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
test('a lead appearing during final transaction check aborts candidate lead creation', async () => {
  db.prospectingCandidate.findFirst.mockResolvedValue({ id: candidateId, tenantId: 'tenant-a', campaignId, status: 'APPROVED',
    email: 'ada@example.com', phone: '4165551212', proposedFields: { firstName: 'Ada', lastName: 'Lovelace', companyName: 'Acme', email: 'ada@example.com', phone: '4165551212' } });
  const claim = jest.fn();
  (leadsManager.createLead as jest.Mock).mockImplementation(async (_req, _tenant, _input, _actor, options) => {
    await options.onCreated({
      $queryRaw: async (parts: TemplateStringsArray) => parts[0].includes('"ProspectingCampaign"') ? [{ id: campaignId }] : parts[0].includes('FROM "Lead"') ? [{ id: 'other-lead' }] : [],
      contact: { findFirst: async () => null }, client: { findFirst: async () => null }, prospectingCandidate: { updateMany: claim },
    }, { id: 'new-lead' });
  });
  const result = await post(`/campaigns/${campaignId}/candidates/${candidateId}/create-lead`);
  expect(result.status).toBe(409);
  expect(claim).not.toHaveBeenCalled();
});
