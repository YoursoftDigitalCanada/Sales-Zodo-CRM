// The engine: decides and does the next thing for one AI Sales Rep enrollment.
// It follows the decision list in docs/ai-sales-rep/PHASE_1_FOUNDATION_EMAIL.md
// (load, stop checks, replies, status gate, due, finished, guard, product,
// write, approve or send). Every send goes through the guard first.

import { bookingStep } from './booking/booking.engine';
import { messageGuardSettings } from './ai-rep.message-engine';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { outreachService } from '../ai-agent/outreach.service';
import { logEvent } from './ai-rep.events';
import { assertLease, attachLease, LeaseLostError } from './ai-rep.lease';
import { createOwnerTask, Enrollment, handOver, leadName, notifyOwner, save, stopEnrollment } from './ai-rep.actions';
import { handleOpenCall, runCallStep } from './ai-rep.call-engine';
import { addWorkingDays, check, GuardResult, GuardSettings, resolveTimeZone } from './ai-rep.guard';
import { classifyReply, findNewReplies, FoundReply, ReplyClassification, SentContext } from './ai-rep.replies';
import { emailCount, nextPlanAction, planPosition, resolvePlan } from './ai-rep.plan';
import { getSettings } from './ai-rep.settings';
import { leadCallNumber } from './voice/phone';
import { handleInboundMessages, messagesCanReach, messagingOn, runMessageStep } from './ai-rep.message-engine';
import { AiRepKnowledge, AiRepOutcome, CLOSED_LEAD_STATUSES } from './ai-rep.types';
import { chooseProduct, sendAsOwner, writeStepEmail } from './ai-rep.writer';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const RETRY_AFTER_ERROR_MINUTES = 15;
const MAX_FAILURES = 3;
const MAX_AUTO_ANSWERS = 2;
const AUTO_REPLY_PAUSE_WORKING_DAYS = 2;
const OUT_OF_OFFICE_WORKING_DAYS = 3;
const FALLBACK_LAST_GAP_DAYS = 3;
const MAX_CONTEXT_REPLY_CHARS = 3000;
const MAX_ERROR_CHARS = 300;

export type EngineOutcome =
  | 'missing'
  | 'finished'
  | 'disabled'
  | 'stopped'
  | 'reply'
  | 'waiting'
  | 'not_due'
  | 'completed'
  | 'retry_later'
  | 'blocked'
  | 'draft_ready'
  | 'sent'
  | 'skipped'
  | 'call_started'
  | 'error';

export interface EngineResult {
  outcome: EngineOutcome;
  detail?: string;
}

type Settings = Awaited<ReturnType<typeof getSettings>>;

interface EngineLead {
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
  status: string;
  timezone: string | null;
  doNotContact: boolean;
  phone: string | null;
  mobileNo: string | null;
  country: string | null;
  smsConsent: boolean;
  whatsappConsent: boolean;
}

const LEAD_SELECT = {
  id: true,
  tenantId: true,
  firstName: true,
  lastName: true,
  email: true,
  companyName: true,
  industry: true,
  website: true,
  productInterest: true,
  serviceType: true,
  notes: true,
  status: true,
  timezone: true,
  doNotContact: true,
  phone: true,
  mobileNo: true,
  country: true,
  smsConsent: true,
  whatsappConsent: true,
} as const;

const numberArray = (value: unknown, fallback: number[]): number[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'number') ? (value as number[]) : fallback;

export function guardSettings(settings: Settings): GuardSettings {
  return {
    enabled: settings.enabled,
    paused: settings.paused,
    quietStart: settings.quietStart,
    quietEnd: settings.quietEnd,
    sendDays: numberArray(settings.sendDays, [1, 2, 3, 4, 5]),
    maxPerLeadPerDay: settings.maxPerLeadPerDay,
    maxPerTenantPerDay: settings.maxPerTenantPerDay,
    allowPersonalEmails: settings.allowPersonalEmails,
  };
}

/** Emails already sent by the AI to this lead, oldest first, for the classifier's context. */
async function sentContext(enrollment: Enrollment): Promise<SentContext[]> {
  const events = await prisma.aiRepEvent.findMany({
    // Only this run: a re-enrolled lead keeps the same row, and its earlier run's emails are not context.
    where: {
      tenantId: enrollment.tenantId,
      enrollmentId: enrollment.id,
      type: { in: ['EMAIL_SENT', 'AUTO_REPLIED'] },
      emailId: { not: null },
      createdAt: { gte: enrollment.startedAt },
    },
    select: { emailId: true },
    orderBy: { createdAt: 'asc' },
    take: 10,
  });
  const ids = events.map((e) => e.emailId).filter((id): id is string => Boolean(id));
  if (!ids.length) return [];
  const emails = await prisma.email.findMany({
    where: { tenantId: enrollment.tenantId, id: { in: ids } },
    select: { id: true, subject: true, bodyText: true },
  });
  const byId = new Map(emails.map((e) => [e.id, e]));
  return ids
    .map((id) => byId.get(id))
    .filter((e): e is NonNullable<typeof e> => Boolean(e))
    .map((e) => ({ subject: e.subject || '', bodyText: e.bodyText || '' }));
}

/** The newest reply first; earlier ones follow, marked as context. */
function replyText(replies: FoundReply[]): string {
  const newest = replies[replies.length - 1];
  const earlier = replies.slice(0, -1);
  let text = `Subject: ${newest.subject}\n${newest.bodyText}`;
  if (earlier.length) {
    text +=
      '\n\n--- Earlier messages from the same lead (context only) ---\n' +
      earlier.map((r) => `Subject: ${r.subject}\n${r.bodyText}`).join('\n---\n');
  }
  return text.slice(0, MAX_CONTEXT_REPLY_CHARS);
}

async function handleReplies(
  enrollment: Enrollment,
  lead: EngineLead,
  settings: Settings,
  replies: FoundReply[],
  now: Date,
): Promise<EngineResult> {
  const knowledge = settings.knowledge as AiRepKnowledge;
  const newest = replies[replies.length - 1];
  const lastInboundAt = newest.at;
  const result: ReplyClassification = await classifyReply(enrollment.tenantId, {
    reply: replyText(replies),
    sent: await sentContext(enrollment),
    knowledge,
  });
  const summary = result.summary || 'The lead replied';
  await assertLease(enrollment); // before the first write of the reply path (the event, the lead's temperature)
  await logEvent(enrollment, 'REPLY_RECEIVED', `${leadName(lead)} replied: ${summary}`, {
    channel: 'EMAIL',
    emailId: newest.id,
    metadata: { category: result.category, confident: result.confident },
  });

  const timeZone = await resolveTimeZone(enrollment.tenantId, lead);
  const guardCfg = guardSettings(settings);

  if (result.category === 'interested' || result.category === 'meeting_request' || result.category === 'other') {
    if (result.category !== 'other') await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { temperature: 'HOT' } });
    const step = await bookingStep({
      enrollment,
      lead,
      settings,
      channel: 'EMAIL',
      now,
      replyKey: newest.id,
      replyText: newest.bodyText,
      category: result.category,
      guards: { email: guardCfg, message: messageGuardSettings(settings) },
      save: (patch) => save(enrollment, { lastInboundAt, ...patch }),
    });
    if (step.handled) return { outcome: 'reply', detail: step.detail };
  }

  switch (result.category) {
    case 'interested':
    case 'meeting_request': {
      await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { temperature: 'HOT' } });
      const reason = result.category === 'meeting_request' ? `wants a meeting: ${summary}` : `is interested: ${summary}`;
      await handOver(enrollment, lead, reason, { outcome: 'INTERESTED', lastInboundAt });
      await createOwnerTask(enrollment, lead, summary);
      return { outcome: 'reply', detail: result.category };
    }

    case 'question': {
      const draft = result.answer
        ? ({ subject: result.answer.subject, bodyText: result.answer.body, kind: 'REPLY' } as Prisma.InputJsonValue)
        : undefined;
      // Counted for this run only (since startedAt): a re-enrol resets the row but keeps its old events.
      const autoAnswers = await prisma.aiRepEvent.count({
        where: {
          tenantId: enrollment.tenantId,
          enrollmentId: enrollment.id,
          type: 'AUTO_REPLIED',
          createdAt: { gte: enrollment.startedAt },
        },
      });
      let reason = '';
      if (!result.answer || !result.confident) reason = `asked something the AI could not answer for sure: ${summary}`;
      else if (autoAnswers >= MAX_AUTO_ANSWERS) reason = `asked another question (the AI answers at most ${MAX_AUTO_ANSWERS}): ${summary}`;
      else if (enrollment.status !== 'ACTIVE') reason = `asked a question while the AI was not working this lead: ${summary}`;

      if (!reason) {
        const guard = await check(guardCfg, enrollment, lead, now);
        if (guard.ok) {
          await assertLease(enrollment);
          const sent = await sendAsOwner(enrollment, lead, { subject: result.answer!.subject, bodyText: result.answer!.body });
          const earliest = addWorkingDays(now, AUTO_REPLY_PAUSE_WORKING_DAYS, guardCfg, timeZone);
          const next =
            enrollment.nextActionAt && enrollment.nextActionAt.getTime() > earliest.getTime() ? enrollment.nextActionAt : earliest;
          await save(enrollment, { lastInboundAt, lastActionAt: now, nextActionAt: next });
          await logEvent(enrollment, 'AUTO_REPLIED', `AI Sales Rep answered ${leadName(lead)}'s question: ${result.answer!.subject}`, {
            channel: 'EMAIL',
            emailId: sent.id,
            metadata: { question: summary },
          });
          return { outcome: 'reply', detail: 'auto_replied' };
        }
        if ('block' in guard) {
          await logEvent(enrollment, 'SKIPPED', `AI Sales Rep did not answer: ${guard.reason}`, { metadata: { reason: guard.reason } });
          if (guard.block === 'STOP') {
            await save(enrollment, { lastInboundAt });
            await stopEnrollment(enrollment, guard.reason, (guard.outcome as AiRepOutcome) ?? null, now);
            return { outcome: 'reply', detail: 'blocked' };
          }
        }
        // Not allowed to send now (hours, limits) or mailbox missing: a person answers instead.
        reason = `asked a question that could not be answered right now: ${summary}`;
      }
      await handOver(enrollment, lead, reason, { draft, lastInboundAt });
      return { outcome: 'reply', detail: 'handover' };
    }

    case 'out_of_office': {
      const next = addWorkingDays(now, OUT_OF_OFFICE_WORKING_DAYS, guardCfg, timeZone);
      await save(enrollment, { lastInboundAt, nextActionAt: next });
      await logEvent(enrollment, 'RESCHEDULED', `${leadName(lead)} is away; next email moved to ${next.toISOString().slice(0, 10)}`, {
        channel: 'EMAIL',
        metadata: { nextActionAt: next.toISOString() },
      });
      return { outcome: 'reply', detail: 'out_of_office' };
    }

    case 'not_interested': {
      await save(enrollment, { lastInboundAt });
      await stopEnrollment(enrollment, 'The lead is not interested', 'NOT_INTERESTED', now);
      await prisma.leadActivity.create({
        data: {
          leadId: lead.id,
          type: 'NOTE',
          title: 'Not interested (reply to AI Sales Rep)',
          description: summary,
          metadata: { source: 'ai-rep', enrollmentId: enrollment.id } as Prisma.InputJsonValue,
        },
      });
      return { outcome: 'reply', detail: 'not_interested' };
    }

    case 'unsubscribe': {
      if (lead.email) await outreachService.suppress(enrollment.tenantId, lead.email, 'UNSUBSCRIBED', 'ai-rep');
      await save(enrollment, { lastInboundAt });
      await stopEnrollment(enrollment, 'The lead asked not to be emailed again', 'OPTED_OUT', now);
      return { outcome: 'reply', detail: 'unsubscribe' };
    }

    case 'wrong_person':
    case 'other':
    default: {
      const reason = result.category === 'wrong_person' ? `says they are the wrong person: ${summary}` : `replied: ${summary}`;
      await handOver(enrollment, lead, reason, { lastInboundAt });
      return { outcome: 'reply', detail: result.category };
    }
  }
}

/** When the email after `sentCount` emails is due; after the last one, the last gap again so the close can happen. */
export function nextStepTime(settings: Settings, sentCount: number, now: Date): Date {
  const gaps = numberArray(settings.stepGapDays, [0, 3, 7, 12]);
  let days: number;
  if (sentCount < settings.emailSteps && sentCount < gaps.length) {
    days = gaps[sentCount] - (gaps[sentCount - 1] ?? 0);
  } else {
    const n = Math.min(settings.emailSteps, gaps.length);
    days = n >= 2 ? gaps[n - 1] - gaps[n - 2] : FALLBACK_LAST_GAP_DAYS;
  }
  return new Date(now.getTime() + Math.max(days, 0) * DAY);
}

/** A guard "not now" or "blocked" on a scheduled step. A chosen product is kept. */
async function guardStop(
  enrollment: Enrollment,
  lead: EngineLead,
  guard: Exclude<GuardResult, { ok: true }>,
  now: Date,
): Promise<EngineResult> {
  const keep = { product: enrollment.product, productReason: enrollment.productReason };
  if ('retryAt' in guard) {
    await save(enrollment, { ...keep, nextActionAt: guard.retryAt });
    return { outcome: 'retry_later', detail: guard.retryAt.toISOString() };
  }
  await logEvent(enrollment, 'SKIPPED', `AI Sales Rep skipped ${leadName(lead)}: ${guard.reason}`, {
    metadata: { reason: guard.reason, block: guard.block },
  });
  if (guard.block === 'STOP') {
    await stopEnrollment(enrollment, guard.reason, (guard.outcome as AiRepOutcome) ?? null, now);
  } else {
    await save(enrollment, { ...keep, status: 'PAUSED', stopReason: guard.reason });
  }
  return { outcome: 'blocked', detail: guard.reason };
}

/** Calls are on, the plan has a call step and the lead has a number that can be dialled. */
function callsCanReach(settings: Settings, lead: EngineLead): boolean {
  if (!settings.callsEnabled) return false;
  const plan = resolvePlan(settings);
  return plan.custom && plan.steps.some((step) => step.channel === 'CALL') && Boolean(leadCallNumber(lead));
}

async function run(enrollment: Enrollment, now: Date): Promise<EngineResult> {
  // 1. Load.
  // A run that lost its lease checks before the first write of each path (call results, replies, the product event,
  // the call step); every save and every send checks again at the moment it happens.
  const settings = await getSettings(enrollment.tenantId);
  if (!settings.enabled || settings.paused) {
    // The AI cannot act, so a wake-up for an answer must not stay due (it would be picked again at every tick): it is
    // cleared, and the reply check finds the unanswered message when the AI is back (handleInboundMessages reads rows, not the wake-up).
    await save(enrollment, enrollment.messageDueAt ? { messageDueAt: null } : {});
    return { outcome: 'disabled' };
  }

  const lead = (await prisma.lead.findFirst({
    where: { id: enrollment.leadId, tenantId: enrollment.tenantId },
    select: LEAD_SELECT,
  })) as EngineLead | null;

  // 2. Stop checks.
  if (!lead) {
    // The timeline row cannot be written for a deleted lead, so only the event is recorded.
    await save(enrollment, { status: 'STOPPED', stopReason: 'The lead no longer exists', endedAt: now, nextActionAt: null });
    await prisma.aiRepEvent.create({
      data: {
        enrollmentId: enrollment.id,
        tenantId: enrollment.tenantId,
        leadId: enrollment.leadId,
        type: 'STOPPED',
        summary: 'AI Sales Rep stopped: the lead no longer exists',
      },
    });
    return { outcome: 'stopped', detail: 'lead_missing' };
  }
  if (lead.doNotContact) {
    await stopEnrollment(enrollment, 'Lead is marked do not contact', 'OPTED_OUT', now);
    return { outcome: 'stopped', detail: 'do_not_contact' };
  }
  if ((CLOSED_LEAD_STATUSES as readonly string[]).includes(lead.status)) {
    await stopEnrollment(enrollment, `Lead status is ${lead.status}`, null, now);
    return { outcome: 'stopped', detail: 'closed_status' };
  }
  const email = (lead.email || '').trim();
  // A lead with a dialable phone and no email is worked by phone when calls are on and the plan has a CALL step:
  // its email steps are skipped, its call steps run. Without calls, a lead with no email is unreachable as before.
  const phoneOnly = !email && (callsCanReach(settings, lead) || messagesCanReach(settings, resolvePlan(settings), lead));
  if (!email && !phoneOnly) {
    await stopEnrollment(enrollment, 'Lead has no email address', 'UNREACHABLE', now);
    return { outcome: 'stopped', detail: 'no_email' };
  }
  if (email && (await outreachService.isSuppressed(enrollment.tenantId, email))) {
    await stopEnrollment(enrollment, 'Email address is on the do-not-email list', 'OPTED_OUT', now);
    return { outcome: 'stopped', detail: 'suppressed' };
  }

  // 2b. A call that is still open: nothing else happens until it has a result. Only looked up
  // when calls are on (or this enrollment is waiting on a call), so email-only tenants never read call rows.
  if (settings.callsEnabled || enrollment.nextActionType === 'CALL') {
    const open = await handleOpenCall(enrollment, now);
    if (open) return { outcome: open.outcome as EngineOutcome, detail: open.detail };
  }

  // 2c. WhatsApp and SMS from the lead. Only looked up when messaging is on (or a message is waiting), so tenants
  // without messaging never read message rows. A lead's refusal in free words is handled here, before anything is sent.
  if (messagingOn(settings) || enrollment.messageDueAt) {
    const inbound = await handleInboundMessages(enrollment, lead, settings, now);
    if (inbound) return { outcome: inbound.outcome as EngineOutcome, detail: inbound.detail };
  }

  // 3. Replies. Never send a scheduled step in the same run as a reply.
  const replies = await findNewReplies(enrollment, lead);
  if (replies.length) return handleReplies(enrollment, lead, settings, replies, now);

  // 4. Status gate.
  if (enrollment.status !== 'ACTIVE') {
    await save(enrollment, {});
    return { outcome: 'waiting', detail: enrollment.status };
  }

  // 5. Due?
  if (enrollment.nextActionAt && enrollment.nextActionAt.getTime() > now.getTime()) {
    await save(enrollment, {});
    return { outcome: 'not_due' };
  }

  // 6. Finished? (the plan: a stored multi-channel plan, or one built from emailSteps / stepGapDays)
  const plan = resolvePlan(settings);
  const position = planPosition(enrollment, plan.custom);
  const totalEmails = plan.custom ? emailCount(plan.steps) : settings.emailSteps;
  if (plan.custom ? position >= plan.steps.length : enrollment.step >= settings.emailSteps) {
    await save(enrollment, {
      status: 'COMPLETED',
      outcome: 'NO_RESPONSE',
      stopReason: null,
      endedAt: now,
      nextActionAt: null,
    });
    await prisma.lead.updateMany({
      where: { id: lead.id, tenantId: enrollment.tenantId, status: { in: ['NEW', 'CONTACTED'] } },
      data: { status: 'NO_RESPONSE' },
    });
    await logEvent(enrollment, 'COMPLETED', `AI Sales Rep finished with ${leadName(lead)}: no reply after ${enrollment.step} emails`, {
      metadata: { outcome: 'NO_RESPONSE' },
    });
    return { outcome: 'completed' };
  }

  // 6b. A call step is handled by the call engine (it has its own guard).
  if (plan.custom && plan.steps[position]?.channel === 'CALL') {
    const result = await runCallStep(enrollment, lead, settings, plan.steps, position, now);
    return { outcome: result.outcome as EngineOutcome, detail: result.detail };
  }

  // 6b2. A WhatsApp or SMS step: its own channel choice and guard.
  const stepChannel = plan.custom ? plan.steps[position]?.channel : undefined;
  if (stepChannel === 'WHATSAPP' || stepChannel === 'SMS') {
    const result = await runMessageStep(enrollment, lead, settings, plan.steps, position, now);
    return { outcome: result.outcome as EngineOutcome, detail: result.detail };
  }

  // 6c. No email address (a lead worked by phone): an email step cannot happen, so it is skipped with a reason.
  if (phoneOnly) {
    const next = nextPlanAction(plan.steps, position, now);
    await save(enrollment, {
      product: enrollment.product,
      productReason: enrollment.productReason,
      planStep: position + 1,
      nextActionType: next.channel,
      nextActionAt: next.at,
    });
    await logEvent(enrollment, 'SKIPPED', `AI Sales Rep skipped the email to ${leadName(lead)}: the lead has no email address, so the plan continues by phone`, {
      channel: 'EMAIL',
      metadata: { reason: 'no_email' },
    });
    return { outcome: 'skipped', detail: 'no_email' };
  }

  // 7. Guard. This first check only reads the tenant's daily limit (a used-up
  // limit means "not now" before any model call) and does not count against it:
  // the email may end up as a draft waiting for approval, or the write may fail.
  const guard = await check({ ...guardSettings(settings), consumeTenantLimit: false }, enrollment, lead, now);
  if (!guard.ok) return guardStop(enrollment, lead, guard, now);

  const knowledge = settings.knowledge as AiRepKnowledge;

  // 8. Product.
  let chosenProduct: { product: string; reason: string } | null = null;
  if (!enrollment.product) {
    // Kept on the object and stored with the next save (or the failure record), so the lease is held until the run ends.
    // The timeline event is written after the email is written, once the lease has been checked.
    const chosen = await chooseProduct(enrollment.tenantId, knowledge, lead);
    enrollment.product = chosen.product;
    enrollment.productReason = chosen.reason || null;
    chosenProduct = chosen;
  }

  // 9. Write.
  // The calls of this run, so an email after a call can mention it (facts only, from the stored result).
  const calls = settings.callsEnabled
    ? await prisma.aiRepCall.findMany({
        where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, resultHandledAt: { not: null }, startedAt: { gte: enrollment.startedAt } },
        orderBy: { startedAt: 'asc' },
        take: 5,
        select: { status: true, startedAt: true, durationSeconds: true, summary: true, nextAction: true, salesOutcome: true },
      })
    : [];
  const written = await writeStepEmail(enrollment, lead, { knowledge, emailSteps: totalEmails, calls });
  if (chosenProduct) {
    await assertLease(enrollment);
    await logEvent(enrollment, 'PRODUCT_CHOSEN', `AI Sales Rep chose to pitch ${chosenProduct.product}`, {
      metadata: { product: chosenProduct.product, reason: chosenProduct.reason },
    });
  }

  // 10. Approve or send.
  if (settings.mode === 'APPROVE_FIRST' && enrollment.step === 0) {
    await save(enrollment, {
      product: enrollment.product,
      productReason: enrollment.productReason,
      status: 'PENDING_APPROVAL',
      pendingDraft: { subject: written.subject, bodyText: written.bodyText, bodyHtml: written.bodyHtml, kind: 'STEP' },
    });
    await logEvent(enrollment, 'DRAFT_READY', `AI Sales Rep wrote the first email to ${leadName(lead)}: waiting for approval`, {
      channel: 'EMAIL',
      metadata: { subject: written.subject },
    });
    await notifyOwner(
      enrollment,
      'AI Sales Rep draft waiting for approval',
      `The first email to ${leadName(lead)} is ready. Approve it to send.`,
    );
    return { outcome: 'draft_ready' };
  }

  // Right before sending: the guard again, this time counting the send against the tenant's daily limit.
  const sendGuard = await check(guardSettings(settings), enrollment, lead, now);
  if (!sendGuard.ok) return guardStop(enrollment, lead, sendGuard, now);

  await assertLease(enrollment); // a run that lost its lease while writing must not send
  const sent = await sendAsOwner(enrollment, lead, { subject: written.subject, bodyText: written.bodyText });

  // 11. After a send: save the new step first so a later failure can never re-send it.
  const stepNumber = enrollment.step + 1;
  const after = plan.custom ? nextPlanAction(plan.steps, position, now) : null;
  await save(enrollment, {
    product: enrollment.product,
    productReason: enrollment.productReason,
    step: stepNumber,
    lastActionAt: now,
    nextActionAt: after ? after.at : nextStepTime(settings, stepNumber, now),
    ...(after ? { planStep: position + 1, nextActionType: after.channel } : {}),
    pendingDraft: Prisma.DbNull,
  });
  await logEvent(enrollment, 'EMAIL_SENT', `AI Sales Rep sent email ${stepNumber} of ${totalEmails} to ${leadName(lead)}: ${written.subject}`, {
    channel: 'EMAIL',
    emailId: sent.id,
    metadata: { step: stepNumber, subject: written.subject },
  });
  await prisma.lead.updateMany({
    where: { id: lead.id, tenantId: enrollment.tenantId, status: 'NEW' },
    data: { status: 'CONTACTED' },
  });
  return { outcome: 'sent', detail: sent.id };
}

async function recordFailure(enrollment: Enrollment, error: unknown, now: Date): Promise<void> {
  const message = (error instanceof Error ? error.message : 'Unknown error').replace(/\s+/g, ' ').slice(0, MAX_ERROR_CHARS);
  const failures = (enrollment.failureCount ?? 0) + 1;
  const pause = failures >= MAX_FAILURES;
  // Notify once, when this failure is the one that pauses the lead; a row already
  // paused by errors (checked again for replies every few minutes) stays quiet.
  const notify = pause && (failures === MAX_FAILURES || enrollment.status !== 'PAUSED');
  try {
    await save(enrollment, {
      product: enrollment.product,
      productReason: enrollment.productReason,
      failureCount: failures,
      nextActionAt: new Date(now.getTime() + RETRY_AFTER_ERROR_MINUTES * MINUTE),
      ...(pause ? { status: 'PAUSED', stopReason: `Paused after ${failures} errors in a row` } : {}),
    });
  } catch (saveError) {
    logger.error('[AI Rep] could not record failure', { enrollmentId: enrollment.id, error: (saveError as Error).message });
  }
  try {
    await logEvent(enrollment, 'ERROR', `AI Sales Rep error: ${message}`, { metadata: { failures } });
  } catch (logError) {
    logger.error('[AI Rep] could not log error event', { enrollmentId: enrollment.id, error: (logError as Error).message });
  }
  if (notify) {
    await notifyOwner(
      enrollment,
      'AI Sales Rep paused a lead',
      `The AI Sales Rep hit ${failures} errors in a row on this lead and paused it. Last error: ${message}`,
      'WARNING',
    );
  }
}

/** Process one enrollment. Errors after loading are recorded on the enrollment, not thrown. */
export async function processEnrollment(id: string, now: Date = new Date()): Promise<EngineResult> {
  const enrollment = await prisma.aiRepEnrollment.findUnique({ where: { id } });
  if (!enrollment) return { outcome: 'missing' };
  attachLease(enrollment);
  if (enrollment.status === 'COMPLETED' || enrollment.status === 'STOPPED') {
    if (enrollment.leaseUntil) await save(enrollment, {});
    return { outcome: 'finished' };
  }
  try {
    return await run(enrollment, now);
  } catch (error) {
    if (error instanceof LeaseLostError) {
      // Another run owns the enrollment now: this one sent and saved nothing and must not write a failure either.
      logger.warn('[AI Rep] run stopped: its lease was taken over', { enrollmentId: id });
      return { outcome: 'waiting', detail: 'lease_lost' };
    }
    logger.warn('[AI Rep] enrollment failed', { enrollmentId: id, error: (error as Error)?.message });
    await recordFailure(enrollment, error, now);
    return { outcome: 'error', detail: error instanceof Error ? error.message : undefined };
  }
}

export const aiRepEngine = { processEnrollment };
