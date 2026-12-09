// One helper for everything the AI Sales Rep does: the AiRepEvent row, the lead
// timeline entry and, for actions that change or send something, the audit log.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { auditAgentAction } from '../ai-agent/agent-audit';
import { AiRepEventType } from './ai-rep.types';

export interface EventEnrollment {
  id: string;
  tenantId: string;
  leadId: string;
  ownerUserId: string;
  ownerEmployeeId?: string | null;
}

export interface EventExtra {
  channel?: string;
  emailId?: string;
  metadata?: Record<string, unknown>;
}

/** Event types that change state or send something, so they are also audited. */
const AUDITED_TYPES: ReadonlySet<AiRepEventType> = new Set<AiRepEventType>([
  'ENROLLED',
  'DRAFT_APPROVED',
  'EMAIL_SENT',
  'AUTO_REPLIED',
  'CALL_STARTED',
  'CALL_FINISHED',
  'DO_NOT_CALL',
  'MESSAGE_SENT',
  'OPT_OUT',
  'OPT_IN',
  'MEETING_OFFERED',
  'MEETING_BOOKED',
  'MEETING_CANCELLED',
  'MEETING_RESCHEDULED',
  'MEETING_REMINDER',
  'HANDOVER',
  'PAUSED',
  'RESUMED',
  'STOPPED',
  'COMPLETED',
  'TAKEN_OVER',
]);

export async function logEvent(
  enrollment: EventEnrollment,
  type: AiRepEventType,
  summary: string,
  extra: EventExtra = {},
) {
  const event = await prisma.aiRepEvent.create({
    data: {
      enrollmentId: enrollment.id,
      tenantId: enrollment.tenantId,
      leadId: enrollment.leadId,
      type,
      channel: extra.channel ?? null,
      summary,
      metadata: (extra.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      emailId: extra.emailId ?? null,
    },
  });

  await prisma.leadActivity.create({
    data: {
      leadId: enrollment.leadId,
      type: 'AI_REP',
      title: summary,
      metadata: { ...(extra.metadata || {}), eventType: type, enrollmentId: enrollment.id } as Prisma.InputJsonValue,
    },
  });

  if (AUDITED_TYPES.has(type)) {
    try {
      await auditAgentAction(
        {
          tenantId: enrollment.tenantId,
          userId: enrollment.ownerUserId,
          employeeId: enrollment.ownerEmployeeId ?? '',
        },
        {
          action: 'UPDATE',
          tool: 'ai-rep',
          description: summary,
          entityType: 'Lead',
          entityId: enrollment.leadId,
          details: { eventType: type, enrollmentId: enrollment.id },
        },
      );
    } catch (error) {
      // The action already happened; an audit problem must never break the engine.
      logger.error('[AI Rep] audit write failed', { type, error: (error as Error).message });
    }
  }

  return event;
}
