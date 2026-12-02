import { CopilotDiscoveryChatService } from '../../src/modules/copilot/copilot-discovery-chat.service';
import { discoveryPolicy } from '../../src/modules/copilot/discovery-policy';
import { discoveryMatchingService } from '../../src/modules/copilot/discovery-matching.service';
import { discoverySnapshotService } from '../../src/modules/copilot/discovery-snapshot.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { leadsManager } from '../../src/modules/leads/leads.manager';

jest.mock('../../src/modules/copilot/discovery-policy', () => ({
  discoveryPolicy: { search: jest.fn() },
  discoveryTenantEnabled: (tenant: string, configured: string) => configured.split(',').map(value => value.trim()).some(value => value === '*' || value === tenant),
}));
jest.mock('../../src/modules/copilot/discovery-matching.service', () => ({ discoveryMatchingService: { prepare: jest.fn() } }));
jest.mock('../../src/modules/copilot/discovery-snapshot.service', () => ({ discoverySnapshotService: { save: jest.fn(), load: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: { getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn() } }));
jest.mock('../../src/modules/leads/leads.manager', () => ({ leadsManager: { createLead: jest.fn() } }));
const row = { source: 'bbb', sourceId: '42', sourceUrl: 'https://www.bbb.org/ca/on/acme', name: 'Acme Roofing', city: 'Toronto', phone: '4165550199', websiteStatus: 'unknown', duplicate: false, crmMatchIds: [], matchCheck: 'complete' };
const snapshot = { id: '11111111-1111-4111-8111-111111111111', tenantId: 'tenant-a', employeeId: 'employee-a', query: { industry: 'roofing', location: 'Toronto', limit: 10, website: 'any' }, results: [row], createdAt: '2026-12-02T00:00:00.000Z', expiresAt: new Date(Date.now() + 900000).toISOString() };
const req = { employee: { id: 'employee-a' }, context: { tenantId: 'tenant-a' } } as any;
const access = { tenantId: 'tenant-a', require: jest.fn(), can: jest.fn(() => true) } as any;
const service = new CopilotDiscoveryChatService();
let state: any;

beforeEach(() => {
  process.env.COPILOT_DISCOVERY_TENANTS = 'tenant-a';
  process.env.COPILOT_DISCOVERY_SOURCES = 'bbb';
  state = {};
  (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
  (copilotSessionService.setState as jest.Mock).mockImplementation(async (_t, _e, next) => { state = next; });
  (copilotSessionService.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
  (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async () => { const draft = state.pendingAction; state = {}; return draft; });
  (discoveryPolicy.search as jest.Mock).mockResolvedValue([row]);
  (discoveryMatchingService.prepare as jest.Mock).mockResolvedValue([row]);
  (discoverySnapshotService.save as jest.Mock).mockResolvedValue(snapshot);
  (discoverySnapshotService.load as jest.Mock).mockResolvedValue(snapshot);
  (leadsManager.createLead as jest.Mock).mockResolvedValue({ id: 'created-1' });
});
afterEach(() => { delete process.env.COPILOT_DISCOVERY_TENANTS; delete process.env.COPILOT_DISCOVERY_SOURCES; });

it('routes search, unknown website filtering, selection, questions, preview and confirmed import', async () => {
  const search = await service.tryHandle(req, 'Find 10 roofing companies in Toronto', access);
  expect(search?.answer).toContain('Acme Roofing');
  expect(search?.discoveryResults).toEqual([expect.objectContaining({ number: 1, name: 'Acme Roofing', websiteStatus: 'unknown' })]);
  expect((await service.tryHandle(req, 'show without website', access))?.answer).toContain('No matching businesses');
  expect((await service.tryHandle(req, 'select 1', access))?.answer).toContain('full name');
  expect((await service.tryHandle(req, 'Jane Doe', access))?.answer).toContain('email');
  expect((await service.tryHandle(req, 'jane@example.ca', access))?.answer).toContain('Review before creating');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
  expect((await service.tryHandle(req, 'yes', access))?.answer).toContain('created');
  expect(leadsManager.createLead).toHaveBeenCalledTimes(1);
  const created = (leadsManager.createLead as jest.Mock).mock.calls[0][2];
  expect(created.companyName).toBe('Acme Roofing');
  expect(created.landingPageURL).toContain('bbb.org');
  expect(created.notes).toContain('Captured at: 2026-12-02T00:00:00.000Z');
});
it('does not import an item that becomes duplicate after preview', async () => {
  state = { pendingAction: { kind: 'discovery_import', nonce: 'x', snapshotId: snapshot.id, selected: [1], cursor: 1, field: 'confirm', details: { 1: { fullName: 'Jane Doe', email: 'jane@example.ca', phone: '4165550199' } }, createdAt: Date.now() } };
  (discoveryMatchingService.prepare as jest.Mock).mockResolvedValueOnce([{ ...row, duplicate: true }]);
  expect((await service.tryHandle(req, 'yes', access))?.answer).toContain('skipped');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
it('requires create permission and rejects expired snapshot before saving', async () => {
  state = { lastCandidates: [{ snapshotId: snapshot.id }] };
  access.require.mockImplementationOnce(() => { throw new Error('forbidden'); });
  await expect(service.tryHandle(req, 'select 1', access)).rejects.toThrow('forbidden');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
  access.require.mockReset();
  state = { pendingAction: { kind: 'discovery_import', nonce: 'x', snapshotId: snapshot.id, selected: [1], cursor: 0, field: 'fullName', details: {}, createdAt: Date.now() } };
  (discoverySnapshotService.load as jest.Mock).mockResolvedValueOnce(null);
  expect((await service.tryHandle(req, 'Jane Doe', access))?.answer).toContain('expired');
});
it('reports a per-item creation failure without claiming success', async () => {
  state = { pendingAction: { kind: 'discovery_import', nonce: 'x', snapshotId: snapshot.id, selected: [1], cursor: 1, field: 'confirm', details: { 1: { fullName: 'Jane Doe', email: 'jane@example.ca', phone: '4165550199' } }, createdAt: Date.now() } };
  (leadsManager.createLead as jest.Mock).mockRejectedValueOnce(new Error('database unavailable'));
  expect((await service.tryHandle(req, 'yes', access))?.answer).toContain('failed to create');
});
it('rejects invalid selection and allows cancellation before creation', async () => {
  state = { lastCandidates: [{ snapshotId: snapshot.id }] };
  expect((await service.tryHandle(req, 'select 2', access))?.answer).toContain('between 1 and 1');
  expect((await service.tryHandle(req, 'select 1', access))?.answer).toContain('full name');
  expect((await service.tryHandle(req, 'cancel', access))?.answer).toContain('cancelled');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
it('asks for a phone when source has none and refuses an invalid number', async () => {
  (discoverySnapshotService.load as jest.Mock).mockResolvedValue({ ...snapshot, results: [{ ...row, phone: undefined }] });
  state = { lastCandidates: [{ snapshotId: snapshot.id }] };
  await service.tryHandle(req, 'select 1', access);
  await service.tryHandle(req, 'Jane Doe', access);
  expect((await service.tryHandle(req, 'jane@example.ca', access))?.answer).toContain('Canadian phone');
  expect((await service.tryHandle(req, '123', access))?.answer).toContain('valid Canadian phone');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
it('does not repeat a confirmed import', async () => {
  state = { pendingAction: { kind: 'discovery_import', nonce: 'x', snapshotId: snapshot.id, selected: [1], cursor: 1, field: 'confirm', details: { 1: { fullName: 'Jane Doe', email: 'jane@example.ca', phone: '4165550199' } }, createdAt: Date.now() } };
  await service.tryHandle(req, 'yes', access);
  expect(leadsManager.createLead).toHaveBeenCalledTimes(1);
  expect(await service.tryHandle(req, 'yes', access)).toBeNull();
  expect(leadsManager.createLead).toHaveBeenCalledTimes(1);
});

it('reports a blocked source without falling into generic CRM answers', async () => {
  (discoveryPolicy.search as jest.Mock).mockRejectedValueOnce(new Error('BBB search failed (406).'));
  expect((await service.tryHandle(req, 'Find roofing companies in Toronto', access))?.answer).toContain('406');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});
it('reports a mixed two-item import and creates only the nonduplicate item', async () => {
  const second = { ...row, sourceId: '43', name: 'North Roofing', sourceUrl: 'https://www.bbb.org/ca/on/north' };
  (discoverySnapshotService.load as jest.Mock).mockResolvedValue({ ...snapshot, results: [row, second] });
  state = { pendingAction: { kind: 'discovery_import', nonce: 'x', snapshotId: snapshot.id, selected: [1, 2], cursor: 2, field: 'confirm', details: {
    1: { fullName: 'Jane Doe', email: 'jane@example.ca', phone: '4165550199' },
    2: { fullName: 'John Doe', email: 'john@example.ca', phone: '4165550198' },
  }, createdAt: Date.now() } };
  (discoveryMatchingService.prepare as jest.Mock).mockResolvedValueOnce([{ ...row, duplicate: true }]).mockResolvedValueOnce([{ ...second, duplicate: false }]);
  const answer = (await service.tryHandle(req, 'yes', access))?.answer;
  expect(answer).toContain('skipped');
  expect(answer).toContain('created');
  expect(leadsManager.createLead).toHaveBeenCalledTimes(1);
  expect((leadsManager.createLead as jest.Mock).mock.calls[0][2].companyName).toBe('North Roofing');
});
it('falls back to another enabled source when the first source is blocked', async () => {
  process.env.COPILOT_DISCOVERY_SOURCES = 'bbb,google_maps';
  (discoveryPolicy.search as jest.Mock).mockRejectedValueOnce(new Error('BBB blocked the search request.')).mockResolvedValueOnce([row]);
  expect((await service.tryHandle(req, 'Find roofing companies in Toronto', access))?.answer).toContain('Acme Roofing');
  expect(discoveryPolicy.search).toHaveBeenCalledTimes(2);
});
it('stops before confirmation when create permission is revoked', async () => {
  state = { pendingAction: { kind: 'discovery_import', nonce: 'x', snapshotId: snapshot.id, selected: [1], cursor: 1, field: 'confirm', details: { 1: { fullName: 'Jane Doe', email: 'jane@example.ca', phone: '4165550199' } }, createdAt: Date.now() } };
  access.require.mockImplementationOnce(() => { throw new Error('permission revoked'); });
  await expect(service.tryHandle(req, 'yes', access)).rejects.toThrow('permission revoked');
  expect(leadsManager.createLead).not.toHaveBeenCalled();
});

it('combines results from all enabled sources for a source-neutral search', async () => {
  const mapsRow = { ...row, source: 'google_maps', sourceId: 'maps-7', sourceUrl: 'https://www.google.com/maps/place/Maple+Roofing', name: 'Maple Roofing', city: 'Toronto' };
  process.env.COPILOT_DISCOVERY_SOURCES = 'bbb,google_maps';
  delete process.env.COPILOT_GOOGLE_MAPS_BROWSER_PATH;
  (discoveryPolicy.search as jest.Mock).mockResolvedValueOnce([row]).mockResolvedValueOnce([mapsRow]);
  (discoveryMatchingService.prepare as jest.Mock).mockImplementation(async (_query, candidates) => candidates);
  const response = await service.tryHandle(req, 'Find 10 roofing companies in Toronto', access);
  expect(discoveryPolicy.search).toHaveBeenCalledTimes(2);
  expect(response?.discoveryResults?.map(result => result.name)).toEqual(['Acme Roofing', 'Maple Roofing']);
});

it('searches only the explicitly requested discovery source', async () => {
  const mapsRow = { ...row, source: 'google_maps', sourceId: 'maps-7', sourceUrl: 'https://www.google.com/maps/place/Maple+Roofing', name: 'Maple Roofing' };
  process.env.COPILOT_DISCOVERY_SOURCES = 'bbb,google_maps';
  (discoveryPolicy.search as jest.Mock).mockResolvedValue([mapsRow]);
  (discoveryMatchingService.prepare as jest.Mock).mockImplementation(async (_query, candidates) => candidates);
  const response = await service.tryHandle(req, 'Find 10 roofing businesses in Toronto on Google Maps', access);
  expect(discoveryPolicy.search).toHaveBeenCalledTimes(1);
  expect((discoveryPolicy.search as jest.Mock).mock.calls[0][0].source.id).toBe('google_maps');
  expect(response?.discoveryResults?.[0].name).toBe('Maple Roofing');
});

it('returns successful source results while reporting another enabled source failure', async () => {
  const mapsRow = { ...row, source: 'google_maps', sourceId: 'maps-7', sourceUrl: 'https://www.google.com/maps/place/Maple+Roofing', name: 'Maple Roofing' };
  process.env.COPILOT_DISCOVERY_SOURCES = 'bbb,google_maps';
  (discoveryPolicy.search as jest.Mock).mockRejectedValueOnce(new Error('BBB blocked the search request.')).mockResolvedValueOnce([mapsRow]);
  (discoveryMatchingService.prepare as jest.Mock).mockImplementation(async (_query, candidates) => candidates);
  const response = await service.tryHandle(req, 'Find 10 roofing businesses in Toronto', access);
  expect(response?.discoveryResults?.map(result => result.name)).toEqual(['Maple Roofing']);
  expect(response?.answer).toContain('Some enabled sources could not be searched');
});
