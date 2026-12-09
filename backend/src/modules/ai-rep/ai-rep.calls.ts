// The calls API: list and open AI calls, stream a recording through the CRM (the
// browser never sees the platform key), the connection settings and test, and the
// lead's "Do not call" control. Every query carries tenantId; non-admin callers
// only reach calls of leads they can access.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { logEvent } from './ai-rep.events';
import { ServiceActor } from './ai-rep.service';
import { leadCallNumber } from './voice/phone';
import { VoiceError } from './voice/voice-client';
import {
  getConnectionStatus,
  getVoiceClient,
  recordVoiceSuccess,
  removeConnection,
  saveConnection,
  VoiceConnectionInput,
} from './voice/voice-connection';

const MAX_LIST_LIMIT = 100;
const DEFAULT_LIST_LIMIT = 25;
/** How long "Do not call" waits for the platform before answering the user. */
const PLATFORM_WAIT_MS = 3000;
const RETRY_MAX_ATTEMPTS = 20;
const RETRY_BATCH = 20;

type VoiceClientT = NonNullable<Awaited<ReturnType<typeof getVoiceClient>>>;

/** Tells the platform about these suppression rows (one request) and stamps them; counts a failed try. */
async function notifyPlatform(client: VoiceClientT, rows: Array<{ id: string; value: string }>): Promise<boolean> {
  const ids = rows.map((r) => r.id);
  try {
    await client.addDoNotCall(rows.map((r) => r.value), 'MANUAL');
  } catch (error) {
    logger.warn('[AI Rep] could not tell the platform about a do-not-call; the worker will retry', { error: (error as Error).message });
    await prisma.aiRepSuppression.updateMany({ where: { id: { in: ids }, platformNotifiedAt: null }, data: { platformAttempts: { increment: 1 } } });
    return false;
  }
  await prisma.aiRepSuppression.updateMany({ where: { id: { in: ids }, platformNotifiedAt: null }, data: { platformNotifiedAt: new Date() } });
  return true;
}

/**
 * Called by the worker tick: sends MANUAL do-not-call numbers the platform has not been told about yet
 * (stored in the database, so a restart loses nothing). A few per tick; tenants without a working
 * connection are skipped (the rows wait, nothing is counted); a row is given up after RETRY_MAX_ATTEMPTS failures.
 * Returns how many numbers were delivered.
 */
export async function retryPendingDoNotCall(): Promise<number> {
  const pending = await prisma.aiRepSuppression.findMany({
    where: { channel: 'PHONE', reason: 'MANUAL', platformNotifiedAt: null, platformAttempts: { lt: RETRY_MAX_ATTEMPTS } },
    orderBy: { createdAt: 'asc' },
    take: RETRY_BATCH,
    select: { id: true, tenantId: true, value: true },
  });
  const byTenant = new Map<string, Array<{ id: string; value: string }>>();
  for (const row of pending) byTenant.set(row.tenantId, [...(byTenant.get(row.tenantId) ?? []), row]);
  let delivered = 0;
  for (const [tenantId, rows] of byTenant) {
    const client = await getVoiceClient(tenantId);
    if (!client) continue;
    if (await notifyPlatform(client, rows)) delivered += rows.length;
  }
  return delivered;
}

async function cancelOpenCalls(tenantId: string, leadId: string, client: VoiceClientT) {
  try {
    const open = await prisma.aiRepCall.findMany({ where: { tenantId, leadId, resultHandledAt: null, platformCallId: { not: null } }, select: { platformCallId: true } });
    for (const call of open) {
      try {
        await client.cancelCall(call.platformCallId as string);
      } catch {
        /* the call may already be over; its result will still arrive */
      }
    }
  } catch {
    /* best effort */
  }
}

const leadAccessWhere = (tenantId: string, id: string, leadWhere?: Prisma.LeadWhereInput) =>
  mergeWhereWithAccess<Prisma.LeadWhereInput>({ id, tenantId }, leadWhere as Record<string, unknown> | undefined);

/** The list never carries transcripts (they are large); the drawer loads one call at a time. */
const LIST_SELECT = {
  id: true,
  enrollmentId: true,
  leadId: true,
  attempt: true,
  platformCallId: true,
  toNumber: true,
  status: true,
  salesOutcome: true,
  callbackAt: true,
  durationSeconds: true,
  summary: true,
  nextAction: true,
  sentiment: true,
  hasRecording: true,
  resultHandledAt: true,
  salesCallId: true,
  startedAt: true,
  endedAt: true,
} satisfies Prisma.AiRepCallSelect;

export interface CallListParams {
  leadId?: string;
  limit?: number;
  cursor?: string;
}

async function assertLeadVisible(tenantId: string, leadId: string, actor: ServiceActor) {
  const lead = await prisma.lead.findFirst({ where: leadAccessWhere(tenantId, leadId, actor.leadWhere), select: { id: true, phone: true, mobileNo: true, country: true } });
  if (!lead) throw new NotFoundError('Lead not found');
  return lead;
}

export async function listCalls(tenantId: string, params: CallListParams, actor: ServiceActor) {
  const limit = Math.min(Math.max(params.limit ?? DEFAULT_LIST_LIMIT, 1), MAX_LIST_LIMIT);
  const where: Prisma.AiRepCallWhereInput = { tenantId };
  let phone: { hasPhone: boolean; suppressed: boolean } | undefined;
  if (params.leadId) {
    const lead = await assertLeadVisible(tenantId, params.leadId, actor);
    where.leadId = params.leadId;
    const callable = leadCallNumber(lead);
    const suppressed = callable
      ? Boolean(await prisma.aiRepSuppression.findUnique({ where: { tenantId_channel_value: { tenantId, channel: 'PHONE', value: callable.number } }, select: { id: true } }))
      : false;
    phone = { hasPhone: Boolean(callable), suppressed };
  } else {
    // One query: the rep's access is applied through the lead relation, no ids are loaded or sent.
    if (actor.leadWhere && Object.keys(actor.leadWhere).length > 0) {
      where.lead = mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId }, actor.leadWhere as Record<string, unknown>);
    }
  }
  const rows = await prisma.aiRepCall.findMany({
    where,
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    take: limit + 1,
    ...(params.cursor ? { cursor: { id: params.cursor }, skip: 1 } : {}),
    select: LIST_SELECT,
  });
  const page = rows.slice(0, limit);
  return { items: page, nextCursor: rows.length > limit ? page[page.length - 1].id : null, ...(phone ? { phone } : {}) };
}

/** One call with its transcript. */
export async function getCall(tenantId: string, id: string, actor: ServiceActor) {
  const call = await prisma.aiRepCall.findFirst({ where: { id, tenantId } });
  if (!call) throw new NotFoundError('Call not found');
  await assertLeadVisible(tenantId, call.leadId, actor);
  return call;
}

/** The recording as a stream from the platform. */
export async function openRecording(tenantId: string, id: string, actor: ServiceActor, range?: string) {
  const call = await getCall(tenantId, id, actor);
  if (!call.hasRecording || !call.platformCallId) throw new NotFoundError('This call has no recording');
  const client = await getVoiceClient(tenantId);
  if (!client) throw new BadRequestError('The AI calling service is not connected, so the recording cannot be loaded.');
  try {
    return await client.streamRecording(call.platformCallId, range);
  } catch (error) {
    if (error instanceof VoiceError && error.status === 404) throw new NotFoundError('The recording is not available (it may have expired).');
    logger.warn('[AI Rep] recording failed', { callId: id, error: (error as Error).message });
    throw new BadRequestError('The recording could not be loaded from the AI calling service. Try again later.');
  }
}

/**
 * "Do not call": stores the lead's numbers as suppressed (so no step ever dials them), tells the
 * platform (best effort), cancels a call that is still open, and records it on the timeline.
 */
export async function markDoNotCall(tenantId: string, leadId: string, actor: ServiceActor) {
  const lead = await assertLeadVisible(tenantId, leadId, actor);
  const numbers = [...new Set([lead.phone, lead.mobileNo].map((n) => leadCallNumber({ phone: n, country: lead.country })?.number).filter((n): n is string => Boolean(n)))];
  if (!numbers.length) throw new BadRequestError('This lead has no phone number that can be dialled.');

  // createMany with skipDuplicates reports how many rows were really new, so a repeated or parallel click logs nothing.
  const { count: created } = await prisma.aiRepSuppression.createMany({
    data: numbers.map((value) => ({ tenantId, channel: 'PHONE', value, reason: 'MANUAL', source: actor.userId ? `user:${actor.userId}` : 'user' })),
    skipDuplicates: true,
  });

  // The platform is told right away when it answers quickly. Otherwise the answer goes out and the stored
  // row (platformNotifiedAt still null) is sent by the worker on a later tick.
  const rows = await prisma.aiRepSuppression.findMany({
    where: { tenantId, channel: 'PHONE', value: { in: numbers } },
    select: { id: true, value: true, platformNotifiedAt: true, reason: true },
  });
  let platformTold = rows.length > 0 && rows.every((r) => r.platformNotifiedAt !== null || r.reason !== 'MANUAL');
  const client = await getVoiceClient(tenantId);
  if (client) {
    const toSend = rows.filter((r) => r.platformNotifiedAt === null && r.reason === 'MANUAL');
    if (toSend.length) {
      const sent = notifyPlatform(client, toSend);
      platformTold = await Promise.race([sent, new Promise<boolean>((resolve) => setTimeout(() => resolve(false), PLATFORM_WAIT_MS).unref())]);
    }
    void cancelOpenCalls(tenantId, leadId, client);
  }

  if (created > 0) {
    const summary = 'Phone marked do not call by a user: no more AI calls to this lead';
    const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { tenantId, leadId } });
    if (enrollment) {
      await logEvent(enrollment, 'DO_NOT_CALL', summary, { channel: 'CALL', metadata: { byUserId: actor.userId, numbers: numbers.length, platformTold } });
    } else {
      await prisma.leadActivity.create({
        data: { leadId, type: 'AI_REP', title: summary, metadata: { eventType: 'DO_NOT_CALL', byUserId: actor.userId } as Prisma.InputJsonValue },
      });
    }
  }
  return { suppressed: numbers.length, platformTold };
}

export async function connectionInfo(tenantId: string) {
  return { ...(await getConnectionStatus(tenantId)), webhookPath: `/api/v1/public/ai-rep/voice-events/${tenantId}` };
}

export async function saveConnectionSettings(tenantId: string, input: VoiceConnectionInput) {
  await saveConnection(tenantId, input);
  return connectionInfo(tenantId);
}

export async function disconnect(tenantId: string) {
  await removeConnection(tenantId);
  // Calls cannot run without a connection.
  await prisma.aiRepSettings.updateMany({ where: { tenantId, callsEnabled: true }, data: { callsEnabled: false } });
  return connectionInfo(tenantId);
}

/** Calls the platform's health route with the stored key. Never returns the key. */
export async function testConnection(tenantId: string): Promise<{ ok: boolean; message: string }> {
  const client = await getVoiceClient(tenantId);
  if (!client) return { ok: false, message: 'There is no enabled connection to test. Save the address and key first.' };
  try {
    await client.health();
    await recordVoiceSuccess(tenantId);
    return { ok: true, message: 'Connected. The AI calling service answered.' };
  } catch (error) {
    const message =
      error instanceof VoiceError
        ? error.kind === 'NETWORK'
          ? 'The AI calling service could not be reached. Check the address.'
          : error.status === 401 || error.status === 403
            ? 'The AI calling service did not accept the key.'
            : `The AI calling service answered with an error (${error.status ?? 'unknown'}).`
        : 'The connection test failed.';
    await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId }, data: { lastError: message } });
    return { ok: false, message };
  }
}
