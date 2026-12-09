// Automatic recovery of a paused calling connection. After 3 failed starts in a row the connection counts
// as unhealthy and call steps are postponed. While it is unhealthy the worker asks the platform's health
// route at most once every 15 minutes per tenant; an answer resets the failure count so calls resume.
// The owner is told once when calls pause (by the engine, on the third failure) and once when they resume.

import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { notificationsService } from '../../notifications/notifications.service';
import { VoiceError } from './voice-client';
import { claimOwnerNotice, getVoiceClient, recordVoiceSuccess, VOICE_MAX_FAILURES } from './voice-connection';

export const HEALTH_CHECK_EVERY_MS = 15 * 60_000;
const BATCH = 5;

/** Who hears about the connection: the person who last saved the AI Sales Rep settings, else the newest lead owner. */
async function ownerOf(tenantId: string): Promise<string | null> {
  const settings = await prisma.aiRepSettings.findUnique({ where: { tenantId }, select: { updatedByUserId: true } });
  if (settings?.updatedByUserId) return settings.updatedByUserId;
  const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { tenantId }, orderBy: { createdAt: 'desc' }, select: { ownerUserId: true } });
  return enrollment?.ownerUserId ?? null;
}

async function notifyResumed(tenantId: string, now: Date): Promise<void> {
  try {
    if (!(await claimOwnerNotice(tenantId, 'resumed', now))) return; // told recently: a flapping platform is not announced every time
    const userId = await ownerOf(tenantId);
    if (!userId) return;
    await notificationsService.create({
      userId,
      tenantId,
      title: 'AI calls resumed',
      message: 'The AI calling service answers again, so the AI Sales Rep is making calls again.',
      type: 'INFO',
      actionUrl: '/ai/sales-rep',
      actionLabel: 'Open AI Sales Rep',
      metadata: { source: 'ai-rep' },
    });
  } catch (error) {
    logger.warn('[AI Rep] could not tell the owner that calls resumed', { tenantId, error: (error as Error).message });
  }
}

/**
 * One pass over the tenants whose connection is paused. Returns how many connections came back.
 * Each tenant is claimed with lastHealthCheckAt first, so two worker processes never both ask.
 */
export async function recoverVoiceConnections(now: Date = new Date(), limit = BATCH): Promise<number> {
  const cutoff = new Date(now.getTime() - HEALTH_CHECK_EVERY_MS);
  const due = await prisma.aiRepVoiceConnection.findMany({
    // A Twilio account problem is not an outage: only the owner fixing the account (and connecting the number again) ends it.
    where: { enabled: true, failureCount: { gte: VOICE_MAX_FAILURES }, AND: [{ OR: [{ lastError: null }, { NOT: { lastError: { startsWith: 'Twilio account problem' } } }] }, { OR: [{ lastHealthCheckAt: null }, { lastHealthCheckAt: { lte: cutoff } }] }] },
    orderBy: { lastHealthCheckAt: { sort: 'asc', nulls: 'first' } },
    take: limit,
    select: { tenantId: true },
  });
  let recovered = 0;
  for (const { tenantId } of due) {
    try {
      const claim = await prisma.aiRepVoiceConnection.updateMany({
        where: { tenantId, enabled: true, failureCount: { gte: VOICE_MAX_FAILURES }, AND: [{ OR: [{ lastError: null }, { NOT: { lastError: { startsWith: 'Twilio account problem' } } }] }, { OR: [{ lastHealthCheckAt: null }, { lastHealthCheckAt: { lte: cutoff } }] }] },
        data: { lastHealthCheckAt: now },
      });
      if (claim.count === 0) continue;
      const client = await getVoiceClient(tenantId);
      if (!client) continue;
      try {
        await client.health();
      } catch (error) {
        const message = error instanceof VoiceError ? error.message : 'The health check failed';
        await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId }, data: { lastError: message.replace(/\s+/g, ' ').slice(0, 300) } });
        continue;
      }
      // Reset only if it is still paused (a person may have fixed it in the meantime and been told by the test button).
      const reset = await prisma.aiRepVoiceConnection.updateMany({
        where: { tenantId, failureCount: { gte: VOICE_MAX_FAILURES } },
        data: { failureCount: 0, lastError: null, lastOkAt: now, pausedAt: null },
      });
      if (reset.count > 0) {
        recovered++;
        await notifyResumed(tenantId, now);
      } else {
        await recordVoiceSuccess(tenantId);
      }
    } catch (error) {
      logger.warn('[AI Rep] connection recovery failed', { tenantId, error: (error as Error).message });
    }
  }
  return recovered;
}
