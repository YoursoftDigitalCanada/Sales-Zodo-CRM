// The public booking page API. No login: the link token (an unguessable 192-bit value) is the only key, and the tenant is
// found from it, never from the request. Nothing here returns an id, an email address or any data of the business beyond
// what a booking page shows: the host's first name, the business name, the meeting length and times that are free.
// Rate limits: reads, bookings and (more strictly) requests that find nothing. Never trust any field of the body.

import { NextFunction, Request, Response, Router } from 'express';
import { z } from 'zod';
import { rateLimiter } from '../../../common/middleware/rateLimiter.middleware';
import { getRequestIp } from '../../../common/utils/request-ip';
import { logger } from '../../../common/utils/logger';
import { prisma } from '../../../config/database';
import { validTimeZone } from '../ai-rep.guard';
import { stripControl } from '../ai-rep.text';
import { AvailabilityRow, findByToken, getAvailability, readLeadRef } from './availability';
import { bookMeeting, cancelMeeting, findByManageToken, MeetingRow, rescheduleMeeting } from './booking.service';
import { buildIcs } from './ics';
import type { Slot } from './slots';
import { getFreeSlots } from './slots.service';
import { parseStartsAt, START_TIME_MESSAGE } from './start-time';
import './notices'; // registers the confirmation hooks
import { onMeetingBooked, onMeetingMoved, onMeetingCancelled, waitUpTo } from './booking.hooks';

const MAX_SLOTS = 400;
const day = /^\d{4}-\d{2}-\d{2}$/;

const tzSchema = z.string().trim().max(80).refine((v) => validTimeZone(v) !== null, { message: 'must be a time zone' });
const bookSchema = z
  .object({
    startsAt: z.string().max(40).refine((v) => parseStartsAt(v) !== null, { message: START_TIME_MESSAGE }),
    name: z.string().max(400).transform((v) => stripControl(v).replace(/\s+/g, ' ').trim()).pipe(z.string().min(1).max(120)),
    email: z.string().trim().max(254).email(),
    phone: z.string().max(80).transform((v) => stripControl(v).replace(/\s+/g, ' ').trim()).pipe(z.string().max(40)).optional(),
    timezone: tzSchema.optional(),
    note: z.string().max(4000).transform((v) => stripControl(v).trim()).pipe(z.string().max(1000)).optional(),
    ref: z.string().max(200).optional(),
  })
  .strict();
const slotsQuery = z.object({ tz: tzSchema.optional(), from: z.string().regex(day).optional() }).strict();
const moveSchema = z.object({ startsAt: bookSchema.shape.startsAt }).strict();

const wrap = (fn: (req: Request, res: Response) => Promise<void>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch((error) => {
    logger.warn('[Booking public] request failed', { error: (error as Error).message });
    next(error);
  });
};

const ok = (res: Response, data: unknown, status = 200) => void res.status(status).json({ success: true, data });
const fail = (res: Response, status: number, message: string, code: string, extra: Record<string, unknown> = {}) =>
  void res.status(status).json({ success: false, message, code, ...extra });
const gone = (res: Response) => fail(res, 404, 'This booking link is not available.', 'NOT_FOUND');
const slotJson = (s: Slot) => ({ startsAt: s.startsAt.toISOString(), endsAt: s.endsAt.toISOString() });

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown, res: Response): z.infer<T> | null {
  const result = schema.safeParse(input ?? {});
  if (result.success) return result.data;
  fail(res, 400, result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '), 'INVALID');
  return null;
}

/** What the page may show about the host and the business: names only. */
async function pageFacts(row: Pick<AvailabilityRow, 'tenantId' | 'userId' | 'timezone' | 'meetingMinutes' | 'meetingTitle'>) {
  const [tenant, employee] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: row.tenantId }, select: { name: true } }),
    prisma.employee.findFirst({ where: { tenantId: row.tenantId, userId: row.userId }, select: { user: { select: { firstName: true } } } }),
  ]);
  return { businessName: tenant?.name ?? '', hostName: employee?.user?.firstName ?? '', title: row.meetingTitle, meetingMinutes: row.meetingMinutes, timezone: row.timezone };
}

const meetingJson = async (m: MeetingRow, availability: AvailabilityRow, now: Date) => ({
  ...(await pageFacts(availability)),
  guestName: m.guestName,
  startsAt: m.startsAt.toISOString(),
  endsAt: m.endsAt.toISOString(),
  status: m.status,
  canChange: m.status === 'BOOKED' && m.startsAt.getTime() > now.getTime(),
  bookingOpen: availability.enabled,
});

export interface PublicLimits {
  /** Reads (page, times) per IP per minute. */
  read?: number;
  /** Bookings, moves and cancellations per IP per 15 minutes. */
  write?: number;
  /** Requests that found nothing (a wrong link) per IP per 15 minutes. */
  miss?: number;
}

export function createBookingPublicRouter(limits: PublicLimits = {}): Router {
  const router = Router();
  const ip = (req: Request) => getRequestIp(req);
  const reads = rateLimiter({ windowMs: 60_000, max: limits.read ?? 120, keyGenerator: ip });
  const writes = rateLimiter({ windowMs: 15 * 60_000, max: limits.write ?? 30, keyGenerator: ip });
  const misses = rateLimiter({ windowMs: 15 * 60_000, max: limits.miss ?? 40, keyGenerator: ip, skipSuccessfulRequests: true, requestWasSuccessful: (_req: Request, res: Response) => res.statusCode < 400 });
  router.use((_req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' });
    next();
  });
  router.use(misses);

  // ---- Manage links (a meeting): fixed paths first so "manage" is never read as a booking token --------------------
  router.get('/manage/:token', reads, wrap(async (req, res) => {
    const meeting = await findByManageToken(req.params.token);
    if (!meeting) return gone(res);
    const availability = await getAvailability(meeting.tenantId, meeting.ownerUserId);
    ok(res, await meetingJson(meeting, availability, new Date()));
  }));

  router.get('/manage/:token/slots', reads, wrap(async (req, res) => {
    const meeting = await findByManageToken(req.params.token);
    if (!meeting) return gone(res);
    const q = parse(slotsQuery, req.query, res);
    if (!q) return;
    const availability = await getAvailability(meeting.tenantId, meeting.ownerUserId);
    if (!availability.enabled || meeting.status !== 'BOOKED') return ok(res, { slots: [] });
    const found = await getFreeSlots({ tenantId: meeting.tenantId, userId: meeting.ownerUserId, availability, excludeMeetingId: meeting.id });
    ok(res, { timezone: availability.timezone, meetingMinutes: availability.meetingMinutes, slots: found.slots.slice(0, MAX_SLOTS).map(slotJson) });
  }));

  router.get('/manage/:token/ics', reads, wrap(async (req, res) => {
    const meeting = await findByManageToken(req.params.token);
    if (!meeting) return gone(res);
    const availability = await getAvailability(meeting.tenantId, meeting.ownerUserId);
    const facts = await pageFacts(availability);
    const text = buildIcs({
      id: meeting.id,
      startsAt: meeting.startsAt,
      endsAt: meeting.endsAt,
      title: `${facts.title} with ${facts.hostName || facts.businessName}`.trim(),
      hostName: facts.hostName || facts.businessName || 'Host',
      guestName: meeting.guestName,
      guestEmail: meeting.guestEmail,
      sequence: meeting.rescheduledCount,
      method: meeting.status === 'CANCELLED' ? 'CANCEL' : 'REQUEST',
    });
    res.set({ 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'attachment; filename="meeting.ics"' });
    res.status(200).send(text);
  }));

  router.post('/manage/:token/reschedule', writes, wrap(async (req, res) => {
    const meeting = await findByManageToken(req.params.token);
    if (!meeting) return gone(res);
    const body = parse(moveSchema, req.body, res);
    if (!body) return;
    const result = await rescheduleMeeting({ tenantId: meeting.tenantId, meetingId: meeting.id, startsAt: new Date(body.startsAt), by: 'GUEST' });
    if (result.status === 'taken') return fail(res, 409, 'That time was just taken. Here are other times.', 'SLOT_TAKEN', { alternatives: result.alternatives.map(slotJson) });
    if (result.status === 'refused') return fail(res, 400, result.reason, 'REFUSED');
    await waitUpTo(onMeetingMoved(result.meeting));
    const availability = await getAvailability(result.meeting.tenantId, result.meeting.ownerUserId);
    ok(res, await meetingJson(result.meeting, availability, new Date()));
  }));

  router.post('/manage/:token/cancel', writes, wrap(async (req, res) => {
    const meeting = await findByManageToken(req.params.token);
    if (!meeting) return gone(res);
    const result = await cancelMeeting({ tenantId: meeting.tenantId, meetingId: meeting.id, by: 'GUEST' });
    if (result.status === 'refused') return fail(res, 400, result.reason, 'REFUSED');
    if (result.changed) await waitUpTo(onMeetingCancelled(result.meeting));
    const availability = await getAvailability(result.meeting.tenantId, result.meeting.ownerUserId);
    ok(res, await meetingJson(result.meeting, availability, new Date()));
  }));

  // ---- The booking page itself ------------------------------------------------------------------------------------
  router.get('/:token', reads, wrap(async (req, res) => {
    const row = await findByToken(req.params.token);
    if (!row) return gone(res);
    ok(res, await pageFacts(row));
  }));

  router.get('/:token/slots', reads, wrap(async (req, res) => {
    const row = await findByToken(req.params.token);
    if (!row) return gone(res);
    const q = parse(slotsQuery, req.query, res);
    if (!q) return;
    const found = await getFreeSlots({ tenantId: row.tenantId, userId: row.userId, availability: row });
    const from = q.from ? new Date(`${q.from}T00:00:00Z`).getTime() - 86_400_000 : -Infinity;
    const slots = found.slots.filter((s) => s.startsAt.getTime() >= from).slice(0, MAX_SLOTS);
    ok(res, { timezone: row.timezone, meetingMinutes: row.meetingMinutes, slots: slots.map(slotJson) });
  }));

  router.post('/:token/book', writes, wrap(async (req, res) => {
    const row = await findByToken(req.params.token);
    if (!row) return gone(res);
    const body = parse(bookSchema, req.body, res);
    if (!body) return;
    let leadId = body.ref ? readLeadRef(body.ref, row.tenantId, row.id) : null;
    // The reference was signed for this link, but the lead may have been deleted since the email went out: the booking still goes ahead, without the link.
    if (leadId && !(await prisma.lead.findFirst({ where: { id: leadId, tenantId: row.tenantId }, select: { id: true } }))) leadId = null;
    const result = await bookMeeting({
      tenantId: row.tenantId,
      ownerUserId: row.userId,
      startsAt: new Date(body.startsAt),
      guest: { name: body.name, email: body.email, phone: body.phone, timezone: body.timezone, note: body.note },
      leadId,
      source: 'LINK',
    });
    if (result.status === 'taken') return fail(res, 409, 'That time was just taken. Here are other times.', 'SLOT_TAKEN', { alternatives: result.alternatives.map(slotJson) });
    if (result.status === 'refused') return fail(res, 400, result.reason, 'REFUSED');
    await waitUpTo(onMeetingBooked(result.meeting));
    // The booker gets the manage link (to change or cancel) and the times; the same link is in the confirmation email.
    ok(res, { ...(await meetingJson(result.meeting, row, new Date())), manageToken: result.meeting.manageToken }, 201);
  }));

  return router;
}

export const bookingPublicRoutes = createBookingPublicRouter();
