// The signed-in side of booking: availability settings and the meetings list, under /ai-rep/booking. Same guards as the
// other AI Sales Rep routes (set on the router). A user manages their own availability; an owner or admin may manage anyone's
// in the tenant. Meetings a user sees: their own, plus those of leads they may access; owners and admins see all.

import { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { prisma } from '../../../config/database';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../../common/errors/HttpErrors';
import { mergeWhereWithAccess } from '../../../common/access/data-access';
import { CopilotAccess } from '../../copilot/copilot-permission.guard';
import { getSettings } from '../ai-rep.settings';
import { AvailabilityRow, bookingUrl, getAvailability, regenerateToken, updateAvailability } from './availability';
import { cancelMeeting, listMeetings, MeetingRow, ownerName, rescheduleMeeting } from './booking.service';
import './notices'; // registers the confirmation hooks
import { onMeetingCancelled, onMeetingMoved } from './booking.hooks';
import { getFreeSlots } from './slots.service';
import { parseStartsAt, START_TIME_MESSAGE } from './start-time';

const idSchema = z.string().uuid();
const userQuery = z.object({ userId: z.string().uuid().optional() }).strict();
const listQuery = z
  .object({
    scope: z.enum(['upcoming', 'past', 'all']).optional(),
    leadId: z.string().uuid().optional(),
    limit: z.coerce.number().int().min(1).max(100).optional(),
  })
  .strict();
const moveBody = z.object({ startsAt: z.string().max(40).refine((v) => parseStartsAt(v) !== null, { message: START_TIME_MESSAGE }) }).strict();

function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input ?? {});
  if (!result.success) throw new BadRequestError(result.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  return result.data;
}

function isAdmin(req: Request): boolean {
  const role = req.employee?.role as { isSystemRole?: boolean; name?: string } | undefined;
  return Boolean(role?.isSystemRole && (role.name === 'Owner' || role.name === 'Admin'));
}

function ctx(req: Request) {
  const access = new CopilotAccess(req);
  return { tenantId: access.tenantId, userId: req.user!.userId, admin: isAdmin(req), leadWhere: isAdmin(req) ? undefined : access.leadWhere() };
}

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};
const ok = (res: Response, data: unknown) => res.json({ success: true, data });

/** Whose availability this request is about: the caller's own, or (owner/admin) another user of the same workspace. */
async function targetUser(req: Request): Promise<{ tenantId: string; userId: string; own: boolean }> {
  const c = ctx(req);
  const { userId } = parse(userQuery, req.query);
  if (!userId || userId === c.userId) return { tenantId: c.tenantId, userId: c.userId, own: true };
  if (!c.admin) throw new ForbiddenError('You can only manage your own availability.');
  const member = await prisma.employee.findFirst({ where: { tenantId: c.tenantId, userId }, select: { id: true } });
  if (!member) throw new NotFoundError('User not found');
  return { tenantId: c.tenantId, userId, own: false };
}

const availabilityJson = (row: AvailabilityRow) => ({
  enabled: row.enabled,
  timezone: row.timezone,
  workingDays: row.workingDays,
  startTime: row.startTime,
  endTime: row.endTime,
  meetingMinutes: row.meetingMinutes,
  bufferMinutes: row.bufferMinutes,
  minNoticeHours: row.minNoticeHours,
  maxDaysAhead: row.maxDaysAhead,
  meetingTitle: row.meetingTitle,
  link: bookingUrl(row.bookingToken),
});

export const meetingJson = (m: MeetingRow, ownerNames: Map<string, string>, leadNames: Map<string, string>) => ({
  id: m.id,
  startsAt: m.startsAt,
  endsAt: m.endsAt,
  status: m.status,
  source: m.source,
  channel: m.channel,
  guestName: m.guestName,
  guestEmail: m.guestEmail,
  guestPhone: m.guestPhone,
  note: m.note,
  leadId: m.leadId,
  leadName: m.leadId ? leadNames.get(m.leadId) ?? null : null,
  ownerUserId: m.ownerUserId,
  ownerName: ownerNames.get(m.ownerUserId) ?? '',
  rescheduledCount: m.rescheduledCount,
  cancelledBy: m.cancelledBy,
  createdAt: m.createdAt,
});

async function present(tenantId: string, rows: MeetingRow[]) {
  const owners = new Map<string, string>();
  for (const id of new Set(rows.map((r) => r.ownerUserId))) owners.set(id, await ownerName(tenantId, id));
  const leadIds = [...new Set(rows.map((r) => r.leadId).filter((id): id is string => Boolean(id)))];
  const leads = leadIds.length ? await prisma.lead.findMany({ where: { tenantId, id: { in: leadIds } }, select: { id: true, firstName: true, lastName: true, companyName: true } }) : [];
  const names = new Map(leads.map((l) => [l.id, [l.firstName, l.lastName].filter(Boolean).join(' ').trim() || l.companyName || 'Lead']));
  return rows.map((r) => meetingJson(r, owners, names));
}

/** A meeting the caller may act on: their own, any in the workspace for an admin, or one of a lead they can access. */
async function accessibleMeeting(req: Request, id: string): Promise<MeetingRow> {
  const c = ctx(req);
  const meeting = await prisma.aiRepMeeting.findFirst({ where: { id, tenantId: c.tenantId } });
  if (!meeting) throw new NotFoundError('Meeting not found');
  if (c.admin || meeting.ownerUserId === c.userId) return meeting;
  if (meeting.leadId) {
    const lead = await prisma.lead.findFirst({ where: mergeWhereWithAccess({ id: meeting.leadId, tenantId: c.tenantId }, c.leadWhere as Record<string, unknown> | undefined), select: { id: true } });
    if (lead) return meeting;
  }
  throw new NotFoundError('Meeting not found');
}

export const bookingController = {
  getAvailability: wrap(async (req, res) => {
    const t = await targetUser(req);
    const [row, settings, hoursOn] = await Promise.all([getAvailability(t.tenantId, t.userId), getSettings(t.tenantId), prisma.aiRepAvailability.count({ where: { tenantId: t.tenantId, enabled: true } })]);
    // workspaceHoursOn: someone in the workspace has booking hours switched on (the AI rep can only book on hours that are on).
    ok(res, { availability: availabilityJson(row), bookingEnabled: settings.bookingEnabled, workspaceHoursOn: hoursOn > 0, own: t.own, canManageTeam: ctx(req).admin });
  }),

  updateAvailability: wrap(async (req, res) => {
    const t = await targetUser(req);
    const row = await updateAvailability(t.tenantId, t.userId, req.body);
    ok(res, { availability: availabilityJson(row) });
  }),

  regenerateLink: wrap(async (req, res) => {
    const t = await targetUser(req);
    ok(res, { availability: availabilityJson(await regenerateToken(t.tenantId, t.userId)) });
  }),

  listMeetings: wrap(async (req, res) => {
    const c = ctx(req);
    const q = parse(listQuery, req.query);
    const now = new Date();
    const scope = q.scope ?? 'upcoming';
    // A single lead's meetings: the caller must be allowed to see the lead.
    if (q.leadId) {
      const lead = await prisma.lead.findFirst({ where: mergeWhereWithAccess({ id: q.leadId, tenantId: c.tenantId }, c.leadWhere as Record<string, unknown> | undefined), select: { id: true } });
      if (!lead) throw new NotFoundError('Lead not found');
    }
    // upcoming: booked and still to come, soonest first (a cancelled meeting is never "upcoming"); past: newest first, so the limit never hides the latest.
    const range = scope === 'upcoming' ? { after: now, status: 'BOOKED' as const } : scope === 'past' ? { to: now, order: 'desc' as const } : {};
    const desc = scope === 'past';
    let rows: MeetingRow[];
    if (c.admin || q.leadId) {
      rows = await listMeetings({ tenantId: c.tenantId, leadId: q.leadId, limit: 200, ...range });
    } else {
      // Own meetings and those of leads the caller can access.
      const own = await listMeetings({ tenantId: c.tenantId, ownerUserId: c.userId, limit: 200, ...range });
      const hasScope = Boolean(c.leadWhere && Object.keys(c.leadWhere).length > 0);
      let viaLeads: MeetingRow[] = [];
      if (hasScope) {
        const ids = (await prisma.lead.findMany({ where: mergeWhereWithAccess({ tenantId: c.tenantId }, c.leadWhere as Record<string, unknown>), select: { id: true }, take: 2000 })).map((l) => l.id);
        if (ids.length) {
          viaLeads = await prisma.aiRepMeeting.findMany({
            where: {
              tenantId: c.tenantId,
              leadId: { in: ids },
              ...(scope === 'upcoming' ? { status: 'BOOKED', startsAt: { gt: now } } : {}),
              ...(scope === 'past' ? { startsAt: { lte: now } } : {}),
            },
            orderBy: { startsAt: desc ? 'desc' : 'asc' },
            take: 200,
          });
        }
      }
      const byId = new Map([...own, ...viaLeads].map((m) => [m.id, m]));
      rows = [...byId.values()].sort((a, b) => (desc ? b.startsAt.getTime() - a.startsAt.getTime() : a.startsAt.getTime() - b.startsAt.getTime()));
    }
    ok(res, { meetings: await present(c.tenantId, rows.slice(0, q.limit ?? 50)) });
  }),

  cancel: wrap(async (req, res) => {
    const id = parse(idSchema, req.params.id);
    const meeting = await accessibleMeeting(req, id);
    const result = await cancelMeeting({ tenantId: meeting.tenantId, meetingId: meeting.id, by: 'OWNER' });
    if (result.status === 'refused') throw new BadRequestError(result.reason);
    if (result.changed) onMeetingCancelled(result.meeting);
    ok(res, { meeting: (await present(meeting.tenantId, [result.meeting]))[0] });
  }),

  slots: wrap(async (req, res) => {
    const id = parse(idSchema, req.params.id);
    const meeting = await accessibleMeeting(req, id);
    const found = await getFreeSlots({ tenantId: meeting.tenantId, userId: meeting.ownerUserId, excludeMeetingId: meeting.id });
    ok(res, { timezone: found.availability.timezone, slots: found.slots.slice(0, 300).map((s) => ({ startsAt: s.startsAt, endsAt: s.endsAt })) });
  }),

  reschedule: wrap(async (req, res) => {
    const id = parse(idSchema, req.params.id);
    const meeting = await accessibleMeeting(req, id);
    const body = parse(moveBody, req.body);
    const result = await rescheduleMeeting({ tenantId: meeting.tenantId, meetingId: meeting.id, startsAt: new Date(body.startsAt), by: 'OWNER' });
    if (result.status === 'taken') {
      res.status(409).json({ success: false, message: 'That time was just taken.', code: 'SLOT_TAKEN', alternatives: result.alternatives });
      return;
    }
    if (result.status === 'refused') throw new BadRequestError(result.reason);
    onMeetingMoved(result.meeting);
    ok(res, { meeting: (await present(meeting.tenantId, [result.meeting]))[0] });
  }),
};
