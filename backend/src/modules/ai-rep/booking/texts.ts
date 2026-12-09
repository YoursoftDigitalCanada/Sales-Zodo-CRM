// The words of every meeting message: offers, confirmations, moves, cancellations, reminders. Fixed templates, no
// model: nothing a lead wrote is ever placed in an outgoing text except their own first name and the times we computed.
import { stripControl } from '../ai-rep.text';
import { validTimeZone } from '../ai-rep.guard';
import { formatSlot, zoneLabel } from './slots';

export type TextChannel = 'EMAIL' | 'SMS' | 'WHATSAPP';
export const SMS_LIMIT = 300;
export const WHATSAPP_LIMIT = 600;
export const limitOf = (channel: TextChannel): number => (channel === 'SMS' ? SMS_LIMIT : channel === 'WHATSAPP' ? WHATSAPP_LIMIT : 5000);

export interface TextContext {
  guestName: string;
  host: string;
  business: string;
  title: string;
  timeZone: string;
}

export interface TextOut {
  subject: string;
  body: string;
}

const oneLine = (v: string, max = 60): string => stripControl(v).replace(/\s+/g, ' ').trim().slice(0, max);
/** A first name only when it looks like one: letters, marks, apostrophes and hyphens. Anything else (a link, a sentence, symbols) gets the plain "Hello,". */
const NAME_LIKE = /^[\p{L}\p{M}][\p{L}\p{M}'\u2019-]{0,29}$/u;
const first = (name: string): string => {
  const word = oneLine(name, 120).split(' ')[0] || '';
  return NAME_LIKE.test(word) ? word : '';
};
const hello = (c: TextContext): string => (first(c.guestName) ? `Hi ${first(c.guestName)},` : 'Hello,');

/**
 * Removes anything link-like from text a guest typed (web addresses, "www.", bare domains, email addresses, paths), so a
 * form cannot be used to put a link in a message sent from the owner's mailbox.
 */
const LINK_TLDS = new Set(['com', 'net', 'org', 'io', 'co', 'info', 'biz', 'xyz', 'top', 'ru', 'cn', 'tk', 'ml', 'ga', 'cf', 'gq', 'app', 'dev', 'me', 'ly', 'link', 'click', 'site', 'online', 'shop', 'store', 'live', 'icu', 'vip', 'cc', 'tv', 'us', 'uk', 'ca', 'in', 'de', 'fr']);
const HOST_SHAPE = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u; // anchored, one way to match: linear
const MAX_LINK_INPUT = 4000;

/** One word (no spaces) that is, or carries, a link or an address. Plain string checks and one anchored pattern: time grows with the length, never with its square. */
function looksLikeLink(word: string): boolean {
  const lower = word.toLowerCase();
  if (lower.includes('://')) return true;
  const at = lower.indexOf('@');
  if (at >= 0 && lower.indexOf('.', at + 1) > at + 1) return true;
  const trimmed = lower.replace(/^[^\p{L}\p{N}]+/u, '');
  if (trimmed.startsWith('www.') || trimmed.startsWith('ftp.')) return true;
  const end = trimmed.search(/[/?#:]/);
  const host = (end < 0 ? trimmed : trimmed.slice(0, end)).replace(/[^\p{L}\p{N}]+$/u, '');
  if (!HOST_SHAPE.test(host)) return false;
  if (end >= 0 && trimmed[end] === '/') return true; // evil.example/path
  return LINK_TLDS.has(host.slice(host.lastIndexOf('.') + 1));
}

export function stripLinks(value: string): string {
  const text = String(value ?? '').slice(0, MAX_LINK_INPUT);
  const kept: string[] = [];
  for (const word of text.split(/\s+/)) if (word && !looksLikeLink(word)) kept.push(word);
  return kept.join(' ');
}
const when = (d: Date, tz: string): string => `${formatSlot(d, tz)} ${zoneLabel(d, tz)}`;

/** Times offered to the lead: numbered, so "2" is a complete answer. Fewer options when a channel is short. */
export function offerText(c: TextContext, slots: Date[], channel: TextChannel, again = false): TextOut {
  const make = (n: number) => {
    const list = slots.slice(0, n).map((s, i) => `${i + 1}) ${when(s, c.timeZone)}`);
    const lead = again ? 'No problem, here are some other times' : `Thanks for your interest. I would love to set up a ${oneLine(c.title, 40).toLowerCase()}`;
    if (channel === 'EMAIL') {
      return `${hello(c)}\n\n${lead}${again ? ':' : '. These times are open:'}\n\n${list.join('\n')}\n\nJust reply with the number that suits you, or tell me another time that works and I will check.\n\n${oneLine(c.host)}\n${oneLine(c.business)}`;
    }
    return `${hello(c)} ${oneLine(c.host)} from ${oneLine(c.business)} here. ${lead}${again ? ':' : '. Open times:'} ${list.join(' ')} Reply with the number that suits you.`;
  };
  let n = Math.min(slots.length, 3);
  let body = make(n);
  while (body.length > limitOf(channel) && n > 1) body = make(--n);
  return { subject: 'Time for a quick call?', body };
}

export function confirmationText(c: TextContext, start: Date, manageUrl: string, channel: TextChannel, moved = false): TextOut {
  const head = moved ? `Your ${oneLine(c.title, 40).toLowerCase()} has moved to ${when(start, c.timeZone)}.` : `You are booked: ${oneLine(c.title, 40).toLowerCase()} with ${oneLine(c.host)} on ${when(start, c.timeZone)}.`;
  if (channel === 'EMAIL') {
    return { subject: `${moved ? 'Updated' : 'Confirmed'}: ${oneLine(c.title, 40)} on ${formatSlot(start, c.timeZone)}`, body: `${hello(c)}\n\n${head}\n\nChange the time, cancel, or add it to your calendar: ${manageUrl}\n\n${oneLine(c.host)}\n${oneLine(c.business)}` };
  }
  return { subject: '', body: `${hello(c)} ${head} Change or cancel: ${manageUrl}` };
}

export function cancellationText(c: TextContext, start: Date, bookUrl: string | null, channel: TextChannel): TextOut {
  const head = `Your ${oneLine(c.title, 40).toLowerCase()} on ${when(start, c.timeZone)} has been cancelled.`;
  const tail = bookUrl ? ` You can pick a new time here: ${bookUrl}` : '';
  if (channel === 'EMAIL') return { subject: `Cancelled: ${oneLine(c.title, 40)} on ${formatSlot(start, c.timeZone)}`, body: `${hello(c)}\n\n${head}${tail}\n\n${oneLine(c.host)}\n${oneLine(c.business)}` };
  return { subject: '', body: `${hello(c)} ${head}${tail}` };
}

/**
 * The words of a reminder follow the real gap to the meeting: "in about an hour", "today at ...", "tomorrow, ..." or the date.
 * Without `now` (and for the 24 hour reminder) no day word is promised: it names the date.
 */
export function reminderText(c: TextContext, start: Date, manageUrl: string, channel: TextChannel, hours: 24 | 1, now?: Date): TextOut {
  const title = oneLine(c.title, 40).toLowerCase();
  const host = oneLine(c.host);
  const at = when(start, c.timeZone);
  const gap = now ? start.getTime() - now.getTime() : null;
  const dayDiff = now ? localDayDiff(now, start, c.timeZone) : null;
  let kind: 'hour' | 'today' | 'tomorrow' | 'date';
  if (hours === 1 || (gap !== null && gap <= 90 * 60_000)) kind = 'hour';
  else if (dayDiff === 0) kind = 'today';
  else if (dayDiff === 1) kind = 'tomorrow';
  else kind = 'date';
  const head =
    kind === 'hour' ? `A reminder: your ${title} with ${host} starts in about an hour, at ${at}.`
    : kind === 'today' ? `A reminder: your ${title} with ${host} is today, ${at}.`
    : kind === 'tomorrow' ? `A reminder: your ${title} with ${host} is tomorrow, ${at}.`
    : `A reminder: your ${title} with ${host} is on ${at}.`;
  const subjectWhen = kind === 'hour' ? 'in an hour' : kind === 'today' ? `today at ${timeOnly(start, c.timeZone)}` : kind === 'tomorrow' ? 'tomorrow' : `on ${formatSlot(start, c.timeZone)}`;
  if (channel === 'EMAIL') return { subject: `Reminder: ${oneLine(c.title, 40)} ${subjectWhen}`, body: `${hello(c)}\n\n${head}\n\nNeed to change it? ${manageUrl}\n\n${host}\n${oneLine(c.business)}` };
  return { subject: '', body: `${hello(c)} ${head} Change or cancel: ${manageUrl}` };
}

const timeOnly = (d: Date, tz: string): string => formatSlot(d, tz).split(', ').pop() ?? '';

/** Calendar days from `a` to `b` in the zone (0 = the same local day, 1 = the next). */
function localDayDiff(a: Date, b: Date, tz: string): number {
  const day = (d: Date) => {
    const p = new Intl.DateTimeFormat('en-CA', { timeZone: validTimeZone(tz) ?? 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d).split('-').map(Number);
    return Date.UTC(p[0], p[1] - 1, p[2]);
  };
  return Math.round((day(b) - day(a)) / 86_400_000);
}
