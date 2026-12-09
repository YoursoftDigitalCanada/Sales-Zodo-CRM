// The call step of the engine: place one call (always through the call guard),
// keep the enrollment still while a call is open, and recover a lost result by
// polling the platform (after 30 minutes) or by marking the call failed (after 60).

import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { Enrollment, leadName, notifyOwner, save, stopEnrollment } from './ai-rep.actions';
import { applyCallResult, failCallByTimeout } from './ai-rep.call-results';
import { logEvent } from './ai-rep.events';
import { checkCall, CallGuardSettings, releaseCallSlot } from './ai-rep.guard';
import { nextPlanAction } from './ai-rep.plan';
import { getSettings } from './ai-rep.settings';
import { AiRepKnowledge, AiRepOutcome, AiRepPlanStep } from './ai-rep.types';
import { chooseProduct } from './ai-rep.writer';
import { buildStartCallRequest } from './voice/call-context';
import { VoiceError } from './voice/voice-client';
import { getVoiceClient, recordVoiceFailure, recordVoiceSuccess, VOICE_MAX_FAILURES } from './voice/voice-connection';

const MINUTE = 60_000;
const POLL_AFTER_MINUTES = 30;
const FAIL_AFTER_MINUTES = 60;
const UNCONFIRMED_AFTER_MINUTES = 5;
const POLL_EVERY_MINUTES = 5;
const BUSY_RETRY_MINUTES = 5;
const HOURS_RETRY_MINUTES = 60;
const ERROR_RETRY_MINUTES = 15;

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
  const ageMinutes = (now.getTime() - open.startedAt.getTime()) / MINUTE;
  let settled = false;

  if (!open.platformCallId) {
    // The request may or may not have reached the platform (a crash between the two writes).
    // The platform answers a repeated idempotency key with the same call, but the request body
    // is not kept, so the call is closed as failed; a late result for it is still recorded.
    if (ageMinutes >= UNCONFIRMED_AFTER_MINUTES) {
      await failCallByTimeout(enrollment.tenantId, open.id, now);
      settled = true;
    }
  } else if (ageMinutes >= POLL_AFTER_MINUTES) {
    try {
      const client = await getVoiceClient(enrollment.tenantId);
      if (client) {
        const state = await client.getCall(open.platformCallId);
        const result = await applyCallResult(enrollment.tenantId, open.id, state, now);
        settled = result.acted;
      }
    } catch (error) {
      logger.warn('[AI Rep] polling a call failed', { callId: open.id, error: (error as Error).message });
    }
    if (!settled && ageMinutes >= FAIL_AFTER_MINUTES) {
      await failCallByTimeout(enrollment.tenantId, open.id, now);
      settled = true;
    }
  }

  if (settled) {
    // The result handler saved the enrollment; only make sure the lease is released.
    await save(enrollment, {});
    return { outcome: 'waiting', detail: 'call_result_applied' };
  }
  await save(enrollment, ageMinutes >= POLL_AFTER_MINUTES ? { nextActionAt: new Date(now.getTime() + POLL_EVERY_MINUTES * MINUTE) } : {});
  return { outcome: 'waiting', detail: 'call_open' };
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
): Promise<CallStepResult | null> {
  if (guard.ok) return null;
  const keep = { product: enrollment.product, productReason: enrollment.productReason };
  if ('retryAt' in guard) {
    await save(enrollment, { ...keep, nextActionType: 'CALL', nextActionAt: guard.retryAt });
    return { outcome: 'retry_later', detail: guard.retryAt.toISOString() };
  }
  if ('skip' in guard) return skipStep(enrollment, lead, steps, position, guard.reason, now);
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
): Promise<CallStepResult> {
  const guardCfg = callGuardSettings(settings);

  // Pre-check: reads the daily maximum without counting; counted right before the call.
  const pre = await checkCall({ ...guardCfg, consumeTenantLimit: false }, enrollment, lead, now);
  const stopped = await applyGuard(pre, enrollment, lead, steps, position, now);
  if (stopped) return stopped;

  const knowledge = settings.knowledge as AiRepKnowledge;
  if (!enrollment.product) {
    const chosen = await chooseProduct(enrollment.tenantId, knowledge, lead);
    enrollment.product = chosen.product;
    enrollment.productReason = chosen.reason || null;
    await logEvent(enrollment, 'PRODUCT_CHOSEN', `AI Sales Rep chose to pitch ${chosen.product}`, {
      metadata: { product: chosen.product, reason: chosen.reason },
    });
  }

  const go = await checkCall(guardCfg, enrollment, lead, now);
  const refused = await applyGuard(go, enrollment, lead, steps, position, now);
  if (refused) return refused;
  if (!go.ok) return { outcome: 'error', detail: 'guard' }; // unreachable: applyGuard handles every refusal

  const client = await getVoiceClient(enrollment.tenantId);
  if (!client || !settings.voiceAgentId) {
    await releaseCallSlot(enrollment.tenantId);
    await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, nextActionType: 'CALL', nextActionAt: new Date(now.getTime() + ERROR_RETRY_MINUTES * MINUTE) });
    return { outcome: 'retry_later', detail: 'no_connection' };
  }

  // The attempt number counts every call row of this enrollment, so the key is never reused.
  const attempt = (await prisma.aiRepCall.count({ where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id } })) + 1;
  const idempotencyKey = `${enrollment.id}:attempt-${attempt}`;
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

  const row = await prisma.aiRepCall.create({
    data: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, leadId: lead.id, attempt, idempotencyKey, toNumber: go.to, status: 'DIALING', startedAt: now },
  });

  try {
    const started = await client.startCall(request);
    await prisma.aiRepCall.updateMany({ where: { id: row.id, tenantId: enrollment.tenantId }, data: { platformCallId: started.callId } });
    await recordVoiceSuccess(enrollment.tenantId);
  } catch (error) {
    return failedStart(enrollment, lead, row.id, error, now);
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
    metadata: { callId: row.id, attempt, product: enrollment.product },
  });
  return { outcome: 'call_started', detail: row.id };
}

/** The platform refused or could not be reached: close the row and decide when to try again. */
async function failedStart(enrollment: Enrollment, lead: CallStepLead, callRowId: string, error: unknown, now: Date): Promise<CallStepResult> {
  const keep = { product: enrollment.product, productReason: enrollment.productReason, nextActionType: 'CALL' };
  const close = (status: string) =>
    prisma.aiRepCall.updateMany({ where: { id: callRowId, tenantId: enrollment.tenantId }, data: { status, endedAt: now, resultHandledAt: now } });
  await releaseCallSlot(enrollment.tenantId);
  const kind = error instanceof VoiceError ? error.kind : 'UNKNOWN';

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

  if (kind === 'NO_PHONE_NUMBER') {
    // The platform cannot dial this number: no more calls to it; the next run skips the step.
    await close('CANCELLED');
    await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: enrollment.tenantId }, data: { phoneBad: true } });
    enrollment.phoneBad = true;
    await save(enrollment, { ...keep, nextActionAt: now });
    await logEvent(enrollment, 'SKIPPED', `The platform could not dial ${leadName(lead)}'s number: no more calls to it`, { channel: 'CALL' });
    return { outcome: 'retry_later', detail: 'no_phone_number' };
  }

  await close('FAILED');
  if (kind === 'BUSY' || kind === 'OUTSIDE_CALLING_HOURS') {
    const minutes = kind === 'BUSY' ? BUSY_RETRY_MINUTES : HOURS_RETRY_MINUTES;
    await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + minutes * MINUTE) });
    return { outcome: 'retry_later', detail: kind.toLowerCase() };
  }

  // Usage limit, network, or an unexpected answer: counts against the connection's health.
  const message = error instanceof Error ? error.message : 'Unknown error';
  const failures = await recordVoiceFailure(enrollment.tenantId, message);
  await save(enrollment, { ...keep, nextActionAt: new Date(now.getTime() + ERROR_RETRY_MINUTES * MINUTE) });
  await logEvent(enrollment, 'ERROR', `AI Sales Rep could not place the call: ${message.slice(0, 200)}`, { channel: 'CALL', metadata: { kind, failures } });
  if (failures === VOICE_MAX_FAILURES) {
    await notifyOwner(
      enrollment,
      'AI calls paused',
      `The AI calling service failed ${failures} times in a row, so calls are paused for now. Emails continue. Check the connection in the AI Sales Rep settings. Last error: ${message.slice(0, 200)}`,
      'WARNING',
    );
  }
  return { outcome: 'error', detail: message };
}
