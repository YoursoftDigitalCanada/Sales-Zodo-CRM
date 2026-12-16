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
import { getMetaCreds } from './meta-connection';
import { accountOwnsMessagingService, accountOwnsNumber, accountOwnsWhatsAppSender, checkAccount, TwilioCreds, TwilioError } from './twilio-messaging';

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

/** The tenants allowed to use the server's own Twilio account: AI_REP_SERVER_TWILIO_TENANT_IDS (comma-separated, empty by default). */
export function serverAccountTenantIds(): string[] {
  return (process.env.AI_REP_SERVER_TWILIO_TENANT_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
}
export const mayUseServerAccount = (tenantId: string): boolean => serverAccountTenantIds().includes(tenantId);

/** The server's own Twilio account: only for a tenant listed in AI_REP_SERVER_TWILIO_TENANT_IDS. Every other tenant needs its own. */
function serverCreds(tenantId: string): TwilioCreds | null {
  if (!mayUseServerAccount(tenantId)) return null;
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
    // What is really used: the server's account only for a listed tenant without its own token, and only if the server has one.
    usesServerAccount: !(row.authTokenEncrypted && row.accountSid) && Boolean(serverCreds(tenantId)),
    serverAccountAvailable: Boolean(serverCreds(tenantId)),
    smsFrom: row.smsFrom,
    whatsappFrom: row.whatsappFrom,
    messagingServiceSid: row.messagingServiceSid,
    whatsappProvider: (row.whatsappProvider === 'META' ? 'META' : 'TWILIO') as 'TWILIO' | 'META',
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

export interface SaveOptions {
  /** Called with the account to be used and the senders that are new or changed (or all, when the account changed); throws to refuse the save. */
  verify?: (creds: TwilioCreds, senders: { smsFrom?: string | null; whatsappFrom?: string | null; messagingServiceSid?: string | null }) => Promise<void>;
}

export async function saveMessagingConnection(tenantId: string, input: MessagingConnectionInput, options: SaveOptions = {}) {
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
  if (accountSid && accountSid !== existing?.accountSid && !authToken) throw new BadRequestError('authToken: enter the auth token of this account');

  const finalSms = smsFrom === undefined ? existing?.smsFrom ?? null : smsFrom;
  const finalService = service === undefined ? existing?.messagingServiceSid ?? null : service;
  const finalWhatsapp = whatsappFrom === undefined ? existing?.whatsappFrom ?? null : whatsappFrom;
  // The account comes first on the settings page, its numbers after it: an own account may be saved without a sender.
  const ownAccountEntered = Boolean(effectiveSid && authToken);
  if (!existing && !ownAccountEntered && !finalSms && !finalService && !finalWhatsapp) throw new BadRequestError('Give at least one sender: an SMS number, a messaging service or a WhatsApp number.');
  // The server's own account is for the tenants listed in AI_REP_SERVER_TWILIO_TENANT_IDS only.
  if (!effectiveSid && !mayUseServerAccount(tenantId)) throw new BadRequestError('accountSid: enter your own Twilio Account SID and auth token (Twilio console, Account info).');

  const credentialsChanged = Boolean(authToken) || clearToken || (accountSid !== undefined && accountSid !== existing?.accountSid);
  if (options.verify) {
    // Every sender that is new or changed must belong to the account that will be used (all of them when the account changed).
    const toCheck = {
      smsFrom: finalSms && (credentialsChanged || finalSms !== existing?.smsFrom) ? finalSms : null,
      whatsappFrom: finalWhatsapp && (credentialsChanged || finalWhatsapp !== existing?.whatsappFrom) ? finalWhatsapp : null,
      messagingServiceSid: finalService && (credentialsChanged || finalService !== existing?.messagingServiceSid) ? finalService : null,
    };
    if (toCheck.smsFrom || toCheck.whatsappFrom || toCheck.messagingServiceSid || ownAccountEntered) {
      let creds: TwilioCreds | null = null;
      if (effectiveSid && authToken) creds = { accountSid: effectiveSid, authToken };
      else if (effectiveSid && existing?.authTokenEncrypted && !clearToken) {
        const token = decryptSecret(existing.authTokenEncrypted);
        if (token) creds = { accountSid: effectiveSid, authToken: token };
      } else creds = serverCreds(tenantId);
      if (!creds) throw new BadRequestError('The Twilio account details are missing, so the senders cannot be checked. Enter the account id and auth token again.');
      await options.verify(creds, toCheck);
    }
  }
  const data = {
    ...(accountSid !== undefined ? { accountSid } : {}),
    ...(authToken ? { authTokenEncrypted: encryptSecret(authToken) } : clearToken ? { authTokenEncrypted: null } : {}),
    ...(smsFrom !== undefined ? { smsFrom } : {}),
    ...(whatsappFrom !== undefined ? { whatsappFrom } : {}),
    ...(service !== undefined ? { messagingServiceSid: service } : {}),
    // New credentials or numbers start clean.
    ...(credentialsChanged ? { smsFailureCount: 0, whatsappFailureCount: 0, lastError: null } : {}),
  };
  // Clearing a sender and switching its channel off is ONE change: never a cleared number with its channel still on.
  const smsGone = !finalSms && !finalService;
  const existingProvider = existing ? (await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { whatsappProvider: true } }))?.whatsappProvider : undefined;
  const waGone = !finalWhatsapp && existingProvider !== 'META';
  try {
    await prisma.$transaction(async (tx) => {
      await tx.aiRepMessagingConnection.upsert({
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
      if (smsGone || waGone) {
        await tx.aiRepSettings.updateMany({
          where: { tenantId, OR: [...(smsGone ? [{ smsEnabled: true }] : []), ...(waGone ? [{ whatsappEnabled: true }] : [])] },
          data: { ...(smsGone ? { smsEnabled: false } : {}), ...(waGone ? { whatsappEnabled: false } : {}) },
        });
      }
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') throw new BadRequestError('That sender number is already used by another account.');
    throw error;
  }
  return getMessagingStatus(tenantId);
}

export async function removeMessagingConnection(tenantId: string) {
  const existing = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { whatsappProvider: true } });
  if (existing?.whatsappProvider === 'META') {
    // WhatsApp runs on the tenant's own Meta account: only the Twilio part (and with it SMS) is removed.
    await prisma.aiRepMessagingConnection.updateMany({
      where: { tenantId },
      data: { accountSid: null, authTokenEncrypted: null, smsFrom: null, whatsappFrom: null, messagingServiceSid: null, smsFailureCount: 0, smsTransientCount: 0, smsTransientSince: null, lastError: null },
    });
    await prisma.aiRepSettings.updateMany({ where: { tenantId, smsEnabled: true }, data: { smsEnabled: false } });
    return;
  }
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
  } else if (!row.authTokenEncrypted) {
    creds = serverCreds(tenantId);
  }
  if (!creds) return null;
  return { creds, smsFrom: row.smsFrom, whatsappFrom: row.whatsappFrom, messagingServiceSid: row.messagingServiceSid };
}

/** The auth token that signs this tenant's webhooks ('' when there is none). */
export async function getSigningToken(tenantId: string): Promise<string> {
  return (await getMessagingCreds(tenantId))?.creds.authToken ?? '';
}

/**
 * The tenant an inbound message belongs to. In order:
 *   1. the connection whose sender number is the number it was sent TO (numbers are unique across tenants);
 *   2. SMS only: the connection of the messaging service that carried it (MessagingServiceSid; unique across tenants);
 *   3. SMS only: the one connection of that Twilio account (AccountSid) that has no sender number of its own and uses
 *      a messaging service, when no other connection of the account has this number.
 * The signature is checked afterwards with the token of the tenant found, so a guess can never be accepted.
 */
export async function tenantBySender(number: string, channel: MessagingChannel, hints: { messagingServiceSid?: string; accountSid?: string } = {}): Promise<string | null> {
  const byNumber = await prisma.aiRepMessagingConnection.findFirst({
    where: channel === 'SMS' ? { smsFrom: number } : { whatsappFrom: number },
    select: { tenantId: true },
  });
  if (byNumber || channel !== 'SMS') return byNumber?.tenantId ?? null;
  const service = (hints.messagingServiceSid || '').trim();
  if (SID_SERVICE.test(service)) {
    const byService = await prisma.aiRepMessagingConnection.findFirst({ where: { messagingServiceSid: service }, select: { tenantId: true } });
    if (byService) return byService.tenantId;
  }
  const account = (hints.accountSid || '').trim();
  if (SID_ACCOUNT.test(account)) {
    const rows = await prisma.aiRepMessagingConnection.findMany({ where: { accountSid: account, smsFrom: null, messagingServiceSid: { not: null } }, select: { tenantId: true }, take: 2 });
    if (rows.length === 1) return rows[0].tenantId;
  }
  return null;
}

/** Refuses (BadRequestError) a sender the account does not own. A set-up the provider cannot confirm is refused too. */
export async function verifySendersOwnership(
  creds: TwilioCreds,
  senders: { smsFrom?: string | null; whatsappFrom?: string | null; messagingServiceSid?: string | null },
): Promise<void> {
  try {
    // With no sender to look up, the account itself is checked, so a wrong id or token is never saved as connected.
    if (!senders.messagingServiceSid && !senders.smsFrom && !senders.whatsappFrom) await checkAccount(creds);
    if (senders.messagingServiceSid && !(await accountOwnsMessagingService(creds, senders.messagingServiceSid))) {
      throw new BadRequestError('messagingServiceSid: this messaging service does not belong to your Twilio account. Use a service from the account whose id you entered.');
    }
    if (senders.smsFrom && !(await accountOwnsNumber(creds, senders.smsFrom))) {
      throw new BadRequestError('smsFrom: this number does not belong to your Twilio account. Use a number you own in Twilio.');
    }
    if (senders.whatsappFrom) {
      if (!(await accountOwnsNumber(creds, senders.whatsappFrom)) && !(await accountOwnsWhatsAppSender(creds, senders.whatsappFrom))) {
        throw new BadRequestError('whatsappFrom: this WhatsApp sender does not belong to your Twilio account. Use a sender registered in your own account.');
      }
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 400) throw error; // already a plain message for the person
    if (error instanceof TwilioError) {
      if (error.kind === 'ACCOUNT') throw new BadRequestError(error.status === 401 || error.status === 403 ? 'Twilio did not accept the account id and auth token.' : `The Twilio account is not usable: ${cleanProviderText(error.message, 160, [creds.authToken, creds.accountSid])}`);
      throw new BadRequestError('Twilio could not be reached, or its answer could not be checked, so the senders could not be verified. Nothing was saved; try again in a moment.');
    }
    throw error;
  }
}

/** Connected, a sender for the channel, and fewer than 3 account-level errors in a row. */
export async function channelReady(tenantId: string, channel: MessagingChannel): Promise<{ ok: true } | { ok: false; reason: string; paused?: boolean }> {
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  if (!row) return { ok: false, reason: 'The messaging connection is not set up' };
  if (channel === 'WHATSAPP' && row.whatsappProvider === 'META') {
    // WhatsApp through the tenant's own Meta account: a verified connection with readable secrets, and not paused.
    const meta = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId }, select: { status: true } });
    if (!meta) return { ok: false, reason: 'The Meta WhatsApp connection is not set up' };
    if (meta.status === 'PROBLEM') return { ok: false, reason: 'The Meta WhatsApp connection has a problem: open Settings, Channels & AI, and run "Test connection"' };
    if (!(await getMetaCreds(tenantId))) return { ok: false, reason: 'The Meta WhatsApp credentials are missing' };
    if (row.whatsappFailureCount >= MESSAGING_MAX_FAILURES) return { ok: false, reason: 'WhatsApp is paused after repeated provider errors', paused: true };
    return { ok: true };
  }
  if (channel === 'SMS' ? !row.smsFrom && !row.messagingServiceSid : !row.whatsappFrom) return { ok: false, reason: `No ${channel === 'SMS' ? 'SMS' : 'WhatsApp'} sender number is set up` };
  if (!(await getMessagingCreds(tenantId))) return { ok: false, reason: 'The messaging credentials are missing' };
  if ((channel === 'SMS' ? row.smsFailureCount : row.whatsappFailureCount) >= MESSAGING_MAX_FAILURES) {
    return { ok: false, reason: `${channel === 'SMS' ? 'SMS' : 'WhatsApp'} is paused after repeated provider errors`, paused: true };
  }
  return { ok: true };
}

export async function recordMessagingSuccess(tenantId: string, channel: MessagingChannel): Promise<void> {
  await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId }, data: { [failureField(channel)]: 0, ...transientReset(channel), lastError: null, lastOkAt: new Date() } });
}

const transientFields = (c: MessagingChannel) =>
  c === 'SMS' ? ({ count: 'smsTransientCount', since: 'smsTransientSince' } as const) : ({ count: 'whatsappTransientCount', since: 'whatsappTransientSince' } as const);
export const transientReset = (c: MessagingChannel) => ({ [transientFields(c).count]: 0, [transientFields(c).since]: null });

/** Timeouts and 5xx in a row (the provider unreachable) that pause a channel: this many, over at least this long. */
export const TRANSIENT_PAUSE_COUNT = 6;
export const TRANSIENT_PAUSE_MIN_MS = 30 * 60_000;

/**
 * Counts one timeout or 5xx. The channel is paused only when the run is long: TRANSIENT_PAUSE_COUNT in a row over at
 * least TRANSIENT_PAUSE_MIN_MS with no success in between (a success resets the run). Returns true when this error
 * paused the channel.
 */
export async function recordTransientFailure(tenantId: string, channel: MessagingChannel, message: string, now: Date = new Date()): Promise<boolean> {
  const f = transientFields(channel);
  const updated = await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId }, data: { [f.count]: { increment: 1 }, lastError: cleanProviderText(message, 300) } });
  if (!updated.count) return false;
  // The run starts at the first error after a success.
  await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId, [f.since]: null }, data: { [f.since]: now } });
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId } });
  if (!row) return false;
  const count = channel === 'SMS' ? row.smsTransientCount : row.whatsappTransientCount;
  const since = channel === 'SMS' ? row.smsTransientSince : row.whatsappTransientSince;
  if (count < TRANSIENT_PAUSE_COUNT || !since || now.getTime() - since.getTime() < TRANSIENT_PAUSE_MIN_MS) return false;
  const paused = await prisma.aiRepMessagingConnection.updateMany({
    where: { tenantId, [failureField(channel)]: { lt: MESSAGING_MAX_FAILURES } },
    data: { [failureField(channel)]: MESSAGING_MAX_FAILURES, ...transientReset(channel) },
  });
  return paused.count > 0;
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
