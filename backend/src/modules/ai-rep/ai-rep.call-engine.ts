// The call step of the engine: place one call (always through the call guard),
// keep the enrollment still while a call is open, and recover a lost result by
// polling the platform (after 30 minutes) or by marking the call failed (after 60).

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { notificationsService } from '../notifications/notifications.service';
import { Enrollment, leadName, notifyOwner, save, stopEnrollment, createOwnerTask, handOver } from './ai-rep.actions';
import { assertLease, LeaseLostError } from './ai-rep.lease';
import { applyCallResult, countAttempt, failCallByTimeout, giveUpCallStep } from './ai-rep.call-results';
import { logEvent } from './ai-rep.events';
import { roundRobin } from './ai-rep.fair';
import { checkCall, CallGuardSettings, CONNECTION_NOT_READY, DESTINATION_BLOCKED_SOURCE, releaseCallSlot } from './ai-rep.guard';
import { toE164 } from './voice/phone';
import { nextPlanAction } from './ai-rep.plan';
import { getSettings } from './ai-rep.settings';
import { AiRepKnowledge, AiRepOutcome, AiRepPlanStep } from './ai-rep.types';
import { chooseProduct } from './ai-rep.writer';
import { buildStartCallRequest } from './voice/call-context';
import { VoiceError } from './voice/voice-client';
import { claimOwnerNotice, connectionPaused, getVoiceClient, recordVoiceFailure, recordVoiceSuccess, VOICE_MAX_FAILURES } from './voice/voice-connection';

const MINUTE = 60_000;
const POLL_AFTER_MINUTES = 30;
const FAIL_AFTER_MINUTES = 60;
const UNCONFIRMED_AFTER_MINUTES = 5;
const POLL_EVERY_MINUTES = 5;
const BUSY_RETRY_MINUTES = 5;
const HOURS_RETRY_MINUTES = 60;
const ERROR_RETRY_MINUTES = 15;
const CONNECTION_RETRY_MINUTES = 15;
/** A start whose answer never came is replayed with the same key at most this many times in all, backing off, then given up. */
const MAX_UNKNOWN_STARTS = 5;
const PENDING_RECHECK_MINUTES = 5;
const RATE_LIMIT_RETRY_MINUTES = 10;
export const TWILIO_PROBLEM_MARK = 'Twilio account problem';
const UNKNOWN_START_BACKOFF_MINUTES = [15, 15, 15, 60]; // wait after the 1st, 2nd, ... unanswered start of one key
const unknownStartBackoff = (tries: number): number =>
  UNKNOWN_START_BACKOFF_MINUTES[Math.min(Math.max(tries, 1), UNKNOWN_START_BACKOFF_MINUTES.length) - 1];

type Settings = Awaited<ReturnType<typeof getSettings>>;

export interface CallStepLead {
  id: string;
  tenantId: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  companyName: string | null;
  industry: string | null;
  website: string | null;
  productInterest: string | null;
  serviceType: string | null;
  notes: string | null;
  phone: string | null;
  mobileNo: string | null;
  country: string | null;
  timezone: string | null;
  doNotContact: boolean;
}

export interface CallStepResult {
  outcome: 'skipped' | 'retry_later' | 'blocked' | 'call_started' | 'waiting' | 'error';
  detail?: string;
}

export function callGuardSettings(settings: Settings): CallGuardSettings {
  const days = Array.isArray(settings.callDays) && settings.callDays.every((d) => typeof d === 'number') ? (settings.callDays as number[]) : [1, 2, 3, 4, 5];
  return {
    enabled: settings.enabled,
    paused: settings.paused,
    callsEnabled: settings.callsEnabled,
    callStart: settings.callStart,
    callEnd: settings.callEnd,
    callDays: days,
    maxCallAttempts: settings.maxCallAttempts,
    maxCallsPerDay: settings.maxCallsPerDay,
    voiceAgentId: settings.voiceAgentId,
  };
}

type OpenCall = NonNullable<Awaited<ReturnType<typeof prisma.aiRepCall.findFirst>>>;

/**
 * Collects the result of one open call: closes a start that never got an answer (after 5 minutes),
 * polls the platform after 30 minutes and gives up after 60. Returns true when the call is closed.
 * `eager` (a call whose lead was stopped) polls at once instead of waiting 30 minutes.
 */
async function settleOpenCall(open: OpenCall, now: Date, eager = false): Promise<boolean> {
  const ageMinutes = (now.getTime() - open.startedAt.getTime()) / MINUTE;
  let settled = false;

  if (!open.platformCallId) {
    // The request may or may not have reached the platform (a crash between the two writes, or an answer lost
    // on the way back). The row is closed so nothing waits for it, but marked "unconfirmed": the next try
    // replays this same idempotency key, so the platform returns the call it may already have placed.
    if (ageMinutes >= UNCONFIRMED_AFTER_MINUTES) {
      await prisma.aiRepCall.updateMany({ where: { id: open.id, tenantId: open.tenantId }, data: { startUnconfirmed: true, unknownStarts: { increment: 1 } } });
      await failCallByTimeout(open.tenantId, open.id, now);
      settled = true;
    }
  } else if (ageMinutes >= POLL_AFTER_MINUTES || eager) {
    try {
      const client = await getVoiceClient(open.tenantId);
      if (client) {
        const state = await client.getCall(open.platformCallId);
        const result = await applyCallResult(open.tenantId, open.id, state, now);
        settled = result.acted;
      }
    } catch (error) {
      logger.warn('[AI Rep] polling a call failed', { callId: open.id, error: (error as Error).message });
    }
    if (!settled && ageMinutes >= FAIL_AFTER_MINUTES) {
      await failCallByTimeout(open.tenantId, open.id, now);
      settled = true;
    }
  }
  return settled;
}

/**
 * While a call has no result yet, nothing else happens for the enrollment.
 * Returns null when no call is open.
 */
export async function handleOpenCall(enrollment: Enrollment, now: Date): Promise<CallStepResult | null> {
  const open = await prisma.aiRepCall.findFirst({
    where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, resultHandledAt: null },
    orderBy: { startedAt: 'asc' },
  });
  if (!open) return null;
  await assertLease(enrollment); // before the first write for an open call (settling it, cancelling it, closing it)
  const ageMinutes = (now.getTime() - open.startedAt.getTime()) / MINUTE;
  const settled = await settleOpenCall(open, now);

  if (settled) {
    // The result handler saved the enrollment; only make sure the lease is released.
    await save(enrollment, {});
    return { outcome: 'waiting', detail: 'call_result_applied' };
  }
  await save(enrollment, ageMinutes >= POLL_AFTER_MINUTES ? { nextActionAt: new Date(now.getTime() + POLL_EVERY_MINUTES * MINUTE) } : {});
  return { outcome: 'waiting', detail: 'call_open' };
}

/**
 * Open calls of enrollments the engine no longer reaches (stopped or completed: a lead that opted out,
 * a person who took over and stopped it, a closed lead, a lead whose email went away) or that are not
 * waiting on a call any more. They are still polled and closed, and a call of a stopped lead is cancelled
 * on the platform first. A few per tick. Returns how many calls were closed.
 */
export async function settleOrphanCalls(now: Date = new Date(), limit = 5): Promise<number> {
  // Only tenants whose AI is on and not paused (their calls are never polled otherwise: those rows would wait at the front
  // for ever), the tenant that waited longest first, and a few rows each; a row that was looked at but not closed moves to
  // the back through updatedAt. One tenant's stuck rows can never hold the others back.
  const active = await prisma.aiRepSettings.findMany({ where: { enabled: true, paused: false }, select: { tenantId: true } });
  if (!active.length) return 0;
  const where = {
    tenantId: { in: active.map((a) => a.tenantId) },
    resultHandledAt: null,
    startedAt: { lte: new Date(now.getTime() - UNCONFIRMED_AFTER_MINUTES * MINUTE) },
    enrollment: { OR: [{ status: { in: ['STOPPED', 'COMPLETED'] } }, { nextActionType: null }, { nextActionType: { not: 'CALL' } }] },
  } satisfies Prisma.AiRepCallWhereInput;
  const tenants = await prisma.aiRepCall.groupBy({ by: ['tenantId'], where, _min: { updatedAt: true }, orderBy: { _min: { updatedAt: 'asc' } }, take: limit });
  const lists = await Promise.all(tenants.map(({ tenantId }) => prisma.aiRepCall.findMany({ where: { ...where, tenantId }, orderBy: [{ updatedAt: 'asc' }, { startedAt: 'asc' }], take: limit })));
  const open = roundRobin(lists, limit);
  let closed = 0;
  for (const call of open) {
    try {
      const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { id: call.enrollmentId, tenantId: call.tenantId }, select: { status: true } });
      const stopped = enrollment?.status === 'STOPPED';
      const settings = await getSettings(call.tenantId);
      if (!settings.enabled || settings.paused) continue; // pause-all means nothing is polled or dialled
      if (stopped && call.platformCallId) {
        // The lead was stopped: hang up on the platform if the call is still going; its result is collected next.
        try {
          await (await getVoiceClient(call.tenantId))?.cancelCall(call.platformCallId);
        } catch (error) {
          if (!(error instanceof VoiceError && (error.kind === 'CALL_FINISHED' || error.kind === 'CALL_NOT_FOUND'))) {
            logger.warn('[AI Rep] could not cancel the call of a stopped lead', { callId: call.id, error: (error as Error).message });
          }
        }
      }
      if (await settleOpenCall(call, now, stopped)) closed++;
      else await prisma.aiRepCall.updateMany({ where: { id: call.id, tenantId: call.tenantId, resultHandledAt: null }, data: { updatedAt: new Date() } });
    } catch (error) {
      logger.warn('[AI Rep] settling an open call failed', { callId: call.id, error: (error as Error).message });
    }
  }
  return closed;
}

/** The plan step cannot happen for this lead: record why and move to the next step. */
async function skipStep(
  enrollment: Enrollment,
  lead: CallStepLead,
  steps: AiRepPlanStep[],
  position: number,
  reason: string,
  now: Date,
): Promise<CallStepResult> {
  const next = nextPlanAction(steps, position, now);
  await save(enrollment, {
    product: enrollment.product,
    productReason: enrollment.productReason,
    planStep: position + 1,
    nextActionType: next.channel,
    nextActionAt: next.at,
  });
  await logEvent(enrollment, 'SKIPPED', `AI Sales Rep skipped the call to ${leadName(lead)}: ${reason}`, { channel: 'CALL', metadata: { reason } });
  return { outcome: 'skipped', detail: reason };
}

async function applyGuard(
  guard: Awaited<ReturnType<typeof checkCall>>,
  enrollment: Enrollment,
  lead: CallStepLead,
  steps: AiRepPlanStep[],
  position: number,
  now: Date,
  askedByLead = false,
): Promise<CallStepResult | null> {
  if (guard.ok) return null;
  const keep = { product: enrollment.product, productReason: enrollment.productReason };
  let retryAt = 'retryAt' in guard ? guard.retryAt : undefined;
  // A paused connection (3 failed starts) may come back by itself: the step is postponed, not skipped for good.
  // No connection at all, or a disabled one, is a setup problem and still skips the step.
  if (!retryAt && 'skip' in guard && guard.reason === CONNECTION_NOT_READY && (await connectionPaused(enrollment.tenantId))) {
    retryAt = new Date(now.getTime() + CONNECTION_RETRY_MINUTES * MINUTE);
  }
  if (retryAt) {
    // Not now (hours, daily maximum, minimum gap, or a paused connection): the step stays.
    await save(enrollment, { ...keep, nextActionType: 'CALL', nextActionAt: retryAt });
    return { outcome: 'retry_later', detail: retryAt.toISOString() };
  }
  if (!('block' in guard) && 'skip' in guard && askedByLead) {
    // The lead is waiting for this call: never skipped quietly, a person takes over.
    await handOver(enrollment, lead, `asked for a call, but the AI could not place it: ${guard.reason}`, { outcome: 'INTERESTED', channel: 'CALL' });
    await createOwnerTask(enrollment, lead, `${leadName(lead)} asked for a call and the AI could not place it (${guard.reason}). Please call them.`);
    return { outcome: 'waiting', detail: 'requested_call_handed_over' };
  }
  if (!('block' in guard) && 'skip' in guard) return skipStep(enrollment, lead, steps, position, guard.reason, now);
  if (!('block' in guard)) return { outcome: 'error', detail: 'guard' }; // unreachable
  await logEvent(enrollment, 'SKIPPED', `AI Sales Rep skipped ${leadName(lead)}: ${guard.reason}`, {
    channel: 'CALL',
    metadata: { reason: guard.reason, block: guard.block },
  });
  await stopEnrollment(enrollment, guard.reason, (guard.outcome as AiRepOutcome) ?? null, now);
  return { outcome: 'blocked', detail: guard.reason };
}

/** Runs the CALL step the plan has reached. The caller has already checked the enrollment is due. */
export async function runCallStep(
  enrollment: Enrollment,
  lead: CallStepLead,
  settings: Settings,
  steps: AiRepPlanStep[],
  position: number,
  now: Date,
  askedByLead = false,
): Promise<CallStepResult> {
  const guardCfg: CallGuardSettings = { ...callGuardSettings(settings), askedByLead };

  // Pre-check: reads the daily maximum without counting; counted right before the call.
  const pre = await checkCall({ ...guardCfg, consumeTenantLimit: false }, enrollment, lead, now);
  const stopped = await applyGuard(pre, enrollment, lead, steps, position, now, askedByLead);
  if (stopped) return stopped;

  const knowledge = settings.knowledge as AiRepKnowledge;
  await assertLease(enrollment); // before the first write of the step (the product event, the daily-limit count, the call row)
  if (!enrollment.product) {
    const chosen = await chooseProduct(enrollment.tenantId, knowledge, lead);
    enrollment.product = chosen.product;
    enrollment.productReason = chosen.reason || null;
    await logEvent(enrollment, 'PRODUCT_CHOSEN', `AI Sales Rep chose to pitch ${chosen.product}`, {
      metadata: { product: chosen.product, reason: chosen.reason },
    });
  }

  await assertLease(enrollment); // the model call above can be slow
  const go = await checkCall(guardCfg, enrollment, lead, now);
  const refused = await applyGuard(go, enrollment, lead, steps, position, now, askedByLead);
  if (refused) return refused;
  if (!go.ok) return { outcome: 'error', detail: 'guard' }; // unreachable: applyGuard handles every refusal

  const client = await getVoiceClient(enrollment.tenantId);
  if (!client || !settings.voiceAgentId) {
    await releaseCallSlot(enrollment.tenantId);
    await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, nextActionType: 'CALL', nextActionAt: new Date(now.getTime() + ERROR_RETRY_MINUTES * MINUTE) });
    return { outcome: 'retry_later', detail: 'no_connection' };
  }

  // A start whose outcome was unknown (answer lost, crash, no platform call id) is retried with the SAME
  // idempotency key: the platform returns the call it may already have placed instead of dialling again.
  const unconfirmed = await prisma.aiRepCall.findFirst({
    where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, startUnconfirmed: true, platformCallId: null, resultHandledAt: { not: null } },
    orderBy: { startedAt: 'desc' },
  });
  let attempt: number;
  let idempotencyKey: string;
  let callRowId: string;
  if (unconfirmed && unconfirmed.unknownStarts >= MAX_UNKNOWN_STARTS) {
    // This key has ended without an answer too often: stop replaying it. It is never dialled under a new key
    // either (the platform may have placed it); the attempt counts and the plan moves on.
    await prisma.aiRepCall.updateMany({ where: { id: unconfirmed.id, tenantId: enrollment.tenantId }, data: { startUnconfirmed: false } });
    await releaseCallSlot(enrollment.tenantId);
    await logEvent(enrollment, 'ERROR', `The AI calling platform never answered the start of the call to ${leadName(lead)} (${unconfirmed.unknownStarts} tries): giving up on this attempt`, {
      channel: 'CALL',
      metadata: { callId: unconfirmed.id, unknownStarts: unconfirmed.unknownStarts },
    });
    await giveUpCallStep(enrollment, settings, now, `The call to ${leadName(lead)} could not be started`);
    return { outcome: 'skipped', detail: 'start_never_answered' };
  }
  if (unconfirmed) {
    const reopened = await prisma.aiRepCall.updateMany({
      where: { id: unconfirmed.id, tenantId: enrollment.tenantId, startUnconfirmed: true, resultHandledAt: { not: null } },
      data: { status: 'DIALING', startedAt: now, endedAt: null, resultHandledAt: null, closedByTimeout: false, toNumber: go.to },
    });
    if (reopened.count === 0) {
      await releaseCallSlot(enrollment.tenantId);
      return { outcome: 'waiting', detail: 'call_open' };
    }
    attempt = unconfirmed.attempt;
    idempotencyKey = unconfirmed.idempotencyKey;
    callRowId = unconfirmed.id;
  } else {
    // The attempt number counts every call row of this enrollment, so a new key is never one already used.
    attempt = (await prisma.aiRepCall.count({ where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id } })) + 1;
    idempotencyKey = `${enrollment.id}:attempt-${attempt}`;
    callRowId = '';
  }
  const request = await buildStartCallRequest({
    enrollment,
    lead,
    knowledge,
    product: enrollment.product as string,
    to: go.to,
    timeZone: go.timeZone,
    agentId: settings.voiceAgentId,
    idempotencyKey,
  });

  if (!callRowId) {
    const row = await prisma.aiRepCall.create({
      data: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, leadId: lead.id, attempt, idempotencyKey, toNumber: go.to, status: 'DIALING', startedAt: now },
    });
    callRowId = row.id;
  }

  try {
    // A run that lost its lease (it was abandoned as too slow and another run took over) must not dial.
    await assertLease(enrollment);
    const started = await client.startCall(request);
    await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { platformCallId: started.callId, startUnconfirmed: false } });
    const now2 = await prisma.aiRepCall.findFirst({ where: { id: callRowId, tenantId: enrollment.tenantId }, select: { status: true, resultHandledAt: true } });
    if (now2?.status === 'CANCELLED' && now2.resultHandledAt) {
      // A late result stopped this retry while the request was in flight: hang up on the platform.
      await client.cancelCall(started.callId).catch(() => undefined);
    }
    await recordVoiceSuccess(enrollment.tenantId);
  } catch (error) {
    if (error instanceof LeaseLostError) {
      // Nothing was sent. The row is left for the run that holds the lease (it is closed after 5 minutes if unused).
      await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId, platformCallId: null }, data: { status: 'CANCELLED', endedAt: now, resultHandledAt: now, startUnconfirmed: false } });
      await releaseCallSlot(enrollment.tenantId);
      throw error;
    }
    return failedStart(enrollment, lead, callRowId, error, now, { settings, timeZone: go.timeZone, replayed: Boolean(unconfirmed) });
  }

  // The plan step stays current until the result arrives; the poll time keeps the worker off it.
  await save(enrollment, {
    product: enrollment.product,
    productReason: enrollment.productReason,
    nextActionType: 'CALL',
    lastActionAt: now,
    nextActionAt: new Date(now.getTime() + POLL_AFTER_MINUTES * MINUTE),
  });
  await logEvent(enrollment, 'CALL_STARTED', `AI Sales Rep is calling ${leadName(lead)} (attempt ${attempt})`, {
    channel: 'CALL',
    metadata: { callId: callRowId, attempt, product: enrollment.product, replayedKey: Boolean(unconfirmed) },
  });
  return { outcome: 'call_started', detail: callRowId };
}

/** Did the platform give a definite answer to the start request? Anything else may have placed the call. */
function definiteAnswer(error: unknown): boolean {
  if (!(error instanceof VoiceError)) return false;
  if (error.kind === 'NETWORK' || error.kind === 'CALL_UNCONFIRMED') return false;
  if (error.kind === 'HTTP') return error.status !== undefined && error.status >= 400 && error.status < 500;
  return true; // a coded refusal (DO_NOT_CALL, BUSY, USAGE_LIMIT, ...)
}

/** The platform refused or could not be reached: close the row and decide when to try again. */
/** A clear reason for the answers that mean the connection or its set-up is wrong (never the lead's number). */
function setupReason(kind: string, status: number | undefined): string | null {
  if (kind === 'NO_PHONE_NUMBER') return 'the calling platform has no outbound phone number (add or activate one there)';
  if (kind === 'AGENT_NOT_FOUND') return 'the voice agent id in the AI Sales Rep settings is not found on the calling platform';
  if (status === 401) return 'the calling platform did not accept the key (check the key in the calls settings)';
  return null;
}

async function failedStart(
  enrollment: Enrollment,
  lead: CallStepLead,
  callRowId: string,
  error: unknown,
  now: Date,
  ctx: { settings: Settings; timeZone: string; replayed?: boolean },
): Promise<CallStepResult> {
  const keep = { product: enrollment.product, productReason: enrollment.productReason, nextActionType: 'CALL' };
  const vkind = error instanceof VoiceError ? error.kind : 'UNKNOWN';

  // 503 CALL_UNCONFIRMED: Twilio gave no readable answer, the call may be placed. It is recorded as started-but-unconfirmed
  // with the platform's call id and waits for the platform's single final webhook. It is never an outage and never redialled.
  if (vkind === 'CALL_UNCONFIRMED') {
    const callId = (error as VoiceError).details?.callId;
    if (callId) {
      await prisma.aiRepCall.updateMany({
        where: { id: callRowId, tenantId: enrollment.tenantId, resultHandledAt: null },
        data: { platformCallId: callId, startUnconfirmed: true, unknownStarts: { increment: 1 } },
      });
      await save(enrollment, { ...keep, lastActionAt: now, nextActionAt: new Date(now.getTime() + POLL_AFTER_MINUTES * MINUTE) });
      await logEvent(enrollment, 'CALL_STARTED', `AI Sales Rep is calling ${leadName(lead)}; the platform has not confirmed the start yet, the result will follow`, { channel: 'CALL', metadata: { callId: callRowId, unconfirmed: true } });
      return { outcome: 'call_started', detail: callRowId };
    }
  }
  await releaseCallSlot(enrollment.tenantId);

  // 409 CALL_UNCONFIRMED_PENDING: an earlier start to this number is still settling. Nothing was dialled; look again soon,
  // and this does not use up one of the lead's attempts or count against the connection.
  if (vkind === 'CALL_UNCONFIRMED_PENDING') {
    // A re-check leaves no row behind: a row made only for this try is removed (so the lead's history is not filled with
    // cancelled rows); a replayed unconfirmed row goes back to being an unconfirmed start.
    if (ctx.replayed) {
      await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { status: 'CANCELLED', endedAt: now, resultHandledAt: now, startUnconfirmed: true } });
    } else {
      await prisma.aiRepCall.deleteMany({ where: { id: callRowId, tenantId: enrollment.tenantId, platformCallId: null } });
    }
    await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + PENDING_RECHECK_MINUTES * MINUTE) });
    return { outcome: 'retry_later', detail: 'call_unconfirmed_pending' };
  }

  // 429 RATE_LIMITED: back off; says nothing about the lead or the connection.
  if (vkind === 'RATE_LIMITED') {
    await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { status: 'FAILED', endedAt: now, resultHandledAt: now, startUnconfirmed: false } });
    await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + RATE_LIMIT_RETRY_MINUTES * MINUTE) });
    return { outcome: 'retry_later', detail: 'rate_limited' };
  }

  // 400 DESTINATION_NOT_ALLOWED: this business's Twilio account may not call that number. The number is marked not callable
  // for calls (not the lead, not the business); the lead's other number is tried once. Nothing pauses and no attempt is used.
  if (vkind === 'DESTINATION_NOT_ALLOWED') {
    const row = await prisma.aiRepCall.findFirst({ where: { id: callRowId, tenantId: enrollment.tenantId }, select: { toNumber: true } });
    await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { status: 'CANCELLED', endedAt: now, resultHandledAt: now, startUnconfirmed: false } });
    if (row) {
      await prisma.aiRepSuppression.upsert({
        where: { tenantId_channel_value: { tenantId: enrollment.tenantId, channel: 'PHONE', value: row.toNumber } },
        create: { tenantId: enrollment.tenantId, channel: 'PHONE', value: row.toNumber, reason: 'WRONG_NUMBER', source: DESTINATION_BLOCKED_SOURCE, platformNotifiedAt: now },
        update: {},
      });
    }
    const others = [lead.phone, lead.mobileNo].map((n) => toE164(n, lead.country)).filter((n): n is string => Boolean(n) && n !== row?.toNumber);
    const free = others;
    let hasOther = false;
    if (free.length) {
      const blocked = await prisma.aiRepSuppression.findMany({ where: { tenantId: enrollment.tenantId, channel: 'PHONE', value: { in: free } }, select: { value: true } });
      hasOther = free.some((n) => !blocked.some((b) => b.value === n));
    }
    if (!hasOther) {
      await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: enrollment.tenantId }, data: { phoneBad: true } });
      enrollment.phoneBad = true;
    }
    await save(enrollment, { ...keep, nextActionAt: now });
    await logEvent(enrollment, 'SKIPPED', `The calling account is not allowed to call ${leadName(lead)}'s number${hasOther ? '; the other number is tried next' : ''}`, { channel: 'CALL' });
    return { outcome: 'retry_later', detail: 'bad_destination' };
  }

  // 400 about the destination: this lead's number cannot be called. Never pauses the tenant.
  if (vkind === 'BAD_DESTINATION') {
    await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { status: 'CANCELLED', endedAt: now, resultHandledAt: now, startUnconfirmed: false } });
    await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: enrollment.tenantId }, data: { phoneBad: true } });
    enrollment.phoneBad = true;
    await save(enrollment, { ...keep, nextActionAt: now });
    await logEvent(enrollment, 'SKIPPED', `The calling platform cannot call ${leadName(lead)}'s number: ${(error as Error).message.slice(0, 200)}`, { channel: 'CALL' });
    return { outcome: 'retry_later', detail: 'bad_destination' }; // next run: the guard skips the step
  }

  // 422 TWILIO_ACCOUNT_PROBLEM: the business's own Twilio account is the problem. Calling pauses for the tenant until the owner
  // fixes it (the automatic health check does not undo this); no lead's attempt is used.
  if (vkind === 'TWILIO_ACCOUNT_PROBLEM') {
    await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { status: 'FAILED', endedAt: now, resultHandledAt: now, startUnconfirmed: false } });
    const detail = `${TWILIO_PROBLEM_MARK}: ${(error as Error).message}`.replace(/\s+/g, ' ').slice(0, 300);
    await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: enrollment.tenantId }, data: { failureCount: VOICE_MAX_FAILURES, lastError: detail } });
    await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId: enrollment.tenantId, pausedAt: null }, data: { pausedAt: now } });
    await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + CONNECTION_RETRY_MINUTES * MINUTE) });
    if (await claimOwnerNotice(enrollment.tenantId, 'account', now)) {
      try {
        await notificationsService.create({
          userId: enrollment.ownerUserId,
          tenantId: enrollment.tenantId,
          title: 'AI calls paused: Twilio account problem',
          message: 'Your Twilio account has a problem (it may be suspended, closed or out of balance), so AI calling is paused. Fix it in the Twilio console, then open Settings, Channels & AI and connect the number again.',
          type: 'WARNING',
          actionUrl: '/settings/channels',
          actionLabel: 'Open Channels & AI',
          metadata: { source: 'ai-rep' },
        });
      } catch (e) {
        logger.warn('[AI Rep] could not tell the owner about the Twilio account problem', { error: (e as Error).message });
      }
    }
    return { outcome: 'retry_later', detail: 'twilio_account_problem' };
  }

  const definite = definiteAnswer(error);
  // An unknown outcome keeps the key: the row is marked so the next try replays it (see runCallStep).
  const close = (status: string) =>
    prisma.aiRepCall.updateMany({
      where: { id: callRowId, tenantId: enrollment.tenantId },
      data: { status, endedAt: now, resultHandledAt: now, startUnconfirmed: !definite, ...(definite ? {} : { unknownStarts: { increment: 1 } }) },
    });
  const kind = error instanceof VoiceError ? error.kind : 'UNKNOWN';
  const status = error instanceof VoiceError ? error.status : undefined;
  const rawMessage = error instanceof Error ? error.message : 'Unknown error';
  // Set-up problems on the platform side say what to fix; none of them is about this lead's number.
  const message = setupReason(kind, status) ?? rawMessage;

  if (kind === 'DO_NOT_CALL') {
    // The platform has this number on its own list: remember it here too and stop calling it.
    const call = await prisma.aiRepCall.findFirst({ where: { id: callRowId, tenantId: enrollment.tenantId }, select: { toNumber: true } });
    await close('CANCELLED');
    if (call) {
      await prisma.aiRepSuppression.upsert({
        where: { tenantId_channel_value: { tenantId: enrollment.tenantId, channel: 'PHONE', value: call.toNumber } },
        create: { tenantId: enrollment.tenantId, channel: 'PHONE', value: call.toNumber, reason: 'DO_NOT_CALL', source: 'platform' },
        update: {},
      });
    }
    await save(enrollment, { ...keep, nextActionAt: now });
    await logEvent(enrollment, 'SKIPPED', `The platform refused to call ${leadName(lead)}: the number is on its do-not-call list`, { channel: 'CALL' });
    return { outcome: 'retry_later', detail: 'do_not_call' }; // next run: the guard skips the step
  }

  await close('FAILED');
  if (kind === 'BUSY' || kind === 'OUTSIDE_CALLING_HOURS') {
    const minutes = kind === 'BUSY' ? BUSY_RETRY_MINUTES : HOURS_RETRY_MINUTES;
    await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + minutes * MINUTE) });
    return { outcome: 'retry_later', detail: kind.toLowerCase() };
  }

  // The platform answered, but not with a refusal about the number or the hours: a request it rejected
  // (a 400, an unknown error code, an idempotency key used for another number). This attempt is over, and it
  // counts as a call attempt, so a request that can never work stops at the maximum instead of repeating forever.
  // It says nothing about the connection (that is for network errors, 5xx, bad keys and usage limits).
  const rejected = definite && (kind === 'IDEMPOTENCY_MISMATCH' || (kind === 'HTTP' && status !== 401 && status !== 403));
  if (rejected) {
    const row = await prisma.aiRepCall.findFirst({ where: { id: callRowId, tenantId: enrollment.tenantId } });
    await logEvent(enrollment, 'ERROR', `The AI calling platform rejected the call to ${leadName(lead)}: ${message.slice(0, 250)}`, {
      channel: 'CALL',
      metadata: { kind, status: status ?? null, attempt: row?.attempt },
    });
    if (row) await countAttempt(enrollment, row, ctx.settings, ctx.timeZone, now, `The platform rejected the call to ${leadName(lead)}`);
    return { outcome: 'error', detail: message };
  }

  // Usage limit, bad key, network error or a platform error (5xx): counts against the connection's health.
  // A plain 500 with no code can be the provider refusing this one number (the platform rethrows the provider's error as a
  // plain 500) as well as an outage (an outage shows as 502, 503, 504 or no answer at all). The platform's health route tells them apart: while it answers, the failure
  // belongs to this call (it is retried with the same key, then given up and counted as an attempt) and does not
  // count against the connection, so a run of bad lead numbers can never pause calls for the whole tenant.
  let callOnly = kind === 'CALL_UNCONFIRMED'; // the platform answered, and said the call may be placed: not an outage
  if (kind === 'HTTP' && status === 500) {
    try {
      const probe = await getVoiceClient(enrollment.tenantId);
      if (probe) {
        await probe.health();
        callOnly = true;
      }
    } catch {
      callOnly = false;
    }
  }
  const failures = callOnly ? 0 : await recordVoiceFailure(enrollment.tenantId, message);
  let retryMinutes = ERROR_RETRY_MINUTES;
  let gaveUp = false;
  if (!definite) {
    // No answer at all: the same key is replayed, later each time, and given up after MAX_UNKNOWN_STARTS.
    const row = await prisma.aiRepCall.findFirst({ where: { id: callRowId, tenantId: enrollment.tenantId }, select: { unknownStarts: true } });
    const tries = row?.unknownStarts ?? 1;
    retryMinutes = unknownStartBackoff(tries);
    gaveUp = tries >= MAX_UNKNOWN_STARTS;
  }
  await logEvent(enrollment, 'ERROR', `AI Sales Rep could not place the call: ${message.slice(0, 200)}`, { channel: 'CALL', metadata: { kind, failures, outcomeKnown: definite } });
  if (gaveUp) {
    await prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { startUnconfirmed: false } });
    await logEvent(enrollment, 'ERROR', `The AI calling platform never answered the start of the call to ${leadName(lead)} (${MAX_UNKNOWN_STARTS} tries): giving up on this attempt`, { channel: 'CALL' });
    await giveUpCallStep(enrollment, ctx.settings, now, `The call to ${leadName(lead)} could not be started`);
  } else {
    await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + retryMinutes * MINUTE) });
  }
  if (failures === VOICE_MAX_FAILURES && (await claimOwnerNotice(enrollment.tenantId, 'paused', now))) {
    await notifyOwner(
      enrollment,
      'AI calls paused',
      `The AI calling service failed ${failures} times in a row, so calls are paused for now. Emails continue. The CRM checks the connection every 15 minutes and resumes calls by itself when it answers. Last error: ${message.slice(0, 200)}`,
      'WARNING',
    );
  }
  return { outcome: 'error', detail: message };
}
