// QA (Phase 3, round 2): links kept exactly in outgoing text, markup elsewhere still cleaned, template variables. No database.
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
import { plainText, cleanAnswer } from '../../src/modules/ai-rep/ai-rep.message-replies';
import { renderSms, fillVariables, variableText } from '../../src/modules/ai-rep/ai-rep.message-text';

const base = { pitch: 'p', callToAction: 'a call', products: [], neverSay: [] } as never;
const facts = { LEAD_FIRST_NAME: 'Ada', REP_NAME: 'Sam', BUSINESS_NAME: 'Acme', PRODUCT: 'CRM' };

describe('links are kept exactly, other markup is cleaned', () => {
  it('several links, a link before a full stop or comma, tracking characters, unicode domain', () => {
    const a = 'https://cal.example.com/team_sales/intro_call';
    const b = 'https://example.com/~ada/book#slot_1?x=a_b&y=c*d';
    const c = 'https://münchen.example/pfad_eins';
    const out = plainText(`See ${a}, then ${b}. Or ${c}.`);
    expect(out).toBe(`See ${a}, then ${b}. Or ${c}.`);
  });
  it('markdown around text is removed but a markdown link keeps its address', () => {
    expect(plainText('**Bold** and _it_ and `code` and # head')).toBe('Bold and it and code and head');
    const out = plainText('[our page](https://example.com/a_b_c)');
    expect(out).toContain('https://example.com/a_b_c');
    expect(out).not.toMatch(/[\[\]()]/);
  });
  it('a link wrapped in markdown marks or brackets is not damaged inside', () => {
    expect(plainText('**https://example.com/a_b**')).toBe('https://example.com/a_b');
    expect(plainText('(https://example.com/a_b)')).toContain('https://example.com/a_b');
    expect(plainText('see <https://example.com/a_b> now')).toContain('https://example.com/a_b');
  });
  it('a very long link survives whole', () => {
    const long = 'https://example.com/' + 'a_b~c#'.repeat(150);
    expect(plainText(`go ${long}`)).toBe(`go ${long}`);
  });
  it('the SMS keeps the booking link whole (underscore, tilde, hash, query) and stays within 300 characters', () => {
    for (const link of ['https://cal.example.com/team_sales/intro_call', 'https://example.com/~ada/book', 'https://example.com/book?a=b_c#x_y']) {
      const s = renderSms('FOLLOW_UP', facts, { ...(base as object), bookingLink: link } as never);
      expect(s).toContain(link);
      expect(s.length).toBeLessThanOrEqual(300);
    }
  });
  it('an AI answer may quote the booking link at the end of a sentence; another address or a near-copy of the link is still refused', () => {
    const link = 'https://cal.example.com/team_sales/intro';
    const k = { ...(base as object), bookingLink: link } as never;
    expect(cleanAnswer(`Book here: ${link}.`, 'WHATSAPP', k)).toContain(link);
    expect(cleanAnswer(`Book here: ${link}extra`, 'WHATSAPP', k)).toBeNull();
    expect(cleanAnswer('Book here: https://evil.example/x_y', 'WHATSAPP', k)).toBeNull();
    expect(cleanAnswer('Book at www.evil.example', 'WHATSAPP', k)).toBeNull();
  });
  it('a link that is not the booking link cannot be smuggled in with invisible or private-use characters', () => {
    const k = { ...(base as object), bookingLink: 'https://cal.example.com/a' } as never;
    expect(cleanAnswer('go https://evil.​example/x', 'SMS', k)).toBeNull();
    expect(cleanAnswer('go https://evil.example/x', 'SMS', k)).toBeNull();
    expect(cleanAnswer('go 0 here', 'SMS', k)).not.toContain('https://cal.example.com/a'); // a held-slot marker typed by the sender is not expanded
  });
});

describe('template variables', () => {
  it('one line, single spaces, no tab, limited length, and unknown names give an empty value', () => {
    expect(variableText('Ada\n\nLovelace\t  x y\u0085z')).toBe('Ada Lovelace x y z');
    expect(variableText('x'.repeat(500)).length).toBeLessThanOrEqual(200);
    expect(fillVariables(['LEAD_FIRST_NAME', 'NOPE'], { ...facts, LEAD_FIRST_NAME: 'A\nB' })).toEqual(['A B', '']);
  });
  it('braces and quotes in a name stay literal text (the variables travel as JSON)', () => {
    const v = fillVariables(['LEAD_FIRST_NAME'], { ...facts, LEAD_FIRST_NAME: '{{2}}"},"9":"x' });
    expect(JSON.parse(JSON.stringify({ 1: v[0] }))).toEqual({ 1: '{{2}}"},"9":"x' });
  });
});
