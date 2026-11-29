import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

jest.mock('../../src/common/middleware/auth.middleware', () => ({ loadEmployee: (_req: any, _res: any, next: any) => next() }));
jest.mock('../../src/common/middleware/data-access.middleware', () => ({ loadDataAccess: (_req: any, _res: any, next: any) => next() }));
jest.mock('../../src/config/database', () => ({ prisma: { documentAccessGrant: { findMany: jest.fn(), deleteMany: jest.fn() } } }));
jest.mock('../../src/common/access/document-access', () => ({ setDocumentGrant: jest.fn() }));

import documentAccessRoutes from '../../src/modules/document-access/document-access.routes';
import { prisma } from '../../src/config/database';
import { setDocumentGrant } from '../../src/common/access/document-access';

const id = '11111111-1111-4111-8111-111111111111';
const employeeId = '22222222-2222-4222-8222-222222222222';
let full = false;
let server: Server;
let base: string;

beforeAll(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    (req as any).context = { tenantId: 'tenant-a' };
    (req as any).dataAccess = { hasFullAccess: full };
    next();
  });
  app.use('/document-access', documentAccessRoutes);
  app.use((error: any, _req: any, res: any, _next: any) => res.status(error.statusCode || 500).json({ code: error.code }));
  await new Promise<void>((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/document-access`;
});

beforeEach(() => { jest.clearAllMocks(); full = false; });
afterAll(async () => { await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); });

it('rejects a staff grant change even if the URL names a valid document', async () => {
  const response = await fetch(`${base}/invoice/${id}/${employeeId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ canView: true, canEdit: false, canDelete: false }) });
  expect(response.status).toBe(403);
  expect(setDocumentGrant).not.toHaveBeenCalled();
});

it('scopes owner grant updates and revocation to the authenticated tenant', async () => {
  full = true;
  const body = { canView: true, canEdit: true, canDelete: false };
  expect((await fetch(`${base}/contract/${id}/${employeeId}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status).toBe(204);
  expect(setDocumentGrant).toHaveBeenCalledWith('tenant-a', 'contract', id, employeeId, body);
  expect((await fetch(`${base}/contract/${id}/${employeeId}`, { method: 'DELETE' })).status).toBe(204);
  expect(prisma.documentAccessGrant.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'tenant-a', kind: 'contract', documentId: id, employeeId } });
});

it('lists grants only for the tenant and document requested', async () => {
  full = true;
  (prisma.documentAccessGrant.findMany as jest.Mock).mockResolvedValue([]);
  expect((await fetch(`${base}/proposal/${id}`)).status).toBe(200);
  expect(prisma.documentAccessGrant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 'tenant-a', kind: 'proposal', documentId: id } }));
});
