// Meta's WhatsApp webhook: ONE public address for every tenant.
//   GET  /api/v1/public/meta/whatsapp/webhook   Meta's verification: the tenant is the one whose verify token it carries.
//   POST /api/v1/public/meta/whatsapp/webhook   messages and delivery updates, signed with X-Hub-Signature-256.
// The body is read raw. The tenant is found from the phone number id in the payload (a guess), and the guess is only
// accepted when the signature of the raw body checks out with THAT tenant's app secret and the WABA id matches. A payload
// signed with tenant A's secret can therefore never act for tenant B: B's secret does not validate it, so B's part of the
// payload is ignored (and a payload with no validated part is refused). Every refusal is the same 403.

import { Request, Response } from 'express';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { decryptSecret } from '../../../common/utils/secret-crypto';
import { stripControl } from '../ai-rep.text';
import { toE164 } from '../voice/phone';
import { applyStatusUpdate, InboundMessage, InboundResult, processInboundMessage } from './messaging-inbound';
import { verifyMetaSignature } from './meta-whatsapp';

export const META_SIGNATURE_HEADER = 'x-hub-signature-256';
const MAX_BODY_BYTES = 1024 * 1024;
const MAX_ENTRIES = 50;
const MAX_ITEMS = 200;
const MAX_BODY_CHARS = 4000;
const WAMID = /^[A-Za-z0-9._=+/-]{10,300}$/;
const ADOPT_WITHIN_MS = 2 * 60 * 60_000;

const forbidden = (res: Response): void => {
  res.status(403).json({ success: false, error: { code: 'INVALID_SIGNATURE' } });
};

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const arr = (v: unknown, max: number): unknown[] => (Array.isArray(v) ? v.slice(0, max) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

/** GET: Meta checks the address once, when the owner saves the webhook in the app. */
export async function verifyHandler(req: Request, res: Response): Promise<void> {
  const mode = str(req.query['hub.mode']);
  const token = str(req.query['hub.verify_token']);
  const challenge = str(req.query['hub.challenge']);
  if (mode !== 'subscribe' || !/^[A-Za-z0-9_-]{16,128}$/.test(token) || !/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) {
    forbidden(res);
    return;
  }
  const row = await prisma.aiRepMetaConnection.findUnique({ where: { verifyToken: token }, select: { id: true } });
  if (!row) {
    forbidden(res);
    return;
  }
  res.status(200).type('text/plain').set('X-Content-Type-Options', 'nosniff').send(challenge);
}

/** The text of an inbound message, or null for a kind that is not a message from the lead (reactions, system notices). */
export function inboundText(m: Record<string, unknown>): string | null {
  const type = str(m.type);
  let text = '';
  if (type === 'text') text = str(obj(m.text)?.body);
  else if (type === 'button') text = str(obj(m.button)?.text);
  else if (type === 'interactive') {
    const i = obj(m.interactive);
    text = str(obj(i?.button_reply)?.title) || str(obj(i?.list_reply)?.title);
  } else if (['image', 'video', 'audio', 'document', 'sticker', 'location', 'contacts'].includes(type)) text = '[The lead sent an attachment]';
  else return null;
  text = stripControl(text).slice(0, MAX_BODY_CHARS);
  return text.trim() ? text : null;
}

const e164FromWaId = (v: unknown): string | null => {
  const digits = str(v);
  return /^\d{6,16}$/.test(digits) ? toE164(`+${digits}`) : null;
};

interface Tenant {
  tenantId: string;
  wabaId: string;
  phoneNumberId: string;
  displayNumber: string | null;
}

async function handleMessage(tenant: Tenant, metadata: Record<string, unknown>, raw: unknown, after: Array<() => Promise<void>>): Promise<void> {
  const m = obj(raw);
  if (!m) return;
  const sid = str(m.id);
  const from = e164FromWaId(m.from);
  const to = tenant.displayNumber || e164FromWaId(str(metadata.display_phone_number).replace(/\D/g, ''));
  const body = inboundText(m);
  if (!WAMID.test(sid) || !from || !to || body === null) return;
  const msg: InboundMessage = { sid, channel: 'WHATSAPP', from, to, body };
  const result: InboundResult = await processInboundMessage(tenant.tenantId, msg);
  if (result.after) after.push(result.after);
}

async function handleStatus(tenant: Tenant, raw: unknown): Promise<void> {
  const s = obj(raw);
  if (!s) return;
  const sid = str(s.id);
  const status = str(s.status).toLowerCase();
  if (!WAMID.test(sid) || !['sent', 'delivered', 'read', 'failed'].includes(status)) return;
  const first = obj(arr(s.errors, 1)[0]);
  const errorCode = typeof first?.code === 'number' && Number.isInteger(first.code) ? first.code : undefined;
  let message = await prisma.aiRepMessage.findFirst({ where: { tenantId: tenant.tenantId, providerSid: sid, direction: 'OUTBOUND' } });
  if (!message) {
    // A send whose answer was lost: the one attempt of this tenant to this recipient that has no id yet takes it (never when unsure).
    const to = e164FromWaId(s.recipient_id);
    if (!to) return;
    const candidates = await prisma.aiRepMessage.findMany({
      where: { tenantId: tenant.tenantId, direction: 'OUTBOUND', channel: 'WHATSAPP', status: 'ATTEMPTING', providerSid: null, toNumber: to, createdAt: { gte: new Date(Date.now() - ADOPT_WITHIN_MS) } },
      take: 2,
    });
    if (candidates.length !== 1) return;
    message = candidates[0];
  }
  await applyStatusUpdate(message, { sid, status, errorCode }, new Date(), 'META');
}

/** POST */
export async function eventsHandler(req: Request, res: Response): Promise<void> {
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > MAX_BODY_BYTES) {
    res.status(400).json({ success: false, error: { code: 'INVALID_BODY' } });
    return;
  }
  let payload: Record<string, unknown> | null = null;
  try {
    payload = obj(JSON.parse(raw.toString('utf8')));
  } catch {
    payload = null;
  }
  if (!payload || payload.object !== 'whatsapp_business_account') {
    res.status(400).json({ success: false, error: { code: 'INVALID_BODY' } });
    return;
  }
  const entries = arr(payload.entry, MAX_ENTRIES).map(obj).filter((e): e is Record<string, unknown> => Boolean(e));
  const phoneIds = new Set<string>();
  for (const entry of entries) {
    for (const change of arr(entry.changes, MAX_ITEMS)) {
      const id = str(obj(obj(obj(change)?.value)?.metadata)?.phone_number_id);
      if (/^\d{5,30}$/.test(id)) phoneIds.add(id);
    }
  }
  const connections = phoneIds.size ? await prisma.aiRepMetaConnection.findMany({ where: { phoneNumberId: { in: [...phoneIds] } } }) : [];
  // Which of the tenants the payload names does its own signature really belong to?
  const header = req.get(META_SIGNATURE_HEADER);
  const authentic = new Map<string, Tenant & { tenantId: string }>();
  for (const c of connections) {
    const secret = decryptSecret(c.appSecretEncrypted);
    if (secret && verifyMetaSignature(secret, raw, header)) {
      authentic.set(c.phoneNumberId, { tenantId: c.tenantId, wabaId: c.wabaId, phoneNumberId: c.phoneNumberId, displayNumber: c.displayNumber });
    }
  }
  if (authentic.size === 0) {
    // Nothing in this payload is trusted. The only thing recorded is that a webhook for these numbers did not match their
    // app secret, so the owner can be told. At most one write per number every 10 minutes.
    const stale = new Date(Date.now() - 10 * 60_000);
    const ids = connections.map((c) => c.id);
    if (ids.length) {
      await prisma.aiRepMetaConnection
        .updateMany({ where: { id: { in: ids }, OR: [{ signatureRefusedAt: null }, { signatureRefusedAt: { lt: stale } }] }, data: { signatureRefusedAt: new Date(), signatureRefusedCount: { increment: 1 } } })
        .catch(() => undefined);
    }
    forbidden(res);
    return;
  }
  // Only a business that uses Meta for WhatsApp takes events from Meta. (A connection in PROBLEM still does.)
  const using = await prisma.aiRepMessagingConnection.findMany({ where: { tenantId: { in: [...authentic.values()].map((t) => t.tenantId) }, whatsappProvider: 'META' }, select: { tenantId: true } });
  const usingIds = new Set(using.map((u) => u.tenantId));
  for (const [phoneId, t] of [...authentic]) if (!usingIds.has(t.tenantId)) authentic.delete(phoneId);
  if (authentic.size === 0) {
    res.status(200).type('text/plain').send('EVENT_RECEIVED'); // signed by the right secret but not used: ignored, no retry wanted
    return;
  }
  // A good signature clears an old "cannot verify" note.
  void prisma.aiRepMetaConnection.updateMany({ where: { phoneNumberId: { in: [...authentic.keys()] }, signatureRefusedAt: { not: null } }, data: { signatureRefusedAt: null } }).catch(() => undefined);

  const after: Array<() => Promise<void>> = [];
  try {
    for (const entry of entries) {
      for (const rawChange of arr(entry.changes, MAX_ITEMS)) {
        const change = obj(rawChange);
        const value = obj(change?.value);
        if (!change || !value || change.field !== 'messages') continue;
        const metadata = obj(value.metadata) ?? {};
        const tenant = authentic.get(str(metadata.phone_number_id));
        // The WABA the change is about must be the tenant's own.
        if (!tenant || str(entry.id) !== tenant.wabaId) continue;
        for (const m of arr(value.messages, MAX_ITEMS)) await handleMessage(tenant, metadata, m, after);
        for (const s of arr(value.statuses, MAX_ITEMS)) await handleStatus(tenant, s);
      }
    }
  } catch (error) {
    logger.error('[AI Rep] could not process a Meta webhook', { error: (error as Error).message });
    res.status(500).json({ success: false, error: { code: 'TEMPORARY_ERROR' } }); // Meta retries; ids already stored are duplicates
    return;
  }
  res.status(200).type('text/plain').send('EVENT_RECEIVED');
  for (const run of after) void run();
}
