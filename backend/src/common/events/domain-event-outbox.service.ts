import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../utils/logger';
import { CRMEventMap, CRMEventName, eventBus } from './event-bus';
import { BadRequestError, ConflictError, NotFoundError } from '../errors/HttpErrors';

type OutboxWriter = Pick<Prisma.TransactionClient, 'domainEventOutbox'>;

type EventIdentity = {
  entityType: string;
  entityId: string;
  dedupeKey: string;
};

const POLL_INTERVAL_MS = 5_000;
const LEASE_MS = 90_000;
const MAX_BATCH_SIZE = 25;

function errorMessage(error: unknown): string {
  if (error instanceof AggregateError) {
    return error.errors.map(errorMessage).join('; ').slice(0, 10_000);
  }
  return (error instanceof Error ? error.message : String(error)).slice(0, 10_000);
}

export class DomainEventOutboxService {
  private readonly workerId = `${process.pid}:${randomUUID()}`;
  private timer?: NodeJS.Timeout;
  private processing = false;

  async assertReady(): Promise<void> {
    try {
      await prisma.domainEventOutbox.findFirst({ select: { id: true, deliveredHandlerKeys: true } });
    } catch (error) {
      throw new Error('Domain event outbox schema is unavailable; apply database migrations before starting the backend', { cause: error });
    }
  }

  /** Call inside the same transaction that changes the source record. */
  async enqueue<E extends CRMEventName>(
    tx: OutboxWriter,
    eventName: E,
    payload: CRMEventMap[E],
    identity: EventIdentity,
  ): Promise<void> {
    if (!payload.tenantId || !identity.entityId || !identity.dedupeKey) {
      throw new Error('A durable event requires tenant, entity, and dedupe key');
    }
    await tx.domainEventOutbox.upsert({
      where: { tenantId_dedupeKey: { tenantId: payload.tenantId, dedupeKey: identity.dedupeKey } },
      create: {
        tenantId: payload.tenantId,
        dedupeKey: identity.dedupeKey,
        eventName,
        entityType: identity.entityType,
        entityId: identity.entityId,
        payload: JSON.parse(JSON.stringify(payload)) as Prisma.InputJsonValue,
      },
      update: {},
    });
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.processDue().catch((error) => {
        logger.error('[DomainEventOutbox] Worker failed', { error });
      });
    }, POLL_INTERVAL_MS);
    this.timer.unref();
    void this.processDue().catch((error) => {
      logger.error('[DomainEventOutbox] Initial poll failed', { error });
    });
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async processDue(): Promise<number> {
    if (this.processing) return 0;
    this.processing = true;
    try {
      const now = new Date();
      const expired = new Date(now.getTime() - LEASE_MS);
      const candidates = await prisma.domainEventOutbox.findMany({
        where: {
          OR: [
            { status: { in: ['PENDING', 'FAILED'] }, nextAttemptAt: { lte: now } },
            { status: 'PROCESSING', processingStartedAt: { lte: expired } },
          ],
        },
        orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
        take: MAX_BATCH_SIZE,
      });

      let claimed = 0;
      for (const candidate of candidates) {
        if (candidate.attemptCount >= candidate.maxAttempts) {
          const eligible = candidate.status === 'PROCESSING'
            ? { status: 'PROCESSING', processingStartedAt: { lte: expired } }
            : { status: candidate.status, nextAttemptAt: { lte: now } };
          await prisma.domainEventOutbox.updateMany({
            where: {
              id: candidate.id,
              tenantId: candidate.tenantId,
              attemptCount: candidate.attemptCount,
              claimToken: candidate.claimToken,
              ...eligible,
            },
            data: { status: 'EXHAUSTED', processingStartedAt: null, claimToken: null, claimedBy: null,
              lastError: candidate.lastError || 'Worker lease expired after the final attempt' },
          });
          continue;
        }
        const token = randomUUID();
        const eligible = candidate.status === 'PROCESSING'
          ? { status: 'PROCESSING', processingStartedAt: { lte: expired } }
          : { status: candidate.status, nextAttemptAt: { lte: now } };
        const claim = await prisma.domainEventOutbox.updateMany({
          where: { id: candidate.id, tenantId: candidate.tenantId, attemptCount: candidate.attemptCount, ...eligible },
          data: {
            status: 'PROCESSING',
            claimToken: token,
            claimedBy: this.workerId,
            processingStartedAt: now,
            attemptCount: { increment: 1 },
          },
        });
        if (claim.count !== 1) continue;
        claimed += 1;
        await this.deliver(candidate, token);
      }
      return claimed;
    } finally {
      this.processing = false;
    }
  }

  private async deliver(event: Prisma.DomainEventOutboxGetPayload<{}>, token: string): Promise<void> {
    const heartbeat = setInterval(() => {
      void prisma.domainEventOutbox.updateMany({
        where: { id: event.id, tenantId: event.tenantId, status: 'PROCESSING', claimToken: token },
        data: { processingStartedAt: new Date() },
      }).catch((error) => logger.error('[DomainEventOutbox] Lease heartbeat failed', { eventId: event.id, error }));
    }, Math.floor(LEASE_MS / 3));
    heartbeat.unref();

    try {
      const completedKeys = new Set(
        Array.isArray(event.deliveredHandlerKeys)
          ? event.deliveredHandlerKeys.filter((key): key is string => typeof key === 'string')
          : [],
      );
      await eventBus.dispatchDurable(event.eventName as CRMEventName, event.payload as any, completedKeys, async (handlerKey) => {
        const acknowledged = await prisma.domainEventOutbox.updateMany({
          where: { id: event.id, tenantId: event.tenantId, status: 'PROCESSING', claimToken: token },
          data: { deliveredHandlerKeys: [...completedKeys, handlerKey] },
        });
        if (acknowledged.count !== 1) throw new Error(`Lost delivery claim for ${event.id}`);
      });
      await prisma.domainEventOutbox.updateMany({
        where: { id: event.id, tenantId: event.tenantId, status: 'PROCESSING', claimToken: token },
        data: {
          status: 'DELIVERED',
          deliveredAt: new Date(),
          processingStartedAt: null,
          claimToken: null,
          claimedBy: null,
          lastError: null,
        },
      });
    } catch (error) {
      const attempts = event.attemptCount + 1;
      const delayMs = Math.min(60_000 * 2 ** Math.min(attempts - 1, 6), 60 * 60_000);
      await prisma.domainEventOutbox.updateMany({
        where: { id: event.id, tenantId: event.tenantId, status: 'PROCESSING', claimToken: token },
        data: {
          status: attempts >= event.maxAttempts ? 'EXHAUSTED' : 'FAILED',
          nextAttemptAt: new Date(Date.now() + delayMs),
          processingStartedAt: null,
          claimToken: null,
          claimedBy: null,
          lastError: errorMessage(error),
        },
      });
      logger.error('[DomainEventOutbox] Event delivery failed', {
        eventId: event.id,
        tenantId: event.tenantId,
        eventName: event.eventName,
        attempts,
        error,
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  async listFailed(tenantId: string, limit = 50) {
    return prisma.domainEventOutbox.findMany({
      where: { tenantId, status: { in: ['FAILED', 'EXHAUSTED'] } },
      select: {
        id: true, eventName: true, entityType: true, entityId: true,
        attemptCount: true, maxAttempts: true, lastError: true,
        createdAt: true, updatedAt: true, nextAttemptAt: true,
      },
      orderBy: { updatedAt: 'desc' },
      take: Math.max(1, Math.min(limit, 100)),
    });
  }

  async retryFailed(tenantId: string, id: string, actorUserId: string) {
    const event = await prisma.domainEventOutbox.findFirst({
      where: { id, tenantId }, select: { id: true, status: true, eventName: true, entityType: true, entityId: true },
    });
    if (!event) throw new NotFoundError('Automation event not found');
    if (!['FAILED', 'EXHAUSTED'].includes(event.status)) throw new BadRequestError('Only failed automation events can be retried');

    const uncertainEffect = await prisma.automationIdempotencyKey.findFirst({
      where: {
        tenantId, eventName: event.eventName, entityType: event.entityType,
        entityId: event.entityId, status: 'NEEDS_REVIEW',
      },
      select: { id: true },
    });
    if (uncertainEffect) {
      throw new ConflictError('Resolve the related uncertain automation side effect before requeueing this event');
    }

    return prisma.$transaction(async (tx) => {
      const reset = await tx.domainEventOutbox.updateMany({
        where: { id, tenantId, status: event.status, claimToken: null },
        data: { status: 'PENDING', attemptCount: 0, nextAttemptAt: new Date(), lastError: null },
      });
      if (reset.count !== 1) throw new BadRequestError('Automation event is already being retried');
      await tx.auditLog.create({
        data: {
          tenantId,
          userId: actorUserId,
          action: 'UPDATE',
          module: 'automation',
          entityType: 'DomainEventOutbox',
          entityId: id,
          description: 'Failed automation event requeued by administrator',
          oldValues: { status: event.status },
          newValues: { status: 'PENDING' },
        },
      });
      return { id, status: 'PENDING' };
    });
  }
}

export const domainEventOutbox = new DomainEventOutboxService();
