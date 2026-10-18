import { randomUUID } from 'crypto';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

const db = prisma as any;

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

const MAX_AUTOMATION_IDEMPOTENCY_RETRIES = positiveInteger(process.env.AUTOMATION_IDEMPOTENCY_MAX_RETRIES, 3);
const AUTOMATION_IDEMPOTENCY_LEASE_MS = positiveInteger(process.env.AUTOMATION_IDEMPOTENCY_LEASE_MS, 15 * 60 * 1000);

type IdempotencyMeta = {
  eventName?: string;
  entityType?: string;
  entityId?: string;
  actionType: string;
  result?: Record<string, any>;
};

type ReviewResolution = 'CONFIRMED_COMPLETED' | 'CONFIRMED_NOT_EXECUTED';

// An external provider accepted the action, but its local receipt was not recorded.
// Retrying this key automatically could repeat an irreversible side effect.
export class AutomationSideEffectUncertainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AutomationSideEffectUncertainError';
  }
}

function isUniqueConstraintError(error: any) {
  return error?.code === 'P2002' || /unique constraint/i.test(String(error?.message || error));
}

class AutomationIdempotencyService {
  buildKey(tenantId: string, eventName: string, entityType: string, entityId: string, actionType: string) {
    return [tenantId, eventName, entityType, entityId, actionType]
      .map((part) => String(part || '').trim())
      .join(':');
  }

  async hasRun(tenantId: string, key: string) {
    if (!tenantId || !key) return false;
    const existing = await db.automationIdempotencyKey.findFirst({ where: { tenantId, key } });
    const status = String(existing?.status || '').toUpperCase();
    if (status === 'COMPLETED' || status === 'NEEDS_REVIEW') return true;
    if (status === 'STARTED' || status === 'PROCESSING') return !this.isStaleClaim(existing);
    return false;
  }

  async getByKey(tenantId: string, key: string) {
    if (!tenantId || !key) return null;
    return db.automationIdempotencyKey.findFirst({ where: { tenantId, key } });
  }

  async getById(tenantId: string, id: string) {
    if (!tenantId || !id) return null;
    return db.automationIdempotencyKey.findFirst({ where: { id, tenantId } });
  }

  async listNeedsReview(tenantId: string) {
    const rows = await db.automationIdempotencyKey.findMany({
      where: { tenantId, status: 'NEEDS_REVIEW' },
      select: {
        id: true, eventName: true, entityType: true, entityId: true,
        actionType: true, status: true, error: true, retryCount: true,
        createdAt: true, updatedAt: true,
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return rows;
  }

  async resolveNeedsReview(
    tenantId: string,
    id: string,
    actorUserId: string,
    resolution: ReviewResolution,
    evidence: string,
  ) {
    if (!tenantId || !actorUserId) throw new BadRequestError('Tenant and reviewer are required');
    const reviewedEvidence = String(evidence || '').trim();
    if (reviewedEvidence.length < 20 || reviewedEvidence.length > 2000) {
      throw new BadRequestError('Review evidence must contain 20 to 2000 characters');
    }
    if (!['CONFIRMED_COMPLETED', 'CONFIRMED_NOT_EXECUTED'].includes(resolution)) {
      throw new BadRequestError('Invalid automation review resolution');
    }

    const key = await db.automationIdempotencyKey.findFirst({
      where: { id, tenantId },
      select: {
        id: true, status: true, result: true, eventName: true,
        entityType: true, entityId: true, actionType: true,
      },
    });
    if (!key) throw new NotFoundError('Automation idempotency key not found for this tenant');
    if (key.status !== 'NEEDS_REVIEW') {
      throw new ConflictError('Only automation keys needing review can be resolved');
    }

    const reviewedAt = new Date();
    const status = resolution === 'CONFIRMED_COMPLETED' ? 'COMPLETED' : 'FAILED';
    const priorResult = key.result && typeof key.result === 'object' && !Array.isArray(key.result)
      ? key.result : {};
    return db.$transaction(async (tx: any) => {
      const updated = await tx.automationIdempotencyKey.updateMany({
        where: { id, tenantId, status: 'NEEDS_REVIEW' },
        data: {
          status,
          completedAt: status === 'COMPLETED' ? reviewedAt : null,
          error: status === 'COMPLETED' ? null : 'Administrator verified that the side effect did not execute; retry permitted',
          ...(status === 'FAILED' ? { retryCount: 0 } : {}),
          result: {
            ...priorResult,
            manualReview: { resolution, evidence: reviewedEvidence, actorUserId, reviewedAt: reviewedAt.toISOString() },
          },
        },
      });
      if (updated.count !== 1) throw new ConflictError('Automation key was resolved by another reviewer');
      await tx.auditLog.create({
        data: {
          tenantId, userId: actorUserId, action: 'UPDATE', module: 'automation',
          entityType: 'AutomationIdempotencyKey', entityId: id,
          description: `Uncertain automation side effect reviewed: ${resolution}`,
          oldValues: { status: 'NEEDS_REVIEW' },
          newValues: { status, resolution, evidence: reviewedEvidence },
        },
      });
      return { id, status, resolution, eventName: key.eventName, entityType: key.entityType, entityId: key.entityId };
    });
  }

  async runOnce<T>(
    tenantId: string,
    key: string,
    meta: IdempotencyMeta,
    fn: () => Promise<T>,
  ): Promise<{ executed: boolean; result?: T; skippedReason?: string }> {
    if (!tenantId?.trim() || !key?.trim() || !meta?.actionType?.trim()) {
      throw new BadRequestError('Tenant, idempotency key, and action type are required for automation');
    }

    const claimToken = randomUUID();
    const claimStartedAt = new Date();
    let isRetry = false;
    let recoveredStaleClaim = false;
    try {
      await db.automationIdempotencyKey.create({
        data: {
          tenantId,
          key,
          eventName: meta.eventName || null,
          entityType: meta.entityType || null,
          entityId: meta.entityId || null,
          actionType: meta.actionType,
          status: 'STARTED',
          result: {
            ...(meta.result || {}),
            claimToken,
            leaseAcquiredAt: claimStartedAt.toISOString(),
          },
        },
      });
    } catch (error) {
      if (!isUniqueConstraintError(error)) throw error;
      const existing = await this.getByKey(tenantId, key);
      if (!existing) return { executed: false, skippedReason: 'duplicate' };
      const status = String(existing.status || '').toUpperCase();
      if (status === 'COMPLETED') return { executed: false, skippedReason: 'duplicate' };
      if (status === 'NEEDS_REVIEW') {
        throw new ConflictError('Automation side effect needs review before retrying', ErrorCodes.VALIDATION_FAILED);
      }
      if (status === 'STARTED' || status === 'PROCESSING') {
        if (!this.isStaleClaim(existing, claimStartedAt)) {
          return { executed: false, skippedReason: 'in_progress' };
        }

        const staleBefore = new Date(claimStartedAt.getTime() - AUTOMATION_IDEMPOTENCY_LEASE_MS);
        if (existing.result?.effectStarted === true) {
          await db.automationIdempotencyKey.updateMany({
            where: { tenantId, key, status: { in: ['STARTED', 'PROCESSING'] }, updatedAt: { lte: staleBefore } },
            data: { status: 'NEEDS_REVIEW', error: 'Worker stopped after the side effect began; verify its outcome before retrying' },
          });
          throw new ConflictError('Automation side effect needs review before retrying', ErrorCodes.VALIDATION_FAILED);
        }
        const recovered = await db.automationIdempotencyKey.updateMany({
          where: {
            tenantId,
            key,
            status: { in: ['STARTED', 'PROCESSING'] },
            updatedAt: { lte: staleBefore },
          },
          data: {
            status: 'STARTED',
            completedAt: null,
            error: null,
            result: {
              ...(meta.result || {}),
              claimToken,
              leaseAcquiredAt: claimStartedAt.toISOString(),
              recoveredFrom: status,
            },
          },
        });
        if (recovered.count !== 1) return { executed: false, skippedReason: 'in_progress' };

        recoveredStaleClaim = true;
        logger.warn('[AutomationIdempotency] Recovered stale automation claim', {
          tenantId,
          key,
          previousStatus: status,
          leaseMs: AUTOMATION_IDEMPOTENCY_LEASE_MS,
        });
      } else if (status === 'FAILED') {
        const retryCount = Number(existing.retryCount || 0);
        if (retryCount >= MAX_AUTOMATION_IDEMPOTENCY_RETRIES) {
          return { executed: false, skippedReason: 'max_retries' };
        }

        const claimedRetry = await db.automationIdempotencyKey.updateMany({
          where: { tenantId, key, status: 'FAILED', retryCount: { lt: MAX_AUTOMATION_IDEMPOTENCY_RETRIES } },
          data: {
            status: 'STARTED',
            retryCount: { increment: 1 },
            lastRetriedAt: claimStartedAt,
            completedAt: null,
            error: null,
            result: {
              ...(meta.result || {}),
              claimToken,
              leaseAcquiredAt: claimStartedAt.toISOString(),
              retrying: true,
              previousError: existing.error || null,
            },
          },
        });
        if (claimedRetry.count !== 1) return { executed: false, skippedReason: 'in_progress' };
        isRetry = true;
        logger.info('[AutomationIdempotency] Retrying failed automation idempotency key', {
          tenantId,
          key,
          retryCount: retryCount + 1,
        });
      } else {
        return { executed: false, skippedReason: 'blocked' };
      }
    }

    await db.automationIdempotencyKey.update({
      where: {
        tenantId_key: { tenantId, key },
        status: { in: ['STARTED', 'PROCESSING'] },
        result: { path: ['claimToken'], equals: claimToken },
      },
      data: {
        status: 'PROCESSING',
        result: { ...(meta.result || {}), claimToken, leaseAcquiredAt: claimStartedAt.toISOString(), effectStarted: true },
      },
    });

    const heartbeatIntervalMs = Math.max(1000, Math.floor(AUTOMATION_IDEMPOTENCY_LEASE_MS / 3));
    const heartbeat = setInterval(() => {
      void db.automationIdempotencyKey.updateMany({
        where: {
          tenantId,
          key,
          status: { in: ['STARTED', 'PROCESSING'] },
          result: { path: ['claimToken'], equals: claimToken },
        },
        data: { status: 'PROCESSING' },
      }).catch((error: any) => logger.warn('[AutomationIdempotency] Claim heartbeat failed', { tenantId, key, error }));
    }, heartbeatIntervalMs);
    heartbeat.unref?.();

    let effectCompleted = false;
    try {
      const result = await fn();
      effectCompleted = true;
      await db.automationIdempotencyKey.update({
        where: {
          tenantId_key: { tenantId, key },
          status: { in: ['STARTED', 'PROCESSING'] },
          result: { path: ['claimToken'], equals: claimToken },
        },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          result: {
            ...(meta.result || {}),
            claimToken,
            completed: true,
            retried: isRetry,
            recoveredStaleClaim,
          },
          error: null,
        },
      });
      return { executed: true, result };
    } catch (error) {
      if (effectCompleted || error instanceof AutomationSideEffectUncertainError) {
        logger.error('[AutomationIdempotency] Side effect completed but acknowledgement failed', { tenantId, key, error });
        await db.automationIdempotencyKey.updateMany({
          where: { tenantId, key, status: { in: ['STARTED', 'PROCESSING'] }, result: { path: ['claimToken'], equals: claimToken } },
          data: { status: 'NEEDS_REVIEW', error: error instanceof AutomationSideEffectUncertainError
            ? error.message : 'Side effect completed but acknowledgement failed; verify outcome before retrying' },
        }).catch((updateError: any) => logger.error('[AutomationIdempotency] Failed to mark uncertain effect for review', { tenantId, key, updateError }));
        throw new ConflictError('Automation side effect needs review before retrying', ErrorCodes.VALIDATION_FAILED);
      }
      await db.automationIdempotencyKey.update({
        where: {
          tenantId_key: { tenantId, key },
          status: { in: ['STARTED', 'PROCESSING'] },
          result: { path: ['claimToken'], equals: claimToken },
        },
        data: {
          status: 'FAILED',
          error: (error as Error)?.message || String(error),
        },
      }).catch((updateError: any) => logger.warn('[AutomationIdempotency] Failed to mark key failed', { tenantId, key, updateError }));
      throw error;
    } finally {
      clearInterval(heartbeat);
    }
  }

  private isStaleClaim(key: any, now = new Date()) {
    const leaseStartedAt = key?.updatedAt || key?.lastRetriedAt || key?.createdAt;
    if (!leaseStartedAt) return false;
    const timestamp = new Date(leaseStartedAt).getTime();
    if (!Number.isFinite(timestamp)) return false;
    return timestamp <= now.getTime() - AUTOMATION_IDEMPOTENCY_LEASE_MS;
  }

  async assertRetryAllowed(tenantId: string, id: string) {
    const key = await this.getById(tenantId, id);
    if (!key) {
      throw new NotFoundError('Automation idempotency key not found for this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return this.assertKeyCanRetry(key);
  }

  async assertRetryAllowedByKey(tenantId: string, keyValue: string) {
    const key = await this.getByKey(tenantId, keyValue);
    if (!key) {
      throw new NotFoundError('Automation idempotency key not found for this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    return this.assertKeyCanRetry(key);
  }

  private assertKeyCanRetry(key: any) {
    if (String(key.status).toUpperCase() !== 'FAILED') {
      throw new BadRequestError('Only failed automation idempotency keys can be retried', ErrorCodes.VALIDATION_FAILED);
    }
    if (Number(key.retryCount || 0) >= MAX_AUTOMATION_IDEMPOTENCY_RETRIES) {
      throw new ConflictError('Automation retry limit has been reached for this key', ErrorCodes.VALIDATION_FAILED);
    }
    return key;
  }
}

export const automationIdempotencyService = new AutomationIdempotencyService();
