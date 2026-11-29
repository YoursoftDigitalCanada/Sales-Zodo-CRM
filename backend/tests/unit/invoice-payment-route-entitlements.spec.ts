import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: (_req: any, _res: any, next: any) => next(),
  loadEmployee: (_req: any, _res: any, next: any) => next(),
}));
jest.mock('../../src/common/middleware/data-access.middleware', () => ({ loadDataAccess: (req: any, _res: any, next: any) => { req.dataAccess = { hasFullAccess: true }; next(); } }));
jest.mock('../../src/common/access/document-access', () => ({ assertDocumentAccess: jest.fn().mockResolvedValue(undefined) }));
jest.mock('../../src/modules/invoices/invoices.controller', () => ({
  invoicesController: new Proxy({}, {
    get: () => (_req: any, res: any) => res.status(204).end(),
  }),
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import { moduleGuard } from '../../src/common/middleware/module.middleware';
import invoicesRoutes from '../../src/modules/invoices/invoices.routes';

const INVOICE_ID = '11111111-1111-4111-8111-111111111111';
const PAYMENT_ID = '22222222-2222-4222-8222-222222222222';

const paymentRoutes = [
  {
    method: 'POST',
    path: `/${INVOICE_ID}/payments`,
    body: { amount: 20, paymentMethod: 'CASH' },
    permission: PERMISSIONS.PAYMENTS_CREATE,
  },
  {
    method: 'PATCH',
    path: `/${INVOICE_ID}/payments/${PAYMENT_ID}/status`,
    body: { status: 'SUCCESSFUL' },
    permission: PERMISSIONS.PAYMENTS_UPDATE,
  },
  {
    method: 'PATCH',
    path: `/${INVOICE_ID}/paid`,
    body: {},
    permission: PERMISSIONS.PAYMENTS_CREATE,
  },
] as const;

describe('invoice payment route entitlements', () => {
  let server: Server;
  let baseUrl: string;
  let enabledModules: string[];
  let permissions: string[];
  let contextTenantId: string;

  const request = (route: (typeof paymentRoutes)[number]) => fetch(`${baseUrl}${route.path}`, {
    method: route.method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(route.body),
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
    app.use('/api/v1/invoices', invoicesRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => {
      res.status(error.statusCode || 500).json({ code: error.code });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/invoices`;
  });

  beforeEach(() => {
    enabledModules = ['finance', 'invoices'];
    permissions = [];
    contextTenantId = 'tenant-1';
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it.each(paymentRoutes)('denies $method $path without the payments module', async (route) => {
    permissions = [route.permission, PERMISSIONS.INVOICES_MARK_PAID];
    const response = await request(route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it.each(paymentRoutes)('denies $method $path without its payments grant', async (route) => {
    enabledModules.push('payments');
    permissions = [PERMISSIONS.INVOICES_MARK_PAID, PERMISSIONS.INVOICES_UPDATE, PERMISSIONS.BOOKKEEPING_CREATE, PERMISSIONS.EXPENSES_CREATE];
    const response = await request(route);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
  });

  it.each(paymentRoutes)('allows $method $path with both exact entitlements', async (route) => {
    enabledModules.push('payments');
    permissions = [route.permission, PERMISSIONS.INVOICES_MARK_PAID];
    expect((await request(route)).status).toBe(204);
  });

  it('retains the invoice mark-paid grant in addition to payments.create', async () => {
    enabledModules.push('payments');
    permissions = [PERMISSIONS.PAYMENTS_CREATE];
    const response = await request(paymentRoutes[2]);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
  });

  it('rejects a mismatched tenant context even with both grants', async () => {
    enabledModules.push('payments');
    permissions = [PERMISSIONS.PAYMENTS_CREATE, PERMISSIONS.INVOICES_MARK_PAID];
    contextTenantId = 'tenant-2';
    const response = await request(paymentRoutes[0]);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it('does not require payments access for ordinary invoice reads', async () => {
    permissions = [PERMISSIONS.INVOICES_VIEW];
    expect((await fetch(`${baseUrl}/${INVOICE_ID}`)).status).toBe(204);
  });
});
