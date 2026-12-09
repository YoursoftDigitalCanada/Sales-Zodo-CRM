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
const LINK_TLDS = new Set(['com', 'net', 'org', 'io', 'co', 'info', 'biz', 'xyz', 'top', 'ru', 'cn', 'tk', 'ml', 'ga', 'cf', 'gq', 'app', 'dev', 'me', 'ly', 'link', 'click', 'site', 'online', 'shop', 'store', 'live', 'icu', 'vip', 'cc', 'tv', 'us', 'uk', 'ca', 'in', 'de', 'fr', 'au', 'nz', 'za', 'br', 'jp', 'kr', 'es', 'it', 'nl', 'se', 'no', 'pl', 'ch', 'at', 'be', 'ie', 'ar', 'mx', 'sg', 'hk', 'tw', 'id', 'ph', 'vn', 'th', 'my', 'pk', 'bd', 'ng', 'ke', 'eg', 'tr', 'ua', 'il', 'ae', 'sa', 'eu', 'ws', 'to', 'gl', 'ee', 'by', 'ly', 'sh', 'ai', 'gg', 'so', 'pw', 'su', 'mobi', 'name', 'pro', 'work', 'win', 'bid', 'loan', 'party', 'review', 'date', 'stream', 'download', 'cloud', 'tech', 'space', 'fun', 'life', 'world', 'today', 'news', 'email', 'page', 'website', 'ru']);
const HOST_SHAPE = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+$/u; // anchored, one way to match: linear
const MAX_LINK_INPUT = 4000;
const WORD_PARTS = /([^\p{L}\p{N}.@_+%~'\u2019-]+)/u; // what is NOT part of a word (spaces, and also : ; , | = / \\ brackets quotes ...)

/** One piece of text (no spaces or separators) that is a host name, a web or mail address. Plain checks and anchored patterns: linear. */
function looksLikeLink(piece: string): boolean {
  const lower = piece.toLowerCase().replace(/^[.'\u2019_+%~-]+/, '').replace(/[.'\u2019_+%~-]+$/, '');
  if (!lower) return false;
  const at = lower.indexOf('@');
  if (at >= 0 && lower.indexOf('.', at + 1) > at + 1) return true;
  if (lower.startsWith('www.') || lower.startsWith('ftp.')) return true;
  if (!HOST_SHAPE.test(lower)) return false;
  const labels = lower.split('.');
  for (let i = 1; i < labels.length; i++) if (LINK_TLDS.has(labels[i])) return true; // evil.com, evil.co.uk, evil.com.au
  return false;
}

const hostBeforePath = (word: string): boolean => {
  if (!HOST_SHAPE.test(word)) return false;
  if (!/^[\d.]+$/.test(word)) return true;
  const n = word.split('.');
  return n.length === 4 && n.every((x) => x.length > 0 && x.length <= 3 && Number(x) <= 255);
};

/**
 * Removes web and mail addresses from text a guest typed, wherever they sit: after any punctuation, behind zero-width
 * characters, with look-alike dots, with a scheme (http:, https:, hxxp:, one slash or two, backslashes) or without.
 * A scheme word and the path after an address go with it. Linear in the length of the text.
 */
export function stripLinks(value: string): string {
  const text = String(value ?? '')
    .slice(0, MAX_LINK_INPUT)
    .normalize('NFKC')
    .replace(/[\u3002\uFF61\uFF0E]/g, '.')
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    // "scheme://" and everything joined to it goes, whatever the host looks like (a name, an IPv4, a bracketed IPv6). Bounded prefix: linear.
    .replace(/[a-z][a-z0-9+-]{0,9}:[/\\]{2,}\S*/gi, ' ');
  const parts = text.split(WORD_PARTS); // word, separator, word, separator, ...
  const drop = new Array<boolean>(parts.length).fill(false);
  for (let i = 0; i < parts.length; i += 2) if (looksLikeLink(parts[i])) drop[i] = true;
  for (let i = 0; i < parts.length; i += 2) {
    const sep = parts[i + 1] ?? '';
    // "http" in "http://", "https:" or "hxxp:/": the scheme word of a dropped address goes too.
    if (!drop[i] && /^[a-z][a-z0-9+-]{1,9}$/i.test(parts[i]) && /^:[/\\]*$/.test(sep) && i + 2 < parts.length && drop[i + 2]) drop[i] = true;
    // "scheme://anything": removed whatever the host is called (also a host with an unusual ending).
    if (/^:[/\\]{2,}$/.test(sep) && i + 2 < parts.length) { drop[i] = true; drop[i + 2] = true; }
    // A host-shaped word followed by a path ("evil.example/path") is an address whatever its ending.
    // Numbers with a dot are prices, ratings and fractions ("1.50/seat", "4.5/5"), not hosts, unless they are a whole IPv4 address.
    else if (!drop[i] && /^[/\\]+$/.test(sep) && hostBeforePath(parts[i].toLowerCase().replace(/^[.'\u2019_+%~-]+|[.'\u2019_+%~-]+$/g, ''))) drop[i] = true;
    // The path after a dropped address ("evil.com/win now"): the words joined to it by / ? or #.
    if (drop[i]) {
      let j = i;
      while (j + 2 < parts.length && /^[/\\?#]+$/.test(parts[j + 1]) && !drop[j + 2]) { drop[j + 2] = true; j += 2; }
    }
  }
  // Punctuation that only joined a removed address to its neighbours ("see:", "://", "/") goes with it.
  const glue = (i: number) => i >= 0 && i < parts.length && !/\s/.test(parts[i]);
  const out = parts.slice();
  for (let i = 0; i < parts.length; i += 2) {
    if (!drop[i]) continue;
    out[i] = '';
    if (glue(i + 1) && i + 1 < parts.length) out[i + 1] = '';
    if (glue(i - 1)) out[i - 1] = '';
  }
  return out.join('').replace(/\s+/g, ' ').trim();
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
