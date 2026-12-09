// Phase 4 booking fixes round 1: the pure parts (address normalising, link stripping, start-time bounds, greeting, reminder words).
import { normalizeEmail, addressKey } from '../../src/modules/ai-rep/booking/limits';
import { parseStartsAt, plausibleStart } from '../../src/modules/ai-rep/booking/start-time';
import { confirmationText, offerText, reminderText, stripLinks } from '../../src/modules/ai-rep/booking/texts';

const ctx = (guestName: string) => ({ guestName, host: 'Sam', business: 'Acme', title: 'Intro call', timeZone: 'America/Toronto' });
const START = new Date('2026-12-10T15:00:00Z'); // Thursday 10:00 in Toronto

describe('normalizeEmail', () => {
  it.each([
    ['Bob@QA.invalid', 'bob@qa.invalid'],
    ['bob+one@qa.invalid', 'bob@qa.invalid'],
    ['b.o.b+tag@qa.invalid', 'b.o.b@qa.invalid'],
    ['b.o.b+tag@gmail.com', 'bob@gmail.com'],
    ['J.Smith+x@Googlemail.com', 'jsmith@gmail.com'],
    ['  a@b.co ', 'a@b.co'],
    ['+only@x.co', '+only@x.co'],
    ['no-at-sign', 'no-at-sign'],
  ])('%s -> %s', (input, expected) => expect(normalizeEmail(input)).toBe(expected));
  it('the same person always gets the same key, and different people differ', () => {
    expect(addressKey('Bob+a@x.co')).toBe(addressKey('bob@X.co'));
    expect(addressKey('bob@x.co')).not.toBe(addressKey('rob@x.co'));
    expect(addressKey('bob@x.co')).toMatch(/^[0-9a-f]{40}$/);
  });
});

describe('stripLinks', () => {
  it.each([
    ['http://evil.example/win now', 'now'],
    ['see https://a.b/c?d=1 please', 'see 1 please'],
    ['visit www.evil.example today', 'visit today'],
    ['evil.example/path', ''],
    ['mail me bad@evil.example now', 'mail me now'],
    ['click evil.com', 'click'],
    ['javascript://x', ''],
    ['Mary-Ann O\'Neil', 'Mary-Ann O\'Neil'],
    ['José Núñez', 'José Núñez'],
  ])('%j -> %j', (input, expected) => expect(stripLinks(input)).toBe(expected));
});

describe('parseStartsAt', () => {
  const now = new Date('2026-12-09T15:00:00Z');
  it('accepts an ISO time with Z or an offset, as that instant', () => {
    expect(parseStartsAt('2026-12-10T15:00:00Z', now)?.toISOString()).toBe('2026-12-10T15:00:00.000Z');
    expect(parseStartsAt('2026-12-10T10:00:00-05:00', now)?.toISOString()).toBe('2026-12-10T15:00:00.000Z');
    expect(parseStartsAt('2026-12-10T15:00:00.000+00:00', now)).not.toBeNull();
  });
  it.each(['2001-01-01T15:00:00Z', '1970-01-01T00:00:00Z', '9999-12-31T15:00:00Z', '+275760-09-13T00:00:00.000Z', '-271821-04-20T00:00:00.000Z', '2027-02-30T15:00:00Z', '1', '0', '2026-12-10', 'Thu, 10 Dec 2026 15:00:00 GMT-1000', '2026-12-10T15:00:00', '2026-12-09T14:00:00Z', '', 'x'.repeat(50)])('refuses %j', (v) => expect(parseStartsAt(v, now)).toBeNull());
  it('refuses a non-string and a time more than 400 days ahead', () => {
    expect(parseStartsAt(12 as never, now)).toBeNull();
    expect(parseStartsAt('2028-01-20T15:00:00Z', now)).toBeNull();
    expect(parseStartsAt('2027-12-01T15:00:00Z', now)).not.toBeNull();
  });
  it('plausibleStart is only a sanity bound for the services (a past time is simply taken)', () => {
    expect(plausibleStart(new Date('2026-12-01T00:00:00Z'), now)).toBe(true);
    expect(plausibleStart(new Date('+275760-09-13T00:00:00.000Z'), now)).toBe(false);
    expect(plausibleStart(new Date('nope'), now)).toBe(false);
  });
});

describe('the greeting repeats only a name-like word', () => {
  const body = (name: string) => confirmationText(ctx(name), START, 'https://x/m', 'EMAIL').body;
  it.each([['Ada Lovelace', 'Hi Ada,'], ["D'Arcy Smith", "Hi D'Arcy,"], ['Anne-Marie', 'Hi Anne-Marie,'], ['José', 'Hi José,'], ['Zoë K', 'Hi Zoë,']])('%j -> %j', (name, hi) => expect(body(name).startsWith(hi)).toBe(true));
  it.each(['http://evil.example/win', 'www.evil.co', 'a@evil.co', '<b>hi</b>', 'WIN$$$', '12345', '*FREE*', 'x'.repeat(40), '', '   '])('%j -> Hello,', (name) => expect(body(name).startsWith('Hello,')).toBe(true));
  it('offers use the same rule', () => {
    expect(offerText(ctx('http://evil.example/x'), [START], 'EMAIL').body.startsWith('Hello,')).toBe(true);
  });
});

describe('reminder words follow the real gap', () => {
  const at = (hoursBefore: number) => new Date(START.getTime() - hoursBefore * 3_600_000);
  const words = (hours: 24 | 1, now?: Date) => {
    const t = reminderText(ctx('Ada'), START, 'https://x/m', 'EMAIL', hours, now);
    return `${t.subject} | ${t.body}`;
  };
  it('tomorrow only when it is tomorrow', () => {
    expect(words(24, at(23))).toMatch(/Reminder: Intro call tomorrow \|[\s\S]*is tomorrow, Thursday/);
    expect(words(24, at(23))).not.toMatch(/today/);
  });
  it('today at ... when it is the same day', () => {
    expect(words(24, at(3))).toMatch(/Intro call today at 10:00 am \|[\s\S]*is today, Thursday/);
    expect(words(24, at(3))).not.toMatch(/tomorrow/);
  });
  it('in about an hour for the 1 hour reminder and for a meeting under 90 minutes away', () => {
    expect(words(1, at(0.9))).toMatch(/in an hour[\s\S]*in about an hour/);
    expect(words(24, at(1.2))).toMatch(/in about an hour/);
  });
  it('the date when it is further away, and no day word at all when no clock is given', () => {
    expect(words(24, at(60))).toMatch(/ on Thursday, December 10/);
    expect(words(24)).not.toMatch(/tomorrow|today/);
    expect(words(24)).toMatch(/ on Thursday, December 10/);
  });
  it('a late-evening meeting is "tomorrow" by the guest calendar, not by hours', () => {
    const late = new Date('2026-12-11T01:00:00Z'); // Thursday 20:00 Toronto
    const text = reminderText(ctx('Ada'), late, 'https://x/m', 'EMAIL', 24, new Date('2026-12-10T05:30:00Z')); // Thursday 00:30 Toronto: same day, 19.5 h away
    expect(text.subject).toMatch(/today at 8:00 pm/);
  });
});
