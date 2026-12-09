/** AI Sales Rep Phase 4 A3: the .ics invitation. */
import { buildIcs, escapeIcs, foldLine } from '../../src/modules/ai-rep/booking/ics';

const base = {
  id: '11111111-2222-3333-4444-555555555555',
  startsAt: new Date('2026-12-10T19:00:00Z'),
  endsAt: new Date('2026-12-10T19:30:00Z'),
  title: 'Intro call: Ada',
  hostName: 'Sam Owner',
  hostEmail: 'sam@acme.example',
  guestName: 'Ada Lovelace',
  guestEmail: 'ada@x.example',
  now: new Date('2026-12-09T15:00:00Z'),
};

describe('buildIcs', () => {
  it('writes a valid invitation: CRLF lines, UTC times, a stable UID, the organizer and the guest', () => {
    const text = buildIcs(base);
    const unfolded = text.replace(/\r\n /g, '');
    expect(text.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text).not.toMatch(/[^\r]\n/);
    expect(text).toContain('METHOD:REQUEST');
    expect(text).toContain('UID:11111111-2222-3333-4444-555555555555@zodo-meeting');
    expect(text).toContain('DTSTART:20261210T190000Z');
    expect(text).toContain('DTEND:20261210T193000Z');
    expect(text).toContain('DTSTAMP:20261209T150000Z');
    expect(text).toContain('SEQUENCE:0');
    expect(text).toContain('SUMMARY:Intro call: Ada');
    expect(text).toContain('ORGANIZER;CN="Sam Owner":mailto:sam@acme.example');
    expect(unfolded).toContain('ATTENDEE;CN="Ada Lovelace";ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED:mailto:ada@x.example');
    expect(text).toContain('STATUS:CONFIRMED');
  });

  it('a moved meeting keeps its UID and raises SEQUENCE; a cancellation is METHOD:CANCEL with STATUS:CANCELLED', () => {
    expect(buildIcs({ ...base, sequence: 2 })).toContain('SEQUENCE:2');
    const cancel = buildIcs({ ...base, method: 'CANCEL', sequence: 3 });
    expect(cancel).toContain('METHOD:CANCEL');
    expect(cancel).toContain('STATUS:CANCELLED');
    expect(cancel).toContain('UID:11111111-2222-3333-4444-555555555555@zodo-meeting');
  });

  it('escapes text so a name cannot add lines or properties', () => {
    expect(escapeIcs('a;b,c\\d\ne')).toBe('a\\;b\\,c\\\\d\\ne');
    const text = buildIcs({ ...base, title: 'Hi\r\nATTENDEE:mailto:evil@x.example', guestName: 'Eve"\r\nX-EVIL:1', guestEmail: 'eve@x.example\r\nX-EVIL:2', description: 'line1\nline2' });
    const lines = text.replace(/\r\n /g, '').split('\r\n');
    expect(lines.filter((l) => l.startsWith('ATTENDEE')).length).toBe(1);
    expect(lines.some((l) => l.startsWith('X-EVIL'))).toBe(false);
    expect(lines.some((l) => l.startsWith('ATTENDEE:mailto:evil'))).toBe(false);
    expect(lines.find((l) => l.startsWith('SUMMARY'))).toBe('SUMMARY:Hi\\nATTENDEE:mailto:evil@x.example');
    expect(text).toContain('DESCRIPTION:line1\\nline2');
  });

  it('folds long lines at 75 octets, never inside a multi-byte character', () => {
    const long = foldLine(`SUMMARY:${'é'.repeat(100)}`);
    for (const line of long.split('\r\n')) expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    expect(long.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(100)}`);
  });

  it('works with no guest email and no host email (a placeholder organizer)', () => {
    const text = buildIcs({ ...base, guestEmail: null, hostEmail: null });
    expect(text).not.toContain('ATTENDEE');
    expect(text).toContain('mailto:no-reply@invalid.example');
  });
});
