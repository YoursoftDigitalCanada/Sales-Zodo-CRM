// Phase 4 fix round 3: pure parts.
import { normalizeEmail } from '../../src/modules/ai-rep/booking/limits';
import { stripLinks } from '../../src/modules/ai-rep/booking/texts';
import { waitUpTo } from '../../src/modules/ai-rep/booking/booking.hooks';
import { localParts, zonedInstant } from '../../src/modules/ai-rep/ai-rep.guard';
import { parseCallbackTime } from '../../src/modules/ai-rep/voice/call-tools.time';

it('dots are ignored only at gmail', () => {
  expect(normalizeEmail('j.smith@x.co')).toBe('j.smith@x.co');
  expect(normalizeEmail('J.Smith+a@gmail.com')).toBe('jsmith@gmail.com');
  expect(normalizeEmail('j.smith@googlemail.com')).toBe('jsmith@gmail.com');
});

it('stripLinks takes time in line with the length of the text (no blow-up on long hostile input)', () => {
  for (const hostile of ['a'.repeat(200_000), 'a.'.repeat(100_000), `${'x@'.repeat(100_000)}`, `${'a-'.repeat(50_000)}.`, 'http://' + 'a'.repeat(100_000)]) {
    const t0 = Date.now();
    stripLinks(hostile);
    expect(Date.now() - t0).toBeLessThan(250);
  }
});

it('waitUpTo returns after the limit while the work carries on', async () => {
  let done = false;
  const t0 = Date.now();
  await waitUpTo(new Promise<void>((r) => setTimeout(() => { done = true; r(); }, 400)), 50);
  expect(Date.now() - t0).toBeLessThan(300);
  expect(done).toBe(false);
  await new Promise((r) => setTimeout(r, 450));
  expect(done).toBe(true);
  await expect(waitUpTo(Promise.reject(new Error('x')), 50)).resolves.toBeUndefined();
});

describe('a local time that does not exist gives the first real instant after it', () => {
  it('Havana midnight (spring forward 2026-03-08)', () => {
    const at = zonedInstant(2026, 3, 8, 0, 0, 'America/Havana');
    const p = localParts(at, 'America/Havana');
    expect([p.year, p.month, p.day, p.hour]).toEqual([2026, 3, 8, 1]);
    expect(localParts(new Date(at.getTime() - 60_000), 'America/Havana').day).toBe(7);
  });
  it('Santiago midnight (spring forward 2026-09-06) and ordinary times are unchanged', () => {
    const p = localParts(zonedInstant(2026, 9, 6, 0, 0, 'America/Santiago'), 'America/Santiago');
    expect([p.month, p.day, p.hour]).toEqual([9, 6, 1]);
    expect(zonedInstant(2026, 12, 10, 9, 0, 'America/Toronto').toISOString()).toBe('2026-12-10T14:00:00.000Z');
    expect(zonedInstant(2026, 3, 8, 2, 30, 'America/Toronto').getTime()).toBeGreaterThan(0);
  });
});

describe('"in N days/weeks at a time" keeps the time of day', () => {
  const now = new Date('2026-12-09T15:00:00Z'); // 10:00 Toronto
  const at = (text: string) => parseCallbackTime(text, 'America/Toronto', now)?.at.toISOString();
  it('3pm', () => expect(at('in 3 days at 3pm')).toBe('2026-12-12T20:00:00.000Z'));
  it('weeks and parts of the day', () => {
    expect(at('in 2 weeks at 9:30 am')).toBe('2026-12-23T14:30:00.000Z');
    expect(at('in 2 days in the afternoon')).toBe('2026-12-11T19:00:00.000Z');
  });
  it('no time of day keeps the plain offset', () => expect(at('in 3 days')).toBe('2026-12-12T15:00:00.000Z'));
  it('across a clock change the wall time stays', () => {
    const before = new Date('2026-03-05T15:00:00Z');
    expect(parseCallbackTime('in 5 days at 3pm', 'America/Toronto', before)?.at.toISOString()).toBe('2026-03-10T19:00:00.000Z');
  });
});
