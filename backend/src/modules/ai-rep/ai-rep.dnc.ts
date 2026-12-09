// Telling the AI agent platform about do-not-call numbers, with a durable retry.
// A number is "pending" while its AiRepSuppression row has platformNotifiedAt = null; the worker
// sends pending rows on every tick, so a restart or a platform outage loses nothing. This covers the
// manual "Do not call" control (reason MANUAL) and a DO_NOT_CALL call outcome (reason DO_NOT_CALL,
// source ai-rep-call). A number the platform itself refused with 409 (source platform) is not sent back.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { getVoiceClient, VOICE_MAX_FAILURES } from './voice/voice-connection';

const RETRY_MAX_ATTEMPTS = 20;
const RETRY_BATCH = 20;
export const CALL_OUTCOME_SOURCE = 'ai-rep-call';

/** Where the order of tenants starts at this tick (moves on at every tick). */
let rotation = 0;

type VoiceClientT = NonNullable<Awaited<ReturnType<typeof getVoiceClient>>>;

/** Rows the platform still has to be told about. */
export const PENDING_DNC_WHERE: Prisma.AiRepSuppressionWhereInput = {
  channel: 'PHONE',
  platformNotifiedAt: null,
  OR: [{ reason: 'MANUAL' }, { reason: 'DO_NOT_CALL', source: CALL_OUTCOME_SOURCE }],
};

/** Tells the platform about these suppression rows (one request per reason) and stamps them; counts a failed try. */
export async function notifyPlatform(client: VoiceClientT, rows: Array<{ id: string; tenantId: string; value: string; reason?: string }>): Promise<boolean> {
  let allOk = true;
  const groups = new Map<string, typeof rows>();
  for (const row of rows) groups.set(row.reason || 'MANUAL', [...(groups.get(row.reason || 'MANUAL') ?? []), row]);
  for (const [reason, group] of groups) {
    const ids = group.map((r) => r.id);
    const tenantId = group[0].tenantId;
    try {
      await client.addDoNotCall(group.map((r) => r.value), reason);
    } catch (error) {
      logger.warn('[AI Rep] could not tell the platform about a do-not-call; the worker will retry', { error: (error as Error).message });
      await prisma.aiRepSuppression.updateMany({ where: { id: { in: ids }, tenantId, platformNotifiedAt: null }, data: { platformAttempts: { increment: 1 } } });
      allOk = false;
      continue;
    }
    await prisma.aiRepSuppression.updateMany({ where: { id: { in: ids }, tenantId, platformNotifiedAt: null }, data: { platformNotifiedAt: new Date() } });
  }
  return allOk;
}

/**
 * Called by the worker tick: sends do-not-call numbers the platform has not been told about yet.
 * A few per tick; tenants without a working connection are skipped (the rows wait, nothing is counted);
 * a row is given up after RETRY_MAX_ATTEMPTS failures. Returns how many numbers were delivered.
 */
export async function retryPendingDoNotCall(): Promise<number> {
  // Only tenants whose connection can take the request are looked at, so a tenant with a missing, disabled or
  // paused connection (its rows wait, uncounted) never takes batch places from the others.
  const connected = await prisma.aiRepVoiceConnection.findMany({
    where: { enabled: true, failureCount: { lt: VOICE_MAX_FAILURES } },
    select: { tenantId: true },
  });
  if (!connected.length) return 0;
  // Every tenant with something pending (not only the oldest few): a tenant whose rows cannot be delivered right now
  // (no usable client) is passed over, and the order of the others rotates from tick to tick, so no tenant's rows can
  // keep the rest out of the batch.
  const all = await prisma.aiRepSuppression.groupBy({
    by: ['tenantId'],
    where: { ...PENDING_DNC_WHERE, platformAttempts: { lt: RETRY_MAX_ATTEMPTS }, tenantId: { in: connected.map((c) => c.tenantId) } },
    _min: { createdAt: true },
    orderBy: { _min: { createdAt: 'asc' } },
  });
  if (!all.length) return 0;
  const start = rotation++ % all.length;
  const tenants = [...all.slice(start), ...all.slice(0, start)].slice(0, RETRY_BATCH);
  // The batch is shared out between the tenants (oldest first), at least one row each.
  const perTenant = Math.max(1, Math.floor(RETRY_BATCH / tenants.length));
  let delivered = 0;
  for (const { tenantId } of tenants) {
    const rows = await prisma.aiRepSuppression.findMany({
      where: { ...PENDING_DNC_WHERE, platformAttempts: { lt: RETRY_MAX_ATTEMPTS }, tenantId },
      orderBy: { createdAt: 'asc' },
      take: perTenant,
      select: { id: true, tenantId: true, value: true, reason: true },
    });
    const client = rows.length ? await getVoiceClient(tenantId) : null;
    if (!client) continue;
    if (await notifyPlatform(client, rows)) delivered += rows.length;
  }
  return delivered;
}
