// Receives the AI agent platform's result events.
// Signature: header "X-Agent-Signature: t=<unix seconds>,v1=<hex>" where
// v1 = HMAC-SHA256(secret, t + "." + rawBody). A timestamp more than 5 minutes
// off is rejected; the comparison is constant time. Each event id is handled once.

import crypto from 'crypto';
import { Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { applyCallResult } from '../ai-rep.call-results';
import { applyFollowUp } from './call-tools';
import { getWebhookSecret } from './voice-connection';
import { VoiceResultEvent } from './voice-client';

export const SIGNATURE_HEADER = 'x-agent-signature';
const MAX_CLOCK_SKEW_SECONDS = 5 * 60;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
export const WEBHOOK_EVENT_KEEP_DAYS = 30;
const WEBHOOK_PURGE_BATCH = 200;

/**
 * Housekeeping for the worker: deletes de-duplication rows older than 30 days, one small batch per call.
 * The platform stops retrying a webhook after 6 hours, so older ids can never come back. Each row is
 * deleted by (tenantId, id). Returns how many rows were deleted.
 */
export async function purgeOldWebhookEvents(now: Date = new Date(), batch: number = WEBHOOK_PURGE_BATCH): Promise<number> {
  const cutoff = new Date(now.getTime() - WEBHOOK_EVENT_KEEP_DAYS * 24 * 60 * 60_000);
  const old = await prisma.aiRepWebhookEvent.findMany({ where: { receivedAt: { lt: cutoff } }, orderBy: { receivedAt: 'asc' }, take: batch, select: { tenantId: true, id: true } });
  if (!old.length) return 0;
  const byTenant = new Map<string, string[]>();
  for (const row of old) byTenant.set(row.tenantId, [...(byTenant.get(row.tenantId) ?? []), row.id]);
  let deleted = 0;
  for (const [tenantId, ids] of byTenant) {
    const result = await prisma.aiRepWebhookEvent.deleteMany({ where: { tenantId, id: { in: ids }, receivedAt: { lt: cutoff } } });
    deleted += result.count;
  }
  return deleted;
}

export function signVoiceEvent(secret: string, timestamp: number, rawBody: string): string {
  return `t=${timestamp},v1=${crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')}`;
}

export type SignatureCheck = 'ok' | 'missing' | 'malformed' | 'expired' | 'mismatch';

/** Checks the header against the raw body. Several v1 values are accepted (secret rotation). */
export function verifyVoiceSignature(secret: string, header: string | undefined, rawBody: string | Buffer, nowMs: number = Date.now()): SignatureCheck {
  if (!secret || !header) return 'missing';
  let timestamp = '';
  const signatures: string[] = [];
  for (const part of header.split(',')) {
    const [key, ...rest] = part.trim().split('=');
    const value = rest.join('=');
    if (key === 't') timestamp = value;
    else if (key === 'v1') signatures.push(value);
  }
  const seconds = Number(timestamp);
  if (!/^\d{1,12}$/.test(timestamp) || !Number.isInteger(seconds) || signatures.length === 0) return 'malformed';
  if (Math.abs(nowMs / 1000 - seconds) > MAX_CLOCK_SKEW_SECONDS) return 'expired';
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.`).update(rawBody).digest();
  for (const signature of signatures) {
    if (!/^[0-9a-f]{64}$/i.test(signature)) continue;
    const given = Buffer.from(signature, 'hex');
    if (given.length === expected.length && crypto.timingSafeEqual(given, expected)) return 'ok';
  }
  return 'mismatch';
}

const transcriptLine = z.object({ speaker: z.string(), text: z.string(), at: z.number().optional() }).passthrough();

const eventSchema = z
  .object({
    id: z.string().min(1).max(200),
    type: z.string().min(1).max(60),
    callId: z.string().min(1).max(200),
    externalLeadId: z.string().max(200).optional().nullable(),
    idempotencyKey: z.string().max(300).optional().nullable(),
    status: z.string().min(1).max(40),
    durationSeconds: z.number().optional().nullable(),
    salesOutcome: z.string().max(40).optional().nullable(),
    callbackAt: z.string().max(60).optional().nullable(),
    summary: z.string().optional().nullable(),
    nextAction: z.string().optional().nullable(),
    sentiment: z.string().max(100).optional().nullable(),
    transcript: z.array(transcriptLine).optional().nullable(),
    hasRecording: z.boolean().optional(),
    // call.follow_up_needed: the platform could not finish a tool call during the call.
    followUp: z.object({ tool: z.string().max(60), reason: z.string().max(40).optional() }).passthrough().optional().nullable(),
  })
  .passthrough();

export type VoiceWebhookEvent = z.infer<typeof eventSchema>;

const HANDLED_TYPES = ['call.finished', 'call.summarized'];

/** Finds the CRM call this event is about, by platform call id or by our idempotency key; always inside the tenant. */
async function findCall(tenantId: string, event: VoiceWebhookEvent) {
  const or: Array<Record<string, string>> = [{ platformCallId: event.callId }];
  if (event.idempotencyKey) or.push({ idempotencyKey: event.idempotencyKey });
  return prisma.aiRepCall.findFirst({ where: { tenantId, OR: or }, select: { id: true, platformCallId: true } });
}

/** Does the work for one verified event. Throws only on unexpected errors. */
export async function processVoiceEvent(tenantId: string, event: VoiceWebhookEvent, now: Date = new Date()): Promise<{ handled: boolean; reason?: string }> {
  if (event.type === 'call.follow_up_needed') {
    const row = await findCall(tenantId, event);
    if (!row) return { handled: false, reason: 'unknown call' };
    if (!event.followUp) return { handled: false, reason: 'no follow-up details' };
    return applyFollowUp(tenantId, row.id, event.followUp);
  }
  if (!HANDLED_TYPES.includes(event.type)) return { handled: false, reason: 'unhandled type' };
  const call = await findCall(tenantId, event);
  if (!call) return { handled: false, reason: 'unknown call' };
  const body: VoiceResultEvent = {
    id: event.id,
    type: event.type as VoiceResultEvent['type'],
    callId: event.callId,
    status: event.status as VoiceResultEvent['status'],
    durationSeconds: event.durationSeconds ?? undefined,
    salesOutcome: (event.salesOutcome ?? undefined) as VoiceResultEvent['salesOutcome'],
    callbackAt: event.callbackAt ?? undefined,
    summary: event.summary ?? undefined,
    nextAction: event.nextAction ?? undefined,
    sentiment: event.sentiment ?? undefined,
    transcript: (event.transcript ?? undefined) as VoiceResultEvent['transcript'],
    hasRecording: event.hasRecording,
  };
  const result = await applyCallResult(tenantId, call.id, body, now);
  return { handled: result.acted, reason: result.reason };
}

const reject = (res: Response, status: number, code: string) => res.status(status).json({ success: false, error: { code } });

/**
 * POST /public/ai-rep/voice-events/:tenantId. The body arrives raw (express.raw is mounted
 * for this path in app.ts) because the signature covers the exact bytes. The answer is
 * sent as soon as the event is accepted and recorded; the work is done after it.
 */
export async function voiceEventsHandler(req: Request, res: Response): Promise<void> {
  const tenantId = String(req.params.tenantId || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(tenantId)) {
    reject(res, 404, 'NOT_FOUND');
    return;
  }
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > MAX_BODY_BYTES) {
    reject(res, 400, 'INVALID_BODY');
    return;
  }

  const secret = await getWebhookSecret(tenantId);
  // The same answer for "no such tenant", "no secret" and "wrong signature": nothing to probe.
  if (verifyVoiceSignature(secret, req.get(SIGNATURE_HEADER), raw) !== 'ok') {
    reject(res, 401, 'INVALID_SIGNATURE');
    return;
  }

  let event: VoiceWebhookEvent;
  try {
    const parsed = eventSchema.safeParse(JSON.parse(raw.toString('utf8')));
    if (!parsed.success) {
      reject(res, 400, 'INVALID_EVENT');
      return;
    }
    event = parsed.data;
  } catch {
    reject(res, 400, 'INVALID_EVENT');
    return;
  }

  // De-duplicate on the platform's event id.
  try {
    await prisma.aiRepWebhookEvent.create({ data: { id: event.id, tenantId } });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') {
      res.status(200).json({ success: true, duplicate: true });
      return;
    }
    logger.error('[AI Rep] could not record a voice event', { error: (error as Error).message });
    reject(res, 500, 'TEMPORARY_ERROR'); // not recorded, so the platform's retry is handled normally
    return;
  }

  res.status(200).json({ success: true });

  // After the answer: a failure here is logged; the call is recovered by polling.
  void processVoiceEvent(tenantId, event).catch(async (error) => {
    logger.error('[AI Rep] voice event failed', { eventId: event.id, error: (error as Error).message });
    // Forget the id so a retry of this event, if the platform sends one, is processed.
    await prisma.aiRepWebhookEvent.deleteMany({ where: { id: event.id, tenantId } }).catch(() => undefined);
  });
}
