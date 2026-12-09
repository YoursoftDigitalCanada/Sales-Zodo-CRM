// The words of every meeting message: offers, confirmations, moves, cancellations, reminders. Fixed templates, no
// model: nothing a lead wrote is ever placed in an outgoing text except their own first name and the times we computed.
import { stripControl } from '../ai-rep.text';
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
const first = (name: string): string => oneLine(oneLine(name, 120).split(' ')[0] || '', 30);
const hello = (c: TextContext): string => (first(c.guestName) ? `Hi ${first(c.guestName)},` : 'Hello,');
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

export function reminderText(c: TextContext, start: Date, manageUrl: string, channel: TextChannel, hours: 24 | 1): TextOut {
  const head = hours === 1 ? `A reminder: your ${oneLine(c.title, 40).toLowerCase()} with ${oneLine(c.host)} starts in about an hour, at ${when(start, c.timeZone)}.` : `A reminder: your ${oneLine(c.title, 40).toLowerCase()} with ${oneLine(c.host)} is tomorrow, ${when(start, c.timeZone)}.`;
  if (channel === 'EMAIL') return { subject: `Reminder: ${oneLine(c.title, 40)} ${hours === 1 ? 'in an hour' : 'tomorrow'}`, body: `${hello(c)}\n\n${head}\n\nNeed to change it? ${manageUrl}\n\n${oneLine(c.host)}\n${oneLine(c.business)}` };
  return { subject: '', body: `${hello(c)} ${head} Change or cancel: ${manageUrl}` };
}
