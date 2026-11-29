import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';

jest.mock('../../src/config/database', () => ({ prisma: {
  prospectingCampaign: { findFirst: jest.fn() }, prospectingCandidate: { count: jest.fn() },
} }));
jest.mock('../../src/common/middleware/auth.middleware', () => ({ loadEmployee: (_req: any, _res: any, next: any) => next() }));
jest.mock('../../src/modules/prospecting/business-discovery.service', () => {
  const actual = jest.requireActual('../../src/modules/prospecting/business-discovery.service');
  return { ...actual, searchBusinesses: jest.fn() };
});
import routes from '../../src/modules/prospecting/discovery-preview.routes';
import { prisma } from '../../src/config/database';
import { searchBusinesses } from '../../src/modules/prospecting/business-discovery.service';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const db = prisma as any;
const campaignId = '3990eab8-3e50-4632-9341-28115e8bf434';
let server: Server; let base: string;
async function preview(options: { tenant?: string; permitted?: boolean; body?: unknown; employee?: string } = {}) {
  const response = await fetch(`${base}/campaigns/${campaignId}/discovery/preview`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-tenant': options.tenant || 'tenant-a', 'x-employee': options.employee || 'employee-a', 'x-permitted': options.permitted === false ? 'no' : 'yes' },
    body: JSON.stringify(options.body || { industry: 'roofer', city: 'Toronto', region: 'Ontario', limit: 10 }) });
  return { status: response.status, body: await response.json() };
}
beforeAll(async () => {
  const app = express(); app.use(express.json());
  app.use((req: any, _res, next) => { req.context = { tenantId: req.headers['x-tenant'] }; req.tenant = { id: req.context.tenantId, settings: { enabledModules: ['automation', 'ai-assistant'] } }; req.employee = { id: req.headers['x-employee'], role: { name: 'Sales', isSystemRole: false } }; req.user = { employeeId: req.employee.id }; req.permissions = req.headers['x-permitted'] === 'yes' ? [PERMISSIONS.AUTOMATION_RUN] : []; next(); });
  app.use(routes); const errors: ErrorRequestHandler = (error, _req, res, _next) => res.status(error.statusCode || 500).json({ message: error.message }); app.use(errors);
  server = await new Promise(resolve => { const listening = app.listen(0, '127.0.0.1', () => resolve(listening)); }); base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { await new Promise<void>(resolve => server.close(() => resolve())); });
beforeEach(() => {
  jest.clearAllMocks();
  db.prospectingCampaign.findFirst.mockImplementation(async ({ where }: any) => where.tenantId === 'tenant-a' ? { id: campaignId, criteria: { industries: ['roofer'], regions: ['Ontario'] }, maxCandidates: 20 } : null);
  db.prospectingCandidate.count.mockResolvedValue(0);
  (searchBusinesses as jest.Mock).mockResolvedValue([{ businessName: 'Acme', sourceRecordId: 'node/1' }]);
});
test('preview returns bounded businesses without writes', async () => {
  const result = await preview();
  expect(result).toMatchObject({ status: 200, body: { data: { count: 1, previewOnly: true, costCredits: 0 } } });
  expect(searchBusinesses).toHaveBeenCalledWith(expect.objectContaining({ limit: 10 }));
  expect(db.prospectingCampaign.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ tenantId: 'tenant-a', status: 'DRAFT' }) }));
});
test('wrong tenant and missing permission fail before source call', async () => {
  expect((await preview({ tenant: 'tenant-b' })).status).toBe(404);
  expect((await preview({ permitted: false })).status).toBe(403);
  expect(searchBusinesses).not.toHaveBeenCalled();
});
test('campaign criteria and capacity are enforced', async () => {
  expect((await preview({ body: { industry: 'dentist', city: 'Toronto', region: 'Ontario' } })).status).toBe(400);
  db.prospectingCandidate.count.mockResolvedValue(20);
  expect((await preview()).status).toBe(400);
  expect(searchBusinesses).not.toHaveBeenCalled();
});
test('provider call is capped by remaining campaign capacity', async () => {
  db.prospectingCandidate.count.mockResolvedValue(18);
  await preview({ employee: 'employee-cap' });
  expect(searchBusinesses).toHaveBeenCalledWith(expect.objectContaining({ limit: 2 }));
});
test('repeat preview is rate limited per actor', async () => {
  expect((await preview({ employee: 'employee-rate' })).status).toBe(200);
  expect((await preview({ employee: 'employee-rate' })).status).toBe(429);
});
