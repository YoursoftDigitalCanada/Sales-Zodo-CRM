// What happens to a verified Twilio webhook: a lead's message (inbound) or a delivery update (status).
// Everything is inside one tenant: the tenant was found from the sender number the message was sent TO, and the
// signature was checked with that tenant's token before this code runs. Opt-out words are checked on every
// inbound message before anything else, and the opt-out is stored in the same transaction as the message, so a
// retried webhook can never lose it.

import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { stripControl } from '../ai-rep.text';
import { logEvent } from '../ai-rep.events';
import { getSettings } from '../ai-rep.settings';
import { notificationsService } from '../../notifications/notifications.service';
import { MessagingChannel, recordMessagingSuccess } from './messaging-connection';
import { handleDeliveryFailure, mapProviderStatus } from './messaging-health';
import { messageKeyword, OPT_OUT_CONFIRMATION } from './messaging-keywords';
import { findLeadByNumber, leadMessageNumbers, parseTwilioAddress } from './messaging-lead';
import { notifyTenantAdmins } from './messaging-notify';
import { sendGuarded, writeCommunicationLog } from './messaging-send';

const MAX_BODY_CHARS = 4000;
const MIN_ANSWER_DELAY_S = 20;
const MAX_ANSWER_DELAY_S = 90;
const SID = /^[A-Za-z0-9]{10,64}$/;

export type FormFields = Array<[string, string]>;
const first = (fields: FormFields, name: string): string => fields.find(([k]) => k === name)?.[1] ?? '';

/** A random 20 to 90 seconds, so an answer does not look instant. */
export const answerDelayMs = (random: () => number = Math.random): number =>
  (MIN_ANSWER_DELAY_S + Math.floor(random() * (MAX_ANSWER_DELAY_S - MIN_ANSWER_DELAY_S + 1))) * 1000;

export interface InboundResult {
  invalid?: boolean;
  duplicate?: boolean;
  messageId?: string;
  keyword?: 'STOP' | 'START' | null;
  leadId?: string | null;
  /** Work to do after the answer has been sent to Twilio. */
  after?: () => Promise<void>;
}

/** The channel and numbers of an inbound webhook, or null when the fields do not describe one message. */
export function readInbound(fields: FormFields) {
  const from = parseTwilioAddress(first(fields, 'From'));
  const to = parseTwilioAddress(first(fields, 'To'));
  const sid = first(fields, 'MessageSid') || first(fields, 'SmsMessageSid');
  if (!from || !to || !SID.test(sid)) return null;
  if (from.channel !== to.channel) return null;
  const numMedia = Number(first(fields, 'NumMedia')) || 0;
  let body = stripControl(first(fields, 'Body')).slice(0, MAX_BODY_CHARS);
  if (!body.trim() && numMedia > 0) body = '[The lead sent an attachment]';
  return { sid, channel: from.channel as MessagingChannel, from: from.number, to: to.number, body };
}

/** One inbound message, whatever provider it came from. */
export interface InboundMessage {
  sid: string;
  channel: MessagingChannel;
  from: string;
  to: string;
  body: string;
}

export async function processInbound(tenantId: string, fields: FormFields, now: Date = new Date()): Promise<InboundResult> {
  const msg = readInbound(fields);
  if (!msg) return { invalid: true };
  return processInboundMessage(tenantId, msg, now);
}

/** The inbound pipeline: opt-out words first, the message and any opt-out in one transaction, a duplicate id stores nothing. */
export async function processInboundMessage(tenantId: string, msg: InboundMessage, now: Date = new Date()): Promise<InboundResult> {
  const keyword = messageKeyword(msg.body);
  const lead = await findLeadByNumber(tenantId, msg.from);
  const answerAfter = new Date(now.getTime() + answerDelayMs());

  let created = false; // this STOP made a new opt-out
  let removedOptOut = 0; // this START removed an opt-out
  let messageId = '';
  try {
    await prisma.$transaction(async (tx) => {
      const row = await tx.aiRepMessage.create({
        data: {
          tenantId,
          leadId: lead?.id ?? null,
          enrollmentId: lead?.enrollmentId ?? null,
          channel: msg.channel,
          direction: 'INBOUND',
          sentBy: 'LEAD',
          body: msg.body,
          providerSid: msg.sid,
          status: 'RECEIVED',
          fromNumber: msg.from,
          toNumber: msg.to,
          answerAfter: keyword ? null : answerAfter,
          handledAt: keyword ? now : null, // a keyword never reaches the AI
        },
      });
      messageId = row.id;
      // The lead's other numbers on this channel are covered too: a STOP by a lead is about the lead, not one number.
      const others = lead ? leadMessageNumbers(lead).filter((n) => n !== msg.from) : [];
      if (keyword === 'STOP') {
        const r = await tx.aiRepSuppression.createMany({
          data: [{ tenantId, channel: msg.channel, value: msg.from, reason: 'OPT_OUT', source: 'inbound-stop' }],
          skipDuplicates: true,
        });
        created = r.count > 0;
        if (others.length) {
          await tx.aiRepSuppression.createMany({ data: others.map((value) => ({ tenantId, channel: msg.channel, value, reason: 'OPT_OUT', source: 'inbound-stop' })), skipDuplicates: true });
        }
      } else if (keyword === 'START' && msg.channel === 'SMS') {
        const r = await tx.aiRepSuppression.deleteMany({ where: { tenantId, channel: 'SMS', value: { in: [msg.from, ...others] }, reason: 'OPT_OUT' } });
        removedOptOut = r.count;
        if (r.count > 0 && lead) {
          await tx.lead.updateMany({ where: { id: lead.id, tenantId }, data: { smsConsent: true, smsConsentAt: now, smsConsentSource: 'lead replied START' } });
        }
      } else if (lead?.enrollmentId) {
        // The wake-up for the answer is set in the SAME transaction as the message: if the process dies right after,
        // the provider's retry is a duplicate, and the worker still finds the answer due. (Earlier due times win.)
        await tx.aiRepEnrollment.updateMany({
          where: { id: lead.enrollmentId, tenantId, OR: [{ messageDueAt: null }, { messageDueAt: { gt: answerAfter } }, { messageDueAt: { lte: now } }] },
          data: { messageDueAt: answerAfter },
        });
      }
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return { duplicate: true };
    throw error;
  }

  const result: InboundResult = { messageId, keyword, leadId: lead?.id ?? null };
  result.after = async () => {
    try {
      await afterInbound(tenantId, { ...msg, messageId, keyword, leadId: lead?.id ?? null, enrollmentId: lead?.enrollmentId ?? null, created, removedOptOut, answerAfter }, now);
    } catch (error) {
      logger.warn('[AI Rep] inbound follow-up failed', { messageId, error: (error as Error).message });
    }
  };
  return result;
}

interface InboundFacts {
  sid: string;
  channel: MessagingChannel;
  from: string;
  to: string;
  body: string;
  messageId: string;
  keyword: 'STOP' | 'START' | null;
  leadId: string | null;
  enrollmentId: string | null;
  created: boolean;
  removedOptOut: number;
  answerAfter: Date;
}

const label = (c: MessagingChannel) => (c === 'SMS' ? 'SMS' : 'WhatsApp');

/** The record of what happened, on the lead's timeline (with an event when the lead has an AI plan). */
async function note(tenantId: string, leadId: string | null, enrollmentId: string | null, type: 'MESSAGE_RECEIVED' | 'OPT_OUT' | 'OPT_IN', summary: string, channel: MessagingChannel, metadata: Record<string, unknown> = {}) {
  if (!leadId) return;
  const enrollment = enrollmentId ? await prisma.aiRepEnrollment.findFirst({ where: { id: enrollmentId, tenantId } }) : null;
  if (enrollment) {
    await logEvent(enrollment, type, summary, { channel, metadata });
  } else {
    await prisma.leadActivity.create({ data: { leadId, type: 'AI_REP', title: summary, metadata: { ...metadata, eventType: type, channel } as Prisma.InputJsonValue } });
  }
}

async function afterInbound(tenantId: string, f: InboundFacts, now: Date): Promise<void> {
  const row = { tenantId, leadId: f.leadId, channel: f.channel, direction: 'INBOUND', body: f.body, toNumber: f.to, fromNumber: f.from };
  if (f.leadId) await writeCommunicationLog(row);

  if (f.keyword === 'STOP') {
    await note(tenantId, f.leadId, f.enrollmentId, 'OPT_OUT', `The lead asked to stop ${label(f.channel)} messages (replied with a stop word): no more ${label(f.channel)} messages to this number`, f.channel, { messageId: f.messageId });
    if (f.created) await sendConfirmation(tenantId, f);
    return;
  }
  if (f.keyword === 'START') {
    if (f.removedOptOut > 0) {
      await note(tenantId, f.leadId, f.enrollmentId, 'OPT_IN', `The lead replied START: ${label(f.channel)} messages to this number are allowed again`, f.channel, { messageId: f.messageId });
    }
    return;
  }

  if (!f.leadId) {
    // Never guessed: stored unlinked, and the admins are told.
    await notifyTenantAdmins(tenantId, {
      title: `${label(f.channel)} message from an unknown number`,
      message: `A ${label(f.channel)} message arrived from ${f.from} and matches no lead. It was stored and no one answered it.`,
      actionUrl: '/chat',
      actionLabel: 'Open messages',
      metadata: { messageId: f.messageId },
    });
    return;
  }

  await note(tenantId, f.leadId, f.enrollmentId, 'MESSAGE_RECEIVED', `The lead sent a ${label(f.channel)} message`, f.channel, { messageId: f.messageId });
  if (f.enrollmentId) {
    // The worker looks at the enrollment when the answer is due (earlier due times win).
    await prisma.aiRepEnrollment.updateMany({
      where: { id: f.enrollmentId, tenantId, OR: [{ messageDueAt: null }, { messageDueAt: { gt: f.answerAfter } }, { messageDueAt: { lte: now } }] },
      data: { messageDueAt: f.answerAfter },
    });
    return;
  }
  // No plan is working this lead: a person is told, and the message is marked handled so nothing waits for it.
  await prisma.aiRepMessage.updateMany({ where: { id: f.messageId, tenantId, handledAt: null }, data: { handledAt: now } });
  const lead = await prisma.lead.findFirst({ where: { id: f.leadId, tenantId }, select: { firstName: true, lastName: true, companyName: true, assignedTo: { select: { userId: true } } } });
  const who = [lead?.firstName, lead?.lastName].filter(Boolean).join(' ').trim() || lead?.companyName || 'A lead';
  const userId = lead?.assignedTo?.userId;
  if (userId) {
    await notificationsService.create({
      userId,
      tenantId,
      title: `${who} sent a ${label(f.channel)} message`,
      message: f.body.slice(0, 200),
      type: 'INFO',
      actionUrl: `/leads/${f.leadId}`,
      actionLabel: 'Open lead',
      metadata: { source: 'ai-rep', messageId: f.messageId },
    });
  } else {
    await notifyTenantAdmins(tenantId, { title: `${who} sent a ${label(f.channel)} message`, message: f.body.slice(0, 200), actionUrl: `/leads/${f.leadId}`, actionLabel: 'Open lead' });
  }
}

/** The one confirmation after a new opt-out, through the guard (purpose OPT_OUT_CONFIRMATION). */
async function sendConfirmation(tenantId: string, f: InboundFacts): Promise<void> {
  const settings = await getSettings(tenantId);
  const lead = f.leadId
    ? await prisma.lead.findFirst({ where: { id: f.leadId, tenantId }, select: { id: true, phone: true, mobileNo: true, country: true, timezone: true, doNotContact: true, smsConsent: true, whatsappConsent: true } })
    : null;
  const result = await sendGuarded({
    tenantId,
    settings: {
      enabled: settings.enabled,
      paused: settings.paused,
      smsEnabled: settings.smsEnabled,
      whatsappEnabled: settings.whatsappEnabled,
      smsIndiaDltConfirmed: settings.smsIndiaDltConfirmed,
      requireMessagingConsent: settings.requireMessagingConsent,
      messageStart: settings.messageStart,
      messageEnd: settings.messageEnd,
      sendDays: Array.isArray(settings.sendDays) ? (settings.sendDays as number[]) : [1, 2, 3, 4, 5],
      maxMessagesPerLeadPerDay: settings.maxMessagesPerLeadPerDay,
      maxMessagesPerDay: settings.maxMessagesPerDay,
    },
    lead,
    channel: f.channel,
    purpose: 'OPT_OUT_CONFIRMATION',
    body: OPT_OUT_CONFIRMATION,
    to: f.from,
    idempotencyKey: `optout:${tenantId}:${f.messageId}`,
  });
  if (result.status === 'refused' && result.kind === 'OPT_OUT') return; // the provider already blocked the number: expected after a STOP
  if (result.status !== 'sent') logger.info('[AI Rep] opt-out confirmation not sent', { status: result.status });
}

// ---------------------------------------------------------------------------------------------------------------------
// Delivery updates
// ---------------------------------------------------------------------------------------------------------------------

const ALLOWED_FROM: Record<string, string[]> = {
  QUEUED: ['ATTEMPTING'],
  SENT: ['ATTEMPTING', 'QUEUED'],
  DELIVERED: ['ATTEMPTING', 'QUEUED', 'SENT'],
  READ: ['ATTEMPTING', 'QUEUED', 'SENT', 'DELIVERED'],
  FAILED: ['ATTEMPTING', 'QUEUED', 'SENT'],
};

/** The message a status callback is about: by the row id in our callback address, else by the provider's id. Never across tenants. */
export async function findStatusMessage(fields: FormFields, rowId: string | undefined) {
  const sid = first(fields, 'MessageSid') || first(fields, 'SmsSid');
  if (!SID.test(sid)) return null;
  if (rowId && /^[0-9a-f-]{36}$/i.test(rowId)) {
    const byId = await prisma.aiRepMessage.findFirst({ where: { id: rowId, direction: 'OUTBOUND' } });
    if (byId && (!byId.providerSid || byId.providerSid === sid)) return byId;
    return null;
  }
  return prisma.aiRepMessage.findFirst({ where: { providerSid: sid, direction: 'OUTBOUND' } });
}

/**
 * Applies one status update. Idempotent and order-proof: a status only moves a message forward (a late "sent" after
 * "delivered" changes nothing, a repeated callback changes nothing), and the effects of a failure or a delivery
 * happen only for the update that really changed the row.
 */
export async function applyStatus(message: StatusTarget, fields: FormFields, now: Date = new Date()): Promise<{ changed: boolean }> {
  const codeText = first(fields, 'ErrorCode');
  return applyStatusUpdate(
    message,
    { sid: first(fields, 'MessageSid') || first(fields, 'SmsSid'), status: first(fields, 'MessageStatus') || first(fields, 'SmsStatus'), errorCode: /^\d{1,9}$/.test(codeText) ? Number(codeText) : undefined },
    now,
  );
}

export type StatusTarget = { id: string; tenantId: string; providerSid: string | null; channel: string; toNumber: string; leadId: string | null; enrollmentId: string | null };

/** One delivery update in provider-neutral form (`status` is the provider's word: sent, delivered, read, failed ...). */
export async function applyStatusUpdate(message: StatusTarget, update: { sid: string; status: string; errorCode?: number }, now: Date = new Date(), provider: 'TWILIO' | 'META' = 'TWILIO'): Promise<{ changed: boolean }> {
  const sid = update.sid;
  const next = mapProviderStatus(update.status);
  const code = update.errorCode;
  let changed = 0;
  try {
    const r = await prisma.aiRepMessage.updateMany({
      where: { id: message.id, tenantId: message.tenantId, status: { in: ALLOWED_FROM[next] }, OR: [{ providerSid: null }, { providerSid: sid }] },
      data: { status: next, startUnconfirmed: false, ...(message.providerSid ? {} : { providerSid: sid }), ...(next === 'FAILED' ? { errorCode: code !== undefined ? String(code) : 'FAILED' } : {}) },
    });
    changed = r.count;
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return { changed: false }; // that provider id already belongs to another row
    throw error;
  }
  if (!changed) return { changed: false };
  const channel = message.channel as MessagingChannel;
  if (next === 'FAILED') {
    await handleDeliveryFailure({ tenantId: message.tenantId, channel, toNumber: message.toNumber }, code, now, provider);
    if (message.leadId && message.enrollmentId) {
      const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { id: message.enrollmentId, tenantId: message.tenantId } });
      if (enrollment) await logEvent(enrollment, 'MESSAGE_FAILED', `A ${label(channel)} message could not be delivered${code ? ` (error ${code})` : ''}`, { channel, metadata: { messageId: message.id, errorCode: code ?? null } });
    }
  } else if (next !== 'QUEUED') {
    await recordMessagingSuccess(message.tenantId, channel);
  }
  return { changed: true };
}
