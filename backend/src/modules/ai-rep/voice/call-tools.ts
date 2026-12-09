// The tools the AI uses during a live call (Phase 4 part B). The AI agent platform forwards each lookup as a signed
// request to <voice-events address>/tools/<name>; this file answers it. Contract: the platform's docs/crm-call-tools.md.
//
// Rules this file keeps:
//  - The signature is checked exactly like the result webhook (same secret, raw body, 300 s tolerance); each request
//    id is handled once.
//  - Every request is bound to one open call: the call id must be an open AI call of THIS tenant and belong to the
//    external lead id of the request. Anything else is a 200 "success: false" with a fixed message, never data.
//  - No model call and bounded queries: a tool answers in well under a second.
//  - Answers are plain facts: one short sentence and a small flat data object, no markup, no instructions.

import { Request, Response } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { tasksService } from '../../tasks/tasks.service';
import { createTaskSchema } from '../../tasks/tasks.validators';
import { Enrollment, leadName, save } from '../ai-rep.actions';
import { callbackTime } from '../ai-rep.call-results';
import { logEvent } from '../ai-rep.events';
import { callTimeZone, localParts, resolveTimeZone, validTimeZone, zonedInstant } from '../ai-rep.guard';
import { getSettings } from '../ai-rep.settings';
import { onMeetingBooked } from '../booking/booking.hooks';
import { bookMeeting } from '../booking/booking.service';
import { getAvailability } from '../booking/availability';
import { pickOffers, Slot } from '../booking/slots';
import { getFreeSlots } from '../booking/slots.service';
import { parseCallbackTime, parseDay } from './call-tools.time';
import { getWebhookSecret } from './voice-connection';
import { SIGNATURE_HEADER, verifyVoiceSignature } from './voice-webhook';

export const TOOL_NAMES = ['get_product_info', 'check_availability', 'book_meeting', 'request_callback', 'mark_do_not_call'] as const;
export type ToolName = (typeof TOOL_NAMES)[number];
export const isToolName = (value: unknown): value is ToolName => (TOOL_NAMES as readonly string[]).includes(String(value));

export const DNC_TOOL_SOURCE = 'ai-rep-call-tool';
const MAX_BODY_BYTES = 16 * 1024;
const MESSAGE_MAX = 240;
const DATA_MAX_CHARS = 1800;
const DEADLINE_MS = 1700; // the platform gives each tool 2 seconds in all
const MAX_REMEMBERED_SLOTS = 12;
const MAX_SLOTS = 3;
const ACTIVE = ['ACTIVE', 'PAUSED', 'PENDING_APPROVAL'];

export interface ToolReply {
  success: boolean;
  message: string;
  data?: Record<string, unknown>;
}

const NOT_THIS_CALL: ToolReply = { success: false, message: 'I cannot do that for this call.' };
const BUSY: ToolReply = { success: false, message: 'I could not check that just now. Say that someone will follow up.' };
const BAD_ARGS: ToolReply = { success: false, message: 'I did not understand that request.' };

// ---------------------------------------------------------------- text and data cleaning

/** One safe line: no control characters, no markup characters, bounded. */
export function plain(value: unknown, max: number): string {
  let out = '';
  for (const ch of String(value ?? '')) {
    const code = ch.codePointAt(0) ?? 0;
    out += code < 32 || code === 127 || '<>{}[]`'.includes(ch) ? ' ' : ch;
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, max);
}

function cleanData(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return plain(value, 300);
  if (Array.isArray(value)) return depth >= 3 ? undefined : value.slice(0, 5).map((v) => cleanData(v, depth + 1)).filter((v) => v !== undefined);
  if (typeof value === 'object') {
    if (depth >= 3) return undefined;
    const out: Record<string, unknown> = {};
    for (const [key, v] of Object.entries(value as Record<string, unknown>).slice(0, 12)) {
      const cleaned = cleanData(v, depth + 1);
      if (cleaned !== undefined) out[plain(key, 40)] = cleaned;
    }
    return out;
  }
  return undefined;
}

/** The answer exactly as the contract allows it: message 1-240 plain characters, small flat data. */
export function shapeReply(reply: ToolReply): ToolReply {
  const message = plain(reply.message, MESSAGE_MAX) || (reply.success ? 'Done.' : 'That did not work.');
  const out: ToolReply = { success: Boolean(reply.success), message };
  if (reply.data) {
    const data = cleanData(reply.data) as Record<string, unknown> | undefined;
    if (data && Object.keys(data).length && JSON.stringify(data).length <= DATA_MAX_CHARS) out.data = data;
  }
  return out;
}

// ---------------------------------------------------------------- the request

const bodySchema = z
  .object({
    tool: z.string().min(1).max(60),
    callId: z.string().min(1).max(200),
    externalLeadId: z.string().min(1).max(200),
    arguments: z.record(z.unknown()).optional().default({}),
    requestId: z.string().min(1).max(100),
    sentAt: z.string().max(60).optional(),
  })
  .passthrough();

const argSchemas = {
  get_product_info: z.object({ name: z.string().trim().min(1).max(120) }).passthrough(),
  check_availability: z.object({ day: z.string().trim().max(40).optional() }).passthrough(),
  book_meeting: z.object({ slot: z.string().trim().min(1).max(80) }).passthrough(),
  request_callback: z.object({ time: z.string().trim().min(1).max(80) }).passthrough(),
  mark_do_not_call: z.object({}).passthrough(),
} as const;

/** Handles each request id once. */
async function claimOnce(tenantId: string, key: string): Promise<boolean> {
  try {
    await prisma.aiRepWebhookEvent.create({ data: { tenantId, id: key.slice(0, 200) } });
    return true;
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2002') return false;
    throw error;
  }
}
const forget = (tenantId: string, key: string) => prisma.aiRepWebhookEvent.deleteMany({ where: { tenantId, id: key.slice(0, 200) } }).catch(() => undefined);

type OpenCall = NonNullable<Awaited<ReturnType<typeof findOpenCall>>>;

/** The call this request is about, only when it is open, in this tenant and for this lead. */
async function findOpenCall(tenantId: string, callId: string, leadId: string, anyStatus = false) {
  return prisma.aiRepCall.findFirst({
    where: anyStatus ? { tenantId, platformCallId: callId, leadId } : { tenantId, platformCallId: callId, leadId, status: 'DIALING', resultHandledAt: null, endedAt: null },
    select: { id: true, tenantId: true, enrollmentId: true, leadId: true, toNumber: true, offeredSlots: true, callbackAt: true },
  });
}

type ToolLead = { id: string; firstName: string | null; lastName: string | null; companyName: string | null; email: string | null; phone: string | null; mobileNo: string | null; country: string | null; timezone: string | null };

interface Ctx {
  tenantId: string;
  call: OpenCall;
  enrollment: Enrollment;
  lead: ToolLead;
  now: Date;
  requestId: string;
  timeZone: string;
}

// ---------------------------------------------------------------- slots as the AI says them

/** "2026-12-14T10:00:00-05:00": the same instant written in the zone (what book_meeting is sent back). */
export function isoInZone(date: Date, timeZone: string): string {
  const p = localParts(date, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  const offset = Math.round((wall - Math.floor(date.getTime() / 60_000) * 60_000) / 60_000);
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  const n = (v: number) => String(v).padStart(2, '0');
  return `${p.year}-${n(p.month)}-${n(p.day)}T${n(p.hour)}:${n(p.minute)}:00${sign}${n(Math.floor(abs / 60))}:${n(abs % 60)}`;
}

/** "Monday 14 December at 10:00 AM". */
export function spokenTime(date: Date, timeZone: string): string {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: zone, weekday: 'long', day: 'numeric', month: 'long' }).format(date).replace(',', '');
  const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
  return `${day} at ${time}`;
}

const slotView = (s: Slot, tz: string) => ({ slot: isoInZone(s.startsAt, tz), label: spokenTime(s.startsAt, tz) });

function readOffers(value: unknown, now: Date): Date[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((o) => new Date((o as { startsAt?: string })?.startsAt as string))
    .filter((d) => !Number.isNaN(d.getTime()) && d.getTime() > now.getTime());
}

async function rememberOffers(ctx: Ctx, picks: Date[]): Promise<void> {
  const kept = [...picks, ...readOffers(ctx.call.offeredSlots, ctx.now)];
  const unique = [...new Map(kept.map((d) => [d.getTime(), d])).values()].slice(0, MAX_REMEMBERED_SLOTS);
  const value = unique.map((d) => ({ startsAt: d.toISOString() }));
  await prisma.aiRepCall.updateMany({ where: { id: ctx.call.id, tenantId: ctx.tenantId }, data: { offeredSlots: value as Prisma.InputJsonValue } });
  ctx.call.offeredSlots = value as unknown as Prisma.JsonValue;
}

// ---------------------------------------------------------------- the tools

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Product = { name: string; description?: string; idealFor?: string; price?: string; benefits?: string[] };

/** Exact name first, then one that contains or is contained, then the most shared words (at least half). */
export function findProduct(products: Product[], asked: string): Product | null {
  const q = norm(asked);
  if (!q) return null;
  const named = products.map((p) => ({ p, n: norm(p.name) }));
  const exact = named.find((x) => x.n === q);
  if (exact) return exact.p;
  const contains = named.filter((x) => x.n && (x.n.includes(q) || q.includes(x.n)));
  if (contains.length) return contains.sort((a, b) => Math.abs(a.n.length - q.length) - Math.abs(b.n.length - q.length))[0].p;
  const words = new Set(q.split(' ').filter((w) => w.length > 2));
  let best: { p: Product; score: number } | null = null;
  for (const x of named) {
    const mine = x.n.split(' ').filter((w) => w.length > 2);
    if (!mine.length || !words.size) continue;
    const shared = mine.filter((w) => words.has(w)).length;
    const score = shared / Math.max(mine.length, words.size);
    if (shared && score >= 0.5 && (!best || score > best.score)) best = { p: x.p, score };
  }
  return best?.p ?? null;
}

async function getProductInfo(ctx: Ctx, args: { name: string }): Promise<ToolReply> {
  const settings = await getSettings(ctx.tenantId);
  const product = findProduct(settings.knowledge.products || [], args.name);
  if (!product) return { success: false, message: 'I do not have that product.' };
  const bits = [`${plain(product.name, 80)}: ${plain(product.description, 120) || 'no description on file'}.`];
  bits.push(product.price ? `The price is ${plain(product.price, 60)}.` : 'There is no price on file; someone can confirm it.');
  const data: Record<string, unknown> = { name: plain(product.name, 80), description: plain(product.description, 300) };
  if (product.price) data.price = plain(product.price, 60);
  if (product.idealFor) data.idealFor = plain(product.idealFor, 200);
  if (product.benefits?.length) data.includes = product.benefits.slice(0, 5).map((b) => plain(b, 100));
  return { success: true, message: bits.join(' '), data };
}

/** The owner's booking is usable: the AI rep's booking switch and the owner's availability are both on. */
async function bookingReady(ctx: Ctx) {
  const [settings, availability] = await Promise.all([getSettings(ctx.tenantId), getAvailability(ctx.tenantId, ctx.enrollment.ownerUserId)]);
  return settings.bookingEnabled && availability.enabled ? availability : null;
}

async function checkAvailability(ctx: Ctx, args: { day?: string }): Promise<ToolReply> {
  const availability = await bookingReady(ctx);
  if (!availability) return { success: false, message: 'Booking is not set up. Say that someone will confirm a time by email.' };
  const tz = ctx.timeZone;
  let from: Date | undefined;
  let to: Date | undefined;
  const day = args.day ? parseDay(args.day, tz, ctx.now) : null;
  if (day) {
    from = zonedInstant(day.year, day.month, day.day, 0, 0, tz);
    to = new Date(from.getTime() + 24 * 3_600_000);
  }
  let { slots } = await getFreeSlots({ tenantId: ctx.tenantId, userId: ctx.enrollment.ownerUserId, now: ctx.now, availability, from, to });
  let picks = pickOffers(slots, { leadTimeZone: tz, count: MAX_SLOTS });
  let fallback = false;
  if (!picks.length && day) {
    fallback = true;
    ({ slots } = await getFreeSlots({ tenantId: ctx.tenantId, userId: ctx.enrollment.ownerUserId, now: ctx.now, availability }));
    picks = pickOffers(slots, { leadTimeZone: tz, count: MAX_SLOTS });
  }
  if (!picks.length) return { success: false, message: 'There are no free times in the coming days. Say that someone will confirm a time by email.' };
  await rememberOffers(ctx, picks.map((p) => p.startsAt));
  const first = spokenTime(picks[0].startsAt, tz);
  return {
    success: true,
    message: fallback ? `Nothing is free that day. The next time is ${first}.` : picks.length === 1 ? `One free time: ${first}.` : `${picks.length} free times, the first is ${first}.`,
    data: { timezone: tz, slots: picks.map((p) => slotView(p, tz)) },
  };
}

const ISO_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i;

async function bookFromCall(ctx: Ctx, args: { slot: string }): Promise<ToolReply> {
  const availability = await bookingReady(ctx);
  if (!availability) return { success: false, message: 'Booking is not set up. Say that someone will confirm a time by email.' };
  const tz = ctx.timeZone;
  const startsAt = ISO_WITH_ZONE.test(args.slot) ? new Date(args.slot) : new Date(NaN);
  const offered = readOffers(ctx.call.offeredSlots, ctx.now);
  // Only a time this call was offered: the AI cannot book anything it was not shown.
  if (Number.isNaN(startsAt.getTime()) || !offered.some((d) => d.getTime() === startsAt.getTime())) {
    return { success: false, message: 'That is not one of the times offered. Check availability and choose one of those.' };
  }
  const existing = await prisma.aiRepMeeting.findFirst({ where: { tenantId: ctx.tenantId, ownerUserId: ctx.enrollment.ownerUserId, leadId: ctx.lead.id, status: 'BOOKED', startsAt }, select: { id: true } });
  if (existing) return { success: true, message: `Already booked for ${spokenTime(startsAt, tz)}.`, data: { when: isoInZone(startsAt, tz) } };
  // The limit of upcoming meetings per lead is checked inside bookMeeting, inside the owner's lock.

  const result = await bookMeeting({
    tenantId: ctx.tenantId,
    ownerUserId: ctx.enrollment.ownerUserId,
    startsAt,
    leadId: ctx.lead.id,
    source: 'CALL',
    channel: ctx.lead.email ? 'EMAIL' : null,
    guest: { name: leadName(ctx.lead), email: ctx.lead.email, phone: ctx.lead.phone || ctx.lead.mobileNo, timezone: ctx.lead.timezone },
    now: ctx.now,
  });
  if (result.status === 'booked') {
    // The confirmation goes through the same notices as every other meeting (guard, consent, sending hours).
    try {
      await onMeetingBooked(result.meeting);
    } catch (error) {
      logger.warn('[AI Rep] meeting confirmation failed', { error: (error as Error).message });
    }
    const rest = offered.filter((d) => d.getTime() !== startsAt.getTime());
    await prisma.aiRepCall.updateMany({ where: { id: ctx.call.id, tenantId: ctx.tenantId }, data: { offeredSlots: rest.map((d) => ({ startsAt: d.toISOString() })) as Prisma.InputJsonValue } });
    return {
      success: true,
      message: `Booked for ${spokenTime(startsAt, tz)}.${ctx.lead.email ? ' A confirmation goes to the email on file.' : ''}`,
      data: { when: isoInZone(startsAt, tz) },
    };
  }
  if (result.status === 'taken') {
    const alternatives = result.alternatives.slice(0, MAX_SLOTS);
    if (alternatives.length) await rememberOffers(ctx, alternatives.map((s) => s.startsAt));
    return { success: false, message: 'That slot was just taken.', data: alternatives.length ? { timezone: tz, slots: alternatives.map((s) => slotView(s, tz)) } : undefined };
  }
  return { success: false, message: result.reason };
}

async function createToolTask(enrollment: Enrollment, title: string, description: string, due: Date, priority: 'HIGH' | 'MEDIUM' = 'HIGH'): Promise<void> {
  try {
    const data = createTaskSchema.parse({
      body: { title: title.slice(0, 255), description: description.slice(0, 2000), priority, dueDate: due.toISOString(), leadId: enrollment.leadId, assignedToId: enrollment.ownerEmployeeId || null },
    }).body;
    await tasksService.create(enrollment.tenantId, data, enrollment.ownerEmployeeId || undefined);
  } catch (error) {
    logger.warn('[AI Rep] call tool task failed', { enrollmentId: enrollment.id, error: (error as Error).message });
  }
}

async function requestCallback(ctx: Ctx, args: { time: string }): Promise<ToolReply> {
  const settings = await getSettings(ctx.tenantId);
  const callStart = settings.callStart || '09:00';
  const [h, m] = callStart.split(':').map(Number);
  const parsed = parseCallbackTime(args.time, ctx.timeZone, ctx.now, (h || 0) * 60 + (m || 0));
  if (!parsed) return { success: false, message: 'I could not understand that time. Ask for a day and a time, for example tomorrow at 3 pm.' };
  // Inside the calling hours (a time outside them moves to the next opening).
  const at = callbackTime(parsed.at, settings, ctx.timeZone, ctx.now);
  const when = spokenTime(at, ctx.timeZone);
  const key = `tool:cb:${ctx.call.id}:${at.getTime()}`;
  if (await claimOnce(ctx.tenantId, key)) {
    await prisma.aiRepCall.updateMany({ where: { id: ctx.call.id, tenantId: ctx.tenantId }, data: { callbackAt: at } });
    // The AI stops calling this lead until then: the next step is the call, at that time.
    if (ACTIVE.includes(ctx.enrollment.status)) await save(ctx.enrollment, { nextActionType: 'CALL', nextActionAt: at, lastActionAt: ctx.now });
    await createToolTask(ctx.enrollment, `Call back ${leadName(ctx.lead)}`, `${leadName(ctx.lead)} asked for a call back on ${when} (${ctx.timeZone}) during an AI call.`, at);
  }
  const moved = at.getTime() !== parsed.at.getTime();
  return { success: true, message: `A callback is scheduled for ${when}.${moved ? ' That is the next time we call.' : ''}`, data: { when: isoInZone(at, ctx.timeZone) } };
}

/** The number is blocked for calls (idempotent). The platform keeps its own list; it is not told again. */
export async function blockNumber(tenantId: string, number: string): Promise<void> {
  await prisma.aiRepSuppression.upsert({
    where: { tenantId_channel_value: { tenantId, channel: 'PHONE', value: number } },
    create: { tenantId, channel: 'PHONE', value: number, reason: 'DO_NOT_CALL', source: DNC_TOOL_SOURCE, platformNotifiedAt: new Date() },
    update: {},
  });
}

async function markDoNotCall(ctx: Ctx): Promise<ToolReply> {
  // The suppression and the record of this request id are written together: an opt-out is never lost, and a replay is a harmless success.
  const suppress = prisma.aiRepSuppression.upsert({
    where: { tenantId_channel_value: { tenantId: ctx.tenantId, channel: 'PHONE', value: ctx.call.toNumber } },
    create: { tenantId: ctx.tenantId, channel: 'PHONE', value: ctx.call.toNumber, reason: 'DO_NOT_CALL', source: DNC_TOOL_SOURCE, platformNotifiedAt: new Date() },
    update: {},
  });
  try {
    await prisma.$transaction([suppress, prisma.aiRepWebhookEvent.create({ data: { tenantId: ctx.tenantId, id: `tool:${ctx.requestId}`.slice(0, 200) } })]);
  } catch (error) {
    if ((error as { code?: string })?.code !== 'P2002') throw error;
    await blockNumber(ctx.tenantId, ctx.call.toNumber); // this request id was seen before: the number is on the list either way
  }
  // The plan's call steps are skipped from now on (the guard sees the number on the list); emails continue.
  if (await claimOnce(ctx.tenantId, `tool:dnc:${ctx.call.id}`)) {
    await logEvent(ctx.enrollment, 'DO_NOT_CALL', `${leadName(ctx.lead)} asked not to be called again during the call: the number is blocked; emails continue`, { channel: 'CALL', metadata: { callId: ctx.call.id, source: 'tool' } });
  }
  return { success: true, message: 'Noted. You will not be called again.' };
}

// ---------------------------------------------------------------- one request

const withDeadline = <T>(work: Promise<T>, fallback: T): Promise<T> => {
  let timer: NodeJS.Timeout;
  const timeout = new Promise<T>((resolve) => {
    timer = setTimeout(() => resolve(fallback), DEADLINE_MS);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
};

export interface ToolRequest {
  tool: string;
  callId: string;
  externalLeadId: string;
  arguments?: Record<string, unknown>;
  requestId: string;
}

/**
 * Runs one verified request. Throws only on unexpected errors (the handler answers 500, so the platform tells us to
 * follow up). Business answers, refusals included, are returned as a ToolReply.
 */
export async function runCallTool(tenantId: string, request: ToolRequest, now: Date = new Date()): Promise<ToolReply> {
  const tool = request.tool as ToolName;
  // An opt-out is honoured for any real call of this tenant and lead, open or closed; the other tools need the call to be open.
  const call = await findOpenCall(tenantId, request.callId, request.externalLeadId, tool === 'mark_do_not_call');
  if (!call) return NOT_THIS_CALL;
  const [enrollment, lead] = await Promise.all([
    prisma.aiRepEnrollment.findFirst({ where: { id: call.enrollmentId, tenantId, leadId: call.leadId } }),
    prisma.lead.findFirst({
      where: { id: call.leadId, tenantId },
      select: { id: true, firstName: true, lastName: true, companyName: true, email: true, phone: true, mobileNo: true, country: true, timezone: true },
    }),
  ]);
  if (!enrollment || !lead) return NOT_THIS_CALL;
  const parsed = argSchemas[tool].safeParse(request.arguments ?? {});
  if (!parsed.success) return BAD_ARGS;
  const timeZone = callTimeZone(lead) ?? (await resolveTimeZone(tenantId, lead));
  const ctx: Ctx = { tenantId, call, enrollment, lead, now, requestId: request.requestId, timeZone };
  const args = parsed.data as never;

  let reply: ToolReply;
  switch (tool) {
    case 'get_product_info':
      reply = await withDeadline(getProductInfo(ctx, args), BUSY);
      break;
    case 'check_availability':
      reply = await withDeadline(checkAvailability(ctx, args), BUSY);
      break;
    case 'book_meeting':
      reply = await bookFromCall(ctx, args);
      break;
    case 'request_callback':
      reply = await requestCallback(ctx, args);
      break;
    default:
      reply = await markDoNotCall(ctx);
  }
  reply = shapeReply(reply);
  try {
    await logEvent(enrollment, 'CALL_TOOL', `During the call with ${leadName(lead)}: ${tool.replace(/_/g, ' ')} - ${reply.message}`.slice(0, 500), {
      channel: 'CALL',
      metadata: { tool, success: reply.success, callId: call.id },
    });
  } catch (error) {
    logger.warn('[AI Rep] call tool event failed', { tool, error: (error as Error).message });
  }
  return reply;
}

const reject = (res: Response, status: number, code: string) => res.status(status).json({ success: false, error: { code } });

/** POST /public/ai-rep/voice-events/:tenantId/tools/:tool (raw body, like the result webhook). */
export async function callToolHandler(req: Request, res: Response): Promise<void> {
  const tenantId = String(req.params.tenantId || '');
  const tool = String(req.params.tool || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(tenantId) || !isToolName(tool)) {
    reject(res, 404, 'NOT_FOUND');
    return;
  }
  const raw = req.body;
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > MAX_BODY_BYTES) {
    reject(res, 400, 'INVALID_BODY');
    return;
  }
  const secret = await getWebhookSecret(tenantId);
  if (verifyVoiceSignature(secret, req.get(SIGNATURE_HEADER), raw) !== 'ok') {
    reject(res, 401, 'INVALID_SIGNATURE');
    return;
  }
  let body: z.infer<typeof bodySchema>;
  try {
    const parsed = bodySchema.safeParse(JSON.parse(raw.toString('utf8')));
    if (!parsed.success || parsed.data.tool !== tool || req.get('x-agent-tool') !== tool || req.get('x-agent-event-id') !== parsed.data.requestId) {
      reject(res, 400, 'INVALID_REQUEST');
      return;
    }
    body = parsed.data;
  } catch {
    reject(res, 400, 'INVALID_REQUEST');
    return;
  }

  const key = `tool:${body.requestId}`;
  try {
    // An opt-out records its request id together with the suppression (see markDoNotCall), never before it.
    if (tool !== 'mark_do_not_call' && !(await claimOnce(tenantId, key))) {
      // A repeat of a request already handled: never run it twice. A repeated opt-out is still a success.
      res.status(200).json({ success: false, message: 'That request was already handled.' });
      return;
    }
  } catch (error) {
    logger.error('[AI Rep] could not record a call tool request', { error: (error as Error).message });
    reject(res, 500, 'TEMPORARY_ERROR');
    return;
  }

  try {
    const reply = await runCallTool(tenantId, { tool, callId: body.callId, externalLeadId: body.externalLeadId, arguments: body.arguments, requestId: body.requestId });
    res.status(200).json(reply);
  } catch (error) {
    logger.error('[AI Rep] call tool failed', { tool, error: (error as Error).message });
    if (tool !== 'mark_do_not_call') await forget(tenantId, key);
    reject(res, 500, 'TEMPORARY_ERROR'); // the platform tells the AI to say someone will follow up, and sends call.follow_up_needed
  }
}

// ---------------------------------------------------------------- call.follow_up_needed

const FOLLOW_UP_TASKS: Record<ToolName, (who: string) => { title: string; text: string }> = {
  get_product_info: (who) => ({ title: `Send ${who} the product details`, text: `${who} asked about a product during an AI call and the lookup failed. Send them the details and price.` }),
  check_availability: (who) => ({ title: `Confirm a meeting time with ${who}`, text: `${who} wanted to find a meeting time during an AI call and the calendar could not be checked. Confirm a time by email.` }),
  book_meeting: (who) => ({ title: `Confirm the meeting with ${who}`, text: `${who} chose a meeting time during an AI call and the booking could not be completed. Check the calendar and confirm.` }),
  request_callback: (who) => ({ title: `Call back ${who}`, text: `${who} asked for a call back during an AI call and it could not be saved. Call them back.` }),
  mark_do_not_call: (who) => ({ title: `Do not call ${who} again`, text: `${who} asked not to be called during an AI call. The number is now blocked here; check nobody else calls them.` }),
};

/**
 * The platform could not finish a tool call (timeout, error): one task for the lead's owner per call and tool, once
 * (a repeat of the event, or of the same tool in the same call, changes nothing). An opt-out is also recorded here.
 */
export async function applyFollowUp(tenantId: string, callRowId: string, followUp: { tool?: unknown; reason?: unknown }): Promise<{ handled: boolean; reason?: string }> {
  const tool = String(followUp.tool ?? '');
  if (!isToolName(tool)) return { handled: false, reason: 'unknown tool' };
  const call = await prisma.aiRepCall.findFirst({ where: { id: callRowId, tenantId }, select: { id: true, enrollmentId: true, toNumber: true, leadId: true } });
  if (!call) return { handled: false, reason: 'unknown call' };
  const enrollment = await prisma.aiRepEnrollment.findFirst({ where: { id: call.enrollmentId, tenantId } });
  const lead = await prisma.lead.findFirst({ where: { id: call.leadId, tenantId }, select: { firstName: true, lastName: true, companyName: true } });
  if (!enrollment || !lead) return { handled: false, reason: 'enrollment or lead missing' };
  const first = await claimOnce(tenantId, `tool:followup:${call.id}:${tool}`);
  if (!first) return { handled: false, reason: 'already handled' };
  const reason = plain(followUp.reason, 20) || 'ERROR';
  try {
    if (tool === 'mark_do_not_call') await blockNumber(tenantId, call.toNumber);
    const who = leadName(lead);
    const t = FOLLOW_UP_TASKS[tool](who);
    await createToolTask(enrollment, t.title, t.text, new Date(Date.now() + 24 * 3_600_000));
    await logEvent(enrollment, 'CALL_FOLLOW_UP', `A call tool failed during the call with ${who} (${tool.replace(/_/g, ' ')}, ${reason.toLowerCase()}): a task was created for you`, {
      channel: 'CALL',
      metadata: { tool, reason, callId: call.id },
    });
  } catch (error) {
    await forget(tenantId, `tool:followup:${call.id}:${tool}`);
    throw error;
  }
  return { handled: true };
}
