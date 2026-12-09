import { cleanAnswer, plainText, ANSWER_MAX_CHARS, classifyMessage } from '../../src/modules/ai-rep/ai-rep.message-replies';
import { renderSms, fillVariables, renderTemplate } from '../../src/modules/ai-rep/ai-rep.message-text';

const knowledge = { pitch: 'p', callToAction: 'a call', products: [], bookingLink: 'https://cal.example.com/ada', neverSay: ['discount'] } as any;

describe('cleanAnswer', () => {
  it('keeps short plain text and strips markdown', () => {
    expect(cleanAnswer('**Yes**, we can. See `docs`.', 'SMS', knowledge)).toBe('Yes, we can. See docs.');
  });
  it('refuses empty, non-string and too long answers by channel', () => {
    expect(cleanAnswer('', 'SMS', knowledge)).toBeNull();
    expect(cleanAnswer(null, 'SMS', knowledge)).toBeNull();
    expect(cleanAnswer('x'.repeat(ANSWER_MAX_CHARS.SMS + 1), 'SMS', knowledge)).toBeNull();
    expect(cleanAnswer('x'.repeat(ANSWER_MAX_CHARS.SMS + 1), 'WHATSAPP', knowledge)).not.toBeNull();
    expect(cleanAnswer('x'.repeat(ANSWER_MAX_CHARS.WHATSAPP + 1), 'WHATSAPP', knowledge)).toBeNull();
  });
  it('allows only the booking link', () => {
    expect(cleanAnswer('Book here https://cal.example.com/ada.', 'SMS', knowledge)).toContain('cal.example.com/ada');
    expect(cleanAnswer('Look at https://evil.example.com', 'SMS', knowledge)).toBeNull();
    expect(cleanAnswer('Look at www.evil.example.com', 'SMS', knowledge)).toBeNull();
    expect(cleanAnswer('Book https://cal.example.com/ada', 'SMS', { ...knowledge, bookingLink: undefined })).toBeNull();
  });
  it('refuses an answer that touches the never-say list', () => {
    expect(cleanAnswer('We give a big Discount today', 'SMS', knowledge)).toBeNull();
  });
  it('removes control characters', () => {
    expect(plainText('a\u0000b‮c')).not.toMatch(/[\u0000‮]/);
  });
});

describe('classifyMessage without a model', () => {
  it('a message with no text is not an answerable question', async () => {
    const r = await classifyMessage('t', { channel: 'SMS', messages: ['  '], history: [], knowledge });
    expect(r).toMatchObject({ category: 'other', confident: false, answer: null, stopAll: false });
  });
});

describe('message text', () => {
  const facts = { LEAD_FIRST_NAME: 'Ada', REP_NAME: 'Sam', BUSINESS_NAME: 'Acme', PRODUCT: 'CRM' };
  it('fills template variables in order and leaves unknown ones empty', () => {
    expect(fillVariables(['REP_NAME', 'LEAD_FIRST_NAME', 'NOPE'], facts)).toEqual(['Sam', 'Ada', '']);
  });
  it('renders the approved text, or a plain note when no text is stored', () => {
    expect(renderTemplate('Hi {{1}}, from {{2}}.', 't', ['Ada', 'Acme'])).toBe('Hi Ada, from Acme.');
    expect(renderTemplate(null, 'intro', ['Ada'])).toContain('intro');
  });
  it('every SMS purpose ends with the opt-out line and fits 300 characters, even with long facts', () => {
    const long = { ...facts, PRODUCT: 'P'.repeat(80), BUSINESS_NAME: 'B'.repeat(60) };
    for (const purpose of ['INTRO', 'MISSED_CALL', 'FOLLOW_UP'] as const) {
      for (const k of [knowledge, { ...knowledge, bookingLink: undefined, callToAction: 'c'.repeat(160) }]) {
        const t = renderSms(purpose, long, k);
        expect(t.length).toBeLessThanOrEqual(300);
        expect(t.endsWith('Reply STOP to opt out.')).toBe(true);
      }
    }
  });
});
