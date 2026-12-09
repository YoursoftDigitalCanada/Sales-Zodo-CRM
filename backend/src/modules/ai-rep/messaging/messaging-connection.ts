// The tenant's Twilio messaging set-up: the account (its own, or the server's), the SMS and WhatsApp sender
// numbers, and each channel's health. The auth token is stored encrypted with the same helper as the voice
// connection (common/utils/secret-crypto) and is never returned by any API or written to a log.

import { prisma } from '../../../config/database';
import { config } from '../../../config';
import { BadRequestError } from '../../../common/errors/HttpErrors';
import { decryptSecret, encryptSecret } from '../../../common/utils/secret-crypto';
import { agentConfig } from '../../ai-agent/agent-config';
import { NOTICE_MIN_GAP_MS } from '../voice/voice-connection';
import { toE164 } from '../voice/phone';
import { cleanProviderText } from '../ai-rep.text';
import { TwilioCreds } from './twilio-messaging';

export type MessagingChannel = 'SMS' | 'WHATSAPP';
/** Account-level errors in a row that pause a channel for the tenant. */
export const MESSAGING_MAX_FAILURES = 3;

const SID_ACCOUNT = /^AC[0-9a-fA-F]{32}$/;
const SID_SERVICE = /^MG[0-9a-fA-F]{32}$/;

export interface MessagingConnectionInput {
  accountSid?: string | null;
  /** Omit to keep the stored token. */
  authToken?: string;
  smsFrom?: string | null;
  whatsappFrom?: string | null;
  messagingServiceSid?: string | null;
}

const failureField = (c: MessagingChannel) => (c === 'SMS' ? 'smsFailureCount' : 'whatsappFailureCount');
const noticeField = (c: MessagingChannel, kind: 'paused' | 'resumed') =>
  c === 'SMS' ? (kind === 'paused' ? 'smsPausedNotifiedAt' : 'smsResumedNotifiedAt') : kind === 'paused' ? 'whatsappPausedNotifiedAt' : 'whatsappResumedNotifiedAt';

/** The public address Twilio calls (built from the configured public API origin, never from a request's host). */
export function messagingWebhookUrls(): { inbound: string | null; status: string | null } {
  const base = agentConfig.publicApiBase;
  if (!base) return { inbound: null, status: null };
  const root = `${base.replace(/\/+$/, '')}/api/${config.app.apiVersion}/public/twilio/messaging`;
  return { inbound: `${root}/inbound`, status: `${root}/status` };
}

/** The server's own Twilio account (used when the tenant has no token of its own). */
function serverCreds(): TwilioCreds | null {
  const { accountSid, authToken } = config.twilio;
  return accountSid && authToken ? { accountSid, authToken } : null;
}

/** What the API may show: no token, only whether one is set. */
export async function getMessagingStatus(tenantId: string) {
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  const urls = messagingWebhookUrls();
  if (!row) return { connected: false as const, webhookUrls: urls };
  return {
    connected: true as const,
    accountSid: row.accountSid,
    hasAuthToken: Boolean(row.authTokenEncrypted),
    usesServerAccount: !row.authTokenEncrypted,
    serverAccountAvailable: Boolean(serverCreds()),
    smsFrom: row.smsFrom,
    whatsappFrom: row.whatsappFrom,
    messagingServiceSid: row.messagingServiceSid,
    sms: { paused: row.smsFailureCount >= MESSAGING_MAX_FAILURES, failureCount: row.smsFailureCount },
    whatsapp: { paused: row.whatsappFailureCount >= MESSAGING_MAX_FAILURES, failureCount: row.whatsappFailureCount },
    lastError: row.lastError ? cleanProviderText(row.lastError, 300) : null,
    lastOkAt: row.lastOkAt,
    webhookUrls: urls,
  };
}

function cleanNumber(value: string | null | undefined, field: string): string | null | undefined {
  if (value === undefined) return undefined;
  const raw = (value ?? '').trim().replace(/^whatsapp:/i, '');
  if (!raw) return null;
  if (!raw.startsWith('+')) throw new BadRequestError(`${field}: write the number with its country code, starting with +`);
  const e164 = toE164(raw);
  if (!e164) throw new BadRequestError(`${field}: this is not a valid phone number`);
  return e164;
}

export async function saveMessagingConnection(tenantId: string, input: MessagingConnectionInput) {
  const existing = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  const accountSid = input.accountSid === undefined ? undefined : (input.accountSid ?? '').trim() || null;
  if (accountSid && !SID_ACCOUNT.test(accountSid)) throw new BadRequestError('accountSid: an account id starts with AC and has 34 characters');
  const service = input.messagingServiceSid === undefined ? undefined : (input.messagingServiceSid ?? '').trim() || null;
  if (service && !SID_SERVICE.test(service)) throw new BadRequestError('messagingServiceSid: a messaging service id starts with MG and has 34 characters');
  const smsFrom = cleanNumber(input.smsFrom, 'smsFrom');
  const whatsappFrom = cleanNumber(input.whatsappFrom, 'whatsappFrom');
  const authToken = input.authToken?.trim();
  // Removing the account id removes the token stored with it (a token is only usable with its id): the connection
  // then uses the server's own account, and the status says so.
  const clearToken = input.accountSid !== undefined && !accountSid && !authToken && Boolean(existing?.authTokenEncrypted);

  const effectiveSid = accountSid === undefined ? existing?.accountSid ?? null : accountSid;
  const hasToken = Boolean(authToken) || (Boolean(existing?.authTokenEncrypted) && !clearToken);
  if (effectiveSid && !hasToken) throw new BadRequestError('authToken: needed together with the account id');
  if (!effectiveSid && authToken) throw new BadRequestError('accountSid: needed together with the auth token');
  const finalSms = smsFrom === undefined ? existing?.smsFrom ?? null : smsFrom;
  const finalService = service === undefined ? existing?.messagingServiceSid ?? null : service;
  const finalWhatsapp = whatsappFrom === undefined ? existing?.whatsappFrom ?? null : whatsappFrom;
  if (!existing && !finalSms && !finalService && !finalWhatsapp) throw new BadRequestError('Give at least one sender: an SMS number, a messaging service or a WhatsApp number.');

  const credentialsChanged = Boolean(authToken) || clearToken || (accountSid !== undefined && accountSid !== existing?.accountSid);
  const data = {
    ...(accountSid !== undefined ? { accountSid } : {}),
    ...(authToken ? { authTokenEncrypted: encryptSecret(authToken) } : clearToken ? { authTokenEncrypted: null } : {}),
    ...(smsFrom !== undefined ? { smsFrom } : {}),
    ...(whatsappFrom !== undefined ? { whatsappFrom } : {}),
    ...(service !== undefined ? { messagingServiceSid: service } : {}),
    // New credentials or numbers start clean.
    ...(credentialsChanged ? { smsFailureCount: 0, whatsappFailureCount: 0, lastError: null } : {}),
  };
  try {
    await prisma.aiRepMessagingConnection.upsert({
      where: { tenantId },
      create: {
        tenantId,
        accountSid: accountSid ?? null,
        authTokenEncrypted: authToken ? encryptSecret(authToken) : null,
        smsFrom: smsFrom ?? null,
        whatsappFrom: whatsappFrom ?? null,
        messagingServiceSid: service ?? null,
      },
      update: data,
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') throw new BadRequestError('That sender number is already used by another account.');
    throw error;
  }
  return getMessagingStatus(tenantId);
}

export async function removeMessagingConnection(tenantId: string) {
  await prisma.aiRepMessagingConnection.deleteMany({ where: { tenantId } });
  // Nothing can be sent without a connection.
  await prisma.aiRepSettings.updateMany({ where: { tenantId, OR: [{ smsEnabled: true }, { whatsappEnabled: true }] }, data: { smsEnabled: false, whatsappEnabled: false } });
}

/** The credentials for a tenant that has a connection row: its own token, else the server's account. */
export async function getMessagingCreds(tenantId: string): Promise<{ creds: TwilioCreds; smsFrom: string | null; whatsappFrom: string | null; messagingServiceSid: string | null } | null> {
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  if (!row) return null;
  let creds: TwilioCreds | null = null;
  if (row.authTokenEncrypted && row.accountSid) {
    const token = decryptSecret(row.authTokenEncrypted);
    if (token) creds = { accountSid: row.accountSid, authToken: token };
  } else {
    creds = serverCreds();
  }
  if (!creds) return null;
  return { creds, smsFrom: row.smsFrom, whatsappFrom: row.whatsappFrom, messagingServiceSid: row.messagingServiceSid };
}

/** The auth token that signs this tenant's webhooks ('' when there is none). */
export async function getSigningToken(tenantId: string): Promise<string> {
  return (await getMessagingCreds(tenantId))?.creds.authToken ?? '';
}

/** The tenant whose connection owns this sender number for this channel (numbers are unique across tenants). */
export async function tenantBySender(number: string, channel: MessagingChannel): Promise<string | null> {
  const row = await prisma.aiRepMessagingConnection.findFirst({
    where: channel === 'SMS' ? { smsFrom: number } : { whatsappFrom: number },
    select: { tenantId: true },
  });
  return row?.tenantId ?? null;
}

/** Connected, a sender for the channel, and fewer than 3 account-level errors in a row. */
export async function channelReady(tenantId: string, channel: MessagingChannel): Promise<{ ok: true } | { ok: false; reason: string; paused?: boolean }> {
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  if (!row) return { ok: false, reason: 'The messaging connection is not set up' };
  if (channel === 'SMS' ? !row.smsFrom && !row.messagingServiceSid : !row.whatsappFrom) return { ok: false, reason: `No ${channel === 'SMS' ? 'SMS' : 'WhatsApp'} sender number is set up` };
  if (!(await getMessagingCreds(tenantId))) return { ok: false, reason: 'The messaging credentials are missing' };
  if ((channel === 'SMS' ? row.smsFailureCount : row.whatsappFailureCount) >= MESSAGING_MAX_FAILURES) {
    return { ok: false, reason: `${channel === 'SMS' ? 'SMS' : 'WhatsApp'} is paused after repeated provider errors`, paused: true };
  }
  return { ok: true };
}

export async function recordMessagingSuccess(tenantId: string, channel: MessagingChannel): Promise<void> {
  await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId }, data: { [failureField(channel)]: 0, lastError: null, lastOkAt: new Date() } });
}

/** Counts one account-level error for the channel; returns the new count. */
export async function recordMessagingFailure(tenantId: string, channel: MessagingChannel, message: string): Promise<number> {
  const updated = await prisma.aiRepMessagingConnection.updateMany({
    where: { tenantId },
    data: { [failureField(channel)]: { increment: 1 }, lastError: cleanProviderText(message, 300) },
  });
  if (!updated.count) return 0;
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  return row ? row[failureField(channel)] : 0;
}

/**
 * Claims the right to tell the owner that a channel paused or resumed: at most one notice of each kind per
 * channel per 6 hours per tenant (the same rule and gap as the calling connection's claimOwnerNotice). Atomic.
 */
export async function claimMessagingNotice(tenantId: string, channel: MessagingChannel, kind: 'paused' | 'resumed', now: Date = new Date()): Promise<boolean> {
  const field = noticeField(channel, kind);
  const cutoff = new Date(now.getTime() - NOTICE_MIN_GAP_MS);
  const claim = await prisma.aiRepMessagingConnection.updateMany({
    where: { tenantId, OR: [{ [field]: null }, { [field]: { lte: cutoff } }] },
    data: { [field]: now },
  });
  return claim.count > 0;
}
