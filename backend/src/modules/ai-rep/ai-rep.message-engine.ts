// WhatsApp and SMS in the engine: the plan's message steps, and the lead's inbound messages.
// Order inside a step: choose the channel, write the words, send through the guard (sendGuarded), save the new
// position BEFORE anything else can fail, then log. A lease is checked before the first write of each path and
// again inside every send.

import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';

import { bookingActive, bookingStep, readOffered } from './booking/booking.engine';
import { callFactsFor, callsOpen, guardSettings, planCall } from './ai-rep.engine';
import { localLabel, prepareCall, requestedCall, SOON_MS } from './ai-rep.call-request';
import { fillLeadDetails, learnFromReply } from './ai-rep.lead-details';
import { decideReply } from './ai-rep.reply-brain';
import { assertLease } from './ai-rep.lease';
import { Enrollment, handOver, createOwnerTask, leadName, save, stopEnrollment } from './ai-rep.actions';
import { logEvent } from './ai-rep.events';
import { addWorkingDays, resolveTimeZone } from './ai-rep.guard';
import { chooseMessageChannel } from './ai-rep.message-channel';
import { MessageGuardSettings } from './ai-rep.message-guard';
import { classifyMessage, cleanAnswer, ConversationLine } from './ai-rep.message-replies';
import { fillVariables, messageFacts, renderSms, renderTemplate } from './ai-rep.message-text';
import { nextPlanAction } from './ai-rep.plan';
import { getSettings } from './ai-rep.settings';
import { AiRepKnowledge, AiRepOutcome, AiRepPlanStep } from './ai-rep.types';
import { chooseProduct } from './ai-rep.writer';
import { sendGuarded, wentOut } from './messaging/messaging-send';
import { suppressLeadNumbers } from './messaging/messaging-health';
import type { MessagingChannel } from './messaging/messaging-connection';

type Settings = Awaited<ReturnType<typeof getSettings>>;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const SKIP_UNANSWERED = ['NO_ANSWER', 'BUSY', 'VOICEMAIL'];
const RETRY_MINUTES = 15;
/** Automatic answers to one lead in one rolling day, across both channels. */
export const MAX_AUTO_ANSWERS_PER_DAY = 4;
/** A reply is composed after the lead stops writing for this long, but never later than this after the first message. */
const QUIET_MS = 20_000;
const MAX_BATCH_WAIT_MS = 120_000;
/** An answer that cannot be sent for this long (hours, limits) is not worth sending: a person takes over. */
const MAX_ANSWER_DELAY_MS = 20 * HOUR;
const OUT_OF_OFFICE_WORKING_DAYS = 3;
const AUTO_REPLY_PAUSE_WORKING_DAYS = 2;
const MAX_BATCH = 20;
/** Numbers of one lead asked at the provider in one step (phone and mobile). */
const MAX_NUMBERS_PER_STEP = 2;
/** Provider errors (account, rate limit) on one lead's plan messages in a day, after which the step is given up. */
const MAX_ERRORS_PER_DAY = 8;
const MAX_ERROR_DELAY_MINUTES = 6 * 60;

export interface MessageLead {
  id: string;
  tenantId: string;
  firstName: string | null;
  lastName: string | null;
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
  city?: string | null;
  state?: string | null;
  zipCode?: string | null;
  propertyAddress?: string | null;
  smsConsent?: boolean | null;
  whatsappConsent?: boolean | null;
}

export interface MessageEngineResult {
  outcome: 'skipped' | 'sent' | 'retry_later' | 'blocked' | 'reply' | 'waiting' | 'error';
  detail?: string;
}

/** The guard's view of the settings row. */
export function messageGuardSettings(s: Settings): MessageGuardSettings {
  return {
    enabled: s.enabled,
    paused: s.paused,
    smsEnabled: s.smsEnabled,
    whatsappEnabled: s.whatsappEnabled,
    smsIndiaDltConfirmed: s.smsIndiaDltConfirmed,
    requireMessagingConsent: s.requireMessagingConsent,
    messageStart: s.messageStart,
    messageEnd: s.messageEnd,
    sendDays: Array.isArray(s.sendDays) && s.sendDays.every((d) => typeof d === 'number') ? (s.sendDays as number[]) : [1, 2, 3, 4, 5],
    maxMessagesPerLeadPerDay: s.maxMessagesPerLeadPerDay,
    maxMessagesPerDay: s.maxMessagesPerDay,
  };
}

export const messagingOn = (s: Settings): boolean => s.smsEnabled || s.whatsappEnabled;

/** True when the plan has a WhatsApp or SMS step, messaging is on, and the lead has a number. */
export function messagesCanReach(settings: Settings, plan: { custom: boolean; steps: AiRepPlanStep[] }, lead: MessageLead): boolean {
  return (
    messagingOn(settings) &&
    plan.custom &&
    plan.steps.some((s) => s.channel === 'WHATSAPP' || s.channel === 'SMS') &&
    Boolean((lead.mobileNo || lead.phone || '').trim())
  );
}

async function leaveStep(enrollment: Enrollment, steps: AiRepPlanStep[], position: number, now: Date, extra: Prisma.AiRepEnrollmentUpdateManyMutationInput = {}) {
  const next = nextPlanAction(steps, position, now);
  await save(enrollment, {
    product: enrollment.product,
    productReason: enrollment.productReason,
    planStep: position + 1,
    nextActionType: next.channel,
    nextActionAt: next.at,
    ...extra,
  });
}

async function skipStep(enrollment: Enrollment, lead: MessageLead, steps: AiRepPlanStep[], position: number, now: Date, channel: string, reason: string): Promise<MessageEngineResult> {
  await assertLease(enrollment);
  await leaveStep(enrollment, steps, position, now);
  await logEvent(enrollment, 'SKIPPED', `AI Sales Rep skipped the ${channel === 'SMS' ? 'SMS' : 'WhatsApp message'} to ${leadName(lead)}: ${reason}`, { channel, metadata: { reason } });
  return { outcome: 'skipped', detail: reason };
}

export async function lastCallUnanswered(enrollment: Enrollment): Promise<boolean> {
  const call = await prisma.aiRepCall.findFirst({
    where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, resultHandledAt: { not: null }, startedAt: { gte: enrollment.startedAt } },
    orderBy: { startedAt: 'desc' },
    select: { status: true },
  });
  return Boolean(call && SKIP_UNANSWERED.includes(call.status));
}

/** One WhatsApp or SMS step of the plan. */
export async function runMessageStep(
  enrollment: Enrollment,
  lead: MessageLead,
  settings: Settings,
  steps: AiRepPlanStep[],
  position: number,
  now: Date,
): Promise<MessageEngineResult> {
  const step = steps[position];
  const purpose = step.purpose ?? 'FOLLOW_UP';
  const planChannel = step.channel;
  const guardCfg = messageGuardSettings(settings);

  if (step.onlyIf === 'LAST_CALL_UNANSWERED' && !(await lastCallUnanswered(enrollment))) {
    return skipStep(enrollment, lead, steps, position, now, planChannel, 'the last call was answered, or there was no call');
  }

  // WhatsApp when possible, else SMS, else skip. A step written for SMS only is sent by SMS only.
  const choice = await chooseMessageChannel(
    step.channel === 'SMS' ? { ...guardCfg, whatsappEnabled: false } : guardCfg,
    enrollment.tenantId,
    lead,
    purpose,
    now,
  );
  if (choice.channel === null) {
    // A paused channel recovers by itself: wait for it. Everything else is a reason to skip this step.
    if (/paused/i.test(choice.reason)) {
      await assertLease(enrollment);
      await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, nextActionType: planChannel, nextActionAt: new Date(now.getTime() + RETRY_MINUTES * MINUTE) });
      return { outcome: 'retry_later', detail: 'channel_paused' };
    }
    return skipStep(enrollment, lead, steps, position, now, planChannel, choice.reason);
  }

  const knowledge = settings.knowledge as AiRepKnowledge;
  await assertLease(enrollment); // before the first write of the step (the product event, the attempt row)
  if (!enrollment.product && purpose !== 'MISSED_CALL') {
    const chosen = await chooseProduct(enrollment.tenantId, knowledge, lead);
    enrollment.product = chosen.product;
    enrollment.productReason = chosen.reason || null;
    await logEvent(enrollment, 'PRODUCT_CHOSEN', `AI Sales Rep chose to pitch ${chosen.product}`, { metadata: { product: chosen.product, reason: chosen.reason } });
  }

  const facts = await messageFacts(enrollment, lead, enrollment.product);
  let body: string;
  let template: { id: string; contentSid: string; variables: string[] } | undefined;
  if (choice.channel === 'WHATSAPP') {
    const values = fillVariables(choice.template.variables, facts);
    const stored = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { id: choice.template.id, tenantId: enrollment.tenantId }, select: { preview: true } });
    body = renderTemplate(stored?.preview, choice.template.name, values);
    template = { id: choice.template.id, contentSid: choice.template.contentSid, variables: values };
  } else {
    body = renderSms(purpose, facts, knowledge);
  }

  // A number the provider refuses is ended for this step: the lead's other number is tried once, in this same run,
  // and the same number is never asked twice (a refusal that is not a "bad number" code leaves the number unmarked,
  // so it is excluded here instead).
  const tried: string[] = [];
  let result: Awaited<ReturnType<typeof sendGuarded>>;
  for (;;) {
    result = await sendGuarded({
      tenantId: enrollment.tenantId,
      settings: guardCfg,
      lead,
      enrollment,
      channel: choice.channel,
      purpose: 'PLAN',
      body,
      template,
      // The same plan step of the same run is the same message, however often this code runs (a refused attempt gives its key back).
      idempotencyKey: `${enrollment.id}:${enrollment.startedAt.getTime()}:s${position}:${choice.channel}`,
      excludeNumbers: tried,
      now,
    });
    if (result.status === 'refused' && (result.kind === 'NUMBER' || result.kind === 'OPT_OUT') && result.to && !tried.includes(result.to) && tried.length < MAX_NUMBERS_PER_STEP) {
      tried.push(result.to);
      continue;
    }
    break;
  }

  const where = choice.channel === 'SMS' ? 'SMS' : 'WhatsApp message';
  // Only a message that went out (or may have) finishes the step; a repeat that finds a refused message is not one.
  if (result.status === 'duplicate' && !wentOut(result)) {
    await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, nextActionType: planChannel, nextActionAt: new Date(now.getTime() + RETRY_MINUTES * MINUTE) });
    return { outcome: 'retry_later', detail: 'earlier_attempt_failed' };
  }
  switch (result.status) {
    case 'sent':
    case 'unconfirmed':
    case 'duplicate': {
      // The step is saved first: whatever fails afterwards, it is never sent again.
      await leaveStep(enrollment, steps, position, now, { lastActionAt: now });
      if (result.status !== 'duplicate') {
        await logEvent(enrollment, 'MESSAGE_SENT', `AI Sales Rep sent a ${where} to ${leadName(lead)}`, {
          channel: choice.channel,
          metadata: { messageId: result.message.id, purpose, status: result.status, ...(template ? { templateId: template.id } : {}) },
        });
      }
      await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId, status: 'NEW' }, data: { status: 'CONTACTED' } });
      return { outcome: 'sent', detail: result.message.id };
    }
    case 'not_now':
      await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, nextActionType: planChannel, nextActionAt: result.retryAt });
      return { outcome: 'retry_later', detail: result.retryAt.toISOString() };
    case 'error': {
      // Back-off, and a bound: each error doubles the wait (15 minutes, 30, 60 ... at most 6 hours), and a lead whose
      // step keeps meeting provider errors is given up on with the reason, so nothing is asked of the provider for ever.
      const failed = await prisma.aiRepMessage.count({
        where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, direction: 'OUTBOUND', kind: 'PLAN', channel: choice.channel, status: 'FAILED', createdAt: { gte: new Date(now.getTime() - 24 * HOUR) } },
      });
      if (failed >= MAX_ERRORS_PER_DAY) return skipStep(enrollment, lead, steps, position, now, choice.channel, `the provider kept refusing it (${result.reason})`);
      const waitMs = Math.min(MAX_ERROR_DELAY_MINUTES, RETRY_MINUTES * 2 ** Math.max(0, failed - 1)) * MINUTE;
      const retryAt = new Date(Math.max(result.retryAt.getTime(), now.getTime() + waitMs));
      await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, nextActionType: planChannel, nextActionAt: retryAt });
      return { outcome: 'retry_later', detail: result.reason };
    }
    case 'block': {
      await logEvent(enrollment, 'SKIPPED', `AI Sales Rep did not message ${leadName(lead)}: ${result.reason}`, { channel: choice.channel, metadata: { reason: result.reason, block: true } });
      if (result.outcome) {
        await stopEnrollment(enrollment, result.reason, result.outcome as AiRepOutcome, now);
      } else {
        await save(enrollment, { product: enrollment.product, productReason: enrollment.productReason, status: 'PAUSED', stopReason: result.reason });
      }
      return { outcome: 'blocked', detail: result.reason };
    }
    case 'refused':
      // Every number of the lead has been tried (or is on the stop list), or the refusal is about the message or the
      // window, which waiting cannot fix: the step ends with the reason and the plan moves on.
      return skipStep(enrollment, lead, steps, position, now, choice.channel, result.reason);
    case 'skip':
    default:
      return skipStep(enrollment, lead, steps, position, now, choice.channel, result.reason);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// Inbound messages
// ---------------------------------------------------------------------------------------------------------------

/**
 * When the answer to a batch of inbound messages is composed: after the lead has been quiet for 20 seconds, but not
 * before the first message's own random delay, and never later than two minutes after the first message.
 */
export function readyAt(first: { createdAt: Date; answerAfter: Date | null }, newest: { createdAt: Date }): Date {
  const settle = Math.max((first.answerAfter ?? first.createdAt).getTime(), newest.createdAt.getTime() + QUIET_MS);
  return new Date(Math.min(settle, first.createdAt.getTime() + MAX_BATCH_WAIT_MS));
}

async function history(tenantId: string, leadId: string, channel: MessagingChannel, before: Date): Promise<ConversationLine[]> {
  const rows = await prisma.aiRepMessage.findMany({
    where: { tenantId, leadId, channel, createdAt: { lt: before }, status: { not: 'FAILED' } },
    orderBy: { createdAt: 'desc' },
    take: 8,
    select: { direction: true, body: true },
  });
  return rows.reverse().map((r) => ({ direction: r.direction === 'INBOUND' ? ('INBOUND' as const) : ('OUTBOUND' as const), text: r.body }));
}

/** Clears the wake-up time, but only the one this run saw: a newer message set its own. */
async function clearDue(enrollment: Enrollment): Promise<void> {
  if (!enrollment.messageDueAt) return;
  await prisma.aiRepEnrollment.updateMany({ where: { id: enrollment.id, tenantId: enrollment.tenantId, messageDueAt: enrollment.messageDueAt }, data: { messageDueAt: null } });
}

async function autoAnswersToday(tenantId: string, leadId: string, now: Date): Promise<number> {
  return prisma.aiRepMessage.count({
    where: { tenantId, leadId, direction: 'OUTBOUND', kind: 'ANSWER', status: { not: 'FAILED' }, createdAt: { gte: new Date(now.getTime() - 24 * HOUR) } },
  });
}

/**
 * The lead's unanswered WhatsApp and SMS messages. Returns null when there is nothing to do (the run goes on with
 * the plan), or what happened. A lead's refusal in free words is honoured before anything else.
 */
export async function handleInboundMessages(enrollment: Enrollment, lead: MessageLead, settings: Settings, now: Date): Promise<MessageEngineResult | null> {
  const rows = await prisma.aiRepMessage.findMany({
    where: { tenantId: enrollment.tenantId, leadId: lead.id, direction: 'INBOUND', handledAt: null, createdAt: { gte: enrollment.startedAt } },
    orderBy: { createdAt: 'asc' },
    take: MAX_BATCH,
  });
  if (!rows.length) {
    if (enrollment.messageDueAt) {
      await assertLease(enrollment);
      await clearDue(enrollment);
    }
    return null;
  }

  const first = rows[0];
  const newest = rows[rows.length - 1];
  const ready = readyAt(first, newest);
  if (ready.getTime() > now.getTime()) {
    await assertLease(enrollment);
    await save(enrollment, { messageDueAt: ready });
    return { outcome: 'waiting', detail: 'batching' };
  }

  // The newest channel is the one answered on; all unhandled messages (both channels) are read together.
  const channel = newest.channel as MessagingChannel;
  const knowledge = settings.knowledge as AiRepKnowledge;
  const result = await classifyMessage(enrollment.tenantId, {
    channel,
    messages: rows.filter((r) => r.channel === channel).map((r) => r.body),
    history: await history(enrollment.tenantId, lead.id, channel, first.createdAt),
    knowledge,
  });
  const summary = result.summary || 'The lead wrote a message';
  await assertLease(enrollment); // before the first write of the inbound path

  const ids = rows.map((r) => r.id);
  const markHandled = () => prisma.aiRepMessage.updateMany({ where: { id: { in: ids }, tenantId: enrollment.tenantId, handledAt: null }, data: { handledAt: now } });
  const label = channel === 'SMS' ? 'SMS' : 'WhatsApp';
  await fillLeadDetails(enrollment, lead, true);
  const planned = await requestedCall(enrollment);
  let keepCallAt = planned?.at ?? null;
  const timeZone = await resolveTimeZone(enrollment.tenantId, lead);
  const guardCfg = messageGuardSettings(settings);
  const lastInboundAt = newest.createdAt;
  const finish = async (data: Prisma.AiRepEnrollmentUpdateManyMutationInput = {}) => {
    await markHandled();
    await clearDue(enrollment);
    await save(enrollment, { lastInboundAt, ...data });
  };

  // Think first, as a salesperson would: what does the lead want and what is the best next move? Opt-outs and away messages
  // keep their fixed rules, and a reply to offered times is first read as a choice (below).
  const choosing = readOffered(enrollment.offeredSlots, now).length > 0;
  if (enrollment.status === 'ACTIVE' && !choosing && result.category !== 'unsubscribe' && result.category !== 'out_of_office') {
    const decision = await decideReply({
      enrollment,
      lead,
      knowledge,
      reply: rows.map((r) => r.body).join('\n'),
      replyIds: [],
      category: result.category,
      channel,
      messages: (await history(enrollment.tenantId, lead.id, channel, first.createdAt)).map((h) => `${h.direction === 'INBOUND' ? 'Lead' : 'Us'}: ${h.text}`),
      canCall: callsOpen(enrollment, settings),
      calls: callFactsFor(lead, planned, now),
      meetingsAutomatic: settings.bookingEnabled && Boolean(await bookingActive(enrollment.tenantId, enrollment.ownerUserId)),
      now,
    });
    if (decision) {
      await assertLease(enrollment);
      const thinking = decision.thinking || summary;
      const learned = await learnFromReply(enrollment, lead, { phone: decision.leadPhone, timeZone: decision.leadTimeZone }, rows.map((r) => r.body).join('\n'));
      let reply = decision.message;
      if (decision.move === 'follow_up_later') {
        const next = new Date(now.getTime() + decision.followUpDays * 24 * HOUR);
        await finish({ nextActionAt: next });
        await logEvent(enrollment, 'RESCHEDULED', `AI Sales Rep will contact ${leadName(lead)} again on ${next.toISOString().slice(0, 10)}: ${thinking}`, { channel, metadata: { nextActionAt: next.toISOString(), thinking, cancelsCall: true } });
        return { outcome: 'reply', detail: 'follow_up_later' };
      }
      if (decision.move === 'call' && result.category !== 'not_interested') {
        const request = await prepareCall({ enrollment, lead, settings, otherNumber: learned.otherNumber, callAt: decision.callAt, now });
        if (request.kind === 'person') {
          await finish();
          await handOver(enrollment, lead, `${request.reason}: ${thinking}`, { outcome: 'INTERESTED', lastInboundAt, channel });
          await createOwnerTask(enrollment, lead, thinking);
          return { outcome: 'reply', detail: 'handover' };
        }
        if (request.kind === 'call') {
          await finish();
          const later = request.at.getTime() - now.getTime() > SOON_MS;
          await planCall(enrollment, lead, settings, thinking, request.at, later ? localLabel(request.at, request.timeZone) : '', {});
          return { outcome: 'reply', detail: 'call_next' };
        }
        reply = reply ?? request.question; // a number or a place is missing: ask for it
      }
      if (keepCallAt && decision.cancelCall) {
        keepCallAt = null;
        await logEvent(enrollment, 'RESCHEDULED', `${leadName(lead)} no longer wants the planned call: ${thinking}`, { channel: 'CALL', metadata: { cancelsCall: true } });
      }
      // The message goes through the question path below: its limits, hours and "sent once" rules apply.
      const text = cleanAnswer(reply, channel, knowledge);
      const wantsMeeting = decision.move === 'offer_meeting';
      if (result.category !== 'not_interested' && text && (decision.move === 'reply' || decision.move === 'call' || (wantsMeeting && !settings.bookingEnabled))) {
        if (wantsMeeting || result.category === 'interested' || result.category === 'meeting_request') {
          await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { temperature: 'HOT' } });
        }
        Object.assign(result, { category: 'question', answer: text, confident: true, summary: thinking });
      } else if (wantsMeeting && result.category !== 'not_interested') result.category = 'meeting_request';
    }
  }

  if (result.category === 'interested' || result.category === 'meeting_request' || result.category === 'other') {
    if (result.category !== 'other') await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { temperature: 'HOT' } });
    const step = await bookingStep({
      enrollment,
      lead,
      settings,
      channel,
      now,
      replyKey: newest.id,
      replyText: rows.filter((r) => r.channel === channel).map((r) => r.body).join('\n'),
      category: result.category,
      guards: { email: guardSettings(settings), message: guardCfg },
      save: (patch) => finish(patch as Prisma.AiRepEnrollmentUpdateManyMutationInput),
    });
    if (step.handled) return { outcome: 'reply', detail: step.detail };
  }

  switch (result.category) {
    case 'unsubscribe': {
      // In the lead's own words: this channel's number is never messaged again.
      for (const m of new Set(rows.map((r) => `${r.channel}|${r.fromNumber}`))) {
        const [ch, number] = m.split('|');
        // The lead's other numbers on the channel are covered too.
        await suppressLeadNumbers(enrollment.tenantId, ch as MessagingChannel, lead, number, 'inbound-text');
      }
      await logEvent(enrollment, 'OPT_OUT', `${leadName(lead)} asked to stop ${label} messages`, { channel, metadata: { stopAll: result.stopAll } });
      if (result.stopAll) {
        await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { doNotContact: true } });
        await markHandled();
        await clearDue(enrollment);
        await save(enrollment, { lastInboundAt });
        await stopEnrollment(enrollment, 'The lead asked not to be contacted again', 'OPTED_OUT', now);
        return { outcome: 'reply', detail: 'stop_all' };
      }
      await finish();
      return { outcome: 'reply', detail: 'unsubscribe' };
    }

    case 'interested':
    case 'meeting_request': {
      await prisma.lead.updateMany({ where: { id: lead.id, tenantId: enrollment.tenantId }, data: { temperature: 'HOT' } });
      await markHandled();
      await clearDue(enrollment);
      const reason = result.category === 'meeting_request' ? `wants a meeting: ${summary}` : `is interested: ${summary}`;
      await handOver(enrollment, lead, reason, { outcome: 'INTERESTED', lastInboundAt, channel });
      await createOwnerTask(enrollment, lead, summary);
      return { outcome: 'reply', detail: result.category };
    }

    case 'not_interested': {
      await markHandled();
      await clearDue(enrollment);
      await save(enrollment, { lastInboundAt });
      await stopEnrollment(enrollment, 'The lead is not interested', 'NOT_INTERESTED', now);
      await prisma.leadActivity.create({
        data: { leadId: lead.id, type: 'NOTE', title: `Not interested (${label} reply to AI Sales Rep)`, description: summary, metadata: { source: 'ai-rep', enrollmentId: enrollment.id } as Prisma.InputJsonValue },
      });
      return { outcome: 'reply', detail: 'not_interested' };
    }

    case 'out_of_office': {
      if (planned) {
        // An automatic away message does not undo a call the lead asked for.
        await finish();
        return { outcome: 'reply', detail: 'out_of_office' };
      }
      const next = addWorkingDays(now, OUT_OF_OFFICE_WORKING_DAYS, guardCfg, timeZone);
      await finish({ nextActionAt: next });
      await logEvent(enrollment, 'RESCHEDULED', `${leadName(lead)} is away; the plan moved to ${next.toISOString().slice(0, 10)}`, { channel, metadata: { nextActionAt: next.toISOString() } });
      return { outcome: 'reply', detail: 'out_of_office' };
    }

    case 'question': {
      let reason = '';
      if (!result.answer || !result.confident) reason = `asked something the AI could not answer for sure: ${summary}`;
      else if (enrollment.status !== 'ACTIVE') reason = `asked a question while the AI was not working this lead: ${summary}`;
      else if ((await autoAnswersToday(enrollment.tenantId, lead.id, now)) >= MAX_AUTO_ANSWERS_PER_DAY) {
        reason = `asked another question (the AI answers at most ${MAX_AUTO_ANSWERS_PER_DAY} a day): ${summary}`;
      }
      if (!reason) {
        const sent = await sendGuarded({
          tenantId: enrollment.tenantId,
          settings: guardCfg,
          lead,
          enrollment,
          channel,
          purpose: 'ANSWER',
          body: result.answer as string,
          // The newest message of the batch names the answer: it is never sent twice.
          idempotencyKey: `${enrollment.id}:answer:${newest.id}`,
          now,
        });
        if (wentOut(sent)) {
          const earliest = addWorkingDays(now, AUTO_REPLY_PAUSE_WORKING_DAYS, guardCfg, timeZone);
          const nextAt = enrollment.nextActionAt && enrollment.nextActionAt.getTime() > earliest.getTime() ? enrollment.nextActionAt : earliest;
          await finish({ lastActionAt: now, nextActionAt: keepCallAt ?? nextAt });
          if (sent.status !== 'duplicate') {
            await logEvent(enrollment, 'AUTO_REPLIED', `AI Sales Rep answered ${leadName(lead)} on ${label}: ${result.summary || summary}`, { channel, metadata: { question: summary, messageId: sent.message.id } });
          }
          return { outcome: 'reply', detail: 'auto_replied' };
        }
        if (sent.status === 'not_now' && sent.retryAt.getTime() - first.createdAt.getTime() <= MAX_ANSWER_DELAY_MS) {
          // Outside the hours or at a limit: answered when it opens. The messages stay unhandled.
          await save(enrollment, { messageDueAt: sent.retryAt });
          return { outcome: 'waiting', detail: 'answer_later' };
        }
        if (sent.status === 'block') {
          await markHandled();
          await clearDue(enrollment);
          await save(enrollment, { lastInboundAt });
          await stopEnrollment(enrollment, sent.reason, (sent.outcome as AiRepOutcome) ?? null, now);
          return { outcome: 'reply', detail: 'blocked' };
        }
        reason = `asked a question that could not be answered right now: ${summary}`;
      }
      await markHandled();
      await clearDue(enrollment);
      await handOver(enrollment, lead, reason, { lastInboundAt, channel });
      return { outcome: 'reply', detail: 'handover' };
    }

    case 'wrong_person':
    case 'other':
    default: {
      const reason = result.category === 'wrong_person' ? `says they are the wrong person: ${summary}` : `wrote on ${label}: ${summary}`;
      await markHandled();
      await clearDue(enrollment);
      await handOver(enrollment, lead, reason, { lastInboundAt, channel });
      return { outcome: 'reply', detail: result.category };
    }
  }
}

