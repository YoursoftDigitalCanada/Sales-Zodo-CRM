// What the CRM does when a call has a result (from the platform's webhook, from
// polling, or from the 60-minute timeout). It follows the result table in
// docs/ai-sales-rep/PHASE_2_AI_CALLS.md ("What the CRM does with each result").
// A result is acted on once: the call row is claimed with resultHandledAt.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { createOwnerTask, Enrollment, handOver, leadName, NamedLead, save, stopEnrollment } from './ai-rep.actions';
import { CALL_OUTCOME_SOURCE, notifyPlatform } from './ai-rep.dnc';
import { logEvent } from './ai-rep.events';
import { addWorkingDays, callTimeZone, inWindow, localParts, nextWindowStart, resolveTimeZone, withLocalTime } from './ai-rep.guard';
import { emailCount, nextPlanAction, planPosition, resolvePlan } from './ai-rep.plan';
import { getSettings } from './ai-rep.settings';
import { FINAL_CALL_STATUSES, SALES_OUTCOMES } from './ai-rep.types';
import { getVoiceClient } from './voice/voice-connection';
import { VoiceResultEvent } from './voice/voice-client';

const MINUTE = 60_000;
const FAILED_RETRY_MINUTES = 30;
const CALLBACK_NO_TIME_WORKING_DAYS = 2;
const SUMMARY_WAIT_MINUTES = 60;
const MAX_TRANSCRIPT_LINES = 3000; // the platform sends at most 3000 segments
const MAX_TRANSCRIPT_TEXT = 2000;
/** The enrollment is still being worked on by the AI, so a result may change its plan. */
const ACTIVE_STATUSES = ['ACTIVE', 'PAUSED', 'PENDING_APPROVAL'];

type Call = Prisma.AiRepCallGetPayload<Record<string, never>>;
type Settings = Awaited<ReturnType<typeof getSettings>>;

const isFinalStatus = (s: unknown): boolean => (FINAL_CALL_STATUSES as readonly string[]).includes(String(s));
const validOutcome = (o: unknown): string | null => ((SALES_OUTCOMES as readonly string[]).includes(String(o)) ? String(o) : null);

/** Keeps up to MAX_TRANSCRIPT_LINES lines (the platform's own limit is 3000); `shortened` says when anything was cut. */
function cleanTranscript(raw: VoiceResultEvent['transcript']): { lines: Array<Record<string, unknown>>; shortened: boolean } | undefined {
  if (!Array.isArray(raw)) return undefined;
  const valid = raw.filter((l) => l && typeof l.text === 'string');
  const lines = valid.slice(0, MAX_TRANSCRIPT_LINES).map((l) => ({
    speaker: l.speaker === 'lead' ? 'lead' : 'agent',
    text: l.text.slice(0, MAX_TRANSCRIPT_TEXT),
    ...(typeof l.at === 'number' && Number.isFinite(l.at) ? { at: l.at } : {}),
  }));
  const shortened = valid.length > MAX_TRANSCRIPT_LINES || valid.some((l) => l.text.length > MAX_TRANSCRIPT_TEXT);
  return { lines, shortened };
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

const hhmmOf = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const minutesOfHhmm = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

function callWindow(settings: Settings) {
  const days = Array.isArray(settings.callDays) && settings.callDays.every((d) => typeof d === 'number') ? (settings.callDays as number[]) : [1, 2, 3, 4, 5];
  return { sendDays: days, quietStart: settings.callStart, quietEnd: settings.callEnd };
}

/** The next working day, at the other half of the day from the call that just ended (morning <-> afternoon). */
export function retryAfterNoAnswer(call: Pick<Call, 'startedAt'>, settings: Settings, timeZone: string, now: Date): Date {
  const window = callWindow(settings);
  const start = minutesOfHhmm(settings.callStart);
  const mid = Math.floor((start + minutesOfHhmm(settings.callEnd)) / 2);
  const p = localParts(call.startedAt, timeZone);
  const wasMorning = p.hour * 60 + p.minute < mid;
  const target = hhmmOf(wasMorning ? mid : start);
  const day = addWorkingDays(call.startedAt, 1, window, timeZone);
  const at = withLocalTime(day, target, timeZone);
  return at.getTime() > now.getTime() ? at : nextWindowStart(window, timeZone, now);
}

/** A callback the lead asked for, moved into calling hours. A time in the past counts as "no time given". */
export function callbackTime(callbackAt: Date | null, settings: Settings, timeZone: string, now: Date): Date {
  const window = callWindow(settings);
  if (callbackAt && callbackAt.getTime() > now.getTime()) {
    return inWindow(window, timeZone, callbackAt) ? callbackAt : nextWindowStart(window, timeZone, callbackAt);
  }
  const later = addWorkingDays(now, CALLBACK_NO_TIME_WORKING_DAYS, window, timeZone);
  return withLocalTime(later, settings.callStart, timeZone);
}

/** Moves the plan past the current step (done, given up or skipped). */
function advance(enrollment: Enrollment, settings: Settings, now: Date) {
  const plan = resolvePlan(settings);
  if (!plan.custom) return { nextActionType: 'EMAIL', nextActionAt: new Date(now.getTime() + 24 * 60 * MINUTE) };
  const position = planPosition(enrollment, true);
  const next = nextPlanAction(plan.steps, position, now);
  return { planStep: position + 1, nextActionType: next.channel, nextActionAt: next.at };
}

const outcomeLabel = (call: Pick<Call, 'status' | 'salesOutcome'>): string | null => {
  switch (call.salesOutcome) {
    case 'INTERESTED':
    case 'MEETING_REQUESTED':
      return 'Interested';
    case 'CALLBACK_REQUESTED':
      return 'Callback Requested';
    case 'NOT_INTERESTED':
    case 'DO_NOT_CALL':
      return 'Not Interested';
    case 'WRONG_NUMBER':
      return 'Wrong Number';
    default:
  }
  if (call.status === 'VOICEMAIL') return 'Voicemail';
  if (call.status === 'NO_ANSWER' || call.status === 'BUSY') return 'No Answer';
  if (call.status === 'COMPLETED') return 'Connected';
  return null; // FAILED / CANCELLED: no call took place
};

/** The row on the existing Calls page and the communication log, so reports see AI calls too. */
async function writeCallRecords(call: Call, enrollment: Enrollment, lead: NamedLead): Promise<string | null> {
  const outcome = outcomeLabel(call);
  if (!outcome) return null;
  const notes = [call.summary, call.sentiment ? `Sentiment: ${call.sentiment}` : ''].filter(Boolean).join('\n') || `AI call: ${call.status}`;
  const sales = await prisma.salesCall.create({
    data: {
      tenantId: call.tenantId,
      leadId: call.leadId,
      callerId: enrollment.ownerEmployeeId || null,
      direction: 'Outbound',
      outcome,
      // The Calls page shows minutes.
      duration: call.durationSeconds ? Math.max(1, Math.round(call.durationSeconds / 60)) : null,
      callNotes: `[AI Sales Rep] ${notes}`.slice(0, 5000),
      nextAction: call.nextAction ?? null,
      followUpDate: call.callbackAt ?? null,
    },
  });
  await prisma.communicationLog.create({
    data: {
      tenantId: call.tenantId,
      leadId: call.leadId,
      type: 'PHONE_CALL',
      direction: 'OUTBOUND',
      subject: `AI call to ${[lead.firstName, lead.lastName].filter(Boolean).join(' ') || 'lead'}: ${outcome}`.slice(0, 250),
      content: notes.slice(0, 5000),
      to: call.toNumber,
    },
  });
  return sales.id;
}

async function suppressPhone(tenantId: string, number: string, reason: string, source: string) {
  return prisma.aiRepSuppression.upsert({
    where: { tenantId_channel_value: { tenantId, channel: 'PHONE', value: number } },
    create: { tenantId, channel: 'PHONE', value: number, reason, source },
    update: {},
  });
}

/** Counts a no-answer style attempt; retries on the next working day, or gives up on calls at the maximum. */
export async function countAttempt(enrollment: Enrollment, call: Call, settings: Settings, timeZone: string, now: Date, label: string) {
  const attempts = enrollment.callAttempts + 1;
  if (attempts < settings.maxCallAttempts) {
    const at = retryAfterNoAnswer(call, settings, timeZone, now);
    await save(enrollment, { callAttempts: attempts, nextActionType: 'CALL', nextActionAt: at, lastActionAt: now });
    await logEvent(enrollment, 'RESCHEDULED', `${label}: call attempt ${attempts} of ${settings.maxCallAttempts}; next call ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
      channel: 'CALL',
      metadata: { attempts, nextActionAt: at.toISOString() },
    });
    return;
  }
  await save(enrollment, { callAttempts: attempts, lastActionAt: now, ...advance(enrollment, settings, now) });
  await logEvent(enrollment, 'SKIPPED', `${label}: reached ${settings.maxCallAttempts} call attempts, no more calls; the plan continues`, {
    channel: 'CALL',
    metadata: { attempts },
  });
}

/** This call attempt cannot go on (its start was never answered): it counts as an attempt and the plan moves to its next step. */
export async function giveUpCallStep(enrollment: Enrollment, settings: Settings, now: Date, label: string): Promise<void> {
  const attempts = enrollment.callAttempts + 1;
  await save(enrollment, { callAttempts: attempts, lastActionAt: now, ...advance(enrollment, settings, now) });
  await logEvent(enrollment, 'SKIPPED', `${label}: call attempt ${attempts} of ${settings.maxCallAttempts} used up, no more tries; the plan continues`, {
    channel: 'CALL',
    metadata: { attempts },
  });
}

type ResultLead = NonNullable<Awaited<ReturnType<typeof loadLead>>>;

async function act(call: Call, enrollment: Enrollment, lead: ResultLead, settings: Settings, now: Date, failureStreak: number): Promise<void> {
  const timeZone = callTimeZone(lead) ?? (await resolveTimeZone(enrollment.tenantId, lead));
  const who = leadName(lead);
  const summary = call.summary || 'No summary was written';

  // Opt-outs and a wrong number are remembered whatever the state of the plan.
  if (call.salesOutcome === 'DO_NOT_CALL') {
    const row = await suppressPhone(call.tenantId, call.toNumber, 'DO_NOT_CALL', CALL_OUTCOME_SOURCE);
    // Told right away; if that fails the row stays pending (platformNotifiedAt null) and the worker retries it,
    // exactly like the manual "Do not call". The platform adds the number itself on this outcome, so a repeat is harmless.
    if (row.platformNotifiedAt === null && row.source === CALL_OUTCOME_SOURCE) {
      try {
        const client = await getVoiceClient(call.tenantId);
        if (client) await notifyPlatform(client, [row]);
      } catch (error) {
        logger.warn('[AI Rep] could not tell the platform about a do-not-call', { callId: call.id, error: (error as Error).message });
      }
    }
  }
  if (call.salesOutcome === 'WRONG_NUMBER') {
    await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: enrollment.tenantId }, data: { phoneBad: true } });
    enrollment.phoneBad = true;
  }

  if (!ACTIVE_STATUSES.includes(enrollment.status)) return; // a person or an earlier result already decided

  if (call.status !== 'COMPLETED') {
    if (call.status === 'FAILED' || call.status === 'CANCELLED') {
      // Retry once after 30 minutes; a second failure in a row counts as an attempt.
      const streak = failureStreak;
      if (streak < 2) {
        const at = new Date(now.getTime() + FAILED_RETRY_MINUTES * MINUTE);
        await save(enrollment, { nextActionType: 'CALL', nextActionAt: at });
        await logEvent(enrollment, 'RESCHEDULED', `The call to ${who} failed; trying once more in ${FAILED_RETRY_MINUTES} minutes`, {
          channel: 'CALL',
          metadata: { nextActionAt: at.toISOString() },
        });
        return;
      }
      await countAttempt(enrollment, call, settings, timeZone, now, `The call to ${who} failed twice`);
      return;
    }
    await countAttempt(enrollment, call, settings, timeZone, now, `${who} did not answer (${call.status.toLowerCase().replace('_', ' ')})`);
    return;
  }

  switch (call.salesOutcome) {
    case 'INTERESTED':
    case 'MEETING_REQUESTED': {
      await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { temperature: 'HOT' } });
      const reason = call.salesOutcome === 'MEETING_REQUESTED' ? `wants a meeting (on the phone): ${summary}` : `is interested (on the phone): ${summary}`;
      await handOver(enrollment, lead, reason, { outcome: 'INTERESTED', channel: 'CALL' });
      await createOwnerTask(enrollment, lead, summary);
      return;
    }
    case 'CALLBACK_REQUESTED': {
      const at = callbackTime(call.callbackAt, settings, timeZone, now);
      await save(enrollment, { nextActionType: 'CALL', nextActionAt: at, lastActionAt: now });
      await logEvent(enrollment, 'RESCHEDULED', `${who} asked for a call back; next call ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`, {
        channel: 'CALL',
        metadata: { nextActionAt: at.toISOString(), requestedAt: call.callbackAt?.toISOString() ?? null },
      });
      return;
    }
    case 'NOT_INTERESTED': {
      await stopEnrollment(enrollment, 'The lead is not interested (phone call)', 'NOT_INTERESTED', now);
      await prisma.leadActivity.create({
        data: {
          leadId: lead.id,
          type: 'NOTE',
          title: 'Not interested (phone call with AI Sales Rep)',
          description: summary,
          metadata: { source: 'ai-rep', enrollmentId: enrollment.id } as Prisma.InputJsonValue,
        },
      });
      return;
    }
    case 'DO_NOT_CALL': {
      // Calls stop (the number is suppressed); emails continue because "do not call" is not "do not email".
      await save(enrollment, { lastActionAt: now, ...advance(enrollment, settings, now) });
      await logEvent(enrollment, 'SKIPPED', `${who} asked not to be called again: the number is blocked; emails continue`, { channel: 'CALL' });
      return;
    }
    case 'WRONG_NUMBER': {
      await save(enrollment, { lastActionAt: now, ...advance(enrollment, settings, now) });
      await prisma.leadActivity.create({
        data: {
          leadId: lead.id,
          type: 'NOTE',
          title: 'Wrong phone number (found by the AI Sales Rep)',
          description: `${call.toNumber} is not ${who}'s number. No more calls; emails continue.`,
          metadata: { source: 'ai-rep', enrollmentId: enrollment.id } as Prisma.InputJsonValue,
        },
      });
      await logEvent(enrollment, 'SKIPPED', `The phone number for ${who} is wrong: no more calls; emails continue`, { channel: 'CALL' });
      return;
    }
    case 'UNCLEAR':
    default: {
      await handOver(enrollment, lead, `had a phone call that needs a person: ${summary}`, { channel: 'CALL' });
      return;
    }
  }
}

async function loadLead(tenantId: string, leadId: string) {
  return prisma.lead.findFirst({
    where: { id: leadId, tenantId },
    select: { id: true, firstName: true, lastName: true, companyName: true, email: true, phone: true, mobileNo: true, country: true, timezone: true },
  });
}

export interface ApplyResult {
  acted: boolean;
  reason?: string;
}

/**
 * Records a result on the call and, once it is final and complete, acts on it.
 * Safe to call again with the same or a later event: the action happens once.
 */
export async function applyCallResult(
  tenantId: string,
  callId: string,
  event: VoiceResultEvent,
  now: Date = new Date(),
  options: { timedOut?: boolean } = {},
): Promise<ApplyResult> {
  const call = await prisma.aiRepCall.findFirst({ where: { id: callId, tenantId } });
  if (!call) return { acted: false, reason: 'unknown call' };

  const final = isFinalStatus(event.status);
  const outcome = validOutcome(event.salesOutcome);
  const transcript = cleanTranscript(event.transcript);
  const callback = parseDate(event.callbackAt);
  await prisma.aiRepCall.updateMany({
    where: { id: call.id, tenantId },
    data: {
      ...(final ? { status: event.status, endedAt: call.endedAt ?? now } : {}),
      // A real result from the platform settles an unconfirmed start. A timed-out close with no platform call id does NOT:
      // the flag stays so the next try replays the SAME idempotency key (the call may have been placed).
      ...(final && (call.platformCallId || event.callId) ? { startUnconfirmed: false } : {}),
      ...(event.callId && !call.platformCallId ? { platformCallId: event.callId } : {}),
      ...(typeof event.durationSeconds === 'number' ? { durationSeconds: Math.max(0, Math.round(event.durationSeconds)) } : {}),
      ...(typeof event.summary === 'string' ? { summary: event.summary.slice(0, 8000) } : {}),
      ...(typeof event.nextAction === 'string' ? { nextAction: event.nextAction.slice(0, 1000) } : {}),
      ...(typeof event.sentiment === 'string' ? { sentiment: event.sentiment.slice(0, 100) } : {}),
      // call.finished carries an empty transcript and hasRecording false: never overwrite a real one with it.
      ...(transcript && transcript.lines.length ? { transcript: transcript.lines as Prisma.InputJsonValue, transcriptShortened: transcript.shortened } : {}),
      ...(event.hasRecording === true ? { hasRecording: true } : {}),
      ...(outcome ? { salesOutcome: outcome } : {}),
      ...(callback ? { callbackAt: callback } : {}),
    },
  });
  if (!final) return { acted: false, reason: 'not final' };

  // Outcome only from call.summarized, or from a final status that is not COMPLETED.
  const summarized = event.type === 'call.summarized' || Boolean(outcome && event.summary);
  const waited = now.getTime() - call.startedAt.getTime() >= SUMMARY_WAIT_MINUTES * MINUTE;

  let late = false;
  if (call.resultHandledAt) {
    // A call the 60-minute timeout closed as FAILED can still get its real result later (the lead was reached after all).
    // A real result that says something other than "failed" is acted on once; any other repeat changes nothing.
    const realResult = !options.timedOut && call.closedByTimeout && !['FAILED', 'CANCELLED'].includes(String(event.status)) && (event.status !== 'COMPLETED' || summarized);
    if (!realResult) return { acted: false, reason: 'already handled' };
    const reopened = await prisma.aiRepCall.updateMany({
      where: { id: call.id, tenantId, closedByTimeout: true, resultHandledAt: { not: null } },
      data: { closedByTimeout: false, resultHandledAt: null },
    });
    if (reopened.count === 0) return { acted: false, reason: 'already handled' };
    late = true;
  } else if (event.status === 'COMPLETED' && !summarized && !waited) {
    return { acted: false, reason: 'waiting for the summary' };
  }

  const claim = await prisma.aiRepCall.updateMany({
    where: { id: call.id, tenantId, resultHandledAt: null },
    data: { resultHandledAt: now, ...(options.timedOut ? { closedByTimeout: true } : {}) },
  });
  if (claim.count === 0) return { acted: false, reason: 'already handled' };

  const fresh = (await prisma.aiRepCall.findFirst({ where: { id: call.id, tenantId } })) as Call;
  if (fresh.status === 'COMPLETED' && !fresh.salesOutcome) {
    // A finished conversation with no usable outcome needs a person.
    fresh.salesOutcome = 'UNCLEAR';
    await prisma.aiRepCall.updateMany({ where: { id: fresh.id, tenantId }, data: { salesOutcome: 'UNCLEAR' } });
  }

  const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { id: fresh.enrollmentId, tenantId } });
  const lead = await loadLead(tenantId, fresh.leadId);
  if (!enrollment || !lead) return { acted: false, reason: 'enrollment or lead missing' };
  const settings = await getSettings(tenantId);

  const salesCallId = await writeCallRecords(fresh, enrollment, lead);
  if (salesCallId) await prisma.aiRepCall.updateMany({ where: { id: fresh.id, tenantId }, data: { salesCallId } });

  // How many failed calls in a row (this one included): the first is retried, the second counts as an attempt.
  let failureStreak = 0;
  if (fresh.status === 'FAILED' || fresh.status === 'CANCELLED') {
    const recent = await prisma.aiRepEvent.findMany({
      where: { tenantId, enrollmentId: enrollment.id, type: 'CALL_FINISHED', createdAt: { gte: enrollment.startedAt } },
      orderBy: { createdAt: 'desc' },
      take: 1,
      select: { metadata: true },
    });
    const before = (recent[0]?.metadata as { failureStreak?: number } | null)?.failureStreak ?? 0;
    failureStreak = before === 1 ? 2 : 1; // after a counted second failure the next one is a first failure again
  }

  const label = fresh.status === 'COMPLETED' ? `Call with ${leadName(lead)} finished: ${(fresh.salesOutcome || 'UNCLEAR').toLowerCase().replace(/_/g, ' ')}` : `Call to ${leadName(lead)}: ${fresh.status.toLowerCase().replace('_', ' ')}`;
  await logEvent(enrollment, 'CALL_FINISHED', label, {
    channel: 'CALL',
    metadata: { callId: fresh.id, status: fresh.status, salesOutcome: fresh.salesOutcome, durationSeconds: fresh.durationSeconds, failureStreak },
  });
  await act(fresh, enrollment, lead, settings, now, failureStreak);
  if (late) await dropPendingRetry(fresh, enrollment, now);
  return { acted: true };
}

/**
 * After a late real result: the retry the timeout scheduled must not go ahead if the result decided
 * something final (handover, stop). A call the retry already placed is cancelled on the platform.
 */
async function dropPendingRetry(call: Call, enrollment: Enrollment, now: Date): Promise<void> {
  const current = await prisma.aiRepEnrollment.findFirst({ where: { id: enrollment.id, tenantId: enrollment.tenantId }, select: { status: true } });
  if (!current || current.status === 'ACTIVE' || current.status === 'PAUSED' || current.status === 'PENDING_APPROVAL') return;
  await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: enrollment.tenantId, status: current.status }, data: { nextActionAt: null } });
  // A retry that was started but not yet answered (no platform call id) is closed so its start is neither sent nor
  // replayed; one the platform already has is cancelled there below.
  await prisma.aiRepCall.updateMany({
    where: { tenantId: call.tenantId, enrollmentId: call.enrollmentId, id: { not: call.id }, platformCallId: null, OR: [{ resultHandledAt: null }, { startUnconfirmed: true }] },
    data: { status: 'CANCELLED', endedAt: now, resultHandledAt: now, startUnconfirmed: false },
  });
  const others = await prisma.aiRepCall.findMany({
    where: { tenantId: call.tenantId, enrollmentId: call.enrollmentId, resultHandledAt: null, id: { not: call.id }, platformCallId: { not: null } },
    select: { platformCallId: true },
  });
  if (!others.length) return;
  try {
    const client = await getVoiceClient(call.tenantId);
    for (const other of others) await client?.cancelCall(other.platformCallId as string).catch(() => undefined);
  } catch (error) {
    logger.warn('[AI Rep] could not cancel a retry call after a late result', { callId: call.id, at: now.toISOString(), error: (error as Error).message });
  }
}

/** The result of a call that never reported: treated as a failed call (see "FAILED" in the result table). */
export async function failCallByTimeout(tenantId: string, callId: string, now: Date = new Date()): Promise<ApplyResult> {
  const call = await prisma.aiRepCall.findFirst({ where: { id: callId, tenantId } });
  // No platform call id when the start never got an answer: the id stays empty (never the row id).
  return applyCallResult(tenantId, callId, { callId: call?.platformCallId ?? '', status: 'FAILED' }, now, { timedOut: true });
}

export { emailCount };
