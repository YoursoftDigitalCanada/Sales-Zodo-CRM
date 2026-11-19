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
jest.mock('../../src/modules/billing/billing.controller', () => ({
  billingController: new Proxy({}, {
    get: () => (_req: any, res: any) => res.status(204).end(),
  }),
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import { moduleGuard } from '../../src/common/middleware/module.middleware';
import billingRoutes from '../../src/modules/billing/billing.routes';

describe('billing payment route entitlements', () => {
  let server: Server;
  let baseUrl: string;
  let enabledModules: string[];
  let permissions: string[];
  let contextTenantId: string;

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
    app.use('/api/v1/billing', billingRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => {
      res.status(error.statusCode || 500).json({ code: error.code });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/billing`;
  });

  beforeEach(() => {
    enabledModules = ['finance', 'invoices'];
    permissions = [PERMISSIONS.INVOICES_MARK_PAID, PERMISSIONS.PAYMENTS_CREATE];
    contextTenantId = 'tenant-1';
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  const markPaid = () => fetch(`${baseUrl}/invoices/11111111-1111-4111-8111-111111111111/paid`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({}),
  });

  it('requires the payments module for billing invoice paid mutation', async () => {
    const response = await markPaid();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
  });

  it('requires payments.create in addition to invoices.mark-paid', async () => {
    enabledModules.push('payments');
    permissions = [PERMISSIONS.INVOICES_MARK_PAID];
    const response = await markPaid();
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
  });

  it('allows the mutation with matching module and grants', async () => {
    enabledModules.push('payments');
    expect((await markPaid()).status).toBe(204);
  });

  it('rejects mismatched tenant context', async () => {
    enabledModules.push('payments');
    contextTenantId = 'tenant-2';
    expect((await markPaid()).status).toBe(403);
  });
});
