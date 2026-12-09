// The tenant's own Meta (WhatsApp Cloud API) connection and the choice of WhatsApp provider. The access token and the
// app secret are stored encrypted (common/utils/secret-crypto), are never returned by any API and never logged.
// Save and "Test connection" verify with Meta's Graph API first: a token that does not work, or a phone number id that
// is not in the WABA, is refused; an outage or an answer that cannot be understood saves nothing.

import crypto from 'crypto';
import { prisma } from '../../../config/database';
import { config } from '../../../config';
import { logger } from '../../../common/utils/logger';
import { BadRequestError, ConflictError, NotFoundError } from '../../../common/errors/HttpErrors';
import { decryptSecret, encryptSecret } from '../../../common/utils/secret-crypto';
import { agentConfig } from '../../ai-agent/agent-config';
import { cleanProviderText } from '../ai-rep.text';
import { withTenantLock } from '../ai-rep.lock';
import { findWabaPhoneNumber, listMetaTemplates, MetaAuth, MetaError, MetaTemplate } from './meta-whatsapp';

export type WhatsAppProvider = 'TWILIO' | 'META';

const ID = /^\d{5,30}$/;
export const UNVERIFIED_MESSAGE = 'Meta could not be reached or its answer could not be checked, so nothing was saved. Try again in a moment.';

export interface MetaConnectionInput {
  wabaId?: string;
  phoneNumberId?: string;
  /** Omit to keep the stored token. */
  accessToken?: string;
  /** Omit to keep the stored app secret. */
  appSecret?: string;
}

/** The one public address for every tenant's Meta webhook (built from the configured API origin, never from a request). */
export function metaWebhookUrl(): string | null {
  const base = agentConfig.publicApiBase;
  return base ? `${base.replace(/\/+$/, '')}/api/${config.app.apiVersion}/public/meta/whatsapp/webhook` : null;
}

const newVerifyToken = () => crypto.randomBytes(24).toString('base64url');

const WEBHOOK_GRACE_MS = 2 * 60 * 60_000;
async function noVerifiedWebhook(tenantId: string, lastVerified: Date | null, since: Date | null): Promise<boolean> {
  const latest = await prisma.aiRepMessage.findFirst({
    where: { tenantId, direction: 'OUTBOUND', channel: 'WHATSAPP', provider: 'META', providerSid: { not: null }, createdAt: { lt: new Date(Date.now() - WEBHOOK_GRACE_MS), ...(since ? { gte: since } : {}) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  return Boolean(latest && (!lastVerified || lastVerified < latest.createdAt));
}

/** What the API may show: ids and the number, whether the secrets are set, never the secrets. */
export async function getMetaStatus(tenantId: string) {
  const [row, messaging] = await Promise.all([
    prisma.aiRepMetaConnection.findUnique({ where: { tenantId } }),
    prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { whatsappProvider: true } }),
  ]);
  const provider = (messaging?.whatsappProvider === 'META' ? 'META' : 'TWILIO') as WhatsAppProvider;
  const webhookUrl = metaWebhookUrl();
  if (!row) return { configured: false as const, provider, webhookUrl };
  return {
    configured: true as const,
    provider,
    wabaId: row.wabaId,
    phoneNumberId: row.phoneNumberId,
    displayNumber: row.displayNumber,
    hasAccessToken: Boolean(row.accessTokenEncrypted),
    hasAppSecret: Boolean(row.appSecretEncrypted),
    verifyToken: row.verifyToken,
    webhookUrl,
    status: row.status as 'NOT_VERIFIED' | 'CONNECTED' | 'PROBLEM',
    lastVerifiedAt: row.lastVerifiedAt,
    lastError: row.lastError ? cleanProviderText(row.lastError, 300) : null,
    lastVerifiedWebhookAt: row.lastVerifiedWebhookAt,
    // Derived from facts only: messages were sent through Meta, a sensible time has passed, and no correctly signed webhook
    // (a delivery status or an inbound message) has arrived since. Nothing an outsider sends can set or clear it.
    signatureProblem: await noVerifiedWebhook(tenantId, row.lastVerifiedWebhookAt, row.phoneNumberIdSavedAt),
  };
}

export interface MetaCreds {
  auth: MetaAuth;
  wabaId: string;
  phoneNumberId: string;
  displayNumber: string | null;
  status: string;
}

export async function getMetaCreds(tenantId: string): Promise<MetaCreds | null> {
  const row = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId } });
  if (!row) return null;
  const accessToken = decryptSecret(row.accessTokenEncrypted);
  const appSecret = decryptSecret(row.appSecretEncrypted);
  if (!accessToken || !appSecret) return null;
  return { auth: { accessToken, appSecret }, wabaId: row.wabaId, phoneNumberId: row.phoneNumberId, displayNumber: row.displayNumber, status: row.status };
}

/** The provider this tenant's WhatsApp uses (Twilio unless the tenant chose Meta). */
export async function whatsappProviderOf(tenantId: string): Promise<WhatsAppProvider> {
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { whatsappProvider: true } });
  return row?.whatsappProvider === 'META' ? 'META' : 'TWILIO';
}

/** Turns a MetaError from a verification into a plain sentence (BadRequestError for the person), or rethrows. */
export function explainMetaFailure(error: unknown, secrets: string[] = []): { definite: boolean; message: string } {
  if (!(error instanceof MetaError)) throw error;
  if (!error.definite || error.kind === 'TRANSIENT') return { definite: false, message: UNVERIFIED_MESSAGE };
  if (error.status === 401 || error.code === 190 || error.code === 102) return { definite: true, message: 'Meta did not accept the access token. Create a new permanent token (System User) and paste it again.' };
  if (error.kind === 'ACCOUNT' || error.status === 403) return { definite: true, message: `Meta refused the request: ${cleanProviderText(error.message, 200, secrets)} Check that the token has the whatsapp_business_management and whatsapp_business_messaging permissions for this account.` };
  if (error.kind === 'RATE') return { definite: false, message: 'Meta asked us to slow down. Try again in a minute.' };
  return { definite: true, message: `Meta did not accept the WhatsApp Business Account id: ${cleanProviderText(error.message, 200, secrets)}` };
}

export interface VerifyResult {
  displayNumber: string | null;
}

/** Throws BadRequestError with a plain sentence when the token does not work, the id is not in the WABA, or Meta cannot be checked. */
export async function verifyWithMeta(auth: MetaAuth, wabaId: string, phoneNumberId: string): Promise<VerifyResult> {
  try {
    const found = await findWabaPhoneNumber(auth, wabaId, phoneNumberId);
    if (!found) throw new BadRequestError('This phone number id does not belong to that WhatsApp Business Account. Copy the Phone number ID from the same account in Meta (WhatsApp, API setup).');
    return { displayNumber: found.displayNumber };
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode === 400) throw error;
    throw new BadRequestError(explainMetaFailure(error, [auth.accessToken, auth.appSecret ?? '']).message);
  }
}

function cleanId(value: string | undefined, field: string): string | undefined {
  if (value === undefined) return undefined;
  const v = value.trim();
  if (!ID.test(v)) throw new BadRequestError(`${field}: this is a number of 5 to 30 digits, copied from Meta`);
  return v;
}

export async function saveMetaConnection(tenantId: string, input: MetaConnectionInput) {
  const wabaIdIn = cleanId(input.wabaId, 'wabaId');
  const phoneIdIn = cleanId(input.phoneNumberId, 'phoneNumberId');
  const tokenIn = input.accessToken?.trim();
  const secretIn = input.appSecret?.trim();
  if (tokenIn && !/^[\x21-\x7e]{20,1000}$/.test(tokenIn)) throw new BadRequestError('accessToken: paste the permanent access token as Meta shows it (no spaces)');
  if (secretIn && !/^[A-Za-z0-9]{16,100}$/.test(secretIn)) throw new BadRequestError('appSecret: the app secret is letters and digits, copied from your Meta app (Settings, Basic)');

  let switchedOff = false;
  await withTenantLock(tenantId, 'meta', async () => {
    const existing = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId } });
    const wabaId = wabaIdIn ?? existing?.wabaId;
    const phoneNumberId = phoneIdIn ?? existing?.phoneNumberId;
    if (!wabaId || !phoneNumberId) throw new BadRequestError('wabaId and phoneNumberId: both are needed the first time');
    if (!existing && (!tokenIn || !secretIn)) throw new BadRequestError('accessToken and appSecret: both are needed the first time');
    const accessToken = tokenIn || decryptSecret(existing?.accessTokenEncrypted);
    const appSecret = secretIn || decryptSecret(existing?.appSecretEncrypted);
    if (!accessToken || !appSecret) throw new BadRequestError('accessToken and appSecret: the saved values cannot be read, enter them again');

    // A phone number id belongs to one tenant only (the message does not say which).
    const other = await prisma.aiRepMetaConnection.findFirst({ where: { phoneNumberId, NOT: { tenantId } }, select: { id: true } });
    if (other) throw new ConflictError('This phone number id is already connected to another account.');

    const { displayNumber } = await verifyWithMeta({ accessToken, appSecret }, wabaId, phoneNumberId);

    const data = {
      wabaId,
      phoneNumberId,
      displayNumber,
      accessTokenEncrypted: tokenIn ? encryptSecret(tokenIn) : (existing?.accessTokenEncrypted as string),
      appSecretEncrypted: secretIn ? encryptSecret(secretIn) : (existing?.appSecretEncrypted as string),
      status: 'CONNECTED',
      lastVerifiedAt: new Date(),
      lastError: null,
    };
    // A different phone number id is a different number: WhatsApp goes off until the owner has tested it and switched it on.
    const numberChanged = Boolean(existing && existing.phoneNumberId !== phoneNumberId);
    try {
      await prisma.$transaction(async (tx) => {
        await tx.aiRepMetaConnection.upsert({ where: { tenantId }, create: { tenantId, verifyToken: newVerifyToken(), ...data }, update: numberChanged ? { ...data, lastVerifiedWebhookAt: null, phoneNumberIdSavedAt: new Date() } : data });
        if (numberChanged) {
          const off = await tx.aiRepSettings.updateMany({ where: { tenantId, whatsappEnabled: true }, data: { whatsappEnabled: false } });
          switchedOff = off.count > 0;
        }
      });
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2002') throw new ConflictError('This phone number id is already connected to another account.');
      throw error;
    }
    // New credentials or a new number start with a clean health record.
    if (tokenIn || phoneIdIn) await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId }, data: { whatsappFailureCount: 0, whatsappTransientCount: 0, whatsappTransientSince: null } });
  });
  return { ...(await getMetaStatus(tenantId)), whatsappSwitchedOff: switchedOff };
}

/** "Test connection": checks again with the saved values. A definite answer updates the status; an outage changes nothing. */
export async function testMetaConnection(tenantId: string): Promise<{ ok: boolean; message: string }> {
  const creds = await getMetaCreds(tenantId);
  if (!creds) return { ok: false, message: 'There is no Meta connection to test. Save the details first.' };
  try {
    const found = await findWabaPhoneNumber(creds.auth, creds.wabaId, creds.phoneNumberId);
    if (!found) {
      const message = 'This phone number id does not belong to that WhatsApp Business Account any more.';
      await prisma.aiRepMetaConnection.updateMany({ where: { tenantId }, data: { status: 'PROBLEM', lastError: message } });
      return { ok: false, message };
    }
    await prisma.aiRepMetaConnection.updateMany({ where: { tenantId }, data: { status: 'CONNECTED', lastVerifiedAt: new Date(), lastError: null, ...(found.displayNumber ? { displayNumber: found.displayNumber } : {}) } });
    return { ok: true, message: `Connected. Meta accepted the token and the number${found.displayNumber ? ` ${found.displayNumber}` : ''} is in your WhatsApp Business Account.` };
  } catch (error) {
    const secrets = [creds.auth.accessToken, creds.auth.appSecret ?? ''];
    const out = explainMetaFailure(error, secrets);
    if (out.definite) await prisma.aiRepMetaConnection.updateMany({ where: { tenantId }, data: { status: 'PROBLEM', lastError: out.message } });
    return { ok: false, message: out.definite ? out.message : 'Could not verify with Meta, try again.' };
  }
}

/** A new verify token (the owner then pastes it into Meta again). */
export async function rotateMetaVerifyToken(tenantId: string) {
  const { count } = await prisma.aiRepMetaConnection.updateMany({ where: { tenantId }, data: { verifyToken: newVerifyToken() } });
  if (!count) throw new NotFoundError('There is no Meta connection');
  return getMetaStatus(tenantId);
}

export async function removeMetaConnection(tenantId: string) {
  await withTenantLock(tenantId, 'meta', async () => {
    await prisma.aiRepMetaConnection.deleteMany({ where: { tenantId } });
    await prisma.aiRepMessagingConnection.updateMany({ where: { tenantId, whatsappProvider: 'META' }, data: { whatsappProvider: 'TWILIO' } });
    await prisma.aiRepSettings.updateMany({ where: { tenantId, whatsappEnabled: true }, data: { whatsappEnabled: false } });
    // Templates of that provider are no longer usable.
    await prisma.aiRepWhatsAppTemplate.updateMany({ where: { tenantId, provider: 'META' }, data: { active: false } });
  });
  return getMetaStatus(tenantId);
}

/**
 * The owner's choice of WhatsApp provider. META needs a verified Meta connection. Changing the provider switches
 * WhatsApp off (the owner turns it on again once the new provider is ready), so nothing starts sending by surprise.
 */
export async function setWhatsAppProvider(tenantId: string, provider: WhatsAppProvider) {
  await withTenantLock(tenantId, 'meta', async () => {
    if (provider === 'META') {
      const meta = await prisma.aiRepMetaConnection.findUnique({ where: { tenantId }, select: { status: true } });
      if (!meta) throw new BadRequestError('Save and verify the Meta connection first, then choose Meta.');
      if (meta.status !== 'CONNECTED') throw new BadRequestError('The Meta connection is not verified. Use "Test connection" first.');
    }
    const current = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { whatsappProvider: true } });
    if ((current?.whatsappProvider ?? 'TWILIO') === provider) return;
    await prisma.aiRepMessagingConnection.upsert({ where: { tenantId }, create: { tenantId, whatsappProvider: provider }, update: { whatsappProvider: provider, whatsappFailureCount: 0, whatsappTransientCount: 0, whatsappTransientSince: null } });
    await prisma.aiRepSettings.updateMany({ where: { tenantId, whatsappEnabled: true }, data: { whatsappEnabled: false } });
  });
  return getMetaStatus(tenantId);
}

const DEFAULT_VARIABLES = ['LEAD_FIRST_NAME', 'REP_NAME', 'BUSINESS_NAME', 'PRODUCT'];

export interface SyncResult {
  total: number;
  approved: number;
  created: number;
  updated: number;
  removed: number;
}

/**
 * Pulls the WABA's templates from Meta into the template table (all pages). New ones arrive switched off and without a
 * purpose mapping; the owner chooses a purpose and which facts fill {{1}}... in the existing template editor. Only an
 * APPROVED template can be switched on or sent. The owner's own choices (purpose, variables, on/off) are kept on a repeat sync,
 * except that a template Meta no longer approves is switched off. Nothing is written unless the whole list was read.
 */
export async function syncMetaTemplates(tenantId: string): Promise<SyncResult> {
  const creds = await getMetaCreds(tenantId);
  if (!creds) throw new BadRequestError('Connect your Meta account first, then sync the templates.');
  let remote: MetaTemplate[];
  try {
    remote = await listMetaTemplates(creds.auth, creds.wabaId);
  } catch (error) {
    throw new BadRequestError(explainMetaFailure(error, [creds.auth.accessToken, creds.auth.appSecret ?? '']).message.replace('nothing was saved', 'no template was changed'));
  }
  const now = new Date();
  let created = 0;
  let updated = 0;
  // One sync at a time per business: two clicks at once queue up and leave one row per template.
  const removed = await withTenantLock(tenantId, 'meta-sync', async () => {
  await prisma.$transaction(async (tx) => {
    for (const t of remote) {
      const key = `meta:${t.name}:${t.language}`;
      const status = t.unsupported ? 'UNSUPPORTED' : t.status;
      const usable = status === 'APPROVED';
      const found = await tx.aiRepWhatsAppTemplate.findFirst({ where: { tenantId, contentSid: key } });
      if (found) {
        await tx.aiRepWhatsAppTemplate.updateMany({
          where: { id: found.id, tenantId },
          data: { provider: 'META', name: t.name, language: t.language, preview: t.body || null, providerStatus: status, variableCount: t.variableCount, syncedAt: now, ...(usable ? {} : { active: false }) },
        });
        updated++;
      } else {
        await tx.aiRepWhatsAppTemplate.create({
          data: {
            tenantId,
            purpose: 'UNASSIGNED',
            name: t.name,
            contentSid: key,
            language: t.language,
            variables: t.variableCount <= DEFAULT_VARIABLES.length ? DEFAULT_VARIABLES.slice(0, t.variableCount) : [],
            preview: t.body || null,
            active: false,
            provider: 'META',
            providerStatus: status,
            variableCount: t.variableCount,
            syncedAt: now,
          },
        });
        created++;
      }
    }
  });
  // Templates this tenant had from Meta that Meta no longer lists: kept as a record, switched off.
  const gone = await prisma.aiRepWhatsAppTemplate.updateMany({ where: { tenantId, provider: 'META', syncedAt: { not: null, lt: now }, providerStatus: { not: 'DELETED' } }, data: { providerStatus: 'DELETED', active: false } });
  return gone.count;
  }).catch((error) => {
    if (error instanceof BadRequestError) throw error;
    logger.error('[AI Rep] template sync could not be saved', { tenantId, error: error instanceof Error ? error.name : 'error' });
    throw new BadRequestError('The templates could not be saved. Nothing was changed. Try again in a moment.');
  });
  return { total: remote.length, approved: remote.filter((t) => !t.unsupported && t.status === 'APPROVED').length, created, updated, removed };
}
