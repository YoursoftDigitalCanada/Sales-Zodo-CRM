// What a provider error means for the channel and for the lead, and how a paused channel recovers.
// The rule that matters: an account or set-up error (bad credentials, sender not set up, suspended account,
// daily cap) pauses the CHANNEL for the tenant after 3 in a row, with one owner notice per 6 hours, and recovers
// by itself. It is never written onto a lead. Only errors about a specific number touch that lead's number.

import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { classifyDeliveryError, checkAccount, findRecentMessages, TwilioError } from './twilio-messaging';
import { META_BAD_NUMBER_CODES, classifyMetaDeliveryError, findWabaPhoneNumber } from './meta-whatsapp';
import { getMetaCreds, whatsappProviderOf } from './meta-connection';
import {
  claimMessagingNotice,
  getMessagingCreds,
  MESSAGING_MAX_FAILURES,
  MessagingChannel,
  recordMessagingFailure,
  recordTransientFailure,
  transientReset,
} from './messaging-connection';
import { notifyTenantAdmins } from './messaging-notify';
import { leadMessageNumbers, MessageLeadNumbers } from './messaging-lead';
import { cleanProviderText } from '../ai-rep.text';
import { roundRobin } from '../ai-rep.fair';

const MINUTE = 60_000;
export const HEALTH_CHECK_EVERY_MS = 15 * MINUTE;
const RECONCILE_AFTER_MINUTES = 5;
const GIVE_UP_AFTER_MINUTES = 60;
const BATCH = 10;

const label = (c: MessagingChannel) => (c === 'SMS' ? 'SMS' : 'WhatsApp');

/** Error codes that prove THIS number cannot get messages (a bad number, not a hiccup): the number is put on the channel's stop list. */
const BAD_NUMBER_CODES = new Set([21211, 21214, 21217, 21614, 21421, 30005, 30006, 63003, 63024]);
export const numberIsBad = (code: number | undefined): boolean => code !== undefined && BAD_NUMBER_CODES.has(code);

/** Puts a number on a channel's stop list (idempotent). */
export async function suppressNumber(tenantId: string, channel: MessagingChannel, value: string, reason: 'OPT_OUT' | 'WRONG_NUMBER' | 'MANUAL', source: string): Promise<boolean> {
  const { count } = await prisma.aiRepSuppression.createMany({ data: [{ tenantId, channel, value, reason, source }], skipDuplicates: true });
  return count > 0;
}

/**
 * An opt-out by a lead covers ALL of that lead's numbers on the channel (phone and mobile), not only the one that wrote
 * or was refused. Returns true when any number was newly put on the list.
 */
export async function suppressLeadNumbers(tenantId: string, channel: MessagingChannel, lead: MessageLeadNumbers | null | undefined, number: string, source: string): Promise<boolean> {
  const values = [...new Set([number, ...(lead ? leadMessageNumbers(lead) : [])])];
  const { count } = await prisma.aiRepSuppression.createMany({ data: values.map((value) => ({ tenantId, channel, value, reason: 'OPT_OUT', source })), skipDuplicates: true });
  return count > 0;
}

/** One account-level error: counts against the channel; the third in a row pauses it and tells the owners (once per 6 hours). */
export async function handleAccountError(tenantId: string, channel: MessagingChannel, message: string, now: Date = new Date()): Promise<number> {
  const failures = await recordMessagingFailure(tenantId, channel, message);
  if (failures === MESSAGING_MAX_FAILURES && (await claimMessagingNotice(tenantId, channel, 'paused', now))) {
    await notifyTenantAdmins(tenantId, {
      title: `${label(channel)} messages paused`,
      message: `${label(channel)} failed ${failures} times in a row because of a problem with the messaging account or its set-up, so ${label(channel)} messages are paused for now. Other channels continue. The CRM checks the account every 15 minutes and resumes by itself when it answers. Last error: ${cleanProviderText(message, 200)}`,
      type: 'WARNING',
    });
  }
  return failures;
}

/**
 * One timeout or 5xx (the provider could not be reached): it does NOT count as a set-up error. The channel is
 * paused only by a long run (6 in a row over at least 30 minutes), and the owner is told the provider is unreachable.
 */
export async function handleTransientError(tenantId: string, channel: MessagingChannel, message: string, now: Date = new Date()): Promise<boolean> {
  const paused = await recordTransientFailure(tenantId, channel, message, now);
  if (paused && (await claimMessagingNotice(tenantId, channel, 'paused', now))) {
    await notifyTenantAdmins(tenantId, {
      title: `${label(channel)} messages paused`,
      message: `The messaging provider has not answered for more than 30 minutes (several timeouts or server errors in a row), so ${label(channel)} messages are paused for now. This is a problem on the provider's side or in the network, not with your account set-up. Other channels continue. The CRM checks every 15 minutes and resumes by itself when the provider answers. Last error: ${cleanProviderText(message, 200)}`,
      type: 'WARNING',
    });
  }
  return paused;
}

/** What a failed delivery (from a status callback) means. Returns the error kind. */
export async function handleDeliveryFailure(
  row: { tenantId: string; channel: string; toNumber: string },
  errorCode: number | undefined,
  now: Date = new Date(),
  provider: 'TWILIO' | 'META' = 'TWILIO',
): Promise<void> {
  const channel = row.channel as MessagingChannel;
  const meta = provider === 'META';
  const { kind } = meta ? classifyMetaDeliveryError(errorCode) : classifyDeliveryError(errorCode);
  const source = meta ? 'meta' : 'twilio';
  if (kind === 'ACCOUNT') {
    await handleAccountError(row.tenantId, channel, `Delivery failed with error ${errorCode}`, now);
  } else if (kind === 'OPT_OUT') {
    await suppressNumber(row.tenantId, channel, row.toNumber, 'OPT_OUT', meta ? `meta:${errorCode ?? 131050}` : 'twilio:21610');
  } else if (kind === 'NUMBER' && (meta ? errorCode !== undefined && META_BAD_NUMBER_CODES.has(errorCode) : numberIsBad(errorCode))) {
    await suppressNumber(row.tenantId, channel, row.toNumber, 'WRONG_NUMBER', `${source}:${errorCode}`);
  }
}

/**
 * Worker: a channel that is paused is tested with one cheap call at most every 15 minutes per tenant; when the
 * account answers, both counters reset and the owners are told (once per 6 hours). Returns how many tenants recovered.
 */
export async function recoverMessagingChannels(now: Date = new Date(), limit = BATCH): Promise<number> {
  const due = new Date(now.getTime() - HEALTH_CHECK_EVERY_MS);
  const rows = await prisma.aiRepMessagingConnection.findMany({
    where: {
      OR: [{ smsFailureCount: { gte: MESSAGING_MAX_FAILURES } }, { whatsappFailureCount: { gte: MESSAGING_MAX_FAILURES } }],
      AND: [{ OR: [{ lastHealthCheckAt: null }, { lastHealthCheckAt: { lte: due } }] }],
    },
    orderBy: { lastHealthCheckAt: { sort: 'asc', nulls: 'first' } },
    take: limit,
    select: { tenantId: true, smsFailureCount: true, whatsappFailureCount: true },
  });
  let recovered = 0;
  for (const row of rows) {
    // Claim the check (another worker may be looking at the same tenant).
    const claim = await prisma.aiRepMessagingConnection.updateMany({
      where: { tenantId: row.tenantId, OR: [{ lastHealthCheckAt: null }, { lastHealthCheckAt: { lte: due } }] },
      data: { lastHealthCheckAt: now },
    });
    if (claim.count === 0) continue;
    const channels: MessagingChannel[] = [];
    const viaMeta = (await whatsappProviderOf(row.tenantId)) === 'META';
    // Each paused channel is tested at the provider that carries it: WhatsApp through Meta asks Meta, the rest asks Twilio.
    if (row.smsFailureCount >= MESSAGING_MAX_FAILURES || (!viaMeta && row.whatsappFailureCount >= MESSAGING_MAX_FAILURES)) {
      try {
        const creds = await getMessagingCreds(row.tenantId);
        if (creds) {
          await checkAccount(creds.creds);
          if (row.smsFailureCount >= MESSAGING_MAX_FAILURES) channels.push('SMS');
          if (!viaMeta && row.whatsappFailureCount >= MESSAGING_MAX_FAILURES) channels.push('WHATSAPP');
        }
      } catch (error) {
        logger.info('[AI Rep] messaging account still not answering', { tenantId: row.tenantId, error: (error as Error).message });
      }
    }
    if (viaMeta && row.whatsappFailureCount >= MESSAGING_MAX_FAILURES) {
      try {
        const meta = await getMetaCreds(row.tenantId);
        if (meta && (await findWabaPhoneNumber(meta.auth, meta.wabaId, meta.phoneNumberId))) channels.push('WHATSAPP');
      } catch (error) {
        logger.info('[AI Rep] Meta WhatsApp account still not answering', { tenantId: row.tenantId, error: (error as Error).message });
      }
    }
    if (!channels.length) continue;
    await prisma.aiRepMessagingConnection.updateMany({
      where: { tenantId: row.tenantId },
      data: {
        ...(channels.includes('SMS') ? { smsFailureCount: 0, ...transientReset('SMS') } : {}),
        ...(channels.includes('WHATSAPP') ? { whatsappFailureCount: 0, ...transientReset('WHATSAPP') } : {}),
        lastError: null,
        lastOkAt: now,
      },
    });
    recovered++;
    for (const channel of channels) {
      if (await claimMessagingNotice(row.tenantId, channel, 'resumed', now)) {
        await notifyTenantAdmins(row.tenantId, {
          title: `${label(channel)} messages resumed`,
          message: `The messaging account answers again, so ${label(channel)} messages continue.`,
        });
      }
    }
  }
  return recovered;
}

/**
 * Worker: an outbound row that stayed in ATTEMPTING (the answer was lost, or the process stopped mid-send) is
 * looked up at the provider by sender, recipient, a time window around the attempt and its text. Found (exactly one
 * message that no other row owns): it takes the provider's id and status. Not found, or not sure, after an hour: it
 * is closed as FAILED with code UNCONFIRMED and keeps its key, so it is NEVER sent again. A row past an hour is
 * closed whatever the state of its tenant's account. The batch is shared out between tenants (the tenant that waited
 * longest first), so one tenant's rows can never hold the others back.
 */
export async function reconcileUnknownMessages(now: Date = new Date(), limit = BATCH): Promise<number> {
  const where = { direction: 'OUTBOUND', status: 'ATTEMPTING', providerSid: null, createdAt: { lte: new Date(now.getTime() - RECONCILE_AFTER_MINUTES * MINUTE) } } as const;
  const tenants = await prisma.aiRepMessage.groupBy({ by: ['tenantId'], where, _min: { updatedAt: true }, orderBy: { _min: { updatedAt: 'asc' } }, take: limit });
  if (!tenants.length) return 0;
  const lists = await Promise.all(tenants.map(({ tenantId }) => prisma.aiRepMessage.findMany({ where: { ...where, tenantId }, orderBy: [{ updatedAt: 'asc' }, { createdAt: 'asc' }], take: limit })));
  const rows = roundRobin(lists, limit);
  let settled = 0;
  {
    for (const row of rows) {
      const old = now.getTime() - row.createdAt.getTime() >= GIVE_UP_AFTER_MINUTES * MINUTE;
      const giveUp = async () => {
        const done = await prisma.aiRepMessage.updateMany({
          where: { id: row.id, tenantId: row.tenantId, providerSid: null, status: 'ATTEMPTING' },
          data: { status: 'FAILED', errorCode: 'UNCONFIRMED', startUnconfirmed: false },
        });
        return done.count > 0;
      };
      try {
        // Meta has no way to look a sent message up: such a row is settled by its status webhook, or closed after an hour.
        // The provider that carried THIS message, whatever the setting says now (it may have been switched while this was in flight).
        const metaRow = row.provider === 'META';
        const creds = metaRow ? null : await getMessagingCreds(row.tenantId);
        let found: { sid: string; status: string } | null = null;
        if (creds) {
          const matches = await findRecentMessages(creds.creds, { from: row.fromNumber, to: row.toNumber, at: row.createdAt, channel: row.channel as MessagingChannel, body: row.body });
          // Messages another row of this tenant already owns are not this row's.
          const owned = matches.length
            ? new Set((await prisma.aiRepMessage.findMany({ where: { tenantId: row.tenantId, providerSid: { in: matches.map((m) => m.sid) } }, select: { providerSid: true } })).map((r) => r.providerSid))
            : new Set<string | null>();
          const free = matches.filter((m) => !owned.has(m.sid));
          if (free.length === 1) found = free[0];
          // several messages fit: not sure which is ours, so none is taken (the row stays unconfirmed)
        }
        if (found) {
          // Conditional on "no id yet": a status callback that got there first has already attached it.
          const status = mapProviderStatus(found.status);
          const done = await prisma.aiRepMessage.updateMany({
            where: { id: row.id, tenantId: row.tenantId, providerSid: null, status: 'ATTEMPTING' },
            data: { providerSid: found.sid, status: status === 'FAILED' ? 'FAILED' : status, startUnconfirmed: false },
          });
          if (done.count) settled++;
        } else if (old) {
          if (await giveUp()) settled++;
        } else {
          await prisma.aiRepMessage.updateMany({ where: { id: row.id, tenantId: row.tenantId, status: 'ATTEMPTING', providerSid: null }, data: { updatedAt: new Date() } }); // to the back of the line
        }
      } catch (error) {
        if (!(error instanceof TwilioError)) logger.warn('[AI Rep] could not reconcile a message', { messageId: row.id, error: (error as Error).message });
        // The tenant's account does not answer: the channel's own health handles it. A row past the hour is closed anyway.
        try {
          if (old) {
            if (await giveUp()) settled++;
          } else {
            await prisma.aiRepMessage.updateMany({ where: { id: row.id, tenantId: row.tenantId, status: 'ATTEMPTING', providerSid: null }, data: { updatedAt: new Date() } });
          }
        } catch (inner) {
          logger.warn('[AI Rep] could not close a message', { messageId: row.id, error: (inner as Error).message });
        }
      }
    }
  }
  return settled;
}

/** Twilio's status word -> ours. */
export function mapProviderStatus(status: string | undefined): 'QUEUED' | 'SENT' | 'DELIVERED' | 'READ' | 'FAILED' {
  switch ((status || '').toLowerCase()) {
    case 'delivered':
      return 'DELIVERED';
    case 'read':
      return 'READ';
    case 'sent':
    case 'sending':
      return 'SENT';
    case 'failed':
    case 'undelivered':
    case 'canceled':
      return 'FAILED';
    default:
      return 'QUEUED'; // queued, accepted, scheduled, receiving ...
  }
}
