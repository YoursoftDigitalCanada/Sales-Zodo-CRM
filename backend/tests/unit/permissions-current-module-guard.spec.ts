// NEW-069: on Starter (no "team" module) a signed-in user must still be able to read their
// own access context, while every other /permissions route stays behind the team module.
import express from 'express';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { moduleGuard } from '../../src/common/middleware/module.middleware';
import { getPlanDefinition } from '../../src/modules/auth/signup-access';

describe('module guard and /permissions/current (NEW-069)', () => {
  let server: Server;
  let base: string;
  let enabledModules: string[];

  beforeAll(async () => {
    const app = express();
    app.use((req, _res, next) => {
      (req as any).tenant = { id: 't1', settings: { enabledModules } };
      (req as any).context = { tenantId: 't1' };
      (req as any).user = { userId: 'u1' };
      next();
    });
    app.use('/api/v1', moduleGuard);
    const ok = (_req: any, res: any) => res.json({ ok: true });
    app.get('/api/v1/permissions/current', ok);
    app.post('/api/v1/permissions/current', ok);
    app.get('/api/v1/permissions', ok);
    app.get('/api/v1/permissions/modules', ok);
    app.get('/api/v1/permissions/current-extra', ok);
    app.use((error: any, _req: any, res: any, _next: any) => res.status(error.statusCode || 500).json({ code: error.code }));
    await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  beforeEach(() => {
    enabledModules = [...getPlanDefinition('basic').enabledModules];
  });

  it('Starter has no team module, as the plan says', () => {
    expect(enabledModules).not.toContain('team');
  });

  it('lets a Starter workspace read its own access context', async () => {
    expect((await fetch(`${base}/permissions/current`)).status).toBe(200);
    expect((await fetch(`${base}/permissions/current?t=1`)).status).toBe(200);
  });

  it('keeps every other /permissions route behind the team module on Starter', async () => {
    for (const request of [
      fetch(`${base}/permissions`),
      fetch(`${base}/permissions/modules`),
      fetch(`${base}/permissions/current-extra`),
      fetch(`${base}/permissions/current`, { method: 'POST' }),
    ]) {
      const response = await request;
      expect(response.status).toBe(403);
      expect(await response.json()).toMatchObject({ code: 'MODULE_DISABLED' });
    }
  });

  it('a workspace with the team module can still use the other routes', async () => {
    enabledModules = [...enabledModules, 'team'];
    expect((await fetch(`${base}/permissions/modules`)).status).toBe(200);
  });
});
