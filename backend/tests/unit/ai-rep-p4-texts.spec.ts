import { cancellationText, confirmationText, limitOf, offerText, reminderText, SMS_LIMIT, WHATSAPP_LIMIT } from '../../src/modules/ai-rep/booking/texts';

const ctx = { guestName: 'Ada Lovelace', host: 'Sam', business: 'Acme Ltd', title: 'Intro call', timeZone: 'America/Toronto' };
const slots = [new Date('2026-12-10T15:00:00Z'), new Date('2026-12-10T19:30:00Z'), new Date('2026-12-11T14:00:00Z')];

describe('meeting texts', () => {
  it('an offer lists numbered times in the lead\'s timezone, with the zone name', () => {
    const o = offerText(ctx, slots, 'EMAIL');
    expect(o.body).toContain('Hi Ada,');
    expect(o.body).toMatch(/1\) Thursday, December 10, 10:00 am EST\n2\) Thursday, December 10, 2:30 pm EST\n3\) Friday, December 11, 9:00 am EST/);
    expect(o.subject).toBe('Time for a quick call?');
  });
  it('SMS and WhatsApp offers fit their limits, dropping options before overflowing', () => {
    const many = offerText({ ...ctx, business: 'A Very Long Business Name '.repeat(4), host: 'Hostname' }, slots, 'SMS');
    expect(many.body.length).toBeLessThanOrEqual(SMS_LIMIT);
    expect(many.body).toMatch(/1\) /);
    expect(offerText(ctx, slots, 'WHATSAPP').body.length).toBeLessThanOrEqual(WHATSAPP_LIMIT);
    expect(limitOf('EMAIL')).toBeGreaterThan(1000);
  });
  it('a second round says so', () => {
    expect(offerText(ctx, slots, 'SMS', true).body).toMatch(/other times/);
  });
  it('only the guest\'s first name, controls and length-limited values reach the text', () => {
    const t = confirmationText({ ...ctx, guestName: 'Eve\u0000\r\nBcc: x@y.z Extra', host: 'Sam\nInjected: header' }, slots[0], 'https://app.example/book/manage/abc', 'EMAIL');
    expect(t.body.includes(String.fromCharCode(0))).toBe(false);
    expect(t.body.split('\n')[0]).toBe('Hi Eve,');
    expect(t.body).not.toMatch(/\nInjected: header/);
    expect(t.subject).not.toMatch(/[\r\n]/);
  });
  it('confirmation, move, cancellation and reminders each carry the right link and words', () => {
    expect(confirmationText(ctx, slots[0], 'https://x/m', 'EMAIL').subject).toMatch(/^Confirmed: Intro call on Thursday, December 10/);
    expect(confirmationText(ctx, slots[0], 'https://x/m', 'SMS', true).body).toMatch(/has moved to .*https:\/\/x\/m/);
    expect(cancellationText(ctx, slots[0], 'https://x/book/t', 'WHATSAPP').body).toMatch(/cancelled.*https:\/\/x\/book\/t/);
    expect(cancellationText(ctx, slots[0], null, 'SMS').body).not.toMatch(/https/);
    // The 24 hour reminder's words follow the real gap: tomorrow when it is tomorrow, today when it is today, the date when no clock is given.
    expect(reminderText(ctx, slots[0], 'https://x/m', 'EMAIL', 24, new Date(slots[0].getTime() - 23 * 3_600_000)).subject).toMatch(/tomorrow/);
    expect(reminderText(ctx, slots[0], 'https://x/m', 'EMAIL', 24, new Date(slots[0].getTime() - 3 * 3_600_000)).subject).toMatch(/today at/);
    expect(reminderText(ctx, slots[0], 'https://x/m', 'EMAIL', 24, new Date(slots[0].getTime() - 60 * 3_600_000)).subject).toMatch(/ on /);
    expect(reminderText(ctx, slots[0], 'https://x/m', 'EMAIL', 24).subject).not.toMatch(/tomorrow/);
    expect(reminderText(ctx, slots[0], 'https://x/m', 'EMAIL', 1).subject).toMatch(/in an hour/);
    expect(reminderText(ctx, slots[0], 'https://x/m', 'SMS', 1).body.length).toBeLessThanOrEqual(SMS_LIMIT);
  });
  it('a missing name still reads well', () => {
    expect(offerText({ ...ctx, guestName: '' }, slots, 'EMAIL').body.startsWith('Hello,')).toBe(true);
  });
});
