// Shared actions on an enrollment, used by the engine (decisions on each tick)
// and by the call result handler (decisions when a call finishes).

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { notificationsService } from '../notifications/notifications.service';
import { tasksService } from '../tasks/tasks.service';
import { createTaskSchema } from '../tasks/tasks.validators';
import { logEvent } from './ai-rep.events';
import { LeaseLostError, leaseOf, releaseLease } from './ai-rep.lease';
import { AiRepEventType, AiRepOutcome, AiRepStatus } from './ai-rep.types';

const DAY = 24 * 60 * 60_000;

export type Enrollment = Prisma.AiRepEnrollmentGetPayload<Record<string, never>>;

export interface NamedLead {
  firstName: string | null;
  lastName: string | null;
  companyName: string | null;
}

export const leadName = (lead: NamedLead) =>
  [lead.firstName, lead.lastName].filter(Boolean).join(' ').trim() || lead.companyName || 'the lead';

/**
 * The one place that changes an enrollment. It always clears the lease and,
 * unless told otherwise, resets the failure count (the run succeeded).
 */
export async function save(enrollment: Enrollment, data: Prisma.AiRepEnrollmentUpdateManyMutationInput): Promise<void> {
  const patch: Prisma.AiRepEnrollmentUpdateManyMutationInput = { failureCount: 0, ...data, leaseUntil: null };
  // A run that holds a worker lease saves only while that lease is still its own (same conditional update).
  const lease = leaseOf(enrollment);
  const written = await prisma.aiRepEnrollment.updateMany({
    where: { id: enrollment.id, tenantId: enrollment.tenantId, ...(lease ? { leaseUntil: lease } : {}) },
    data: patch,
  });
  if (lease) {
    if (written.count === 0) throw new LeaseLostError();
    releaseLease(enrollment); // saving released the lease
  }
  Object.assign(enrollment, patch);
}

export async function notifyOwner(enrollment: Enrollment, title: string, message: string, type: 'INFO' | 'WARNING' = 'INFO') {
  try {
    await notificationsService.create({
      userId: enrollment.ownerUserId,
      tenantId: enrollment.tenantId,
      title,
      message,
      type,
      actionUrl: `/leads/${enrollment.leadId}`,
      actionLabel: 'Open lead',
      metadata: { source: 'ai-rep', enrollmentId: enrollment.id },
    });
  } catch (error) {
    logger.warn('[AI Rep] owner notification failed', { enrollmentId: enrollment.id, error: (error as Error).message });
  }
}

export async function createOwnerTask(enrollment: Enrollment, lead: NamedLead, summary: string) {
  try {
    const data = createTaskSchema.parse({
      body: {
        title: `Follow up: ${leadName(lead)} is interested`.slice(0, 255),
        description: summary || 'The lead replied to the AI Sales Rep and wants to talk.',
        priority: 'HIGH',
        dueDate: new Date(Date.now() + DAY).toISOString(),
        leadId: enrollment.leadId,
        assignedToId: enrollment.ownerEmployeeId || null,
      },
    }).body;
    await tasksService.create(enrollment.tenantId, data, enrollment.ownerEmployeeId || undefined);
  } catch (error) {
    logger.warn('[AI Rep] owner task failed', { enrollmentId: enrollment.id, error: (error as Error).message });
  }
}

export async function stopEnrollment(
  enrollment: Enrollment,
  reason: string,
  outcome: AiRepOutcome | null,
  now: Date,
  eventType: AiRepEventType = 'STOPPED',
) {
  await save(enrollment, {
    status: 'STOPPED' satisfies AiRepStatus,
    outcome,
    stopReason: reason,
    endedAt: now,
    nextActionAt: null,
  });
  await logEvent(enrollment, eventType, `AI Sales Rep stopped: ${reason}`, { metadata: { reason, outcome } });
}

export async function handOver(
  enrollment: Enrollment,
  lead: NamedLead,
  reason: string,
  extra: { outcome?: AiRepOutcome; draft?: Prisma.InputJsonValue; lastInboundAt?: Date; channel?: string } = {},
) {
  await save(enrollment, {
    status: 'WAITING_HUMAN' satisfies AiRepStatus,
    ...(extra.outcome ? { outcome: extra.outcome } : {}),
    ...(extra.draft !== undefined ? { pendingDraft: extra.draft } : {}),
    ...(extra.lastInboundAt ? { lastInboundAt: extra.lastInboundAt } : {}),
  });
  await logEvent(enrollment, 'HANDOVER', `AI Sales Rep handed ${leadName(lead)} to you: ${reason}`, {
    channel: extra.channel ?? 'EMAIL',
    metadata: { reason },
  });
  await notifyOwner(enrollment, `${leadName(lead)} needs you`, reason);
}

