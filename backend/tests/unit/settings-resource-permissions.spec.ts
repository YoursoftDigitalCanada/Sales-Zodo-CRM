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
jest.mock('../../src/modules/settings/settings.controller', () => ({
  settingsController: new Proxy({}, {
    get: () => (_req: any, res: any) => res.status(204).end(),
  }),
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import settingsRoutes from '../../src/modules/settings/settings.routes';

describe('settings resource permissions', () => {
  let server: Server;
  let baseUrl: string;
  let permissions: string[];

  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      (req as any).employee = { role: { name: 'Staff', isSystemRole: false } };
      (req as any).permissions = permissions;
      next();
    });
    app.use('/api/v1/settings', settingsRoutes);
    app.use((error: any, _req: any, res: any, _next: any) => {
      res.status(error.statusCode || 500).json({ code: error.code });
    });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/settings`;
  });

  beforeEach(() => {
    permissions = [PERMISSIONS.SETTINGS_UPDATE];
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  });

  const update = (body: object) => fetch(baseUrl, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  it('allows ordinary settings changes with settings.update', async () => {
    expect((await update({ general: { timezone: 'America/Toronto' } })).status).toBe(204);
  });

  it.each(['smtp', 'imap', 'templates'])('protects %s through the broad settings endpoint', async (field) => {
    const body = field === 'templates'
      ? { templates: [{ id: 'WELCOME', subject: 'Welcome' }] }
      : { [field]: { host: 'mail.example.com' } };
    const response = await update(body);
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: 'AUTHZ_INSUFFICIENT_PERMISSIONS' });
    permissions.push(PERMISSIONS.SETTINGS_MANAGE_INTEGRATIONS);
    expect((await update(body)).status).toBe(204);
  });

  it('protects notification settings through the broad endpoint', async () => {
    const body = { notifications: { emailNotifications: false } };
    expect((await update(body)).status).toBe(403);
    permissions.push(PERMISSIONS.NOTIFICATIONS_MANAGE);
    expect((await update(body)).status).toBe(204);
  });

  it('separates subscription management from ordinary settings edits', async () => {
    const request = () => fetch(`${baseUrl}/billing`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ planType: 'PROFESSIONAL', billingCycle: 'MONTHLY' }),
    });
    expect((await request()).status).toBe(403);
    permissions.push(PERMISSIONS.TENANTS_MANAGE_SUBSCRIPTION);
    expect((await request()).status).toBe(204);
  });
});
