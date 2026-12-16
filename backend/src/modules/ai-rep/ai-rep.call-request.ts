// A call the lead asked for. It is a promise: it goes before the plan, keeps the time they gave (inside the calling
// hours), survives a "thanks" in between, and when it cannot be placed a person is told instead of it being skipped.

import { prisma } from '../../config/database';
import { Enrollment } from './ai-rep.actions';
import { callTimeZone, inWindow, localParts, nextWindowStart, zonedInstant } from './ai-rep.guard';
import { DetailsLead } from './ai-rep.lead-details';
import { getSettings } from './ai-rep.settings';
import { leadCallNumber } from './voice/phone';

type Settings = Awaited<ReturnType<typeof getSettings>>;
const MAX_AHEAD_MS = 60 * 24 * 60 * 60_000;
/** A call that starts within this time needs no message saying when it will come. */
export const SOON_MS = 10 * 60_000;

export type MissingForCall = 'phone number' | 'city or time zone';

/** What must still be known about the lead before the AI may call. */
export function missingForCall(lead: Pick<DetailsLead, 'phone' | 'mobileNo' | 'country' | 'timezone'>): MissingForCall[] {
  return [...(leadCallNumber(lead) ? [] : ['phone number' as const]), ...(callTimeZone(lead) ? [] : ['city or time zone' as const])];
}

/** "2026-12-18T14:30" on the lead's clock. undefined = nothing given, null = given but not usable (unreadable, past, too far). */
function wallTime(text: string, timeZone: string, now: Date): Date | null | undefined {
  if (!text.trim()) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(text.trim());
  if (!m) return null;
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59) return null;
  const at = zonedInstant(year, month, day, hour, minute, timeZone);
  if (localParts(at, timeZone).day !== day) return null; // 31 November
  const ahead = at.getTime() - now.getTime();
  if (ahead < -SOON_MS || ahead > MAX_AHEAD_MS) return null;
  return ahead < 0 ? now : at;
}

export const localLabel = (at: Date, timeZone: string): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone, weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', hour12: true }).format(at);

export type CallRequest =
  | { kind: 'call'; at: Date; asked: Date; timeZone: string; number: string }
  | { kind: 'ask'; question: string }
  | { kind: 'person'; reason: string };

/** Learns what the reply says about the lead, then works out when the call can happen, or what stands in the way. */
export async function prepareCall(p: {
  enrollment: Enrollment;
  lead: DetailsLead;
  settings: Settings;
  otherNumber: string | null;
  callAt: string;
  now: Date;
}): Promise<CallRequest> {
  const { lead, now } = p;
  if (p.otherNumber) return { kind: 'person', reason: `asked to be called on another number (${p.otherNumber}). Check it, save it on the lead and resume the AI, or call them` };
  const missing = missingForCall(lead);
  if (missing.length) {
    const needs = missing.map((m) => (m === 'phone number' ? 'what number should I call' : 'which city are you in, so I call at a good time for you')).join(', and ');
    return { kind: 'ask', question: `Happy to give you a call. ${needs[0].toUpperCase()}${needs.slice(1)}?` };
  }
  const timeZone = callTimeZone(lead) as string;
  const given = wallTime(p.callAt, timeZone, now);
  if (given === null) return { kind: 'person', reason: 'asked for a call at a time the AI could not read for sure' };
  const asked = given ?? now;
  const days = p.settings.callDays;
  const sendDays = Array.isArray(days) && days.every((d) => typeof d === 'number') ? (days as number[]) : [1, 2, 3, 4, 5];
  const window = { sendDays, quietStart: p.settings.callStart, quietEnd: p.settings.callEnd };
  const at = inWindow(window, timeZone, asked) ? asked : nextWindowStart(window, timeZone, asked);
  return { kind: 'call', at, asked, timeZone, number: leadCallNumber(lead)!.number };
}

/** The short message that tells the lead when the call comes. Facts only, no model. */
export function callNote(firstName: string | null, call: Extract<CallRequest, { kind: 'call' }>): string {
  const moved = call.at.getTime() !== call.asked.getTime();
  return (
    `Hi${firstName?.trim() ? ` ${firstName.trim()}` : ''},\n\n` +
    `Thanks for getting back to me. ${moved ? 'The next time I can call is' : "I'll call you on"} ${localLabel(call.at, call.timeZone)} (your local time), on the number ending in ${call.number.slice(-4)}.\n\n` +
    'If another time or number suits you better, just reply to this email.'
  );
}

/** The call this lead asked for that has not happened yet, or null. Read from the history, so it survives restarts and edits. */
export async function requestedCall(enrollment: Enrollment): Promise<{ at: Date } | null> {
  if (enrollment.nextActionType !== 'CALL') return null;
  const events = await prisma.aiRepEvent.findMany({
    where: {
      tenantId: enrollment.tenantId,
      enrollmentId: enrollment.id,
      type: { in: ['DECIDED', 'RESCHEDULED', 'SKIPPED', 'HANDOVER', 'STOPPED', 'MEETING_OFFERED', 'MEETING_BOOKED'] },
      createdAt: { gte: enrollment.startedAt },
    },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: { type: true, channel: true, metadata: true, createdAt: true },
  });
  for (const event of events) {
    const meta = (event.metadata ?? {}) as { requested?: boolean; callAt?: string; cancelsCall?: boolean };
    if (meta.cancelsCall) return null;
    if (event.type === 'RESCHEDULED' || (event.type === 'SKIPPED' && event.channel !== 'CALL')) continue;
    if (event.type !== 'DECIDED' || !meta.requested) return null;
    // Answered or not, a call that reached the phone keeps the promise; a failed start does not.
    const placed = await prisma.aiRepCall.findFirst({
      where: { tenantId: enrollment.tenantId, enrollmentId: enrollment.id, startedAt: { gte: event.createdAt }, status: { notIn: ['FAILED', 'CANCELLED'] } },
      select: { id: true },
    });
    const at = meta.callAt ? new Date(meta.callAt) : event.createdAt;
    if (placed || Number.isNaN(at.getTime())) return null;
    // A retry after a failed start is later than the agreed time.
    const next = enrollment.nextActionAt;
    return { at: next && next.getTime() > at.getTime() ? next : at };
  }
  return null;
}

