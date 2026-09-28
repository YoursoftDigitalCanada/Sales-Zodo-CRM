import express, { ErrorRequestHandler } from 'express';
import { Server } from 'http';

jest.mock('../../src/config/database', () => ({
  prisma: {
    $transaction: jest.fn(),
    auditLog: { create: jest.fn() },
    employee: { findFirst: jest.fn() },
    domainEventOutbox: { findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
    automationIdempotencyKey: { findMany: jest.fn(), findFirst: jest.fn(), updateMany: jest.fn() },
  },
}));
jest.mock('../../src/common/utils/jwt', () => ({ verifyAccessToken: jest.fn() }));
jest.mock('../../src/modules/auth/auth.manager', () => ({ authManager: {} }));
jest.mock('../../src/modules/settings/settings.manager', () => ({ settingsManager: {} }));
jest.mock('../../src/modules/automation/sales-automation.service', () => ({ salesAutomationService: {} }));
jest.mock('../../src/common/events/event-bus', () => ({ eventBus: {} }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { prisma } from '../../src/config/database';
import { verifyAccessToken } from '../../src/common/utils/jwt';
import { authenticate } from '../../src/common/middleware/auth.middleware';
import { tenantContext } from '../../src/common/middleware/tenant.middleware';
import { moduleGuard } from '../../src/common/middleware/module.middleware';
import automationRoutes from '../../src/modules/automation/automation.routes';

const EVENT_A = '41ead287-d12f-4d3b-8a54-e2788598e2ab';
const EVENT_B = '3bd4283a-ec61-4b11-81aa-df6b741006fb';
const REVIEW_A = '73ecd18a-2d36-47cd-8e75-96086cfc0998';
const REVIEW_B = '95e85b55-2092-4c12-a0de-c093f8795735';
const credentials = {
  'admin-a': { tenantId: 'tenant-a', userId: 'admin-user-a', employeeId: 'admin-employee-a', role: 'Admin', isSystemRole: true },
  'admin-b': { tenantId: 'tenant-b', userId: 'admin-user-b', employeeId: 'admin-employee-b', role: 'Admin', isSystemRole: true },
  'staff-a': { tenantId: 'tenant-a', userId: 'staff-user-a', employeeId: 'staff-employee-a', role: 'Sales', isSystemRole: false },
  'fake-admin-a': { tenantId: 'tenant-a', userId: 'fake-admin-user-a', employeeId: 'fake-admin-employee-a', role: 'Admin', isSystemRole: false },
} as const;

type TestCredential = keyof typeof credentials;

const database = prisma as any;
let enabledModules = ['automation'];
let rows: Array<Record<string, any>>;
let reviewRows: Array<Record<string, any>>;
let server: Server;
let baseUrl: string;

function tenant(id: string) {
  return {
    id, name: `Tenant ${id}`, slug: id, status: 'ACTIVE',
    settings: { enabledModules },
  };
}

function outboxRow(id: string, tenantId: string) {
  return {
    id, tenantId, status: 'FAILED', eventName: 'payment.received',
    entityType: 'InvoicePayment', entityId: `payment-${tenantId}`,
    payload: { tenantId, secret: `private-${tenantId}` },
    dedupeKey: `payment.received:${tenantId}`,
    attemptCount: 1, maxAttempts: 5, lastError: 'Delivery failed',
    createdAt: new Date('2026-09-28T00:00:00.000Z'),
    updatedAt: new Date('2026-09-28T00:00:00.000Z'),
    nextAttemptAt: new Date('2026-09-28T00:01:00.000Z'),
    claimToken: null,
  };
}

function reviewRow(id: string, tenantId: string) {
  return {
    id, tenantId, status: 'NEEDS_REVIEW', eventName: 'proposal.sent',
    entityType: 'Proposal', entityId: `proposal-${tenantId}`,
    actionType: 'send-email', key: `${tenantId}:proposal.sent:send-email`,
    result: { effectStarted: true, claimToken: 'private-token' },
    error: 'Side effect completed but acknowledgement failed', retryCount: 3,
    createdAt: new Date('2026-09-28T00:00:00.000Z'),
    updatedAt: new Date('2026-09-28T00:01:00.000Z'),
  };
}

async function request(path: string, token?: TestCredential, method = 'GET', body?: object) {
  const response = await fetch(`${baseUrl}/api/v1/automation${path}`, {
    method,
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: response.status, body: await response.json() as Record<string, any> };
}

describe('durable automation outbox admin HTTP surface', () => {
  beforeAll(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api/v1', authenticate, tenantContext, moduleGuard);
    app.use('/api/v1/automation', automationRoutes);
    const errorHandler: ErrorRequestHandler = (error, _req, res, _next) => {
      res.status(error.statusCode || 500).json({ success: false, message: error.message });
    };
    app.use(errorHandler);
    server = await new Promise<Server>((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Test server did not bind');
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (server) await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  });

  beforeEach(() => {
    jest.clearAllMocks();
    enabledModules = ['automation'];
    rows = [outboxRow(EVENT_A, 'tenant-a'), outboxRow(EVENT_B, 'tenant-b')];
    reviewRows = [reviewRow(REVIEW_A, 'tenant-a'), reviewRow(REVIEW_B, 'tenant-b')];
    database.auditLog.create.mockResolvedValue({ id: 'audit-a' });
    database.$transaction.mockImplementation(async (callback: (tx: any) => Promise<unknown>) => {
      const snapshot = rows.map((row) => ({ ...row }));
      const reviewSnapshot = reviewRows.map((row) => ({ ...row }));
      try {
        return await callback(database);
      } catch (error) {
        rows = snapshot;
        reviewRows = reviewSnapshot;
        throw error;
      }
    });

    (verifyAccessToken as jest.Mock).mockImplementation((token: TestCredential) => {
      const identity = credentials[token];
      if (!identity) throw new Error('Invalid token');
      return { ...identity, type: 'access', email: `${identity.userId}@example.test` };
    });

    database.employee.findFirst.mockImplementation(async ({ where, select }: any) => {
      const identity = Object.values(credentials).find((candidate) => (
        candidate.tenantId === where.tenantId
        && candidate.userId === where.userId
        && (!where.id || candidate.employeeId === where.id)
      ));
      if (!identity) return null;
      if (select) return { id: identity.employeeId, tenant: tenant(identity.tenantId) };
      return {
        id: identity.employeeId, tenant: tenant(identity.tenantId), isActive: true,
        user: { status: 'ACTIVE' },
        role: {
          name: identity.role, isSystemRole: identity.isSystemRole,
          permissions: ['automation.view', 'automation.run'].map((code) => ({ permission: { code } })),
        },
      };
    });

    database.domainEventOutbox.findMany.mockImplementation(async ({ where, select }: any) => (
      rows.filter((row) => row.tenantId === where.tenantId && where.status.in.includes(row.status))
        .map((row) => Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key]])))
    ));
    database.domainEventOutbox.findFirst.mockImplementation(async ({ where }: any) => {
      const row = rows.find((candidate) => candidate.id === where.id && candidate.tenantId === where.tenantId);
      return row ? {
        id: row.id, status: row.status, eventName: row.eventName,
        entityType: row.entityType, entityId: row.entityId,
      } : null;
    });
    database.domainEventOutbox.updateMany.mockImplementation(async ({ where, data }: any) => {
      const row = rows.find((candidate) => (
        candidate.id === where.id && candidate.tenantId === where.tenantId
        && candidate.status === where.status && candidate.claimToken === where.claimToken
      ));
      if (!row) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    });
    database.automationIdempotencyKey.findMany.mockImplementation(async ({ where, select }: any) => (
      reviewRows.filter((row) => row.tenantId === where.tenantId && row.status === where.status)
        .map((row) => Object.fromEntries(Object.keys(select).filter((key) => select[key]).map((key) => [key, row[key]])))
    ));
    database.automationIdempotencyKey.findFirst.mockImplementation(async ({ where }: any) => (
      reviewRows.find((row) => (
        row.tenantId === where.tenantId
        && (where.id ? row.id === where.id : row.status === where.status
          && row.eventName === where.eventName && row.entityType === where.entityType
          && row.entityId === where.entityId)
      )) || null
    ));
    database.automationIdempotencyKey.updateMany.mockImplementation(async ({ where, data }: any) => {
      const row = reviewRows.find((candidate) => (
        candidate.id === where.id && candidate.tenantId === where.tenantId && candidate.status === where.status
      ));
      if (!row) return { count: 0 };
      Object.assign(row, data);
      return { count: 1 };
    });
  });

  it.each([
    ['GET', '/outbox/failed'],
    ['POST', `/outbox/${EVENT_A}/retry`],
  ])('rejects unauthenticated %s %s before querying outbox', async (method, path) => {
    expect((await request(path, undefined, method)).status).toBe(401);
    expect(database.domainEventOutbox.findMany).not.toHaveBeenCalled();
    expect(database.domainEventOutbox.findFirst).not.toHaveBeenCalled();
  });

  it.each([
    ['GET', '/outbox/failed'],
    ['POST', `/outbox/${EVENT_A}/retry`],
  ])('rejects non-admin %s %s even with automation permissions', async (method, path) => {
    expect((await request(path, 'staff-a', method)).status).toBe(403);
    expect(database.domainEventOutbox.findMany).not.toHaveBeenCalled();
    expect(database.domainEventOutbox.findFirst).not.toHaveBeenCalled();
  });

  it('does not trust a role named Admin unless it is a system role', async () => {
    expect((await request('/outbox/failed', 'fake-admin-a')).status).toBe(403);
    expect(database.domainEventOutbox.findMany).not.toHaveBeenCalled();
  });

  it('blocks access when the automation module is disabled for the tenant', async () => {
    enabledModules = [];
    expect((await request('/outbox/failed', 'admin-a')).status).toBe(403);
    expect(database.domainEventOutbox.findMany).not.toHaveBeenCalled();
  });

  it('does not treat the AI assistant module as automation access', async () => {
    enabledModules = ['ai-assistant'];
    expect((await request('/outbox/failed', 'admin-a')).status).toBe(403);
    expect(database.domainEventOutbox.findMany).not.toHaveBeenCalled();
  });

  it('lists only this tenant\'s failed event metadata, without payload or dedupe key', async () => {
    const result = await request('/outbox/failed', 'admin-a');
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual([expect.objectContaining({ id: EVENT_A, entityId: 'payment-tenant-a' })]);
    expect(JSON.stringify(result.body)).not.toContain('private-tenant-');
    expect(JSON.stringify(result.body)).not.toContain('dedupeKey');
    expect(database.domainEventOutbox.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-a', status: { in: ['FAILED', 'EXHAUSTED'] } },
      select: expect.not.objectContaining({ payload: true, dedupeKey: true }),
    }));
  });

  it('returns not found for another tenant\'s event and does not requeue or audit it', async () => {
    const result = await request(`/outbox/${EVENT_B}/retry`, 'admin-a', 'POST', { tenantId: 'tenant-b' });
    expect(result.status).toBe(404);
    expect(result.body.message).toBe('Automation event not found');
    expect(database.domainEventOutbox.findFirst).toHaveBeenCalledWith({
      where: { id: EVENT_B, tenantId: 'tenant-a' },
      select: { id: true, status: true, eventName: true, entityType: true, entityId: true },
    });
    expect(database.domainEventOutbox.updateMany).not.toHaveBeenCalled();
    expect(database.auditLog.create).not.toHaveBeenCalled();
  });

  it('lets a valid tenant admin requeue only its own failed event and records the audit action', async () => {
    const result = await request(`/outbox/${EVENT_A}/retry`, 'admin-a', 'POST', { tenantId: 'tenant-b' });
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual({ id: EVENT_A, status: 'PENDING' });
    expect(database.domainEventOutbox.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: EVENT_A, tenantId: 'tenant-a', status: 'FAILED', claimToken: null },
      data: expect.objectContaining({ status: 'PENDING', attemptCount: 0, lastError: null }),
    }));
    expect(rows[0].status).toBe('PENDING');
    expect(rows[1].status).toBe('FAILED');
    expect(database.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 'tenant-a', entityType: 'DomainEventOutbox', entityId: EVENT_A,
      module: 'automation', userId: 'admin-user-a',
    }) });
  });

  it('does not requeue when the required audit write fails', async () => {
    database.auditLog.create.mockRejectedValueOnce(new Error('audit storage unavailable'));
    const result = await request(`/outbox/${EVENT_A}/retry`, 'admin-a', 'POST');
    expect(result.status).toBe(500);
    expect(rows[0].status).toBe('FAILED');
    expect(rows[1].status).toBe('FAILED');
  });

  it('refuses to requeue an event with an unresolved uncertain side effect', async () => {
    rows[0].eventName = 'proposal.sent';
    rows[0].entityType = 'Proposal';
    rows[0].entityId = 'proposal-tenant-a';
    const result = await request(`/outbox/${EVENT_A}/retry`, 'admin-a', 'POST');
    expect(result.status).toBe(409);
    expect(result.body.message).toContain('Resolve the related uncertain');
    expect(rows[0].status).toBe('FAILED');
    expect(database.domainEventOutbox.updateMany).not.toHaveBeenCalled();
    expect(database.auditLog.create).not.toHaveBeenCalled();
  });

  it('restricts uncertain-effect review to authenticated tenant admins', async () => {
    expect((await request('/idempotency/needs-review')).status).toBe(401);
    expect((await request('/idempotency/needs-review', 'staff-a')).status).toBe(403);
    expect((await request('/idempotency/needs-review', 'fake-admin-a')).status).toBe(403);
    expect(database.automationIdempotencyKey.findMany).not.toHaveBeenCalled();
  });

  it('lists only this tenant uncertain effect metadata without claim tokens or keys', async () => {
    const result = await request('/idempotency/needs-review', 'admin-a');
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual([expect.objectContaining({ id: REVIEW_A, entityId: 'proposal-tenant-a' })]);
    expect(JSON.stringify(result.body)).not.toContain('private-token');
    expect(JSON.stringify(result.body)).not.toContain('tenant-a:proposal.sent:send-email');
    expect(database.automationIdempotencyKey.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-a', status: 'NEEDS_REVIEW' },
      select: expect.not.objectContaining({ result: true, key: true }),
    }));
  });

  it('does not let an admin resolve another tenant key', async () => {
    const result = await request(`/idempotency/${REVIEW_B}/resolve`, 'admin-a', 'POST', {
      resolution: 'CONFIRMED_COMPLETED', evidence: 'Provider delivery log confirms the message was accepted.',
    });
    expect(result.status).toBe(404);
    expect(reviewRows[1].status).toBe('NEEDS_REVIEW');
    expect(database.auditLog.create).not.toHaveBeenCalled();
  });

  it('requires concrete review evidence and rejects untrusted tenant input', async () => {
    const path = `/idempotency/${REVIEW_A}/resolve`;
    expect((await request(path, 'admin-a', 'POST', {
      resolution: 'CONFIRMED_COMPLETED', evidence: 'Looks fine',
    })).status).toBe(422);
    expect((await request(path, 'admin-a', 'POST', {
      tenantId: 'tenant-b', resolution: 'CONFIRMED_COMPLETED',
      evidence: 'Provider delivery log confirms the message was accepted.',
    })).status).toBe(422);
    expect(database.automationIdempotencyKey.findFirst).not.toHaveBeenCalled();
  });

  it('confirms completed effects without resending and records audit atomically', async () => {
    const result = await request(`/idempotency/${REVIEW_A}/resolve`, 'admin-a', 'POST', {
      resolution: 'CONFIRMED_COMPLETED', evidence: 'Provider message 1234 was accepted and visible in Sent.',
    });
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual(expect.objectContaining({ id: REVIEW_A, status: 'COMPLETED' }));
    expect(reviewRows[0].status).toBe('COMPLETED');
    expect(reviewRows[1].status).toBe('NEEDS_REVIEW');
    expect(reviewRows[0].result.manualReview).toEqual(expect.objectContaining({
      resolution: 'CONFIRMED_COMPLETED', actorUserId: 'admin-user-a',
    }));
    expect(database.auditLog.create).toHaveBeenCalledWith({ data: expect.objectContaining({
      tenantId: 'tenant-a', entityType: 'AutomationIdempotencyKey', entityId: REVIEW_A,
      userId: 'admin-user-a',
    }) });
    expect(database.domainEventOutbox.updateMany).not.toHaveBeenCalled();
  });

  it('permits retry only after an admin verifies the effect did not execute', async () => {
    const result = await request(`/idempotency/${REVIEW_A}/resolve`, 'admin-a', 'POST', {
      resolution: 'CONFIRMED_NOT_EXECUTED', evidence: 'Provider delivery log has no matching message or recipient.',
    });
    expect(result.status).toBe(200);
    expect(result.body.data).toEqual(expect.objectContaining({ status: 'FAILED' }));
    expect(reviewRows[0].retryCount).toBe(0);
    expect(reviewRows[0].status).toBe('FAILED');
    expect(database.domainEventOutbox.updateMany).not.toHaveBeenCalled();
  });

  it('rolls back resolution when the audit write fails', async () => {
    database.auditLog.create.mockRejectedValueOnce(new Error('audit storage unavailable'));
    const result = await request(`/idempotency/${REVIEW_A}/resolve`, 'admin-a', 'POST', {
      resolution: 'CONFIRMED_COMPLETED', evidence: 'Provider delivery log confirms the message was accepted.',
    });
    expect(result.status).toBe(500);
    expect(reviewRows[0].status).toBe('NEEDS_REVIEW');
  });

  it('rejects concurrent resolution after another reviewer claimed the key', async () => {
    database.automationIdempotencyKey.updateMany.mockResolvedValueOnce({ count: 0 });
    const result = await request(`/idempotency/${REVIEW_A}/resolve`, 'admin-a', 'POST', {
      resolution: 'CONFIRMED_COMPLETED', evidence: 'Provider delivery log confirms the message was accepted.',
    });
    expect(result.status).toBe(409);
    expect(database.auditLog.create).not.toHaveBeenCalled();
  });
});
