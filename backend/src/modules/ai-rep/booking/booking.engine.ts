// Meeting booking inside the AI rep's conversations (email, SMS, WhatsApp). The engines call bookingStep() for a
// lead's reply; it says whether it dealt with the reply ("handled") or the engine should carry on as before (the
// lead goes to a person). Nothing here sends except through send.ts, so every guard applies.
//
//   interested / wants a meeting  -> offer up to three free times (numbered), remember them on the enrollment
//   reply to an offer             -> read which one was picked (choice.ts), book it, confirm; or offer new times
//   anything unclear / no times / not allowed to send right now / too many tries -> not handled: a person takes over
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { Enrollment, leadName, NamedLead } from '../ai-rep.actions';
import { logEvent } from '../ai-rep.events';
import { addWorkingDays, validTimeZone } from '../ai-rep.guard';
import { LeaseLostError } from '../ai-rep.lease';
import { getSettings } from '../ai-rep.settings';
import { bookMeeting, ownerName } from './booking.service';
import { onMeetingBooked } from './booking.hooks';
import { chooseSlot } from './choice';
import { getFreeSlots } from './slots.service';
import { pickOffers } from './slots';
import { Guards, GuestLead, sendToGuest } from './send';
import { offerText, TextChannel } from './texts';

type Settings = Awaited<ReturnType<typeof getSettings>>;

/** Times offered in one conversation: the first offer plus two more. After that a person takes over. */
export const MAX_OFFERS = 3;
const OFFER_COUNT = 3;
const FOLLOW_UP_WORKING_DAYS = 2;
const OFFER_MARGIN_MS = 60 * 60_000;
const MAX_REMEMBERED = 15;
const CHOOSING_CATEGORIES = ['interested', 'meeting_request', 'other'];

export interface StepContext {
  enrollment: Enrollment;
  lead: GuestLead & NamedLead;
  settings: Settings;
  channel: TextChannel;
  now: Date;
  /** The newest inbound message or email: names the offer, so one reply is answered once. */
  replyKey: string;
  replyText: string;
  category: string;
  guards: Guards;
  /** The engine's own save for this path: marks the reply handled and keeps its bookkeeping. */
  save: (patch: Record<string, unknown>) => Promise<void>;
}

export type StepResult = { handled: false } | { handled: true; detail: 'meeting_offered' | 'meeting_booked' };
const NO: StepResult = { handled: false };

interface Offered {
  startsAt: string;
  /** Offered in an earlier round: never offered again, never a valid pick. */
  past?: boolean;
}

/** Times a lead may pick now (`past` rounds only when asked, to avoid offering them again). */
export function readOffered(value: unknown, now: Date, includePast = false): Date[] {
  if (!Array.isArray(value)) return [];
  return (value as Offered[])
    .filter((o) => includePast || !o?.past)
    .map((o) => new Date(o?.startsAt))
    .filter((d) => !Number.isNaN(d.getTime()) && (includePast || d.getTime() > now.getTime()));
}

export async function bookingActive(tenantId: string, userId: string) {
  const row = await prisma.aiRepAvailability.findFirst({ where: { tenantId, userId } });
  return row?.enabled ? row : null;
}

async function offer(ctx: StepContext, availability: NonNullable<Awaited<ReturnType<typeof bookingActive>>>, tz: string, again: boolean): Promise<StepResult> {
  const { enrollment, lead, now } = ctx;
  if (enrollment.bookingAttempts >= MAX_OFFERS) return NO;
  const prior = readOffered(enrollment.offeredSlots, new Date(0), true);
  // Times a little beyond the notice rule: a lead who answers within the hour must still be able to take what was offered.
  const { slots } = await getFreeSlots({ tenantId: enrollment.tenantId, userId: enrollment.ownerUserId, now: new Date(now.getTime() + OFFER_MARGIN_MS), availability });
  const picks = pickOffers(slots, { leadTimeZone: tz, count: OFFER_COUNT, exclude: prior });
  if (!picks.length) return NO;
  const tenant = await prisma.tenant.findUnique({ where: { id: enrollment.tenantId }, select: { name: true } });
  const text = offerText(
    { guestName: leadName(lead), host: await ownerName(enrollment.tenantId, enrollment.ownerUserId), business: tenant?.name || '', title: availability.meetingTitle, timeZone: tz },
    picks.map((p) => p.startsAt),
    ctx.channel,
    again,
  );
  const sent = await sendToGuest({
    tenantId: enrollment.tenantId,
    ownerUserId: enrollment.ownerUserId,
    ownerEmployeeId: enrollment.ownerEmployeeId,
    lead,
    enrollment,
    channel: ctx.channel,
    text,
    idempotencyKey: `${enrollment.id}:${enrollment.startedAt.getTime()}:offer:${ctx.replyKey}`,
    guards: ctx.guards,
    now,
  });
  // Not allowed or not possible right now: the engine's old behaviour (a person takes over) is the safe answer.
  if (sent.status !== 'sent') return NO;
  const pause = addWorkingDays(now, FOLLOW_UP_WORKING_DAYS, ctx.guards.email, tz);
  const next = enrollment.nextActionAt && enrollment.nextActionAt.getTime() > pause.getTime() ? enrollment.nextActionAt : pause;
  await ctx.save({
    offeredSlots: [...picks.map((p) => ({ startsAt: p.startsAt.toISOString() })), ...prior.map((d) => ({ startsAt: d.toISOString(), past: true }))].slice(0, MAX_REMEMBERED),
    offerChannel: ctx.channel,
    bookingAttempts: enrollment.bookingAttempts + 1,
    lastActionAt: now,
    nextActionAt: next,
  });
  await logEvent(enrollment, 'MEETING_OFFERED', `AI Sales Rep offered ${picks.length} meeting time${picks.length === 1 ? '' : 's'} to ${leadName(lead)}`, {
    channel: ctx.channel,
    metadata: { slots: picks.map((p) => p.startsAt.toISOString()), attempt: enrollment.bookingAttempts + 1 },
  });
  return { handled: true, detail: 'meeting_offered' };
}

/** The lead's own words: what follows a quote marker or "On ... wrote:" is our earlier message (it holds the numbered times). */
export function stripQuoted(text: string): string {
  const out: string[] = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    if (/^\s*>/.test(line) || /^\s*On .{5,120}wrote:\s*$/i.test(line) || /^\s*-{2,}\s*(Original Message|Forwarded)/i.test(line) || /^\s*From:\s.+/i.test(line)) break;
    out.push(line);
  }
  return out.join('\n').trim();
}

export async function bookingStep(ctx: StepContext): Promise<StepResult> {
  ctx = { ...ctx, replyText: stripQuoted(ctx.replyText) };
  try {
    if (!ctx.settings.bookingEnabled) return NO;
    const { enrollment, lead, now } = ctx;
    // Only an enrollment the AI is actively running offers or books: a person's pause (or a hand-over, a stop, a finished one) is respected,
    // and the reply follows the existing hand-over.
    if (enrollment.status !== 'ACTIVE') return NO;
    const availability = await bookingActive(enrollment.tenantId, enrollment.ownerUserId);
    if (!availability) return NO;
    const tz = validTimeZone(lead.timezone) ?? availability.timezone;
    const offered = readOffered(enrollment.offeredSlots, now);

    if (offered.length && CHOOSING_CATEGORIES.includes(ctx.category)) {
      const index = await chooseSlot(enrollment.tenantId, { reply: ctx.replyText, offered, timeZone: tz });
      if (index !== null) {
        let saved = false;
        const result = await bookMeeting({
          tenantId: enrollment.tenantId,
          ownerUserId: enrollment.ownerUserId,
          startsAt: offered[index],
          leadId: lead.id,
          source: ctx.channel,
          channel: ctx.channel,
          guest: { name: leadName(lead), email: lead.email, phone: lead.phone || lead.mobileNo, timezone: lead.timezone },
          now,
          saveEnrollment: async (patch) => {
            saved = true;
            await ctx.save(patch as Record<string, unknown>);
          },
        });
        if (result.status === 'booked') {
          if (!saved) await ctx.save({}); // the enrollment was not touched by the booking: the reply is still marked handled
          try {
            await onMeetingBooked(result.meeting);
          } catch (error) {
            logger.warn('[AI Rep] meeting confirmation failed', { error: (error as Error).message });
          }
          return { handled: true, detail: 'meeting_booked' };
        }
        // Taken or no longer bookable: new times (below). A refusal is not retried.
        if (result.status === 'refused') return NO;
      }
      if (ctx.category === 'other') return NO;
      return await offer(ctx, availability, tz, true);
    }

    if (ctx.category === 'interested' || ctx.category === 'meeting_request') return await offer(ctx, availability, tz, offered.length > 0);
    return NO;
  } catch (error) {
    // A lost lease must reach the worker; anything else only means "not handled" and the old behaviour applies.
    if (error instanceof LeaseLostError) throw error;
    logger.warn('[AI Rep] booking step failed', { enrollmentId: ctx.enrollment.id, error: (error as Error).message });
    return NO;
  }
}
