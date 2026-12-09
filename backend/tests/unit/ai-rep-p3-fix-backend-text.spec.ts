// AI Rep P3 fix (backend): links survive the text clean-up, template variables are one clean line, and a repeat of a key
// only counts as "sent" when the earlier message is live.
jest.mock('../../src/config/database', () => ({ prisma: {} }));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

import { cleanAnswer, plainText } from '../../src/modules/ai-rep/ai-rep.message-replies';
import { fillVariables, renderSms, variableText } from '../../src/modules/ai-rep/ai-rep.message-text';
import { wentOut } from '../../src/modules/ai-rep/messaging/messaging-send';

const LINK = 'https://cal.example.com/acme_sales/intro_call?utm_source=sms_1&ref=a~b#top_x';
const knowledge = { pitch: 'p', callToAction: 'a short call', bookingLink: LINK, products: [], neverSay: [] } as any;
const facts = { LEAD_FIRST_NAME: 'Ada', REP_NAME: 'Sam', BUSINESS_NAME: 'Acme', PRODUCT: 'Website care' };

describe('plainText keeps links exactly as written', () => {
  it('strips markdown outside links and leaves underscores, tildes, hashes and stars inside them', () => {
    expect(plainText(`**Book** _here_: ${LINK}`)).toBe(`Book here: ${LINK}`);
    expect(plainText('see https://x.example/a_b_c and `code` ~gone~')).toBe('see https://x.example/a_b_c and code gone');
    expect(plainText('## Title\n> quote www.example.com/a_b')).toContain('quote www.example.com/a_b');
  });
  it('a link wrapped in markdown marks keeps its own characters but loses the wrapping marks', () => {
    expect(plainText('**https://x.example/a_b**')).toBe('https://x.example/a_b');
    expect(plainText('[book](https://x.example/a_b)')).toBe('book https://x.example/a_b');
  });
  it('an address given in `keep` is held back whole, even one that ends with a mark', () => {
    expect(plainText('go to https://x.example/end_ now', ['https://x.example/end_'])).toBe('go to https://x.example/end_ now');
  });
  it('the placeholder characters cannot be forged from the outside', () => {
    expect(plainText('a0b')).toBe('a0b');
  });
});

describe('plan SMS and answers with a booking link', () => {
  it('renderSms carries the booking link exactly, for every purpose, within the SMS length', () => {
    for (const purpose of ['INTRO', 'MISSED_CALL', 'FOLLOW_UP'] as const) {
      const body = renderSms(purpose, facts, knowledge);
      expect(body.length).toBeLessThanOrEqual(300);
      expect(body.endsWith('Reply STOP to opt out.')).toBe(true);
      if (purpose !== 'MISSED_CALL') expect(body).toContain(LINK);
    }
  });
  it('cleanAnswer accepts a good answer that holds the booking link, and still rejects any other link', () => {
    expect(cleanAnswer(`Sure. You can pick a time here: ${LINK}`, 'SMS', knowledge)).toBe(`Sure. You can pick a time here: ${LINK}`);
    expect(cleanAnswer(`Sure, **book**: ${LINK}.`, 'SMS', knowledge)).toBe(`Sure, book: ${LINK}.`);
    expect(cleanAnswer('Look at https://evil.example/a_b', 'SMS', knowledge)).toBeNull();
    expect(cleanAnswer(`Use ${LINK.replace('intro_call', 'other_call')}`, 'SMS', knowledge)).toBeNull();
  });
});

describe('template variables are one clean line', () => {
  it('no newline, tab or run of spaces; length limited', () => {
    expect(variableText('Ada\nLovelace\t\tJr   x     y')).toBe('Ada Lovelace Jr x y');
    expect(variableText('a'.repeat(500)).length).toBe(200);
    const values = fillVariables(['LEAD_FIRST_NAME', 'BUSINESS_NAME', 'NOPE'], { ...facts, LEAD_FIRST_NAME: 'Ada\r\n\r\nLovelace', BUSINESS_NAME: 'Acme    Corp Inc' });
    expect(values).toEqual(['Ada Lovelace', 'Acme Corp Inc', '']);
    for (const v of values) expect(v).not.toMatch(/[\n\r\t]| {4,}/);
  });
});

describe('only a message that went out (or may have) counts as sent', () => {
  const row = (status: string, errorCode: string | null = null) => ({ status, errorCode }) as any;
  it('sent and unconfirmed count; a repeat counts only when the earlier message is live', () => {
    expect(wentOut({ status: 'sent', message: row('SENT') })).toBe(true);
    expect(wentOut({ status: 'unconfirmed', message: row('ATTEMPTING') })).toBe(true);
    expect(wentOut({ status: 'duplicate', message: row('ATTEMPTING') })).toBe(true);
    expect(wentOut({ status: 'duplicate', message: row('DELIVERED') })).toBe(true);
    expect(wentOut({ status: 'duplicate', message: row('FAILED', 'UNCONFIRMED') })).toBe(true);
    expect(wentOut({ status: 'duplicate', message: row('FAILED', '21211') })).toBe(false);
    for (const r of [{ status: 'error', reason: 'x', retryAt: new Date() }, { status: 'refused', kind: 'NUMBER', reason: 'x' }, { status: 'not_now', retryAt: new Date() }, { status: 'skip', reason: 'x' }, { status: 'block', reason: 'x' }]) {
      expect(wentOut(r as any)).toBe(false);
    }
  });
});
