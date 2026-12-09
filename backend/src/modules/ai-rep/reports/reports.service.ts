// The numbers behind the Results tab of the AI Sales Rep (Phase 4 part C).
//
// Everything is counted by the database (groupBy and aggregate SQL), never by loading rows: a tenant with 40,000
// enrolled leads costs a handful of queries, and no query carries a list of lead or enrollment ids (the enrolled
// leads are reached through sub-selects). Every query carries the tenant id. Dates are whole days in the tenant's
// timezone, from the first day's start to the end of the last day.
//
// A number that cannot be measured is null (the screen says "not measured"), never a guess:
//  - an open rate needs tracked emails (a tracking token); with none it is null;
//  - a delivery rate needs a provider status report (delivered / read / failed); with none it is null;
//  - AI model tokens are counted per day in memory or Redis, not stored by range: always null.

import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { BadRequestError } from '../../../common/errors/HttpErrors';
import { validTimeZone, zonedInstant } from '../ai-rep.guard';
import { DEFAULT_WARN, getReportSettings, ReportSettings } from './reports.settings';

export const MAX_RANGE_DAYS = 366;
export const DEFAULT_RANGE_DAYS = 30;
const MAX_PRODUCTS = 50;
const MAX_STEP = 10;
const DAY = 86_400_000;

const rate = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 10_000) / 10_000 : null);
const n = (v: unknown): number => Number(v ?? 0);

// ---------------------------------------------------------------- the range

export interface ResolvedRange {
  from: string;
  to: string;
  timezone: string;
  days: number;
  fromUtc: Date;
  /** Exclusive: the start of the day after `to`. */
  toUtc: Date;
}

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDay(value: string, label: string): { year: number; month: number; day: number } {
  const m = ISO_DAY.exec(value);
  if (!m) throw new BadRequestError(`${label}: must be a date like 2026-12-31`);
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) throw new BadRequestError(`${label}: that date does not exist`);
  return { year, month, day };
}

const dayString = (d: Date) => d.toISOString().slice(0, 10);

export async function tenantZone(tenantId: string): Promise<string> {
  const row = await prisma.tenantSettings.findUnique({ where: { tenantId }, select: { timezone: true } }).catch(() => null);
  return validTimeZone(row?.timezone) ?? 'UTC';
}

/** Whole days in the tenant zone. With nothing given: the last 30 days up to today. */
export function resolveRange(timeZone: string, input: { from?: string; to?: string; days?: number }, now: Date = new Date()): ResolvedRange {
  const zone = validTimeZone(timeZone) ?? 'UTC';
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now); // YYYY-MM-DD
  const to = input.to ?? today;
  const toDay = parseDay(to, 'to');
  const toMs = Date.UTC(toDay.year, toDay.month - 1, toDay.day);
  const back = input.days !== undefined ? input.days : DEFAULT_RANGE_DAYS;
  if (!Number.isInteger(back) || back < 1 || back > MAX_RANGE_DAYS) throw new BadRequestError(`days: must be 1 to ${MAX_RANGE_DAYS}`);
  const from = input.from ?? dayString(new Date(toMs - (back - 1) * DAY));
  const fromDay = parseDay(from, 'from');
  const fromMs = Date.UTC(fromDay.year, fromDay.month - 1, fromDay.day);
  if (fromMs > toMs) throw new BadRequestError('from: must not be after to');
  const days = Math.round((toMs - fromMs) / DAY) + 1;
  if (days > MAX_RANGE_DAYS) throw new BadRequestError(`The range is at most ${MAX_RANGE_DAYS} days`);
  const next = new Date(toMs + DAY);
  return {
    from,
    to,
    timezone: zone,
    days,
    fromUtc: zonedInstant(fromDay.year, fromDay.month, fromDay.day, 0, 0, zone),
    toUtc: zonedInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0, 0, zone),
  };
}

// ---------------------------------------------------------------- the answer

export interface FunnelStage {
  key: 'enrolled' | 'contacted' | 'replied' | 'interested' | 'meetingBooked' | 'won';
  label: string;
  count: number;
  pctOfEnrolled: number | null;
  pctOfPrevious: number | null;
}

export interface ProductRow {
  product: string | null;
  enrolled: number;
  contacted: number;
  replied: number;
  interested: number;
  meetings: number;
  replyRate: number | null;
  interestedRate: number | null;
}

export interface StepRow {
  channel: string;
  step: number;
  sent: number;
  replies: number;
  replyRate: number | null;
}

export interface TimeBucket {
  placed: number;
  answered: number;
  answerRate: number | null;
}

export interface MessageChannelStats {
  sent: number;
  delivered: number;
  failed: number;
  deliveryRate: number | null;
  leadsMessaged: number;
  leadsReplied: number;
  replyRate: number | null;
}

export interface ResultsReport {
  range: { from: string; to: string; timezone: string; days: number };
  funnel: { stages: FunnelStage[]; note: string };
  channels: {
    email: { sent: number; autoReplies: number; tracked: number; opened: number; openRate: number | null; leadsEmailed: number; leadsReplied: number; replyRate: number | null };
    calls: { placed: number; answered: number; answerRate: number | null; averageSeconds: number | null; totalMinutes: number; outcomes: Record<string, number> };
    sms: MessageChannelStats;
    whatsapp: MessageChannelStats;
  };
  products: ProductRow[];
  steps: StepRow[];
  time: { byHour: Array<TimeBucket & { hour: number }>; byWeekday: Array<TimeBucket & { weekday: number }> };
  optOuts: Array<{ channel: 'EMAIL' | 'CALL' | 'SMS' | 'WHATSAPP'; contacted: number; optedOut: number; rate: number | null; threshold: number; warning: boolean }>;
  meetings: { booked: number; cancelled: number; bySource: Record<string, number>; bookedOnCalls: number };
  callTools: { total: number; succeeded: number; byTool: Array<{ tool: string; count: number; succeeded: number }>; followUps: number };
  cost: {
    estimate: true;
    currency: string;
    lines: Array<{ key: string; label: string; quantity: number | null; unit: string; price: number | null; amount: number | null }>;
    total: number | null;
    tokens: null;
    note: string;
  };
  timeSaved: { actions: number; breakdown: Array<{ key: string; label: string; count: number }> };
}

// ---------------------------------------------------------------- queries

type Window = { tenantId: string; from: Date; to: Date };

// The columns are timestamps without a zone that hold UTC. Bind the edges as UTC instants converted the same way, so the
// answer does not depend on the time zone the database session happens to run in.
const lo = (w: Window) => Prisma.sql`(${w.from.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;
const hi = (w: Window) => Prisma.sql`(${w.to.toISOString()}::timestamptz AT TIME ZONE 'UTC')`;

/** The enrollments started in the window, as a sub-select: reached by the database, never listed in a query. */
const cohort = (w: Window) => Prisma.sql`SELECT e.id, e."leadId", e.product, e.outcome FROM "AiRepEnrollment" e WHERE e."tenantId" = ${w.tenantId} AND e."startedAt" >= ${lo(w)} AND e."startedAt" < ${hi(w)}`;


async function funnelAndProducts(w: Window): Promise<{ funnel: Omit<FunnelStage, 'label' | 'pctOfEnrolled' | 'pctOfPrevious' | 'key'> & Record<string, number>; products: ProductRow[] }> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    WITH cohort AS (${cohort(w)}),
    ev AS (
      SELECT x."enrollmentId" AS id,
        bool_or(x.type IN ('EMAIL_SENT', 'MESSAGE_SENT', 'CALL_STARTED')) AS contact,
        bool_or(x.type IN ('REPLY_RECEIVED', 'MESSAGE_RECEIVED') OR (x.type = 'CALL_FINISHED' AND x.metadata->>'status' = 'COMPLETED')) AS replied
      FROM "AiRepEvent" x
      WHERE x."tenantId" = ${w.tenantId} AND x."enrollmentId" IN (SELECT id FROM cohort)
        AND x.type IN ('EMAIL_SENT', 'MESSAGE_SENT', 'CALL_STARTED', 'REPLY_RECEIVED', 'MESSAGE_RECEIVED', 'CALL_FINISHED')
      GROUP BY x."enrollmentId"
    ),
    mt AS (
      SELECT DISTINCT m."enrollmentId" AS id FROM "AiRepMeeting" m
      WHERE m."tenantId" = ${w.tenantId} AND m.status = 'BOOKED' AND m."enrollmentId" IN (SELECT id FROM cohort)
    ),
    flags AS (
      SELECT c.product,
        COALESCE(ev.contact, false) AS contact,
        COALESCE(ev.replied, false) AS replied,
        (c.outcome IN ('INTERESTED', 'MEETING_BOOKED')) AS interest,
        (mt.id IS NOT NULL) AS booked,
        (l.status = 'WON') AS won
      FROM cohort c
      LEFT JOIN ev ON ev.id = c.id
      LEFT JOIN mt ON mt.id = c.id
      LEFT JOIN "Lead" l ON l.id = c."leadId" AND l."tenantId" = ${w.tenantId}
    ),
    stages AS (
      -- A stage is reached when it, or any later stage, happened: the funnel only narrows (won is counted on its own).
      SELECT product, won, booked AS s_booked, (interest OR booked) AS s_interested,
        (replied OR interest OR booked) AS s_replied, (contact OR replied OR interest OR booked) AS s_contacted
      FROM flags
    )
    SELECT GROUPING(product) AS is_total, product, count(*) AS enrolled,
      count(*) FILTER (WHERE s_contacted) AS contacted, count(*) FILTER (WHERE s_replied) AS replied,
      count(*) FILTER (WHERE s_interested) AS interested, count(*) FILTER (WHERE s_booked) AS booked, count(*) FILTER (WHERE won) AS won
    FROM stages GROUP BY ROLLUP (product) ORDER BY is_total, enrolled DESC, product`);
  const total = rows.find((r) => n(r.is_total) === 1);
  const funnel = { enrolled: n(total?.enrolled), contacted: n(total?.contacted), replied: n(total?.replied), interested: n(total?.interested), meetingBooked: n(total?.booked), won: n(total?.won) };
  const products = rows
    .filter((r) => n(r.is_total) === 0)
    .slice(0, MAX_PRODUCTS)
    .map((r) => ({
      product: (r.product as string | null) ?? null,
      enrolled: n(r.enrolled),
      contacted: n(r.contacted),
      replied: n(r.replied),
      interested: n(r.interested),
      meetings: n(r.booked),
      replyRate: rate(n(r.replied), n(r.contacted)),
      interestedRate: rate(n(r.interested), n(r.contacted)),
    }));
  return { funnel: funnel as never, products };
}

async function emailStats(w: Window) {
  const [row] = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    WITH sent AS (
      SELECT ev."enrollmentId" AS eid, ev.type, em."openTrackingToken" AS token, em."firstOpenedAt" AS opened
      FROM "AiRepEvent" ev LEFT JOIN "Email" em ON em.id = ev."emailId" AND em."tenantId" = ${w.tenantId}
      WHERE ev."tenantId" = ${w.tenantId} AND ev."createdAt" >= ${lo(w)} AND ev."createdAt" < ${hi(w)} AND ev.type IN ('EMAIL_SENT', 'AUTO_REPLIED')
    ),
    emailed AS (SELECT DISTINCT eid FROM sent WHERE type = 'EMAIL_SENT')
    SELECT
      (SELECT count(*) FROM sent WHERE type = 'EMAIL_SENT') AS sent,
      (SELECT count(*) FROM sent WHERE type = 'AUTO_REPLIED') AS auto,
      (SELECT count(*) FROM sent WHERE type = 'EMAIL_SENT' AND token IS NOT NULL) AS tracked,
      (SELECT count(*) FROM sent WHERE type = 'EMAIL_SENT' AND opened IS NOT NULL) AS opened,
      (SELECT count(*) FROM emailed) AS emailed,
      (SELECT count(*) FROM emailed d WHERE EXISTS (
        SELECT 1 FROM "AiRepEvent" r WHERE r."tenantId" = ${w.tenantId} AND r."enrollmentId" = d.eid AND r.type = 'REPLY_RECEIVED' AND r."createdAt" >= ${lo(w)})) AS replied`);
  const tracked = n(row?.tracked);
  return {
    sent: n(row?.sent),
    autoReplies: n(row?.auto),
    tracked,
    opened: n(row?.opened),
    openRate: tracked > 0 ? rate(n(row?.opened), tracked) : null,
    leadsEmailed: n(row?.emailed),
    leadsReplied: n(row?.replied),
    replyRate: rate(n(row?.replied), n(row?.emailed)),
  };
}

async function callStats(w: Window) {
  const groups = await prisma.aiRepCall.groupBy({
    by: ['status', 'salesOutcome'],
    where: { tenantId: w.tenantId, startedAt: { gte: w.from, lt: w.to } },
    _count: { _all: true },
    _sum: { durationSeconds: true },
  });
  let placed = 0;
  let answered = 0;
  let answeredSeconds = 0;
  let totalSeconds = 0;
  const outcomes: Record<string, number> = {};
  for (const g of groups) {
    const count = g._count._all;
    totalSeconds += g._sum.durationSeconds ?? 0;
    // Placed = the call reached a result about the lead (a failed or cancelled start, or a call still open, is not counted).
    if (['COMPLETED', 'NO_ANSWER', 'BUSY', 'VOICEMAIL'].includes(g.status)) placed += count;
    if (g.status === 'COMPLETED') {
      answered += count;
      answeredSeconds += g._sum.durationSeconds ?? 0;
      const key = g.salesOutcome ?? 'NO_OUTCOME';
      outcomes[key] = (outcomes[key] ?? 0) + count;
    }
  }
  return {
    placed,
    answered,
    answerRate: rate(answered, placed),
    averageSeconds: answered > 0 && answeredSeconds > 0 ? Math.round(answeredSeconds / answered) : null,
    totalMinutes: Math.round((totalSeconds / 60) * 10) / 10,
    outcomes,
  };
}

async function messageStats(w: Window): Promise<{ sms: MessageChannelStats; whatsapp: MessageChannelStats }> {
  const groups = await prisma.aiRepMessage.groupBy({
    by: ['channel', 'status'],
    where: { tenantId: w.tenantId, direction: 'OUTBOUND', createdAt: { gte: w.from, lt: w.to } },
    _count: { _all: true },
  });
  const replies = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    WITH messaged AS (
      SELECT DISTINCT m.channel, m."leadId" FROM "AiRepMessage" m
      WHERE m."tenantId" = ${w.tenantId} AND m.direction = 'OUTBOUND' AND m."sentBy" = 'AI' AND m."leadId" IS NOT NULL AND m."createdAt" >= ${lo(w)} AND m."createdAt" < ${hi(w)}
    )
    SELECT d.channel, count(*) AS messaged,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "AiRepMessage" r WHERE r."tenantId" = ${w.tenantId} AND r."leadId" = d."leadId" AND r.channel = d.channel AND r.direction = 'INBOUND' AND r."createdAt" >= ${lo(w)})) AS replied
    FROM messaged d GROUP BY d.channel`);
  const build = (channel: 'SMS' | 'WHATSAPP'): MessageChannelStats => {
    const by = (status: string) => groups.find((g) => g.channel === channel && g.status === status)?._count._all ?? 0;
    const delivered = by('DELIVERED') + by('READ');
    const failed = by('FAILED');
    const sent = by('SENT') + delivered + failed;
    const r = replies.find((x) => x.channel === channel);
    // A delivery rate exists only when the provider reports back (delivered, read or failed).
    const reported = delivered + failed;
    return {
      sent,
      delivered,
      failed,
      deliveryRate: reported > 0 ? rate(delivered, sent) : null,
      leadsMessaged: n(r?.messaged),
      leadsReplied: n(r?.replied),
      replyRate: rate(n(r?.replied), n(r?.messaged)),
    };
  };
  return { sms: build('SMS'), whatsapp: build('WHATSAPP') };
}

/** Answer rate by hour of day and weekday in the lead's own timezone (the tenant's when the lead has none or an unknown one). */
async function timeBuckets(w: Window, tenantZoneName: string): Promise<ResultsReport['time']> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    WITH zones AS (SELECT name FROM pg_timezone_names),
    calls AS (
      SELECT c.status,
        (c."startedAt" AT TIME ZONE 'UTC') AT TIME ZONE COALESCE(z.name, ${tenantZoneName}) AS local_at
      FROM "AiRepCall" c
      LEFT JOIN "Lead" l ON l.id = c."leadId" AND l."tenantId" = ${w.tenantId}
      LEFT JOIN zones z ON z.name = l.timezone
      WHERE c."tenantId" = ${w.tenantId} AND c."startedAt" >= ${lo(w)} AND c."startedAt" < ${hi(w)}
        AND c.status IN ('COMPLETED', 'NO_ANSWER', 'BUSY', 'VOICEMAIL')
    )
    SELECT extract(hour FROM local_at)::int AS hour, extract(dow FROM local_at)::int AS dow, count(*) AS placed, count(*) FILTER (WHERE status = 'COMPLETED') AS answered
    FROM calls GROUP BY 1, 2`);
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, placed: 0, answered: 0, answerRate: null as number | null }));
  const days = Array.from({ length: 7 }, (_, weekday) => ({ weekday, placed: 0, answered: 0, answerRate: null as number | null }));
  for (const r of rows) {
    hours[n(r.hour)].placed += n(r.placed);
    hours[n(r.hour)].answered += n(r.answered);
    days[n(r.dow)].placed += n(r.placed);
    days[n(r.dow)].answered += n(r.answered);
  }
  for (const b of [...hours, ...days]) b.answerRate = rate(b.answered, b.placed);
  return { byHour: hours, byWeekday: days };
}

/** Which step of the plan gets the replies: each reply (or answered call) is credited to the contact sent just before it. */
async function stepStats(w: Window): Promise<StepRow[]> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    WITH cohort AS (${cohort(w)}),
    sent AS (
      SELECT x.id, x."enrollmentId" AS eid, x."createdAt" AS at,
        CASE WHEN x.type = 'EMAIL_SENT' THEN 'EMAIL' WHEN x.type = 'CALL_STARTED' THEN 'CALL' ELSE COALESCE(x.channel, 'MESSAGE') END AS ch
      FROM "AiRepEvent" x
      WHERE x."tenantId" = ${w.tenantId} AND x."enrollmentId" IN (SELECT id FROM cohort) AND x.type IN ('EMAIL_SENT', 'MESSAGE_SENT', 'CALL_STARTED')
    ),
    numbered AS (SELECT s.*, row_number() OVER (PARTITION BY s.eid, s.ch ORDER BY s.at, s.id) AS step FROM sent s),
    replies AS (
      SELECT x.id, x."enrollmentId" AS eid, x."createdAt" AS at FROM "AiRepEvent" x
      WHERE x."tenantId" = ${w.tenantId} AND x."enrollmentId" IN (SELECT id FROM cohort)
        AND (x.type IN ('REPLY_RECEIVED', 'MESSAGE_RECEIVED') OR (x.type = 'CALL_FINISHED' AND x.metadata->>'status' = 'COMPLETED'))
    ),
    credited AS (
      SELECT DISTINCT ON (r.id) r.eid, nb.ch, nb.step FROM replies r JOIN numbered nb ON nb.eid = r.eid AND nb.at <= r.at ORDER BY r.id, nb.at DESC, nb.id DESC
    ),
    per_step AS (
      SELECT ch, step, count(*) AS sent, 0::bigint AS replies FROM numbered WHERE step <= ${MAX_STEP} GROUP BY ch, step
    ),
    got AS (SELECT ch, step, count(DISTINCT eid) AS replies FROM credited WHERE step <= ${MAX_STEP} GROUP BY ch, step)
    SELECT p.ch, p.step::int AS step, p.sent, COALESCE(g.replies, 0) AS replies FROM per_step p LEFT JOIN got g ON g.ch = p.ch AND g.step = p.step
    ORDER BY p.ch, p.step`);
  return rows.map((r) => ({ channel: String(r.ch), step: n(r.step), sent: n(r.sent), replies: n(r.replies), replyRate: rate(n(r.replies), n(r.sent)) }));
}

async function optOutStats(w: Window, warn: ReportSettings['warn']): Promise<ResultsReport['optOuts']> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    WITH touched AS (
      SELECT CASE WHEN x.type = 'EMAIL_SENT' THEN 'EMAIL' WHEN x.type = 'CALL_STARTED' THEN 'CALL' ELSE x.channel END AS ch, x."enrollmentId" AS eid
      FROM "AiRepEvent" x
      WHERE x."tenantId" = ${w.tenantId} AND x."createdAt" >= ${lo(w)} AND x."createdAt" < ${hi(w)} AND x.type IN ('EMAIL_SENT', 'MESSAGE_SENT', 'CALL_STARTED')
    ),
    contacted AS (SELECT ch, count(DISTINCT eid) AS c FROM touched WHERE ch IN ('EMAIL', 'CALL', 'SMS', 'WHATSAPP') GROUP BY ch),
    opted AS (
      SELECT CASE
          WHEN x.type = 'OPT_OUT' THEN x.channel
          WHEN x.type = 'DO_NOT_CALL' THEN 'CALL'
          ELSE 'EMAIL' END AS ch,
        x."enrollmentId" AS eid
      FROM "AiRepEvent" x
      WHERE x."tenantId" = ${w.tenantId} AND x."createdAt" >= ${lo(w)} AND x."createdAt" < ${hi(w)}
        AND (x.type IN ('OPT_OUT', 'DO_NOT_CALL')
          OR (x.type = 'STOPPED' AND x.metadata->>'outcome' = 'OPTED_OUT' AND (x.metadata->>'reason' ILIKE '%not to be emailed%' OR x.metadata->>'reason' ILIKE '%do-not-email%')))
    ),
    counted AS (SELECT ch, count(DISTINCT eid) AS o FROM opted WHERE ch IN ('EMAIL', 'CALL', 'SMS', 'WHATSAPP') GROUP BY ch)
    SELECT ch, COALESCE(c.c, 0) AS contacted, COALESCE(o.o, 0) AS opted
    FROM (VALUES ('EMAIL'), ('CALL'), ('SMS'), ('WHATSAPP')) AS v(ch) LEFT JOIN contacted c USING (ch) LEFT JOIN counted o USING (ch)`);
  const order = ['EMAIL', 'CALL', 'SMS', 'WHATSAPP'] as const;
  return order.map((channel) => {
    const r = rows.find((x) => x.ch === channel);
    const contacted = n(r?.contacted);
    const optedOut = n(r?.opted);
    const threshold = channel === 'EMAIL' ? warn.email : warn.message;
    const value = rate(optedOut, contacted);
    return { channel, contacted, optedOut, rate: value, threshold, warning: value !== null && value > threshold };
  });
}

async function meetingStats(w: Window): Promise<ResultsReport['meetings']> {
  const groups = await prisma.aiRepMeeting.groupBy({
    by: ['source', 'status'],
    where: { tenantId: w.tenantId, createdAt: { gte: w.from, lt: w.to } },
    _count: { _all: true },
  });
  const bySource: Record<string, number> = {};
  let booked = 0;
  let cancelled = 0;
  let onCalls = 0;
  for (const g of groups) {
    const c = g._count._all;
    if (g.status === 'CANCELLED') cancelled += c;
    else booked += c;
    if (g.status !== 'CANCELLED') bySource[g.source] = (bySource[g.source] ?? 0) + c;
    if (g.source === 'CALL' && g.status !== 'CANCELLED') onCalls += c;
  }
  return { booked, cancelled, bySource, bookedOnCalls: onCalls };
}

async function toolStats(w: Window): Promise<ResultsReport['callTools']> {
  const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>(Prisma.sql`
    SELECT x.metadata->>'tool' AS tool, count(*) AS c, count(*) FILTER (WHERE x.metadata->>'success' = 'true') AS ok
    FROM "AiRepEvent" x
    WHERE x."tenantId" = ${w.tenantId} AND x."createdAt" >= ${lo(w)} AND x."createdAt" < ${hi(w)} AND x.type = 'CALL_TOOL'
    GROUP BY 1 ORDER BY c DESC`);
  const followUps = await prisma.aiRepEvent.count({ where: { tenantId: w.tenantId, type: 'CALL_FOLLOW_UP', createdAt: { gte: w.from, lt: w.to } } });
  const byTool = rows.map((r) => ({ tool: String(r.tool ?? 'unknown'), count: n(r.c), succeeded: n(r.ok) }));
  return { total: byTool.reduce((s, t) => s + t.count, 0), succeeded: byTool.reduce((s, t) => s + t.succeeded, 0), byTool, followUps };
}

const SAVED_ACTIONS: Array<{ type: string; key: string; label: string }> = [
  { type: 'EMAIL_SENT', key: 'emails', label: 'Emails written and sent' },
  { type: 'AUTO_REPLIED', key: 'autoReplies', label: 'Replies answered automatically' },
  { type: 'MESSAGE_SENT', key: 'messages', label: 'SMS and WhatsApp messages sent' },
  { type: 'CALL_STARTED', key: 'calls', label: 'Calls placed' },
  { type: 'MEETING_OFFERED', key: 'meetingOffers', label: 'Meeting times offered' },
  { type: 'MEETING_BOOKED', key: 'meetingsBooked', label: 'Meetings booked' },
  { type: 'MEETING_REMINDER', key: 'reminders', label: 'Meeting reminders sent' },
  { type: 'CALL_TOOL', key: 'callLookups', label: 'Lookups answered during calls' },
];

async function actionCounts(w: Window): Promise<Map<string, number>> {
  const groups = await prisma.aiRepEvent.groupBy({
    by: ['type'],
    where: { tenantId: w.tenantId, createdAt: { gte: w.from, lt: w.to }, type: { in: SAVED_ACTIONS.map((a) => a.type) } },
    _count: { _all: true },
  });
  return new Map(groups.map((g) => [g.type, g._count._all]));
}

function costLines(settings: ReportSettings, email: { sent: number; autoReplies: number }, calls: { totalMinutes: number }, sms: MessageChannelStats, whatsapp: MessageChannelStats): ResultsReport['cost'] {
  const line = (key: string, label: string, quantity: number, unit: string, price: number | null) => ({ key, label, quantity, unit, price, amount: price === null ? null : Math.round(quantity * price * 100) / 100 });
  const lines = [
    line('email', 'Emails sent', email.sent + email.autoReplies, 'email', settings.prices.email),
    line('calls', 'Call minutes', calls.totalMinutes, 'minute', settings.prices.callMinute),
    line('sms', 'SMS sent', sms.sent, 'message', settings.prices.sms),
    line('whatsapp', 'WhatsApp messages sent', whatsapp.sent, 'message', settings.prices.whatsapp),
    { key: 'tokens', label: 'AI model tokens', quantity: null, unit: 'token', price: null, amount: null },
  ];
  const priced = lines.filter((l) => l.amount !== null);
  return {
    estimate: true,
    currency: settings.currency,
    lines,
    total: priced.length ? Math.round(priced.reduce((s, l) => s + (l.amount ?? 0), 0) * 100) / 100 : null,
    tokens: null,
    note: 'An estimate from the prices you entered. AI model tokens are not measured, so they are not included.',
  };
}

// ---------------------------------------------------------------- the report

export async function getResults(tenantId: string, input: { from?: string; to?: string; days?: number } = {}, now: Date = new Date()): Promise<ResultsReport> {
  const zone = await tenantZone(tenantId);
  const range = resolveRange(zone, input, now);
  const w: Window = { tenantId, from: range.fromUtc, to: range.toUtc };
  const settings = await getReportSettings(tenantId);

  const [fp, email, calls, messages, time, steps, optOuts, meetings, callTools, actions] = await Promise.all([
    funnelAndProducts(w),
    emailStats(w),
    callStats(w),
    messageStats(w),
    timeBuckets(w, zone),
    stepStats(w),
    optOutStats(w, settings.warn ?? DEFAULT_WARN),
    meetingStats(w),
    toolStats(w),
    actionCounts(w),
  ]);

  const f = fp.funnel as unknown as Record<string, number>;
  const spec: Array<[FunnelStage['key'], string]> = [
    ['enrolled', 'Enrolled'],
    ['contacted', 'Contacted'],
    ['replied', 'Replied or answered'],
    ['interested', 'Interested'],
    ['meetingBooked', 'Meeting booked'],
    ['won', 'Won'],
  ];
  const stages = spec.map(([key, label], i) => ({
    key,
    label,
    count: f[key] ?? 0,
    pctOfEnrolled: rate(f[key] ?? 0, f.enrolled ?? 0),
    pctOfPrevious: i === 0 ? null : rate(f[key] ?? 0, f[spec[i - 1][0]] ?? 0),
  }));

  return {
    range: { from: range.from, to: range.to, timezone: range.timezone, days: range.days },
    funnel: {
      stages,
      note: 'Leads enrolled in the period. A stage counts a lead that reached it or any later stage; Won is the lead status today.',
    },
    channels: { email, calls, sms: messages.sms, whatsapp: messages.whatsapp },
    products: fp.products,
    steps,
    time,
    optOuts,
    meetings,
    callTools,
    cost: costLines(settings, email, calls, messages.sms, messages.whatsapp),
    timeSaved: {
      actions: SAVED_ACTIONS.reduce((s, a) => s + (actions.get(a.type) ?? 0), 0),
      breakdown: SAVED_ACTIONS.map((a) => ({ key: a.key, label: a.label, count: actions.get(a.type) ?? 0 })),
    },
  };
}
