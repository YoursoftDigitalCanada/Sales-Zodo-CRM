// The WhatsApp / SMS API (Phase 3): the connection and its test, WhatsApp templates, a test message, a lead's
// consent and per-channel "do not message", one conversation across emails, calls and messages, a person's own
// reply, and the overview counts. Every query carries tenantId; non-admin callers only reach leads they can access.

import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { aiRepService, ServiceActor } from './ai-rep.service';
import { getSettings } from './ai-rep.settings';
import { lastInboundAt, MAX_TESTS_PER_HOUR, MessageGuardLead, WHATSAPP_MAX_CHARS, SMS_MAX_CHARS } from './ai-rep.message-guard';
import { messageGuardSettings } from './ai-rep.message-engine';
import { fillVariables, MessageFacts, renderTemplate } from './ai-rep.message-text';
import { cleanProviderText, stripControl } from './ai-rep.text';
import { logger } from '../../common/utils/logger';
import { auditService } from '../audit/audit.service';
import type { AiRepEventType } from './ai-rep.types';
import { TEMPLATE_PURPOSES } from './ai-rep.types';
import { toE164 } from './voice/phone';
import { leadMessageNumbers } from './messaging/messaging-lead';
import { getMessagingCreds, getMessagingStatus, MessagingChannel, MESSAGING_MAX_FAILURES, verifySendersOwnership } from './messaging/messaging-connection';
import { suppressNumber } from './messaging/messaging-health';
import { testMetaConnection, whatsappProviderOf } from './messaging/meta-connection';
import { sendGuarded, wentOut } from './messaging/messaging-send';
import { SMS_OPT_OUT_LINE } from './messaging/messaging-keywords';
import { checkAccount, TwilioError, whatsappWindowOpen } from './messaging/twilio-messaging';

export const TEMPLATE_VARIABLES = ['LEAD_FIRST_NAME', 'REP_NAME', 'BUSINESS_NAME', 'PRODUCT'] as const;
const CHANNELS: MessagingChannel[] = ['SMS', 'WHATSAPP'];
const label = (c: MessagingChannel) => (c === 'SMS' ? 'SMS' : 'WhatsApp');
const DAY = 24 * 60 * 60_000;
const MAX_CONVERSATION_PAGE = 50;
const MAX_BODY_SHOWN = 4000;

const leadAccessWhere = (tenantId: string, id: string, leadWhere?: Prisma.LeadWhereInput) =>
  mergeWhereWithAccess<Prisma.LeadWhereInput>({ id, tenantId }, leadWhere as Record<string, unknown> | undefined);

const LEAD_FIELDS = {
  id: true,
  firstName: true,
  lastName: true,
  companyName: true,
  phone: true,
  mobileNo: true,
  country: true,
  timezone: true,
  doNotContact: true,
  smsConsent: true,
  smsConsentAt: true,
  smsConsentSource: true,
  whatsappConsent: true,
  whatsappConsentAt: true,
  whatsappConsentSource: true,
} satisfies Prisma.LeadSelect;

async function visibleLead(tenantId: string, leadId: string, actor: ServiceActor) {
  const lead = await prisma.lead.findFirst({ where: leadAccessWhere(tenantId, leadId, actor.leadWhere), select: LEAD_FIELDS });
  if (!lead) throw new NotFoundError('Lead not found');
  return lead;
}

// ── Connection test ─────────────────────────────────────────────────────────────

/** Asks the account a cheap question. Never counts against a channel, never returns a secret. */
export async function testMessagingConnection(tenantId: string): Promise<{ ok: boolean; message: string }> {
  const connection = await getMessagingCreds(tenantId);
  // A tenant whose WhatsApp runs on its own Meta account and that has no Twilio account: test the Meta connection.
  if (!connection && (await whatsappProviderOf(tenantId)) === 'META') return testMetaConnection(tenantId);
  if (!connection) return { ok: false, message: 'There is no connection to test. Save the account details first.' };
  try {
    await checkAccount(connection.creds);
    // Each sender must belong to the account that is used.
    try {
      await verifySendersOwnership(connection.creds, { smsFrom: connection.smsFrom, whatsappFrom: connection.whatsappFrom, messagingServiceSid: connection.messagingServiceSid });
    } catch (error) {
      // (AppError resets its prototype, so a subclass is recognised by its status, not by instanceof)
      if ((error as { statusCode?: number })?.statusCode === 400) return { ok: false, message: (error as Error).message };
      throw error;
    }
    return { ok: true, message: 'Connected. The messaging account answered and owns the sender numbers.' };
  } catch (error) {
    if (error instanceof TwilioError) {
      if (error.kind === 'ACCOUNT' && (error.status === 401 || error.status === 403)) return { ok: false, message: 'The messaging account did not accept the account id and token.' };
      if (error.kind === 'ACCOUNT') return { ok: false, message: 'The messaging account is not usable: ' + cleanProviderText(error.message, 160, [connection.creds.authToken, connection.creds.accountSid]) };
      return { ok: false, message: 'The messaging account could not be reached right now. Try again in a moment.' };
    }
    return { ok: false, message: 'The connection test failed.' };
  }
}

/** What any signed-in viewer may know: whether WhatsApp / SMS can be used. No account id, no token, no webhook address. */
export async function messagingSummary(tenantId: string) {
  const [settings, status] = await Promise.all([getSettings(tenantId), getMessagingStatus(tenantId)]);
  if (!status.connected) return { connected: false as const, smsEnabled: settings.smsEnabled, whatsappEnabled: settings.whatsappEnabled };
  const viaMeta = status.whatsappProvider === 'META';
  const meta = viaMeta ? await prisma.aiRepMetaConnection.findUnique({ where: { tenantId }, select: { displayNumber: true } }) : null;
  return {
    connected: true as const,
    smsFrom: status.smsFrom,
    whatsappFrom: viaMeta ? meta?.displayNumber ?? null : status.whatsappFrom,
    whatsappProvider: status.whatsappProvider,
    smsEnabled: settings.smsEnabled,
    whatsappEnabled: settings.whatsappEnabled,
    smsPaused: status.sms.paused,
    whatsappPaused: status.whatsapp.paused,
    lastOkAt: status.lastOkAt,
  };
}

// ── Templates ───────────────────────────────────────────────────────────────────

const templateOut = (t: { id: string; purpose: string; name: string; contentSid: string; language: string; variables: unknown; preview: string | null; active: boolean; createdAt: Date; updatedAt: Date; provider?: string; providerStatus?: string | null; variableCount?: number | null; syncedAt?: Date | null }) => ({
  provider: t.provider === 'META' ? 'META' : 'TWILIO',
  providerStatus: t.providerStatus ?? null,
  variableCount: t.variableCount ?? null,
  syncedAt: t.syncedAt ?? null,
  id: t.id,
  purpose: t.purpose,
  name: t.name,
  contentSid: t.contentSid,
  language: t.language,
  variables: Array.isArray(t.variables) ? (t.variables as unknown[]).filter((v): v is string => typeof v === 'string') : [],
  preview: t.preview,
  active: t.active,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

export async function listTemplates(tenantId: string) {
  const rows = await prisma.aiRepWhatsAppTemplate.findMany({ where: { tenantId }, orderBy: [{ purpose: 'asc' }, { createdAt: 'desc' }, { id: 'asc' }], take: 200 });
  return rows.map(templateOut);
}

export interface TemplateInput {
  purpose?: string;
  name?: string;
  contentSid?: string;
  language?: string;
  variables?: string[];
  preview?: string | null;
  active?: boolean;
}

/** The distinct {{n}} numbers written in the template text, sorted. */
const placeholderNumbers = (preview: string): number[] => [...new Set([...preview.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

function checkTemplate(t: { variables: string[]; preview: string | null | undefined }) {
  const numbers = t.preview ? placeholderNumbers(t.preview) : [];
  if (numbers.some((n, i) => n !== i + 1)) {
    throw new BadRequestError('preview: placeholders must be numbered {{1}}, {{2}}, {{3}} in order, without gaps or repeats of a missing number');
  }
  const used = t.preview ? numbers.length : null;
  if (used !== null && used !== t.variables.length) {
    throw new BadRequestError(`variables: the template text uses ${used} placeholder${used === 1 ? '' : 's'} ({{1}}${used > 1 ? ' ...' : ''}), so it needs ${used} variable${used === 1 ? '' : 's'} in the same order`);
  }
}

export async function createTemplate(tenantId: string, input: Required<Pick<TemplateInput, 'purpose' | 'name' | 'contentSid'>> & TemplateInput) {
  const variables = input.variables ?? [];
  checkTemplate({ variables, preview: input.preview });
  try {
    // The same rule and lock as an update: one active template per provider, purpose and language.
    const row = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai-rep:templates:${tenantId}`}))`;
      const made = await tx.aiRepWhatsAppTemplate.create({
        data: { tenantId, purpose: input.purpose, name: input.name, contentSid: input.contentSid, language: input.language ?? 'en', variables, preview: input.preview ?? null, active: input.active ?? true },
      });
      if (made.active && (TEMPLATE_PURPOSES as readonly string[]).includes(made.purpose)) {
        await tx.aiRepWhatsAppTemplate.updateMany({ where: { tenantId, provider: made.provider, purpose: made.purpose, language: made.language, active: true, NOT: { id: made.id } }, data: { active: false } });
      }
      return made;
    });
    return templateOut(row);
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') throw new ConflictError('A template with this Content SID already exists.');
    throw error;
  }
}

export async function updateTemplate(tenantId: string, id: string, input: TemplateInput) {
  const existing = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { id, tenantId } });
  if (!existing) throw new NotFoundError('Template not found');
  const variables = input.variables ?? templateOut(existing).variables;
  const preview = input.preview === undefined ? existing.preview : input.preview;
  checkTemplate({ variables, preview });
  // A Meta template can only be switched on while Meta lists it as approved, and needs a purpose the plan understands.
  if (existing.provider === 'META' && (input.active ?? existing.active)) {
    if (existing.providerStatus !== 'APPROVED') throw new BadRequestError('active: this template is not approved by Meta (sync the templates to refresh its status)');
    const purpose = input.purpose ?? existing.purpose;
    if (!(TEMPLATE_PURPOSES as readonly string[]).includes(purpose)) throw new BadRequestError('purpose: choose what this template is for before switching it on');
    if (variables.length !== (existing.variableCount ?? variables.length)) throw new BadRequestError(`variables: this template has ${existing.variableCount} placeholder${existing.variableCount === 1 ? '' : 's'}, so it needs that many variables`);
  }
  try {
    // Only one template is on for a purpose and language: switching one on switches the other off, in the same transaction.
    await prisma.$transaction(async (tx) => {
      // Two switches at once for one business are taken one after the other, so exactly one stays on.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai-rep:templates:${tenantId}`}))`;
      await tx.aiRepWhatsAppTemplate.updateMany({
        where: { id, tenantId },
        data: {
          ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.contentSid !== undefined ? { contentSid: input.contentSid } : {}),
          ...(input.language !== undefined ? { language: input.language } : {}),
          ...(input.variables !== undefined ? { variables: input.variables } : {}),
          ...(input.preview !== undefined ? { preview: input.preview } : {}),
          ...(input.active !== undefined ? { active: input.active } : {}),
        },
      });
      const now = await tx.aiRepWhatsAppTemplate.findFirst({ where: { id, tenantId } });
      if (now?.active && (TEMPLATE_PURPOSES as readonly string[]).includes(now.purpose)) {
        await tx.aiRepWhatsAppTemplate.updateMany({ where: { tenantId, provider: now.provider, purpose: now.purpose, language: now.language, active: true, NOT: { id } }, data: { active: false } });
      }
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') throw new ConflictError('A template with this Content SID already exists.');
    throw error;
  }
  const row = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { id, tenantId } });
  if (!row) throw new NotFoundError('Template not found');
  return templateOut(row);
}

export async function deleteTemplate(tenantId: string, id: string) {
  const { count } = await prisma.aiRepWhatsAppTemplate.deleteMany({ where: { id, tenantId } });
  if (!count) throw new NotFoundError('Template not found');
  return { deleted: true };
}

// ── Test message ────────────────────────────────────────────────────────────────

export interface TestInput {
  channel: MessagingChannel;
  to: string;
  templateId?: string;
}

const SAMPLE_FACTS: MessageFacts = { LEAD_FIRST_NAME: 'Alex', REP_NAME: 'Sam', BUSINESS_NAME: 'Your business', PRODUCT: 'your product' };

/** One real message to a number the admin types (their own). At most 5 an hour; the guard still checks the opt-out list. */
export async function sendTestMessage(tenantId: string, userId: string, input: TestInput) {
  const to = toE164(input.to);
  if (!to) throw new BadRequestError('to: write the number with its country code, for example +14165550123');
  // A quick answer before any work; the limit itself is enforced atomically when the attempt is recorded (messaging-send.ts).
  const recent = await prisma.aiRepMessage.count({ where: { tenantId, kind: 'TEST', createdAt: { gte: new Date(Date.now() - 60 * 60_000) } } });
  if (recent >= MAX_TESTS_PER_HOUR) throw new BadRequestError(`At most ${MAX_TESTS_PER_HOUR} test messages an hour. Try again later.`);
  const settings = await getSettings(tenantId);

  let body: string;
  let template: { id: string; contentSid: string; variables: string[] } | undefined;
  if (input.channel === 'WHATSAPP') {
    if (!input.templateId) throw new BadRequestError('templateId: choose the template to send. WhatsApp only allows an approved template before the person has written first.');
    const row = await prisma.aiRepWhatsAppTemplate.findFirst({ where: { id: input.templateId, tenantId } });
    if (!row) throw new NotFoundError('Template not found');
    const names = templateOut(row).variables;
    const values = fillVariables(names, SAMPLE_FACTS);
    body = renderTemplate(row.preview, row.name, values);
    template = { id: row.id, contentSid: row.contentSid, variables: values };
  } else {
    body = `This is a test message from your CRM. ${SMS_OPT_OUT_LINE}`;
  }
  const result = await sendGuarded({
    tenantId,
    settings: messageGuardSettings(settings),
    lead: null,
    enrollment: null,
    channel: input.channel,
    purpose: 'TEST',
    body,
    template,
    to,
    idempotencyKey: `test:${tenantId}:${randomUUID()}`,
    sentByUserId: userId,
  });
  return sendOutcome(result, input.channel);
}

function sendOutcome(result: Awaited<ReturnType<typeof sendGuarded>>, channel: MessagingChannel) {
  switch (result.status) {
    case 'sent':
      return { sent: true, status: result.status, messageId: result.message.id };
    case 'duplicate':
      // The stored outcome of the earlier attempt with this key is reported as it is: a failed message is not "sent".
      if (!wentOut(result)) {
        throw new BadRequestError('This message did not send the first time (the provider refused it). Nothing was sent now; write the message again to send it.');
      }
      return { sent: true, status: result.status, messageId: result.message.id };
    case 'unconfirmed':
      return { sent: true, status: 'unconfirmed', messageId: result.message.id, note: 'The provider did not confirm yet. The status will update when it does; it is not sent twice.' };
    case 'not_now':
      throw new BadRequestError(`${label(channel)} cannot send right now (paused after repeated provider errors, or a daily limit). Try again later.`);
    case 'skip':
    case 'block':
      throw new BadRequestError(cleanProviderText(result.reason, 200));
    case 'refused':
      throw new BadRequestError(`The provider refused this message: ${cleanProviderText(result.reason, 200)}`);
    case 'error':
    default:
      throw new BadRequestError(`The provider reported an error: ${cleanProviderText(result.reason, 200)}`);
  }
}

/**
 * A change a person made to a lead's messaging: an AI Sales Rep event when the lead is in the plan (the overview feed
 * shows it) and an audit entry always. The caller writes the lead's timeline note, so this adds none. Best effort:
 * the change has already happened.
 */
async function recordPersonChange(tenantId: string, leadId: string, actor: ServiceActor, type: AiRepEventType, summary: string, channel: string | null, metadata: Record<string, unknown>): Promise<void> {
  try {
    const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { tenantId, leadId }, orderBy: { updatedAt: 'desc' }, select: { id: true } });
    if (enrollment) {
      await prisma.aiRepEvent.create({ data: { enrollmentId: enrollment.id, tenantId, leadId, type, channel, summary, metadata: { ...metadata, byUserId: actor.userId } as Prisma.InputJsonValue } });
    }
    if (actor.userId) {
      // A person's action: the CRM's normal audit entry (never "via AI", which is for what the AI does).
      await auditService.log({ tenantId, userId: actor.userId, action: 'UPDATE', module: 'ai-rep', description: summary.slice(0, 1000), entityType: 'Lead', entityId: leadId, newValues: { eventType: type, channel, ...metadata } });
    }
  } catch (error) {
    logger.warn('[AI Rep] could not log a messaging change', { type, error: (error as Error).message });
  }
}

// ── Consent and "do not message" ────────────────────────────────────────────────

export interface ConsentInput {
  sms?: boolean;
  whatsapp?: boolean;
  source?: string;
}

export async function setConsent(tenantId: string, leadId: string, actor: ServiceActor, input: ConsentInput) {
  const lead = await visibleLead(tenantId, leadId, actor);
  const now = new Date();
  const source = stripControl(input.source || '').trim().slice(0, 80) || 'added by a user';
  const data: Prisma.LeadUpdateManyMutationInput = {};
  const changes: string[] = [];
  if (input.sms !== undefined && input.sms !== lead.smsConsent) {
    Object.assign(data, { smsConsent: input.sms, smsConsentAt: input.sms ? now : null, smsConsentSource: input.sms ? source : null });
    changes.push(`SMS consent ${input.sms ? 'recorded' : 'removed'}`);
  }
  if (input.whatsapp !== undefined && input.whatsapp !== lead.whatsappConsent) {
    Object.assign(data, { whatsappConsent: input.whatsapp, whatsappConsentAt: input.whatsapp ? now : null, whatsappConsentSource: input.whatsapp ? source : null });
    changes.push(`WhatsApp consent ${input.whatsapp ? 'recorded' : 'removed'}`);
  }
  if (changes.length) {
    await prisma.lead.updateMany({ where: { id: leadId, tenantId }, data });
    await prisma.leadActivity.create({
      data: { leadId, type: 'NOTE', title: `${changes.join('; ')} by a user`, description: input.sms || input.whatsapp ? `Source: ${source}` : null, metadata: { source: 'ai-rep', byUserId: actor.userId, eventType: 'CONSENT' } as Prisma.InputJsonValue },
    });
    const given = (input.sms === true && input.sms !== lead.smsConsent) || (input.whatsapp === true && input.whatsapp !== lead.whatsappConsent);
    await recordPersonChange(tenantId, leadId, actor, given ? 'OPT_IN' : 'OPT_OUT', `${changes.join('; ')} by a user`, null, { consent: changes });
  }
  return leadMessaging(tenantId, leadId, actor);
}

/** Blocks (or unblocks) one channel for all of the lead's numbers. Unblocking never lifts a lead's own STOP. */
export async function setDoNotMessage(tenantId: string, leadId: string, actor: ServiceActor, channel: MessagingChannel, blocked: boolean) {
  const lead = await visibleLead(tenantId, leadId, actor);
  const numbers = leadMessageNumbers(lead);
  if (!numbers.length) throw new BadRequestError('This lead has no phone number.');
  let changed = 0;
  if (blocked) {
    for (const n of numbers) if (await suppressNumber(tenantId, channel, n, 'MANUAL', actor.userId ? `user:${actor.userId}` : 'user')) changed++;
  } else {
    changed = (await prisma.aiRepSuppression.deleteMany({ where: { tenantId, channel, value: { in: numbers }, reason: 'MANUAL' } })).count;
  }
  if (changed) {
    await prisma.leadActivity.create({
      data: { leadId, type: 'NOTE', title: `${label(channel)} messages ${blocked ? 'blocked' : 'allowed again'} for this lead by a user`, metadata: { source: 'ai-rep', byUserId: actor.userId, eventType: blocked ? 'OPT_OUT' : 'OPT_IN', channel } as Prisma.InputJsonValue },
    });
    await recordPersonChange(tenantId, leadId, actor, blocked ? 'OPT_OUT' : 'OPT_IN', `${label(channel)} messages ${blocked ? 'blocked' : 'allowed again'} for this lead by a user`, channel, { numbers: numbers.length });
  }
  return leadMessaging(tenantId, leadId, actor);
}

/** What the lead page needs to show consent, blocks and whether a person can reply on each channel. */
export async function leadMessaging(tenantId: string, leadId: string, actor: ServiceActor) {
  const lead = await visibleLead(tenantId, leadId, actor);
  const [settings, connection, suppressions, enrollment] = await Promise.all([
    getSettings(tenantId),
    prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { smsFrom: true, messagingServiceSid: true, whatsappFrom: true, smsFailureCount: true, whatsappFailureCount: true } }),
    prisma.aiRepSuppression.findMany({ where: { tenantId, channel: { in: CHANNELS }, value: { in: leadMessageNumbers(lead) } }, select: { channel: true, reason: true } }),
    prisma.aiRepEnrollment.findFirst({ where: { tenantId, leadId }, select: { id: true, status: true } }),
  ]);
  const numbers = leadMessageNumbers(lead);
  const channelState = async (channel: MessagingChannel) => {
    const rows = suppressions.filter((s) => s.channel === channel);
    const hasSender = channel === 'SMS' ? Boolean(connection?.smsFrom || connection?.messagingServiceSid) : Boolean(connection?.whatsappFrom);
    const paused = connection ? (channel === 'SMS' ? connection.smsFailureCount : connection.whatsappFailureCount) >= MESSAGING_MAX_FAILURES : false;
    const consent = channel === 'SMS' ? { given: lead.smsConsent, at: lead.smsConsentAt, source: lead.smsConsentSource } : { given: lead.whatsappConsent, at: lead.whatsappConsentAt, source: lead.whatsappConsentSource };
    const inbound = await lastInboundAt(tenantId, leadId, channel);
    return {
      consent,
      enabled: channel === 'SMS' ? settings.smsEnabled : settings.whatsappEnabled,
      senderSet: hasSender,
      paused,
      optedOut: rows.some((r) => r.reason === 'OPT_OUT'),
      blockedByUser: rows.some((r) => r.reason === 'MANUAL'),
      wrongNumber: rows.some((r) => r.reason === 'WRONG_NUMBER'),
      // The lead has written on this channel: a person may then reply without a recorded consent (the guard's rule).
      repliedBefore: inbound !== null,
      ...(channel === 'WHATSAPP' ? { windowOpen: whatsappWindowOpen(inbound), windowOpensUntil: inbound ? new Date(inbound.getTime() + DAY) : null } : {}),
    };
  };
  return {
    leadId,
    hasNumber: numbers.length > 0,
    doNotContact: lead.doNotContact,
    requireConsent: settings.requireMessagingConsent,
    enrollment: enrollment ? { id: enrollment.id, status: enrollment.status } : null,
    sms: await channelState('SMS'),
    whatsapp: await channelState('WHATSAPP'),
  };
}

// ── The conversation ────────────────────────────────────────────────────────────

export interface ConversationParams {
  limit?: number;
  before?: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encodeCursor = (at: Date, id: string) => Buffer.from(`${at.toISOString()}|${id}`).toString('base64url');
function decodeCursor(raw: string): { at: Date; id: string } {
  const [iso, id] = Buffer.from(raw, 'base64url').toString().split('|');
  const at = new Date(iso);
  const year = at.getTime();
  // A date the database cannot hold (year 275760 and the like) is a bad cursor, not a server error.
  if (!id || !UUID.test(id) || Number.isNaN(year) || at.getUTCFullYear() < 1990 || at.getUTCFullYear() > 2200) throw new BadRequestError('before: invalid cursor');
  return { at, id };
}

const OTHER_MAILBOX = 'Email from another mailbox';
const clipText = (v: string | null | undefined) => (v ? stripControl(v).slice(0, MAX_BODY_SHOWN) : '');

/** Emails, calls and messages of one lead, newest first, in one paged query (the database merges and sorts). */
export async function conversation(tenantId: string, leadId: string, actor: ServiceActor, params: ConversationParams) {
  await visibleLead(tenantId, leadId, actor);
  const limit = Math.min(Math.max(Math.floor(params.limit ?? 30), 1), MAX_CONVERSATION_PAGE);
  const cursor = params.before ? decodeCursor(params.before) : null;
  const rows = await prisma.$queryRaw<Array<{ kind: string; id: string; at: Date }>>(Prisma.sql`
    SELECT u."kind", u."id", u."at" FROM (
      SELECT 'EMAIL' AS "kind", e."id" AS "id", COALESCE(e."sentAt", e."receivedAt", e."createdAt") AS "at"
        FROM "Email" e
       WHERE e."tenantId" = ${tenantId} AND e."leadId" = ${leadId} AND e."deletedAt" IS NULL AND e."status"::text IN ('SENT', 'RECEIVED')
      UNION ALL
      SELECT 'CALL', c."id", c."startedAt" FROM "AiRepCall" c WHERE c."tenantId" = ${tenantId} AND c."leadId" = ${leadId}
      UNION ALL
      SELECT 'MESSAGE', m."id", m."createdAt" FROM "AiRepMessage" m WHERE m."tenantId" = ${tenantId} AND m."leadId" = ${leadId}
    ) u
    ${cursor ? Prisma.sql`WHERE (u."at", u."id") < ((${cursor.at.toISOString()}::timestamptz AT TIME ZONE 'UTC'), ${cursor.id})` : Prisma.empty}
    ORDER BY u."at" DESC, u."id" DESC
    LIMIT ${limit + 1}
  `);
  const page = rows.slice(0, limit);
  const idsOf = (kind: string) => page.filter((r) => r.kind === kind).map((r) => r.id);
  const [emails, calls, messages] = await Promise.all([
    idsOf('EMAIL').length
      ? prisma.email.findMany({ where: { tenantId, leadId, id: { in: idsOf('EMAIL') } }, select: { id: true, subject: true, bodyText: true, status: true, mailboxOwnerUserId: true } })
      : [],
    idsOf('CALL').length
      ? prisma.aiRepCall.findMany({ where: { tenantId, leadId, id: { in: idsOf('CALL') } }, select: { id: true, status: true, summary: true, durationSeconds: true, salesOutcome: true, hasRecording: true } })
      : [],
    idsOf('MESSAGE').length
      ? prisma.aiRepMessage.findMany({ where: { tenantId, leadId, id: { in: idsOf('MESSAGE') } }, select: { id: true, channel: true, direction: true, sentBy: true, kind: true, body: true, status: true, errorCode: true } })
      : [],
  ]);
  const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));
  const e = byId(emails);
  const c = byId(calls);
  const m = byId(messages);
  const items = page.flatMap<Record<string, unknown>>((r) => {
    const at = r.at;
    if (r.kind === 'EMAIL') {
      const x = e.get(r.id);
      if (!x) return [];
      // The Emails module shows an email only to the owner of its mailbox: anyone else sees that it exists, not what it says.
      const visible = Boolean(actor.userId) && x.mailboxOwnerUserId === actor.userId;
      return [{ kind: 'EMAIL', id: r.id, at, channel: 'EMAIL', direction: x.status === 'SENT' ? 'OUTBOUND' : 'INBOUND', title: visible ? x.subject : OTHER_MAILBOX, text: visible ? clipText(x.bodyText) : '', status: x.status, restricted: !visible }];
    }
    if (r.kind === 'CALL') {
      const x = c.get(r.id);
      if (!x) return [];
      return [{ kind: 'CALL', id: r.id, at, channel: 'CALL', direction: 'OUTBOUND', title: `AI call: ${x.status.toLowerCase().replace(/_/g, ' ')}`, text: clipText(x.summary), status: x.status, durationSeconds: x.durationSeconds, hasRecording: x.hasRecording }];
    }
    const x = m.get(r.id);
    if (!x) return [];
    return [{ kind: 'MESSAGE', id: r.id, at, channel: x.channel, direction: x.direction, sentBy: x.sentBy, purpose: x.kind, text: clipText(x.body), status: x.status, errorCode: x.errorCode }];
  });
  return { items, nextCursor: rows.length > limit ? encodeCursor(page[page.length - 1].at, page[page.length - 1].id) : null };
}

// ── A person's own reply ────────────────────────────────────────────────────────

export interface ManualInput {
  channel: MessagingChannel;
  text: string;
  clientKey: string;
}

/**
 * A reply typed by a person. It goes through the same guard (consent, opt-out list, window, length) and pauses the AI
 * on this lead until resumed: the person has taken the conversation.
 */
export async function sendManualMessage(tenantId: string, leadId: string, actor: ServiceActor, input: ManualInput) {
  const lead = await visibleLead(tenantId, leadId, actor);
  // Sent exactly as typed: only control characters (and blank edges) are removed. plainText() is for the AI's answers.
  const text = stripControl(input.text).trim();
  if (!text || !text.replace(/[\s\u200B-\u200D\u2060\uFEFF]/g, '')) throw new BadRequestError('text: write the message');
  const max = input.channel === 'SMS' ? SMS_MAX_CHARS : WHATSAPP_MAX_CHARS;
  if (text.length > max) throw new BadRequestError(`text: at most ${max} characters for ${label(input.channel)}`);
  const settings = await getSettings(tenantId);
  const guardLead: MessageGuardLead = lead;
  const result = await sendGuarded({
    tenantId,
    settings: messageGuardSettings(settings),
    lead: guardLead,
    enrollment: null,
    channel: input.channel,
    purpose: 'MANUAL',
    body: text,
    // A double click or a retry of the same form is the same message.
    idempotencyKey: `manual:${tenantId}:${leadId}:${input.clientKey}`,
    sentByUserId: actor.userId,
  });
  const outcome = sendOutcome(result, input.channel);

  const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { tenantId, leadId } });
  // A repeat of the same key (a double click) is the same message: nothing more is logged for it.
  if (result.status === 'duplicate') return outcome;
  if (enrollment) {
    try {
      await aiRepService.pause(tenantId, enrollment.id, actor);
    } catch {
      /* already paused, finished or not open: nothing to pause */
    }
  }
  await prisma.leadActivity.create({
    data: { leadId, type: 'NOTE', title: `A person sent a ${label(input.channel)} message`, description: text.slice(0, 500), metadata: { source: 'ai-rep', byUserId: actor.userId, eventType: 'MESSAGE_SENT', channel: input.channel } as Prisma.InputJsonValue },
  }).catch(() => undefined);
  await recordPersonChange(tenantId, leadId, actor, 'MESSAGE_SENT', `A person sent a ${label(input.channel)} message`, input.channel, { messageId: outcome.messageId });
  return outcome;
}

// ── Overview ────────────────────────────────────────────────────────────────────

/** Message counts and delivery failures for the overview (the caller's leads only; one query per number). */
export async function messagingOverview(tenantId: string, actor: ServiceActor) {
  const scoped = Boolean(actor.leadWhere && Object.keys(actor.leadWhere).length > 0);
  const lead = scoped ? { lead: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId }, actor.leadWhere as Record<string, unknown>) } : {};
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const weekAgo = new Date(Date.now() - 7 * DAY);
  const base = { tenantId, ...lead };
  // Test messages go to the owner's own number, not to a lead: they are not part of the lead counts or failures.
  const out = { ...base, direction: 'OUTBOUND', OR: [{ kind: null }, { kind: { not: 'TEST' } }] };
  const [sentToday, sent7, delivered7, failed7, received7, recentFailures, settings] = await Promise.all([
    prisma.aiRepMessage.count({ where: { ...out, status: { not: 'FAILED' }, createdAt: { gte: startOfToday } } }),
    prisma.aiRepMessage.count({ where: { ...out, status: { not: 'FAILED' }, createdAt: { gte: weekAgo } } }),
    prisma.aiRepMessage.count({ where: { ...out, status: { in: ['DELIVERED', 'READ'] }, createdAt: { gte: weekAgo } } }),
    prisma.aiRepMessage.count({ where: { ...out, status: 'FAILED', createdAt: { gte: weekAgo } } }),
    prisma.aiRepMessage.count({ where: { ...base, direction: 'INBOUND', createdAt: { gte: weekAgo } } }),
    prisma.aiRepMessage.findMany({
      where: { ...out, status: 'FAILED', createdAt: { gte: weekAgo } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 5,
      select: { id: true, leadId: true, channel: true, errorCode: true, createdAt: true, lead: { select: { firstName: true, lastName: true, companyName: true } } },
    }),
    getSettings(tenantId),
  ]);
  const connection = await getMessagingStatus(tenantId);
  return {
    enabled: settings.smsEnabled || settings.whatsappEnabled,
    sentToday,
    sent7Days: sent7,
    delivered7Days: delivered7,
    failed7Days: failed7,
    received7Days: received7,
    paused: connection.connected ? { sms: connection.sms.paused, whatsapp: connection.whatsapp.paused } : { sms: false, whatsapp: false },
    recentFailures: recentFailures.map((f) => ({
      id: f.id,
      leadId: f.leadId,
      leadName: f.lead ? [f.lead.firstName, f.lead.lastName].filter(Boolean).join(' ').trim() || f.lead.companyName || 'A lead' : 'A lead',
      channel: f.channel,
      errorCode: f.errorCode,
      createdAt: f.createdAt,
    })),
  };
}

export { TEMPLATE_PURPOSES };
