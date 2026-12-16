// A lead's WhatsApp or SMS waits for its answer through the enrollment's wake-up time (messageDueAt). While the AI is
// paused the engine gives the wake-up up (so the worker does not pick the row at every tick), which means that
// resuming must set it again for every enrollment that still has an unanswered inbound message.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';

const WATCHED = ['ACTIVE', 'PENDING_APPROVAL', 'WAITING_HUMAN', 'PAUSED'];

/**
 * Sets the wake-up to `now` for the tenant's open enrollments that have an unanswered inbound message and no wake-up
 * (all of the tenant's, or one enrollment). One set-based statement scoped to the tenant: no rows are loaded here.
 * Best effort: the 5-minute reply check is the second chance. Returns how many enrollments were re-armed.
 */
export async function rearmMessageWakeups(tenantId: string, enrollmentId?: string, now: Date = new Date()): Promise<number> {
  try {
    return await prisma.$executeRaw(Prisma.sql`
      UPDATE "AiRepEnrollment" e
      SET "messageDueAt" = ${now}
      WHERE e."tenantId" = ${tenantId}
        ${enrollmentId ? Prisma.sql`AND e."id" = ${enrollmentId}` : Prisma.empty}
        AND e."status" = ANY(${WATCHED}::text[])
        AND e."messageDueAt" IS NULL
        AND EXISTS (
          SELECT 1 FROM "AiRepMessage" m
          WHERE m."tenantId" = e."tenantId" AND m."leadId" = e."leadId" AND m."direction" = 'INBOUND'
            AND m."handledAt" IS NULL AND m."createdAt" >= e."startedAt"
        )`);
  } catch (error) {
    logger.warn('[AI Rep] could not re-arm message wake-ups', { error: (error as Error).message });
    return 0;
  }
}

/**
 * Enrollments of tenants whose AI is on (and messaging is on) that have an inbound message whose answer time has come
 * and no wake-up set: the safety net for a wake-up that was given up (the AI was paused) or never set. One row per
 * tenant at a time, the row that waited longest first, so no tenant holds the others back. Rows leave this list when the
 * engine handles the message (or sets a wake-up for it).
 */
export async function unansweredInboundCandidates(now: Date, limit: number): Promise<Array<{ id: string; tenantId: string; updatedAt: Date }>> {
  if (limit <= 0) return [];
  return prisma.$queryRaw<Array<{ id: string; tenantId: string; updatedAt: Date }>>(Prisma.sql`
    SELECT t."id", t."tenantId", t."updatedAt" FROM (
      SELECT e."id", e."tenantId", e."updatedAt", ROW_NUMBER() OVER (PARTITION BY e."tenantId" ORDER BY e."updatedAt") AS rn
      FROM "AiRepEnrollment" e
      JOIN "AiRepSettings" s ON s."tenantId" = e."tenantId" AND s."enabled" = true AND s."paused" = false AND (s."smsEnabled" = true OR s."whatsappEnabled" = true)
      WHERE e."status" = ANY(${WATCHED}::text[])
        AND e."messageDueAt" IS NULL
        AND (e."leaseUntil" IS NULL OR e."leaseUntil" <= ${now})
        AND EXISTS (
          SELECT 1 FROM "AiRepMessage" m
          WHERE m."tenantId" = e."tenantId" AND m."leadId" = e."leadId" AND m."direction" = 'INBOUND'
            AND m."handledAt" IS NULL AND m."createdAt" >= e."startedAt" AND (m."answerAfter" IS NULL OR m."answerAfter" <= ${now})
        )
    ) t
    WHERE t.rn <= 1
    ORDER BY t."updatedAt" ASC
    LIMIT ${limit}`);
}

/**
 * An email from a lead has just arrived: the enrollments of that lead move to the front of the reply check, so the next
 * worker pass (within a minute) reads it. Best effort: the regular reply check is the second chance.
 */
export async function checkRepliesSoon(tenantId: string, fromAddress: string | null | undefined, now: Date = new Date()): Promise<void> {
  const email = (fromAddress ?? '').trim();
  if (!email) return;
  try {
    const open = await prisma.aiRepEnrollment.findFirst({ where: { tenantId, status: { in: WATCHED } }, select: { id: true } });
    if (!open) return;
    const leads = await prisma.lead.findMany({ where: { tenantId, email: { equals: email, mode: 'insensitive' } }, select: { id: true }, take: 20 });
    if (!leads.length) return;
    await prisma.aiRepEnrollment.updateMany({
      where: { tenantId, leadId: { in: leads.map((l) => l.id) }, status: { in: WATCHED } },
      data: { updatedAt: new Date(now.getTime() - 24 * 60 * 60_000) },
    });
  } catch (error) {
    logger.warn('[AI Rep] could not bring a reply check forward', { tenantId, error: (error as Error).message });
  }
}
