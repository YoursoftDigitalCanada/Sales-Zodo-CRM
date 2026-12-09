// What a provider error means for the channel and for the lead, and how a paused channel recovers.
// The rule that matters: an account or set-up error (bad credentials, sender not set up, suspended account,
// daily cap) pauses the CHANNEL for the tenant after 3 in a row, with one owner notice per 6 hours, and recovers
// by itself. It is never written onto a lead. Only errors about a specific number touch that lead's number.

import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { classifyDeliveryError, checkAccount, findRecentMessage, TwilioError } from './twilio-messaging';
import {
  claimMessagingNotice,
  getMessagingCreds,
  MESSAGING_MAX_FAILURES,
  MessagingChannel,
  recordMessagingFailure,
} from './messaging-connection';
import { notifyTenantAdmins } from './messaging-notify';
import { cleanProviderText } from '../ai-rep.text';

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

/** What a failed delivery (from a status callback) means. Returns the error kind. */
export async function handleDeliveryFailure(
  row: { tenantId: string; channel: string; toNumber: string },
  errorCode: number | undefined,
  now: Date = new Date(),
): Promise<void> {
  const channel = row.channel as MessagingChannel;
  const { kind } = classifyDeliveryError(errorCode);
  if (kind === 'ACCOUNT') {
    await handleAccountError(row.tenantId, channel, `Delivery failed with error ${errorCode}`, now);
  } else if (kind === 'OPT_OUT') {
    await suppressNumber(row.tenantId, channel, row.toNumber, 'OPT_OUT', 'twilio:21610');
  } else if (kind === 'NUMBER' && numberIsBad(errorCode)) {
    await suppressNumber(row.tenantId, channel, row.toNumber, 'WRONG_NUMBER', `twilio:${errorCode}`);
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
    try {
      const creds = await getMessagingCreds(row.tenantId);
      if (!creds) continue;
      await checkAccount(creds.creds);
    } catch (error) {
      logger.info('[AI Rep] messaging account still not answering', { tenantId: row.tenantId, error: (error as Error).message });
      continue;
    }
    const channels: MessagingChannel[] = [];
    if (row.smsFailureCount >= MESSAGING_MAX_FAILURES) channels.push('SMS');
    if (row.whatsappFailureCount >= MESSAGING_MAX_FAILURES) channels.push('WHATSAPP');
    await prisma.aiRepMessagingConnection.updateMany({
      where: { tenantId: row.tenantId },
      data: { ...(channels.includes('SMS') ? { smsFailureCount: 0 } : {}), ...(channels.includes('WHATSAPP') ? { whatsappFailureCount: 0 } : {}), lastError: null, lastOkAt: now },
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
 * looked up at the provider by sender, recipient and time. Found: it takes the provider's id and status. Not found
 * after an hour: it is closed as FAILED (unconfirmed). It is NEVER sent again. A few per tick.
 */
export async function reconcileUnknownMessages(now: Date = new Date(), limit = BATCH): Promise<number> {
  const rows = await prisma.aiRepMessage.findMany({
    where: { direction: 'OUTBOUND', status: 'ATTEMPTING', providerSid: null, createdAt: { lte: new Date(now.getTime() - RECONCILE_AFTER_MINUTES * MINUTE) } },
    orderBy: { createdAt: 'asc' },
    take: limit,
  });
  let settled = 0;
  for (const row of rows) {
    try {
      const creds = await getMessagingCreds(row.tenantId);
      let found: { sid: string; status: string } | null = null;
      if (creds) {
        found = await findRecentMessage(creds.creds, { from: row.fromNumber, to: row.toNumber, after: row.createdAt, channel: row.channel as MessagingChannel });
      }
      if (found) {
        // Conditional on "no id yet": a status callback that got there first has already attached it.
        const status = mapProviderStatus(found.status);
        const done = await prisma.aiRepMessage.updateMany({
          where: { id: row.id, tenantId: row.tenantId, providerSid: null, status: 'ATTEMPTING' },
          data: { providerSid: found.sid, status: status === 'FAILED' ? 'FAILED' : status, startUnconfirmed: false },
        });
        if (done.count) settled++;
      } else if (now.getTime() - row.createdAt.getTime() >= GIVE_UP_AFTER_MINUTES * MINUTE) {
        const done = await prisma.aiRepMessage.updateMany({
          where: { id: row.id, tenantId: row.tenantId, providerSid: null, status: 'ATTEMPTING' },
          data: { status: 'FAILED', errorCode: 'UNCONFIRMED', startUnconfirmed: false },
        });
        if (done.count) settled++;
      }
    } catch (error) {
      if (error instanceof TwilioError && error.kind === 'ACCOUNT') continue; // the channel's own health handles it; try again next tick
      logger.warn('[AI Rep] could not reconcile a message', { messageId: row.id, error: (error as Error).message });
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
