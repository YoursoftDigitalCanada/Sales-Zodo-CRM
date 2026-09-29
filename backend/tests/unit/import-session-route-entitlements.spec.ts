import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../src/modules/accounting-engine/api/import-session.controller', () => ({
  importSessionController: new Proxy({}, {
    get: () => (_req: any, res: any) => res.status(204).end(),
  }),
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import { moduleGuard } from '../../src/common/middleware/module.middleware';
import importSessionRoutes from '../../src/modules/accounting-engine/api/import-session.routes';

const SESSION_ID = '11111111-1111-4111-8111-111111111111';
const RAW_TX_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_RAW_TX_ID = '33333333-3333-4333-8333-333333333333';

const routes = [
  { method: 'POST', path: '', body: {}, permission: PERMISSIONS.BOOKKEEPING_CREATE },
  { method: 'GET', path: '', permission: PERMISSIONS.BOOKKEEPING_VIEW },
  { method: 'GET', path: `/${SESSION_ID}`, permission: PERMISSIONS.BOOKKEEPING_VIEW },
  { method: 'POST', path: `/${SESSION_ID}/cancel`, body: {}, permission: PERMISSIONS.BOOKKEEPING_DELETE },
  { method: 'POST', path: `/${SESSION_ID}/upload`, body: { fileContent: 'date,amount\n2026-01-01,5', fileName: 'statement.csv' }, permission: PERMISSIONS.BOOKKEEPING_CREATE },
  { method: 'POST', path: `/${SESSION_ID}/process`, body: {}, permission: PERMISSIONS.BOOKKEEPING_CREATE },
  { method: 'POST', path: `/${SESSION_ID}/finalize`, body: {}, permission: PERMISSIONS.BOOKKEEPING_CREATE },
  { method: 'GET', path: `/${SESSION_ID}/raw-transactions`, permission: PERMISSIONS.BOOKKEEPING_VIEW },
  { method: 'GET', path: `/${SESSION_ID}/export?format=csv&mode=BANK`, permission: PERMISSIONS.BOOKKEEPING_EXPORT },
  { method: 'PUT', path: `/${SESSION_ID}/raw-transactions/${RAW_TX_ID}`, body: {}, permission: PERMISSIONS.BOOKKEEPING_UPDATE },
  { method: 'GET', path: `/${SESSION_ID}/matches`, permission: PERMISSIONS.BOOKKEEPING_VIEW },
  { method: 'POST', path: `/${SESSION_ID}/matches/${RAW_TX_ID}/confirm`, body: { matchedRawTxId: OTHER_RAW_TX_ID }, permission: PERMISSIONS.BOOKKEEPING_UPDATE },
  { method: 'POST', path: `/${SESSION_ID}/matches/${RAW_TX_ID}/reject`, body: {}, permission: PERMISSIONS.BOOKKEEPING_UPDATE },
  { method: 'POST', path: `/${SESSION_ID}/ai-categorize`, body: {}, permission: PERMISSIONS.BOOKKEEPING_CREATE },
  { method: 'GET', path: `/${SESSION_ID}/review-queue`, permission: PERMISSIONS.BOOKKEEPING_VIEW },
  { method: 'GET', path: `/${SESSION_ID}/duplicates`, permission: PERMISSIONS.BOOKKEEPING_VIEW },
] as const;

describe('import-session route entitlements', () => {
  let server: Server;
  let baseUrl: string;
  let enabledModules: string[];
  let permissions: string[];
  let contextTenantId: string;

  const request = (route: (typeof routes)[number]) => fetch(`${baseUrl}${route.path}`, {
    method: route.method,
    ...('body' in route ? {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(route.body),
    } : {}),
  });

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).tenant = { id: 'tenant-1', settings: { enabledModules } };
      (req as any).context = { tenantId: contextTenantId };
      (req as any).employee = { role: { name: 'Staff', isSystemRole: false } };
      (req as any).permissions = permissions;
      next();
    });
    app.use('/api/v1', moduleGuard);
    app.use('/api/v1/bookkeeping/import-sessions', importSessionRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => {
      res.status(error.statusCode || 500).json({ code: error.code });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/bookkeeping/import-sessions`;
  });

  beforeEach(() => {
    enabledModules = ['finance'];
    permissions = [];
    contextTenantId = 'tenant-1';
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it.each(routes)('denies $method $path without the bookkeeping module', async (route) => {
    permissions = [route.permission];
    const response = await request(route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it.each(routes)('does not accept expenses for $method $path', async (route) => {
    enabledModules.push('bookkeeping');
    permissions = [PERMISSIONS.EXPENSES_VIEW, PERMISSIONS.EXPENSES_CREATE, PERMISSIONS.EXPENSES_UPDATE, PERMISSIONS.EXPENSES_DELETE];
    const response = await request(route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
  });

  it.each(routes)('allows $method $path with the matching bookkeeping grant', async (route) => {
    enabledModules.push('bookkeeping');
    permissions = [route.permission];
    expect((await request(route)).status).toBe(204);
  });

  it.each([PERMISSIONS.BOOKKEEPING_VIEW, PERMISSIONS.BOOKKEEPING_REPORTS])('preserves %s access to statement export', async (permission) => {
    enabledModules.push('bookkeeping');
    permissions = [permission];
    expect((await request(routes[8])).status).toBe(204);
  });

  it('rejects mismatched tenant context even with bookkeeping create', async () => {
    enabledModules.push('bookkeeping');
    permissions = [PERMISSIONS.BOOKKEEPING_CREATE];
    contextTenantId = 'tenant-2';
    const response = await request(routes[6]);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
  });
});
