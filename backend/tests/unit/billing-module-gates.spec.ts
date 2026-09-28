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
jest.mock('../../src/modules/billing/billing.controller', () => ({
  billingController: new Proxy({}, {
    get: () => jest.fn((_req: any, res: any) => res.json({ ok: true })),
  }),
}));

import billingRoutes from '../../src/modules/billing/billing.routes';
import { moduleGuard } from '../../src/common/middleware/module.middleware';

describe('billing child-module gates', () => {
  let server: Server;
  let baseUrl: string;
  let enabledModules: string[];
  let contextTenantId: string;

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).tenant = { id: 'tenant-1', settings: { enabledModules } };
      (req as any).context = { tenantId: contextTenantId };
      (req as any).employee = { role: { name: 'Owner', isSystemRole: true } };
      (req as any).user = { userId: 'owner-1' };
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
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/api/v1/billing`;
  });

  beforeEach(() => {
    enabledModules = ['finance'];
    contextTenantId = 'tenant-1';
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  it('does not let finance or invoices grant access to payments', async () => {
    enabledModules = ['finance', 'invoices', 'subscriptions'];
    const response = await fetch(`${baseUrl}/payments`);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
    expect((await fetch(`${baseUrl}/subscriptions`)).status).toBe(200);
  });

  it('does not let finance or payments grant access to subscriptions', async () => {
    enabledModules = ['finance', 'invoices', 'payments'];
    expect((await fetch(`${baseUrl}/subscriptions`)).status).toBe(403);
    expect((await fetch(`${baseUrl}/payments`)).status).toBe(200);
    expect((await fetch(`${baseUrl}/renewal-reminders`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).status).toBe(403);
  });

  it('does not let finance alone expose invoice or pricing-plan endpoints', async () => {
    expect((await fetch(`${baseUrl}/invoices`)).status).toBe(403);
    expect((await fetch(`${baseUrl}/pricing-plans`)).status).toBe(403);
  });

  it('allows an explicitly enabled pricing-plans module without finance', async () => {
    enabledModules = ['pricing-plans'];
    expect((await fetch(`${baseUrl}/pricing-plans`)).status).toBe(200);
  });

  it('rejects mismatched trusted tenant context even with a child grant', async () => {
    enabledModules = ['payments'];
    contextTenantId = 'tenant-2';
    expect((await fetch(`${baseUrl}/payments`)).status).toBe(403);
  });
});
