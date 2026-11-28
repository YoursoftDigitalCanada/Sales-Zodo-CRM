import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';

jest.mock('../../src/config/database', () => ({ prisma: {
  tenant: { findUniqueOrThrow: jest.fn(), update: jest.fn() },
  prospectingProviderCredential: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn() },
  prospectingCampaign: { findMany: jest.fn(), findUnique: jest.fn(), findFirst: jest.fn(), findFirstOrThrow: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
  prospectingCandidate: { updateMany: jest.fn() },
  $transaction: jest.fn(),
} }));
jest.mock('../../src/common/middleware/auth.middleware', () => ({ loadEmployee: (_req: any, _res: any, next: any) => next() }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() } }));
jest.mock('../../src/modules/prospecting/provider-client', () => ({ checkBetterContactAccount: jest.fn() }));
jest.mock('../../src/modules/audit/audit.service', () => ({ auditService: { logWithContext: jest.fn() } }));

import { prisma } from '../../src/config/database';
import routes from '../../src/modules/prospecting/prospecting.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { checkBetterContactAccount } from '../../src/modules/prospecting/provider-client';

const db = prisma as any;
const campaignId = '3990eab8-3e50-4632-9341-28115e8bf434';
const candidateId = 'f4d624e4-fc3f-4397-aa18-e4a32839557c';
const key = 'd7f2e13c-0eee-48fa-94a9-aa314df37d18';
const context = { services: 'Roof repair', idealCustomer: 'Commercial properties', serviceArea: 'Ontario' };
const input = { name: 'Ontario roofers', criteria: { regions: ['Ontario'], industries: [], jobTitles: [], companySizes: [], exclusions: [], language: 'English' }, maxCandidates: 20, maxPaidLookups: 0, maxCredits: 20, idempotencyKey: key };
let campaigns: any[];
let candidates: any[];
let settings: Record<string, any>;
let credential: any;
let server: Server;
let base: string;

async function request(path: string, method = 'GET', body?: unknown, permissions: string[] = [PERMISSIONS.AUTOMATION_VIEW, PERMISSIONS.AUTOMATION_CREATE, PERMISSIONS.AUTOMATION_UPDATE, PERMISSIONS.SETTINGS_UPDATE, PERMISSIONS.LEADS_IMPORT, PERMISSIONS.AUTOMATION_RUN, PERMISSIONS.EMAILS_CREATE], tenantId = 'tenant-a', modules = ['automation', 'ai-assistant']) {
  const response = await fetch(`${base}/prospecting${path}`, { method, headers: { 'content-type': 'application/json', 'x-tenant': tenantId, 'x-permissions': permissions.join(','), 'x-modules': modules.join(',') }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: response.status, body: await response.json() };
}

beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use((req: any, _res, next) => { req.context = { tenantId: String(req.headers['x-tenant'] || 'tenant-a') }; req.tenant = { id: req.context.tenantId, settings: { enabledModules: String(req.headers['x-modules'] || '').split(',').filter(Boolean) } }; req.employee = { id: 'employee-a', role: { name: 'Sales', isSystemRole: false } }; req.permissions = String(req.headers['x-permissions'] || '').split(',').filter(Boolean); next(); });
  app.use('/prospecting', routes);
  const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode || 500).json({ success: false, message: error.message });
  app.use(errors);
  server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); });
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { if (server) await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  jest.clearAllMocks(); campaigns = []; candidates = []; settings = { businessAiContext: context }; credential = null;
  db.tenant.findUniqueOrThrow.mockImplementation(async () => ({ settings }));
  db.tenant.update.mockImplementation(async ({ data }: any) => { settings = data.settings; return { settings }; });
  db.$transaction.mockImplementation(async (fn: any) => fn(db));
  db.prospectingProviderCredential.findUnique.mockImplementation(async ({ where }: any) => where.tenantId === 'tenant-a' ? credential : null);
  db.prospectingProviderCredential.upsert.mockImplementation(async ({ create, update }: any) => { credential = credential ? { ...credential, ...update } : { ...create, verifiedAt: null }; return credential; });
  db.prospectingProviderCredential.update.mockImplementation(async ({ data }: any) => { credential = { ...credential, ...data }; return credential; });
  (checkBetterContactAccount as jest.Mock).mockResolvedValue({ creditsLeft: 50 });
  db.prospectingCampaign.findMany.mockImplementation(async ({ where }: any) => campaigns.filter(c => c.tenantId === where.tenantId));
  db.prospectingCampaign.findUnique.mockImplementation(async ({ where }: any) => campaigns.find(c => c.tenantId === where.tenantId_idempotencyKey.tenantId && c.idempotencyKey === where.tenantId_idempotencyKey.idempotencyKey) || null);
  db.prospectingCampaign.findFirst.mockImplementation(async ({ where }: any) => campaigns.find(c => c.tenantId === where.tenantId && c.id === where.id && (!where.status || c.status === where.status)) || null);
  db.prospectingCampaign.findFirstOrThrow.mockImplementation(async ({ where }: any) => campaigns.find(c => c.tenantId === where.tenantId && c.id === where.id) || Promise.reject(new Error('Missing')));
  db.prospectingCampaign.updateMany.mockImplementation(async ({ where, data }: any) => { const row = campaigns.find(c => c.tenantId === where.tenantId && c.id === where.id && c.status === where.status); if (!row) return { count: 0 }; Object.assign(row, data); return { count: 1 }; });
  db.prospectingCampaign.create.mockImplementation(async ({ data }: any) => { const row = { id: campaignId, status: 'DRAFT', ...data, createdAt: new Date() }; campaigns.push(row); return row; });
  db.prospectingCandidate.updateMany.mockImplementation(async ({ where, data }: any) => { const row = candidates.find(c => c.id === where.id && c.campaignId === where.campaignId && c.tenantId === where.tenantId && c.status === where.status); if (!row) return { count: 0 }; Object.assign(row, data); return { count: 1 }; });
});

test('status reports readiness and keeps discovery and sending off', async () => {
  const result = await request('/status');
  expect(result).toMatchObject({ status: 200, body: { data: { contextReady: true, discoveryEnabled: false, sendingEnabled: false } } });
});
test('incomplete business context blocks campaign creation', async () => {
  settings.businessAiContext = { services: 'Roof repair' };
  const result = await request('/campaigns', 'POST', input);
  expect(result.status).toBe(400); expect(db.prospectingCampaign.create).not.toHaveBeenCalled();
});
test('valid draft persists tenant scope, owner, budget and context snapshot', async () => {
  const result = await request('/campaigns', 'POST', input);
  expect(result.status).toBe(200); expect(db.prospectingCampaign.create).toHaveBeenCalledWith({ data: expect.objectContaining({ tenantId: 'tenant-a', ownerEmployeeId: 'employee-a', maxPaidLookups: 0, contextSnapshot: context }) });
  expect(result.body.data.contextSnapshot).toBeUndefined();
});
test('retry with same key returns existing campaign once', async () => {
  await request('/campaigns', 'POST', input); const retry = await request('/campaigns', 'POST', input);
  expect(retry.status).toBe(200); expect(db.prospectingCampaign.create).toHaveBeenCalledTimes(1);
});
test('concurrent same-key create resolves to one existing draft', async () => {
  db.prospectingCampaign.create.mockImplementationOnce(async ({ data }: any) => { campaigns.push({ id: campaignId, status: 'DRAFT', ...data }); throw { code: 'P2002' }; });
  const result = await request('/campaigns', 'POST', input);
  expect(result.status).toBe(200);
  expect(campaigns).toHaveLength(1);
});
test('reused key with changed campaign is a conflict', async () => {
  await request('/campaigns', 'POST', input); const retry = await request('/campaigns', 'POST', { ...input, name: 'Different' });
  expect(retry.status).toBe(409);
});
test('draft edits stay tenant-scoped and require update permission', async () => {
  await request('/campaigns', 'POST', input);
  const edited = { ...input, name: 'Ontario roof repairs' };
  delete (edited as any).idempotencyKey;
  expect((await request(`/campaigns/${campaignId}`, 'PATCH', edited, [PERMISSIONS.AUTOMATION_VIEW])).status).toBe(403);
  expect((await request(`/campaigns/${campaignId}`, 'PATCH', edited, undefined, 'tenant-b')).status).toBe(404);
  expect((await request(`/campaigns/${campaignId}`, 'PATCH', edited)).body.data.name).toBe('Ontario roof repairs');
});
test('archiving is tenant-scoped and cannot be repeated', async () => {
  await request('/campaigns', 'POST', input);
  expect((await request(`/campaigns/${campaignId}/archive`, 'POST', undefined, undefined, 'tenant-b')).status).toBe(404);
  expect((await request(`/campaigns/${campaignId}/archive`, 'POST')).body.data.status).toBe('ARCHIVED');
  expect((await request(`/campaigns/${campaignId}/archive`, 'POST')).status).toBe(404);
});
test.each([
  [{ ...input, criteria: { ...input.criteria, regions: [] } }],
  [{ ...input, maxCandidates: 0 }],
  [{ ...input, maxPaidLookups: 21 }],
  [{ ...input, maxCredits: 1.234 }],
  [{ ...input, idempotencyKey: 'invalid' }],
])('invalid campaign input is rejected', async (payload) => {
  const result = await request('/campaigns', 'POST', payload); expect(result.status).toBe(400); expect(db.prospectingCampaign.create).not.toHaveBeenCalled();
});
test('another tenant cannot see campaign or review candidate', async () => {
  await request('/campaigns', 'POST', input);
  expect((await request('/campaigns', 'GET', undefined, undefined, 'tenant-b')).body.data).toEqual([]);
  expect((await request(`/campaigns/${campaignId}`, 'GET', undefined, undefined, 'tenant-b')).status).toBe(404);
  expect((await request(`/campaigns/${campaignId}/candidates/${candidateId}/review`, 'POST', { status: 'APPROVED' }, undefined, 'tenant-b')).status).toBe(404);
});
test('candidate review is one-time and does not create a lead', async () => {
  await request('/campaigns', 'POST', input); candidates.push({ id: candidateId, campaignId, tenantId: 'tenant-a', status: 'PENDING' });
  const first = await request(`/campaigns/${campaignId}/candidates/${candidateId}/review`, 'POST', { status: 'APPROVED' });
  expect(first).toMatchObject({ status: 200, body: { data: { leadCreated: false, status: 'APPROVED' } } });
  expect((await request(`/campaigns/${campaignId}/candidates/${candidateId}/review`, 'POST', { status: 'REJECTED' })).status).toBe(409);
});
test('permission denial protects campaign creation, review and provider settings', async () => {
  expect((await request('/campaigns', 'POST', input, [])).status).toBe(403);
  expect((await request('/provider', 'PUT', { apiKey: 'some-secret-key' }, [])).status).toBe(403);
  expect((await request(`/campaigns/${campaignId}/candidates/${candidateId}/review`, 'POST', { status: 'APPROVED' }, [])).status).toBe(403);
});
test('disabled tenant modules deny prospecting even with permissions', async () => {
  expect((await request('/status', 'GET', undefined, undefined, 'tenant-a', ['automation'])).status).toBe(403);
  expect((await request('/campaigns', 'POST', input, undefined, 'tenant-a', ['ai-assistant'])).status).toBe(403);
});
test('provider key is encrypted and never returned', async () => {
  const result = await request('/provider', 'PUT', { apiKey: 'some-secret-key' });
  expect(result.status).toBe(200); expect(JSON.stringify(result.body)).not.toContain('some-secret-key');
  expect(credential.apiKeyEncrypted).toMatch(/^enc:/);
  expect((await request('/status')).body.data).toMatchObject({ providerConfigured: true, discoveryEnabled: false });
});
test('provider connection check is read only and marks verified only on success', async () => {
  await request('/provider', 'PUT', { apiKey: 'some-secret-key' });
  const result = await request('/provider/test', 'POST');
  expect(result).toMatchObject({ status: 200, body: { data: { verified: true, creditsLeft: 50 } } });
  expect(checkBetterContactAccount).toHaveBeenCalledWith('some-secret-key');
  expect(credential.verifiedAt).toBeTruthy();
  expect(JSON.stringify(result.body)).not.toContain('some-secret-key');
});
test('rotating the provider key clears verification', async () => {
  await request('/provider', 'PUT', { apiKey: 'first-secret-key' });
  await request('/provider/test', 'POST');
  expect(credential.verifiedAt).toBeTruthy();
  await request('/provider', 'PUT', { apiKey: 'second-secret-key' });
  expect(credential.verifiedAt).toBeNull();
});
test('provider failure does not mark the credential verified', async () => {
  await request('/provider', 'PUT', { apiKey: 'wrong-secret-key' });
  (checkBetterContactAccount as jest.Mock).mockRejectedValue(new Error('Provider rejected the API key'));
  expect((await request('/provider/test', 'POST')).status).toBe(400);
  expect(credential.verifiedAt).toBeNull();
});
test('provider outage keeps credentials configured but unverified', async () => {
  await request('/provider', 'PUT', { apiKey: 'some-secret-key' });
  (checkBetterContactAccount as jest.Mock).mockRejectedValue(new Error('timeout'));
  expect((await request('/provider/test', 'POST')).status).toBe(503);
  expect(credential.verifiedAt).toBeNull();
});
test('discovery and sending reject direct API calls', async () => {
  expect((await request(`/campaigns/${campaignId}/discover`, 'POST')).status).toBe(403);
  expect((await request(`/campaigns/${campaignId}/send`, 'POST')).status).toBe(403);
});
