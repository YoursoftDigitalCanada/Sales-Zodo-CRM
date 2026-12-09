// QA (Phase 3, M2/M3/M4/M5): pure functions at their edges. No database, no network.
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

import { messageKeyword, normaliseKeyword } from '../../src/modules/ai-rep/messaging/messaging-keywords';
import { parseTwilioAddress } from '../../src/modules/ai-rep/messaging/messaging-lead';
import {
  classifyTwilioError,
  twilioSignature,
  verifyTwilioSignature,
  whatsappWindowOpen,
  WHATSAPP_WINDOW_MS,
  sendWhatsAppText,
  WindowClosedError,
} from '../../src/modules/ai-rep/messaging/twilio-messaging';
import { inWindow, nextWindowStart, startOfLocalDayIn } from '../../src/modules/ai-rep/ai-rep.guard';
import { renderSms } from '../../src/modules/ai-rep/ai-rep.message-text';
import { cleanAnswer, plainText } from '../../src/modules/ai-rep/ai-rep.message-replies';

describe('opt-out words (the document list)', () => {
  const STOP = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'ARRET', 'ARRÊT'];
  const shapes = (w: string) => [w, w.toLowerCase(), w[0] + w.slice(1).toLowerCase(), `  ${w}  `, `${w}.`, `${w}!!!`, `"${w}"`, `\n${w}\n`, `¡${w}!`, `${w} 🛑`, `​${w}​`];
  it.each(STOP)('%s is a STOP in every spelling', (w) => {
    for (const s of shapes(w)) expect([s, messageKeyword(s)]).toEqual([s, 'STOP']);
  });
  it('decomposed accent and full-width letters', () => {
    expect(messageKeyword('ARRÊT')).toBe('STOP');
    expect(messageKeyword('ＳＴＯＰ')).toBe('STOP');
  });
  it('START and UNSTOP re-subscribe words', () => {
    for (const w of ['START', 'start', ' Unstop. ', 'UNSTOP']) expect(messageKeyword(w)).toBe('START');
  });
  it('a sentence is not a keyword (free text goes to the model)', () => {
    for (const s of ['please stop', "don't stop the delivery", 'stop sending me messages', 'STOP STOP', 'start the trial', 'I want to cancel my order', 'end of month works', 'stopping']) {
      expect([s, messageKeyword(s)]).toEqual([s, null]);
    }
  });
  it('empty and non-string input is no keyword', () => {
    expect(messageKeyword('')).toBeNull();
    expect(messageKeyword(undefined as unknown as string)).toBeNull();
    expect(normaliseKeyword('   ')).toBe('');
  });
});

describe('Twilio addresses in different formats', () => {
  it('whatsapp: prefix, case, spaces, punctuation', () => {
    expect(parseTwilioAddress('whatsapp:+14165550101')).toEqual({ number: '+14165550101', channel: 'WHATSAPP' });
    expect(parseTwilioAddress('WhatsApp:+14165550101')?.channel).toBe('WHATSAPP');
    expect(parseTwilioAddress('whatsapp: +1 (416) 555-0101')).toEqual({ number: '+14165550101', channel: 'WHATSAPP' });
    expect(parseTwilioAddress(' +1 416 555 0101 ')).toEqual({ number: '+14165550101', channel: 'SMS' });
  });
  it('junk, empty and short codes give null', () => {
    expect(parseTwilioAddress('')).toBeNull();
    expect(parseTwilioAddress(null)).toBeNull();
    expect(parseTwilioAddress('whatsapp:')).toBeNull();
    expect(parseTwilioAddress('abc')).toBeNull();
  });
});

describe('Twilio signature', () => {
  // The worked example from Twilio's documentation (a made-up token, not a secret).
  const token = '12345';
  const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
  const params: Array<[string, string]> = [
    ['Digits', '1234'], ['To', '+18005551212'], ['From', '+12349013030'], ['Caller', '+12349013030'], ['CallSid', 'CA1234567890ABCDE'],
  ];
  const expected = '0/KCTR6DLpKmkAf8muzZqo1nDgQ=';
  it('matches the documented example whatever the order the fields arrive in', () => {
    expect(twilioSignature(token, url, params)).toBe(expected);
    expect(twilioSignature(token, url, [...params].reverse())).toBe(expected);
    expect(verifyTwilioSignature(token, url, params, expected)).toBe(true);
  });
  it('refuses wrong token, other url (http, query, host, trailing slash, case), missing/long/garbage header, changed or extra field', () => {
    expect(verifyTwilioSignature('1234', url, params, expected)).toBe(false);
    expect(verifyTwilioSignature(token, url.replace('https', 'http'), params, expected)).toBe(false);
    expect(verifyTwilioSignature(token, url.replace('&bar=2', ''), params, expected)).toBe(false);
    expect(verifyTwilioSignature(token, url.replace('mycompany.com', 'evil.com'), params, expected)).toBe(false);
    expect(verifyTwilioSignature(token, url.replace('myapp.php', 'myapp.php/'), params, expected)).toBe(false);
    expect(verifyTwilioSignature(token, url, params, undefined)).toBe(false);
    expect(verifyTwilioSignature(token, url, params, '')).toBe(false);
    expect(verifyTwilioSignature(token, url, params, expected.toLowerCase())).toBe(false);
    expect(verifyTwilioSignature(token, url, params, 'A'.repeat(500))).toBe(false);
    expect(verifyTwilioSignature(token, url, params, expected + 'x')).toBe(false);
    expect(verifyTwilioSignature('', url, params, expected)).toBe(false);
    expect(verifyTwilioSignature(token, url, [...params, ['X', '1']], expected)).toBe(false);
    expect(verifyTwilioSignature(token, url, params.map(([k, v]) => (k === 'Digits' ? [k, '1235'] : [k, v])) as Array<[string, string]>, expected)).toBe(false);
  });
  it('a repeated field name keeps every value (not collapsed to the last)', () => {
    const a = twilioSignature(token, url, [['A', '1'], ['A', '2']]);
    expect(a).not.toBe(twilioSignature(token, url, [['A', '2']]));
    expect(a).toBe(twilioSignature(token, url, [['A', '2'], ['A', '1']]));
  });
});

describe('WhatsApp 24-hour window', () => {
  const t0 = new Date('2026-12-09T12:00:00Z');
  it('open strictly inside 24 hours, closed at exactly 24 hours, closed with no inbound, closed for an inbound in the future', () => {
    expect(whatsappWindowOpen(new Date(t0.getTime() - WHATSAPP_WINDOW_MS + 1), t0)).toBe(true);
    expect(whatsappWindowOpen(new Date(t0.getTime() - WHATSAPP_WINDOW_MS), t0)).toBe(false);
    expect(whatsappWindowOpen(null, t0)).toBe(false);
    expect(whatsappWindowOpen(undefined, t0)).toBe(false);
    expect(whatsappWindowOpen(new Date(t0.getTime() + 1000), t0)).toBe(false);
  });
  it('free text outside the window is refused before any request', async () => {
    const f = jest.spyOn(global, 'fetch').mockImplementation((async () => { throw new Error('must not be called'); }) as never);
    await expect(
      sendWhatsAppText({ accountSid: 'AC' + '0'.repeat(32), authToken: 'x' }, { from: '+14165550100', to: '+14165550101', body: 'hi', idempotencyKey: 'k', lastInboundAt: new Date(t0.getTime() - WHATSAPP_WINDOW_MS), now: t0 }),
    ).rejects.toBeInstanceOf(WindowClosedError);
    expect(f).not.toHaveBeenCalled();
    f.mockRestore();
  });
});

describe('provider error mapping', () => {
  it('per-number codes never look like account errors; set-up codes never look like number errors', () => {
    for (const c of [21211, 21214, 21614, 63003]) expect(classifyTwilioError(c, 400).kind).toBe('NUMBER');
    for (const c of [20003, 21606, 21660, 63007, 63112, 30034]) expect(classifyTwilioError(c, 400).kind).toBe('ACCOUNT');
    expect(classifyTwilioError(21610, 400).kind).toBe('OPT_OUT');
    expect(classifyTwilioError(63016, 400).kind).toBe('WINDOW');
    expect(classifyTwilioError(undefined, 500)).toEqual({ kind: 'TRANSIENT', definite: false });
    expect(classifyTwilioError(undefined, 429).kind).toBe('RATE');
    expect(classifyTwilioError(999999, 400).kind).toBe('MESSAGE');
  });
});

describe('messaging hours (inWindow / nextWindowStart) at the boundaries', () => {
  const w = { sendDays: [0, 1, 2, 3, 4, 5, 6], quietStart: '09:00', quietEnd: '19:00' };
  it('08:59 out, 09:00 in, 18:59 in, 19:00 out in Toronto (winter) and Kolkata', () => {
    const at = (iso: string) => new Date(iso);
    expect(inWindow(w, 'America/Toronto', at('2026-12-09T13:59:00Z'))).toBe(false); // 08:59 EST
    expect(inWindow(w, 'America/Toronto', at('2026-12-09T14:00:00Z'))).toBe(true);
    expect(inWindow(w, 'America/Toronto', at('2026-12-09T23:59:00Z'))).toBe(true);
    expect(inWindow(w, 'America/Toronto', at('2026-12-10T00:00:00Z'))).toBe(false); // 19:00 EST
    expect(inWindow(w, 'Asia/Kolkata', at('2026-12-09T03:29:00Z'))).toBe(false); // 08:59 IST
    expect(inWindow(w, 'Asia/Kolkata', at('2026-12-09T03:30:00Z'))).toBe(true);
    expect(inWindow(w, 'Asia/Kolkata', at('2026-12-09T13:29:00Z'))).toBe(true);
    expect(inWindow(w, 'Asia/Kolkata', at('2026-12-09T13:30:00Z'))).toBe(false);
  });
  it('DST days in Toronto: the 09:00 start follows the clock change', () => {
    // 14 March 2027 (spring forward 02:00 -> 03:00): 09:00 EDT = 13:00Z
    expect(inWindow(w, 'America/Toronto', new Date('2027-03-14T12:59:00Z'))).toBe(false);
    expect(inWindow(w, 'America/Toronto', new Date('2027-03-14T13:00:00Z'))).toBe(true);
    // 7 November 2027 (fall back): 09:00 EST = 14:00Z, 19:00 EST = 00:00Z next day
    expect(inWindow(w, 'America/Toronto', new Date('2027-11-07T13:59:00Z'))).toBe(false);
    expect(inWindow(w, 'America/Toronto', new Date('2027-11-07T14:00:00Z'))).toBe(true);
    expect(nextWindowStart(w, 'America/Toronto', new Date('2027-03-13T23:30:00Z')).toISOString()).toBe('2027-03-14T13:00:00.000Z');
  });
  it('plan send days: a Sunday is out for plan steps, in for answers', () => {
    const plan = { ...w, sendDays: [1, 2, 3, 4, 5] };
    const sunday = new Date('2026-12-13T16:00:00Z');
    expect(inWindow(plan, 'America/Toronto', sunday)).toBe(false);
    expect(inWindow(w, 'America/Toronto', sunday)).toBe(true);
  });
});

describe('per-lead day boundary (start of the lead\'s local day)', () => {
  it('follows DST in Toronto and the fixed offset in Kolkata', () => {
    expect(startOfLocalDayIn(new Date('2027-03-14T18:00:00Z'), 'America/Toronto').toISOString()).toBe('2027-03-14T05:00:00.000Z'); // midnight EST
    expect(startOfLocalDayIn(new Date('2027-11-07T18:00:00Z'), 'America/Toronto').toISOString()).toBe('2027-11-07T04:00:00.000Z'); // midnight EDT, before the change
    expect(startOfLocalDayIn(new Date('2026-12-09T20:00:00Z'), 'Asia/Kolkata').toISOString()).toBe('2026-12-09T18:30:00.000Z'); // 01:30 IST on 10 Dec -> midnight IST 10 Dec
  });
});

describe('text sent to the lead', () => {
  const facts = { LEAD_FIRST_NAME: 'Ada', REP_NAME: 'Sam', BUSINESS_NAME: 'Acme', PRODUCT: 'CRM' };
  const base = { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } as never;

  it('an SMS always ends with the opt-out line and stays within 300 characters, even with a very long name', () => {
    const long = { ...facts, LEAD_FIRST_NAME: 'A'.repeat(40), REP_NAME: 'B'.repeat(40), BUSINESS_NAME: 'C'.repeat(60), PRODUCT: 'D'.repeat(80) };
    for (const purpose of ['INTRO', 'MISSED_CALL', 'FOLLOW_UP'] as const) {
      const s = renderSms(purpose, long, { ...(base as object), bookingLink: 'https://cal.example.com/' + 'x'.repeat(120) } as never);
      expect(s.length).toBeLessThanOrEqual(300);
      expect(s.endsWith('Reply STOP to opt out.')).toBe(true);
    }
  });

  // M5-BUG-3: markdown clean-up runs over the booking link and changes it.
  it('M5-BUG-2: the booking link in an SMS is sent exactly as the owner wrote it (underscore, tilde, hash)', () => {
    for (const link of ['https://cal.example.com/team_sales/intro_call', 'https://example.com/~ada/book', 'https://example.com/book#slot_1']) {
      const s = renderSms('INTRO', facts, { ...(base as object), bookingLink: link } as never);
      expect(s).toContain(link);
    }
  });
  it('M5-BUG-2: an AI answer that quotes a booking link containing an underscore is not thrown away', () => {
    const link = 'https://cal.example.com/team_sales/intro_call';
    const knowledge = { ...(base as object), bookingLink: link } as never;
    expect(cleanAnswer(`You can book here: ${link}`, 'WHATSAPP', knowledge)).toContain(link);
  });
  it('markdown and control characters are removed from answers', () => {
    expect(plainText('**hi** `x`\u0000')).toBe('hi x');
  });
});
