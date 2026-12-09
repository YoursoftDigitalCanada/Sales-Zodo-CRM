import { cleanProviderText } from '../../src/modules/ai-rep/ai-rep.text';

describe('cleanProviderText (provider error text shown to users)', () => {
  it('makes one line, removes control characters and limits the length', () => {
    const out = cleanProviderText('line one\nline two\u0000\u0007\ttabbed' + 'x'.repeat(500), 80);
    expect([...out].some((c) => c.charCodeAt(0) < 32)).toBe(false);
    expect(out.length).toBeLessThanOrEqual(80);
    expect(out.startsWith('line one line two tabbed')).toBe(true);
  });
  it('masks Account SIDs, API key SIDs, bearer tokens and known secrets', () => {
    const sid = `AC${'a1'.repeat(16)}`;
    const key = `SK${'0f'.repeat(16)}`;
    const out = cleanProviderText(`bad ${sid} and ${key}; Authorization: Bearer abc.DEF-123_xyz; token qa-secret-token-1234567890`, 400, ['qa-secret-token-1234567890']);
    expect(out).not.toContain(sid);
    expect(out).not.toContain(key);
    expect(out).not.toContain('abc.DEF');
    expect(out).not.toContain('qa-secret');
    expect(out).toContain('AC***');
    expect(out).toContain('Bearer ***');
  });
  it('masks a long token-like string even when it is not known, but keeps ordinary words and numbers', () => {
    expect(cleanProviderText('echo 0123456789abcdef0123456789abcdef end')).toBe('echo *** end');
    expect(cleanProviderText('The message body is too long (error 21617). ACCOUNT suspended')).toBe('The message body is too long (error 21617). ACCOUNT suspended');
  });
  it('copes with non-strings', () => {
    expect(cleanProviderText(undefined)).toBe('');
    expect(cleanProviderText({ a: 1 })).toBe('[object Object]');
  });
});

describe('provider errors never carry the account token', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  it('a provider message that echoes the token reaches the caller masked, on one line', async () => {
    const { checkAccount } = require('../../src/modules/ai-rep/messaging/twilio-messaging');
    const token = 'qa-fix-token-' + 'f'.repeat(24);
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ code: 20404, message: `not found for ${token}\nsecond line` }), { status: 404 })) as any;
    let message = '';
    try { await checkAccount({ accountSid: `AC${'1'.repeat(32)}`, authToken: token }); } catch (e) { message = (e as Error).message; }
    expect(message).not.toContain(token);
    expect(message).not.toContain('\n');
    expect(message).toContain('not found');
  });
});
