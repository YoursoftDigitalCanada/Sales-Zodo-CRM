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
jest.mock('../../src/modules/pipeline/pipeline.controller', () => ({
  pipelineController: { transition: (_req: any, res: any) => res.status(204).end() },
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import { moduleGuard } from '../../src/common/middleware/module.middleware';
import pipelineRoutes from '../../src/modules/pipeline/pipeline.routes';

describe('pipeline transition authorization', () => {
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
    app.use('/api/v1/pipeline', pipelineRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => {
      res.status(error.statusCode || 500).json({ code: error.code });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/pipeline/transition`;
  });

  beforeEach(() => {
    enabledModules = ['leads', 'projects'];
    permissions = [];
    contextTenantId = 'tenant-1';
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  const transition = (entityType: 'LEAD' | 'PROJECT') => fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      entityType,
      entityId: '11111111-1111-4111-8111-111111111111',
      toStatus: 'QUALIFIED',
    }),
  });

  it('requires leads.update for a lead even when projects.update exists', async () => {
    permissions = [PERMISSIONS.PROJECTS_UPDATE];
    const response = await transition('LEAD');
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
  });

  it('requires projects.update for a deal even when leads.update exists', async () => {
    permissions = [PERMISSIONS.LEADS_UPDATE];
    const response = await transition('PROJECT');
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
  });

  it('requires the matching module even when the other module is enabled', async () => {
    permissions = [PERMISSIONS.LEADS_UPDATE, PERMISSIONS.PROJECTS_UPDATE];
    enabledModules = ['leads'];
    expect((await transition('PROJECT')).status).toBe(403);
    enabledModules = ['projects'];
    expect((await transition('LEAD')).status).toBe(403);
  });

  it('allows each transition with its matching module and permission', async () => {
    permissions = [PERMISSIONS.LEADS_UPDATE, PERMISSIONS.PROJECTS_UPDATE];
    expect((await transition('LEAD')).status).toBe(204);
    expect((await transition('PROJECT')).status).toBe(204);
  });

  it('rejects a tenant-context mismatch', async () => {
    permissions = [PERMISSIONS.LEADS_UPDATE];
    contextTenantId = 'tenant-2';
    expect((await transition('LEAD')).status).toBe(403);
  });
});
