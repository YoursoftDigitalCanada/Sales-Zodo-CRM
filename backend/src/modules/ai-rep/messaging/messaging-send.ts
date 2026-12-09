// The one way a WhatsApp or SMS leaves the CRM. Order of work:
//   1. the guard (checkMessage) says go;
//   2. the worker's lease is confirmed (when the send belongs to an enrollment);
//   3. the ATTEMPT is recorded in AiRepMessage BEFORE the provider is called (unique key: the same step or answer
//      can never be attempted twice, and the per-lead daily maximum is enforced on the rows, atomically);
//   4. the lease is confirmed again, immediately before the provider call;
//   5. the provider is called with an idempotency token and a status callback that names the row;
//   6. the answer is recorded. A lost answer (timeout, 5xx, crash) leaves the row in ATTEMPTING: it is reconciled by
//      the status callback or a lookup and the message is NEVER sent a second time.

import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { recordUsage } from '../../ai-agent/agent-limits';
import { assertLease } from '../ai-rep.lease';
import { checkMessage, lastInboundAt, lastInboundFromNumber, manualCapPerLead, MAX_TESTS_PER_HOUR, MessageGuardLead, MessageGuardResult, MessageGuardSettings, MessagePurpose, planMessagesToday } from '../ai-rep.message-guard';
import { nextWindowStart } from '../ai-rep.guard';
import { getMessagingCreds, messagingWebhookUrls, MessagingChannel, recordMessagingSuccess } from './messaging-connection';
import { handleAccountError, handleTransientError, mapProviderStatus, numberIsBad, suppressLeadNumbers, suppressNumber } from './messaging-health';
import { sendSms, sendWhatsAppTemplate, sendWhatsAppText, TwilioError, SentMessage } from './twilio-messaging';
import { getMetaCreds, MetaCreds, whatsappProviderOf } from './meta-connection';
import { META_BAD_NUMBER_CODES, MetaError, sendMetaTemplate, sendMetaText } from './meta-whatsapp';

const metaNumberIsBad = (code: number | undefined): boolean => code !== undefined && META_BAD_NUMBER_CODES.has(code);

const MINUTE = 60_000;
const ERROR_RETRY_MINUTES = 15;
const RATE_RETRY_MINUTES = 5;
/** The error code of a row closed after an hour without a trace at the provider: it may have been sent, so it keeps its key. */
export const UNCONFIRMED = 'UNCONFIRMED';

export type SentRow = Prisma.AiRepMessageGetPayload<Record<string, never>>;

export interface SendParams {
  tenantId: string;
  settings: MessageGuardSettings;
  /** null for a test to the owner's own number. */
  lead: MessageGuardLead | null;
  /** The enrollment this send belongs to: its lease is checked before the attempt and again before the provider call. */
  enrollment?: { id: string; tenantId: string; leadId: string } | null;
  channel: MessagingChannel;
  purpose: MessagePurpose;
  /** Text of a free-form message, or the rendered text of a template (stored for the conversation view). */
  body: string;
  template?: { id: string; contentSid: string; variables: string[] };
  /** TEST / OPT_OUT_CONFIRMATION: the number to write to. */
  to?: string;
  /** Numbers the provider already refused in this step: never chosen again. */
  excludeNumbers?: string[];
  /** Unique per intended message: a repeat of the same key never sends again. */
  idempotencyKey: string;
  sentByUserId?: string | null;
  now?: Date;
}

export type SendResult =
  | { status: 'sent'; message: SentRow }
  /** The provider may have taken it: the message is not repeated; its fate is settled by callback or lookup. */
  | { status: 'unconfirmed'; message: SentRow }
  /** This key was already used: nothing was sent now. */
  | { status: 'duplicate'; message: SentRow }
  | { status: 'not_now'; retryAt: Date }
  | { status: 'skip'; reason: string }
  | { status: 'block'; reason: string; outcome?: string }
  /** The provider refused this message: about this number, this message or the window; never about the channel. */
  | { status: 'refused'; kind: 'NUMBER' | 'OPT_OUT' | 'MESSAGE' | 'WINDOW'; reason: string; code?: number; /** the number the provider refused */ to?: string }
  /** A provider or account error: handled (counted, noticed); try again at retryAt. */
  | { status: 'error'; reason: string; retryAt: Date };

/**
 * Did a message really go out, or may it have (confirmed, unconfirmed, or a repeat of one of those)? The ONLY results
 * that finish a step or an answer. A repeat of a key counts only when the earlier message is live: sent, in flight,
 * or closed as unconfirmed; one the provider refused has given up its key and is never what a repeat finds.
 */
export function wentOut(result: SendResult): result is Extract<SendResult, { status: 'sent' | 'unconfirmed' | 'duplicate' }> {
  if (result.status === 'sent' || result.status === 'unconfirmed') return true;
  if (result.status === 'duplicate') return result.message.status !== 'FAILED' || result.message.errorCode === UNCONFIRMED;
  return false;
}

const toGuardOutcome = (g: Exclude<MessageGuardResult, { ok: true }>): SendResult => {
  if ('retryAt' in g) return { status: 'not_now', retryAt: g.retryAt };
  if ('skip' in g) return { status: 'skip', reason: g.reason };
  return { status: 'block', reason: g.reason, outcome: g.outcome };
};

const countsAgainstTenant = (purpose: MessagePurpose) => purpose === 'PLAN' || purpose === 'ANSWER' || purpose === 'MANUAL';

async function releaseSlot(tenantId: string, purpose: MessagePurpose): Promise<void> {
  if (!countsAgainstTenant(purpose)) return;
  try {
    await recordUsage('messages', `ai-rep:${tenantId}`, -1);
  } catch (error) {
    logger.warn('[AI Rep] could not release a message slot', { error: (error as Error).message });
  }
}

export function statusCallbackUrl(rowId: string): string | undefined {
  const url = messagingWebhookUrls().status;
  return url ? `${url}?m=${encodeURIComponent(rowId)}` : undefined;
}

/** Writes the message into the existing communication history so existing reports include it. Best effort. */
export async function writeCommunicationLog(row: { tenantId: string; leadId: string | null; channel: string; direction: string; body: string; toNumber: string; fromNumber: string }): Promise<void> {
  try {
    await prisma.communicationLog.create({
      data: {
        tenantId: row.tenantId,
        leadId: row.leadId,
        type: row.channel === 'SMS' ? 'SMS' : 'TEXT_MESSAGE',
        direction: row.direction === 'INBOUND' ? 'INBOUND' : 'OUTBOUND',
        subject: row.channel === 'SMS' ? 'SMS' : 'WhatsApp',
        content: row.body.slice(0, 5000),
        to: row.direction === 'INBOUND' ? row.fromNumber : row.toNumber,
      },
    });
  } catch (error) {
    logger.warn('[AI Rep] communication log write failed', { error: (error as Error).message });
  }
}

export async function sendGuarded(p: SendParams): Promise<SendResult> {
  const now = p.now ?? new Date();
  const { tenantId, channel, purpose } = p;

  // 1. Guard.
  const guard = await checkMessage(p.settings, tenantId, p.lead, { channel, purpose, body: p.body, template: Boolean(p.template), to: p.to, exclude: p.excludeNumbers }, now);
  if (!guard.ok) return toGuardOutcome(guard);

  // 2. Lease (the guard may have taken a daily slot: it is given back on every path that does not send).
  try {
    if (p.enrollment) await assertLease(p.enrollment as never);
  } catch (error) {
    await releaseSlot(tenantId, purpose);
    throw error;
  }

  // WhatsApp goes through the provider the tenant chose (its own Twilio account, or its own Meta account); the rest of
  // the pipeline (attempt row, limits, idempotency, status handling) is the same for both.
  const viaMeta = channel === 'WHATSAPP' && (await whatsappProviderOf(tenantId)) === 'META';
  const meta: MetaCreds | null = viaMeta ? await getMetaCreds(tenantId) : null;
  const twilio = viaMeta ? null : await getMessagingCreds(tenantId);
  if (!meta && !twilio) {
    await releaseSlot(tenantId, purpose);
    return { status: 'skip', reason: viaMeta ? 'The Meta WhatsApp credentials are missing' : 'The messaging credentials are missing' };
  }
  const connection = twilio as NonNullable<typeof twilio>;
  const provider = viaMeta ? 'META' : 'TWILIO';
  const from = meta ? meta.displayNumber : channel === 'SMS' ? connection.smsFrom : connection.whatsappFrom;

  // 3. The attempt, recorded before the provider is called. Only a message that was really sent, or may have been,
  // keeps its key and blocks a repeat; a definite refusal frees the key (see closeRow), so the retry sends.
  let row: SentRow | null = null;
  for (let tries = 0; tries < 2 && !row; tries++) {
    try {
      row = await prisma.aiRepMessage.create({
        data: {
          tenantId,
          leadId: p.lead?.id ?? null,
          enrollmentId: p.enrollment?.id ?? null,
          channel,
          direction: 'OUTBOUND',
          sentBy: purpose === 'MANUAL' ? 'USER' : 'AI',
          kind: purpose,
          body: p.body,
          templateId: p.template?.id ?? null,
          idempotencyKey: p.idempotencyKey,
          status: 'ATTEMPTING',
          provider: viaMeta ? 'META' : 'TWILIO',
          fromNumber: from ?? connection?.messagingServiceSid ?? '',
          toNumber: guard.to,
          sentByUserId: p.sentByUserId ?? null,
        },
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') {
        const existing = await prisma.aiRepMessage.findFirst({ where: { tenantId, idempotencyKey: p.idempotencyKey } });
        if (existing && existing.status === 'FAILED' && existing.errorCode !== UNCONFIRMED) {
          // A refused message that still holds its key (written before keys were freed): nothing was sent, free it and try again.
          await prisma.aiRepMessage.updateMany({ where: { id: existing.id, tenantId, status: 'FAILED', idempotencyKey: p.idempotencyKey }, data: { idempotencyKey: null } });
          continue;
        }
        await releaseSlot(tenantId, purpose);
        if (existing) return { status: 'duplicate', message: existing };
        throw error;
      }
      await releaseSlot(tenantId, purpose);
      throw error;
    }
  }
  if (!row) {
    await releaseSlot(tenantId, purpose);
    throw new Error('Could not record the message attempt');
  }

  // The per-lead daily maximum on the rows themselves: a run that finds the day already full (counting its own
  // attempt, and any other run's at the same moment) withdraws. Two runs at once can both withdraw, never both send past it.
  if (purpose === 'PLAN' && p.lead) {
    const used = await planMessagesToday(tenantId, p.lead.id, guard.timeZone, now);
    if (used > p.settings.maxMessagesPerLeadPerDay) {
      await prisma.aiRepMessage.deleteMany({ where: { id: row.id, tenantId, status: 'ATTEMPTING', providerSid: null } });
      await releaseSlot(tenantId, purpose);
      return { status: 'not_now', retryAt: nextWindowStart({ sendDays: p.settings.sendDays, quietStart: p.settings.messageStart }, guard.timeZone, now) };
    }
  }

  // A person's own messages: the same rule with their own hard cap (the pre-check in the guard can be passed by two at once).
  if (purpose === 'MANUAL' && p.lead) {
    const used = await planMessagesToday(tenantId, p.lead.id, guard.timeZone, now, 'MANUAL');
    const cap = manualCapPerLead(p.settings);
    if (used > cap) {
      await prisma.aiRepMessage.deleteMany({ where: { id: row.id, tenantId, status: 'ATTEMPTING', providerSid: null } });
      await releaseSlot(tenantId, purpose);
      return { status: 'skip', reason: `The limit of ${cap} messages a day to one lead has been reached. Try again tomorrow.` };
    }
  }

  // Test messages: at most 5 an hour per tenant. The attempt row is already written, so this count includes it and
  // every attempt made at the same moment: ten at once can all withdraw, but never more than five can send.
  if (purpose === 'TEST') {
    const used = await prisma.aiRepMessage.count({ where: { tenantId, kind: 'TEST', createdAt: { gte: new Date(now.getTime() - 60 * MINUTE) } } });
    if (used > MAX_TESTS_PER_HOUR) {
      await prisma.aiRepMessage.deleteMany({ where: { id: row.id, tenantId, status: 'ATTEMPTING', providerSid: null } });
      return { status: 'block', reason: `At most ${MAX_TESTS_PER_HOUR} test messages an hour. Try again later.` };
    }
  }

  // 4. Lease again, right before the provider call.
  try {
    if (p.enrollment) await assertLease(p.enrollment as never);
  } catch (error) {
    // Nothing was sent: the attempt is withdrawn so the run that holds the lease can make its own.
    await prisma.aiRepMessage.deleteMany({ where: { id: row.id, tenantId, status: 'ATTEMPTING', providerSid: null } });
    await releaseSlot(tenantId, purpose);
    throw error;
  }

  // 5. The provider.
  let sent: SentMessage;
  const callback = statusCallbackUrl(row.id);
  try {
    if (meta) {
      const lastIn = p.lead ? await lastInboundAt(tenantId, p.lead.id, 'WHATSAPP') : purpose === 'OPT_OUT_CONFIRMATION' ? await lastInboundFromNumber(tenantId, 'WHATSAPP', guard.to) : null;
      if (p.template) {
        const row = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { id: p.template.id, tenantId } });
        // Only an approved template of the Meta account can go out: anything else is a template problem, nothing is sent.
        if (!row || row.provider !== 'META' || row.providerStatus !== 'APPROVED') {
          throw new MetaError('This template is not an approved Meta template. Sync the templates and choose an approved one.', 'MESSAGE', undefined, undefined, true);
        }
        sent = await sendMetaTemplate(meta.auth, { phoneNumberId: meta.phoneNumberId, to: guard.to, name: row.name, language: row.language, variables: p.template.variables });
      } else {
        sent = await sendMetaText(meta.auth, { phoneNumberId: meta.phoneNumberId, to: guard.to, body: p.body, lastInboundAt: lastIn, now });
      }
    } else if (channel === 'SMS') {
      sent = await sendSms(connection.creds, {
        to: guard.to,
        body: p.body,
        from: connection.smsFrom,
        messagingServiceSid: connection.messagingServiceSid,
        statusCallback: callback,
        idempotencyKey: p.idempotencyKey,
      });
    } else if (p.template) {
      sent = await sendWhatsAppTemplate(connection.creds, {
        from: connection.whatsappFrom as string,
        to: guard.to,
        contentSid: p.template.contentSid,
        variables: p.template.variables,
        statusCallback: callback,
        idempotencyKey: p.idempotencyKey,
      });
    } else {
      sent = await sendWhatsAppText(connection.creds, {
        from: connection.whatsappFrom as string,
        to: guard.to,
        body: p.body,
        statusCallback: callback,
        idempotencyKey: p.idempotencyKey,
        // The window is opened by the lead's own message: found by the lead, or (a sender that matches no lead, whose
        // STOP is being confirmed) by the number that wrote.
        lastInboundAt: p.lead ? await lastInboundAt(tenantId, p.lead.id, 'WHATSAPP') : purpose === 'OPT_OUT_CONFIRMATION' ? await lastInboundFromNumber(tenantId, 'WHATSAPP', guard.to) : null,
        now,
      });
    }
  } catch (error) {
    return failedSend(p, row, guard.to, error, now, provider);
  }

  // 6. Recorded. Conditional: a status callback may already have attached the id (and a later status).
  const firstStatus = mapProviderStatus(sent.status);
  await prisma.aiRepMessage.updateMany({
    where: { id: row.id, tenantId, status: 'ATTEMPTING', providerSid: null },
    data: { providerSid: sent.sid, status: firstStatus === 'FAILED' ? 'FAILED' : firstStatus, startUnconfirmed: false },
  });
  await recordMessagingSuccess(tenantId, channel);
  await writeCommunicationLog(row);
  const fresh = (await prisma.aiRepMessage.findFirst({ where: { id: row.id, tenantId } })) ?? row;
  return { status: 'sent', message: fresh };
}

/**
 * A definite refusal: nothing was sent. The row stays as the record (FAILED, with the provider's code) but gives up its
 * idempotency key, so the same step or the same click can really send later. Only a sent or unconfirmed message blocks a repeat.
 */
async function closeRow(row: SentRow, errorCode: string | undefined): Promise<void> {
  await prisma.aiRepMessage.updateMany({
    where: { id: row.id, tenantId: row.tenantId, status: 'ATTEMPTING', providerSid: null },
    data: { status: 'FAILED', errorCode: errorCode ?? null, startUnconfirmed: false, idempotencyKey: null },
  });
}

async function failedSend(p: SendParams, row: SentRow, to: string, error: unknown, now: Date, provider: 'TWILIO' | 'META'): Promise<SendResult> {
  const { tenantId, channel, purpose } = p;
  if (!(error instanceof TwilioError)) {
    // Not a provider answer (a bug): the outcome is unknown, so it is treated as one.
    logger.warn('[AI Rep] unexpected error while sending a message', { messageId: row.id, error: (error as Error)?.message });
    await prisma.aiRepMessage.updateMany({ where: { id: row.id, tenantId, status: 'ATTEMPTING' }, data: { startUnconfirmed: true } });
    return { status: 'unconfirmed', message: row };
  }
  const code = error.code;

  if (!error.definite) {
    // The provider may have taken the request. The row stays; no second message is ever sent for this key.
    await prisma.aiRepMessage.updateMany({ where: { id: row.id, tenantId, status: 'ATTEMPTING', providerSid: null }, data: { startUnconfirmed: true } });
    // A timeout or 5xx is not a set-up error: it counts toward a pause only as a long run (see handleTransientError).
    await handleTransientError(tenantId, channel, error.message, now);
    return { status: 'unconfirmed', message: row };
  }

  // A definite refusal: nothing was sent.
  await closeRow(row, code !== undefined ? String(code) : error.kind);
  await releaseSlot(tenantId, purpose);
  switch (error.kind) {
    case 'ACCOUNT': {
      await handleAccountError(tenantId, channel, error.message, now);
      return { status: 'error', reason: error.message, retryAt: new Date(now.getTime() + ERROR_RETRY_MINUTES * MINUTE) };
    }
    case 'RATE':
      return { status: 'error', reason: 'The messaging provider asked us to slow down', retryAt: new Date(now.getTime() + RATE_RETRY_MINUTES * MINUTE) };
    case 'OPT_OUT':
      await suppressLeadNumbers(tenantId, channel, p.lead, to, provider === 'META' ? `meta:${code ?? 131050}` : 'twilio:21610');
      return { status: 'refused', kind: 'OPT_OUT', reason: 'The provider says this number has opted out', code, to };
    case 'NUMBER':
      if (provider === 'META' ? metaNumberIsBad(code) : numberIsBad(code)) await suppressNumber(tenantId, channel, to, 'WRONG_NUMBER', `${provider === 'META' ? 'meta' : 'twilio'}:${code}`);
      return { status: 'refused', kind: 'NUMBER', reason: error.message, code, to };
    case 'WINDOW':
      return { status: 'refused', kind: 'WINDOW', reason: error.message, code, to };
    default:
      return { status: 'refused', kind: 'MESSAGE', reason: error.message, code, to };
  }
}
