// The tenant's connection to the AI agent platform. The API key and the webhook
// secret are stored encrypted with the same helper as mailbox passwords
// (common/utils/secret-crypto) and are never returned by any API.

import { prisma } from '../../../config/database';
import { BadRequestError } from '../../../common/errors/HttpErrors';
import { decryptSecret, encryptSecret } from '../../../common/utils/secret-crypto';
import { createVoiceClient, validVoiceBaseUrl, VoiceClient } from './voice-client';

export interface VoiceConnectionInput {
  baseUrl: string;
  /** Omit to keep the stored key. */
  apiKey?: string;
  /** Omit to keep the stored secret. */
  webhookSecret?: string;
  enabled?: boolean;
}

/** What the API may show: no secrets, only whether they are set. */
export async function getConnectionStatus(tenantId: string) {
  const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId } });
  if (!row) return { connected: false as const };
  return {
    connected: true as const,
    baseUrl: row.baseUrl,
    enabled: row.enabled,
    hasApiKey: Boolean(row.apiKeyEncrypted),
    hasWebhookSecret: Boolean(row.webhookSecretEncrypted),
    failureCount: row.failureCount,
    lastError: row.lastError,
    lastOkAt: row.lastOkAt,
  };
}

export async function saveConnection(tenantId: string, input: VoiceConnectionInput) {
  const baseUrl = input.baseUrl.trim().replace(/\/+$/, '');
  if (!validVoiceBaseUrl(baseUrl)) throw new BadRequestError('baseUrl: must be a public https address, for example https://voice.example.com (private and internal addresses are not allowed)');
  const existing = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId } });
  const apiKey = input.apiKey?.trim();
  const webhookSecret = input.webhookSecret?.trim();
  if (!existing && (!apiKey || !webhookSecret)) throw new BadRequestError('apiKey and webhookSecret: both are needed the first time');
  const data = {
    baseUrl,
    ...(apiKey ? { apiKeyEncrypted: encryptSecret(apiKey) } : {}),
    ...(webhookSecret ? { webhookSecretEncrypted: encryptSecret(webhookSecret) } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    // A new address or key starts clean.
    ...(apiKey || (existing && existing.baseUrl !== baseUrl) ? { failureCount: 0, lastError: null, pausedAt: null } : {}),
  };
  await prisma.aiRepVoiceConnection.upsert({
    where: { tenantId },
    create: {
      tenantId,
      baseUrl,
      apiKeyEncrypted: encryptSecret(apiKey!),
      webhookSecretEncrypted: encryptSecret(webhookSecret!),
      enabled: input.enabled ?? true,
    },
    update: data,
  });
  return getConnectionStatus(tenantId);
}

export async function removeConnection(tenantId: string) {
  await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId } });
}

/** A client for the tenant's platform, or null when there is no enabled connection. */
export async function getVoiceClient(tenantId: string): Promise<VoiceClient | null> {
  const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId } });
  if (!row || !row.enabled) return null;
  const apiKey = decryptSecret(row.apiKeyEncrypted);
  if (!apiKey) return null;
  return createVoiceClient({ baseUrl: row.baseUrl, apiKey });
}

/** The webhook secret for signature checks (empty string when missing or unreadable). */
export async function getWebhookSecret(tenantId: string): Promise<string> {
  const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId }, select: { webhookSecretEncrypted: true } });
  return row ? decryptSecret(row.webhookSecretEncrypted) : '';
}

/** Healthy = connected, enabled, key readable and fewer than 3 failed starts in a row. */
export const VOICE_MAX_FAILURES = 3;

export async function connectionHealthy(tenantId: string): Promise<boolean> {
  const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId } });
  return Boolean(row && row.enabled && row.apiKeyEncrypted && row.failureCount < VOICE_MAX_FAILURES);
}

/** Connected and enabled but paused after repeated failed starts: it may come back by itself (the worker tests it). */
export async function connectionPaused(tenantId: string): Promise<boolean> {
  const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId }, select: { enabled: true, apiKeyEncrypted: true, failureCount: true } });
  return Boolean(row && row.enabled && row.apiKeyEncrypted && row.failureCount >= VOICE_MAX_FAILURES);
}

export const NOTICE_MIN_GAP_MS = 6 * 60 * 60_000;

/**
 * Claims the right to tell the owner that calls paused or resumed. At most one notice of each kind per 6 hours
 * per tenant, so a platform that flaps does not send a pair of notices every cycle. Atomic: of several
 * callers at once only one gets true.
 */
export async function claimOwnerNotice(tenantId: string, kind: 'paused' | 'resumed' | 'account', now: Date = new Date()): Promise<boolean> {
  const field = kind === 'paused' ? 'pausedNotifiedAt' : kind === 'account' ? 'accountNotifiedAt' : 'resumedNotifiedAt';
  const cutoff = new Date(now.getTime() - NOTICE_MIN_GAP_MS);
  const claim = await prisma.aiRepVoiceConnection.updateMany({
    where: { tenantId, OR: [{ [field]: null }, { [field]: { lte: cutoff } }] },
    data: { [field]: now },
  });
  return claim.count > 0;
}

export async function recordVoiceSuccess(tenantId: string): Promise<void> {
  await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId }, data: { failureCount: 0, lastError: null, lastOkAt: new Date(), pausedAt: null } });
}

/** Counts one failed start; returns the new count. */
export async function recordVoiceFailure(tenantId: string, message: string): Promise<number> {
  const updated = await prisma.aiRepVoiceConnection.updateMany({
    where: { tenantId },
    data: { failureCount: { increment: 1 }, lastError: message.replace(/\s+/g, ' ').slice(0, 300) },
  });
  if (!updated.count) return 0;
  const row = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId }, select: { failureCount: true } });
  if (row && row.failureCount >= VOICE_MAX_FAILURES) await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId, pausedAt: null }, data: { pausedAt: new Date() } });
  return row?.failureCount ?? 0;
}
