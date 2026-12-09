// An iCalendar (.ics) invitation for one meeting (RFC 5545): UTC times, escaped text, lines folded at 75 octets, CRLF.
// METHOD:REQUEST adds or updates the event; METHOD:CANCEL removes it. The UID is the meeting id, so a changed time
// (SEQUENCE one higher) replaces the first invitation in the person's calendar.

export interface IcsMeeting {
  id: string;
  startsAt: Date;
  endsAt: Date;
  title: string;
  description?: string;
  hostName: string;
  hostEmail?: string | null;
  guestName: string;
  guestEmail?: string | null;
  location?: string | null;
  url?: string | null;
  sequence?: number;
  method?: 'REQUEST' | 'CANCEL';
  now?: Date;
}

const stamp = (d: Date): string => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/** Text values: backslash, semicolon, comma and line breaks escaped; control characters removed. */
export function escapeIcs(value: string): string {
  return String(value ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

/** An address or name in a property parameter: quotes and control characters cannot break out of the line. */
const param = (value: string): string => String(value ?? '').replace(/["\r\n;:,]/g, ' ').replace(/\s+/g, ' ').trim();
const mail = (value: string): string => String(value ?? '').replace(/[\s<>"\r\n;,]/g, '');

/** Folds a content line at 75 octets (a continuation line starts with one space), never inside a multi-byte character. */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, 'utf8');
    if (bytes + size > limit) {
      out.push(current);
      current = ' ';
      bytes = 1;
      limit = 75;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join('\r\n');
}

export function buildIcs(m: IcsMeeting): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Zodo CRM//AI Sales Rep//EN',
    'CALSCALE:GREGORIAN',
    `METHOD:${m.method ?? 'REQUEST'}`,
    'BEGIN:VEVENT',
    `UID:${m.id}@zodo-meeting`,
    `DTSTAMP:${stamp(m.now ?? new Date())}`,
    `DTSTART:${stamp(m.startsAt)}`,
    `DTEND:${stamp(m.endsAt)}`,
    `SEQUENCE:${m.sequence ?? 0}`,
    `SUMMARY:${escapeIcs(m.title)}`,
    ...(m.description ? [`DESCRIPTION:${escapeIcs(m.description)}`] : []),
    ...(m.location ? [`LOCATION:${escapeIcs(m.location)}`] : []),
    ...(m.url ? [`URL:${escapeIcs(m.url)}`] : []),
    `ORGANIZER;CN="${param(m.hostName)}":mailto:${mail(m.hostEmail || 'no-reply@invalid.example')}`,
    ...(m.guestEmail ? [`ATTENDEE;CN="${param(m.guestName)}";ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED:mailto:${mail(m.guestEmail)}`] : []),
    `STATUS:${m.method === 'CANCEL' ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:OPAQUE',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}
