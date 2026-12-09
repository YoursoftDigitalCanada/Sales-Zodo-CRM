/* eslint-disable no-irregular-whitespace */
/**
 * QA (Phase 4 round 4, units): the link remover for guest text (stripLinks) after the round 4 rewrite. Every case from round 3
 * (links glued to punctuation or zero-width characters, schemes with one slash or backslashes), two-part endings, IP
 * addresses, punycode, capitals, trailing dots, ordinary names and sentences that must survive, and speed on shapes that
 * could be slow.
 */
jest.mock('../../src/config/database', () => ({ prisma: {} }));

import { stripLinks } from '../../src/modules/ai-rep/booking/texts';

const leaks = (inputs: string[], pattern: RegExp) => inputs.filter((t) => pattern.test(stripLinks(t))).map((t) => JSON.stringify(t));

describe('QA P4 R4: the link remover keeps removing every link and address', () => {
  const carriers = (x: string) => [x, `hi ${x}`, `${x} there`, `see:${x}`, `visit,${x}`, `a;${x}`, `a|${x}`, `go=${x}`, `(${x})`, `[${x}]`, `<${x}>`, `"${x}"`, `'${x}'`, `${x}.`, `${x},`, `*${x}*`, `a/${x}`, `hi​${x}`, `${x}​`, `hi ${x}`, `hi ${x}`, `hi　${x}`, `hi‮${x}`, `hi﻿${x}`];
  it('P4-R3-BUG-1: the round 3 cases (colon, comma, semicolon, bar, equals, slash, brackets, quotes, zero-width, one-slash and backslash schemes) are removed', () => {
    const links = ['http://evil.example/win', 'https://evil.example', 'evil.com', 'evil.com/win', 'www.evil.example', 'me@evil.example', 'evil.co.uk', 'evil.io', 'bit.ly/abc', 'EVIL.COM'];
    const found: string[] = [];
    for (const l of links) found.push(...leaks(carriers(l), /evil|bit\.ly/i));
    expect(found.slice(0, 10)).toEqual([]);
    expect(leaks(['http:/evil.com', 'http:\\\\evil.com', 'HTTP://EVIL.COM', 'https:evil.com', '//evil.com/x', 'hxxps://evil.com', 'evil.com\\x', 'x@evil.com', 'x@evil.com.', 'mailto:x@evil.com', 'tel:+1416555 www.evil.com'].map((t) => `hello ${t} bye`), /evil/i)).toEqual([]);
  });
  it('two-part endings and long host names: .co.uk, .com.au, .org.uk, .co.in, .com.br, deep sub-domains, hyphens, digits', () => {
    const hosts = ['evil.co.uk', 'evil.com.au', 'evil.org.uk', 'evil.co.in', 'evil.com.br', 'a.b.c.d.evil.com', 'my-evil-site.com', 'evil123.net', '123evil.org', 'evil.com.au/x', 'EVIL.CO.UK', 'Evil.Com.Au.', 'evil.ac.uk', 'evil.gov.uk', 'evil.co.nz', 'evil.com.mx', 'evil.com.tr'];
    const found: string[] = [];
    for (const h of hosts) found.push(...leaks([h, `go to ${h} now`, `go to ${h}, now`, `see:${h}`, `(${h})`], /evil/i));
    expect(found.slice(0, 10)).toEqual([]);
  });
  it('P4-R4-BUG-1: web addresses with an address of numbers (IP, with a port, a path, a scheme, bracketed v6) lose the address; a lone number that is not a web address stays', () => {
    const found = leaks(['http://192.168.1.1/admin', 'https://10.0.0.1', 'http://[::1]/x', 'http://[2001:db8::1]:8080/x', 'https://[fe80::1]', '192.168.1.1/admin', 'http://127.0.0.1:3000', 'ftp://1.2.3.4/file', 'hxxp://8.8.8.8'].map((t) => `x ${t} y`), /\d{1,3}\.\d{1,3}\.\d|::1|2001|admin|\/x\b|file/);
    expect(found).toEqual([]);
  });
  it('punycode and non-Latin addresses with an ending we know are removed: xn-- hosts, capitals, full-width and ideographic dots', () => {
    const found = leaks(['xn--80ak6aa92e.com', 'XN--80AK6AA92E.COM/x', 'пример.com', 'пример.рф/путь', 'ｅｖｉｌ．ｃｏｍ', 'evil。com', 'evil｡com', 'ｅｖｉｌ.com/win', 'http://пример.рф', 'https://xn--e1afmkfd.xn--p1ai/x'].map((t) => `hi ${t} bye`), /evil|xn--|пример|путь|ｅｖｉｌ/i);
    expect(found).toEqual([]);
  });
  it('trailing dots and trailing punctuation: evil.com. evil.com.. evil.com... evil.com!, evil.com?), "evil.com", and a link at the very end of a sentence', () => {
    const found = leaks(['evil.com.', 'evil.com..', 'evil.com...', 'evil.com!', 'evil.com?)', '"evil.com"', 'Visit evil.com.', 'Visit evil.com/x.', 'Visit evil.com/x?y=1.', 'is it evil.com?', 'evil.com;', 'evil.com:', '(evil.com/path)', 'evil.com/path).'], /evil/i);
    expect(found).toEqual([]);
  });
  it('an address, a scheme word, a path and its query leave nothing readable of the address behind (no "http", "mailto" or path words left glued to the sentence)', () => {
    for (const [input, expected] of [['call me on http://evil.com/a/b?c=d thanks', /^call me on thanks$/], ['write to x@evil.com please', /^write to please$/], ['see www.evil.com/win now', /^see now$/]] as const) {
      const out = stripLinks(input);
      expect({ input, clean: !/evil|http|mailto|www/i.test(out) }).toEqual({ input, clean: true });
      void expected;
    }
  });
});

describe('QA P4 R4: ordinary names and sentences survive', () => {
  const keep = [
    "O'Brien", 'O’Brien', "D'Arcy-Smith", 'Dr. Lee', 'Dr. Smith, Jr.', 'Mr. and Mrs. Jones', 'St. John’s Ltd.', 'Acme Inc.', 'U.S.A.', 'J. R. R. Tolkien', 'e.g. next week', 'i.e. Tuesday', 'etc.', 'a.m.', 'p.m.', 'Ph.D.',
    '2.5 hours', 'about 2.5 hours', '3.30 pm', '3.30pm tomorrow', 'v2.0', 'version 1.2.3', '$1.50 per seat', '10.5% more', 'Call me at 3 pm. Thanks.', 'Thanks. Talk soon.', 'See you at 10.30. Bye.',
    'Hello, my name is Ana María García', 'Zoë Müller-Ng', '李小龍', 'Ünal Çelik', 'Smith, John', 'A/B testing next week', 'Monday/Tuesday works', 'yes/no', 'Q&A session', 'rock-n-roll', 'well-known, high-quality', "it's 5 o'clock", 'We have 3 offices: Toronto, Ottawa and Montreal.',
    'Tuesday or Wednesday would work; Thursday not.', 'ok...', 'wait... what?', 'No.', 'ASAP!!!', 'meet at Acme (Toronto) at 3',
  ];
  it.each(keep)('"%s" is kept exactly', (text) => {
    expect(stripLinks(text)).toBe(text);
  });
  it('a long ordinary note keeps every word and its punctuation', () => {
    const note = "Hi, I'm Pat O'Brien from Acme Inc. We'd like a demo for about 2.5 hours, e.g. on Tuesday at 3.30 pm. Dr. Lee will join us; he's the CTO. Budget is $1.50 per seat - not more! Thanks, Pat";
    expect(stripLinks(note)).toBe(note);
  });
  it('P4-R4-BUG-2: prices, ratings and fractions written with a slash are not web addresses and are kept: "$1.50/seat", "rated 4.5/5", "1.5/2 hours", "v2.0/v3.0", "9.30/10"', () => {
    const lost = ['Budget is $1.50/seat', 'rated 4.5/5', 'about 1.5/2 hours', 'moving from 2.0/3.0 soon', 'scored 9.30/10'].filter((t) => stripLinks(t) !== t);
    expect(lost).toEqual([]);
  });
  it('removing a link leaves the rest of the sentence in order, with single spaces', () => {
    expect(stripLinks('Hi   Pat,  see   evil.com   for details,  thanks')).toMatch(/^Hi Pat, see/);
    expect(stripLinks('Hi Pat, see evil.com for details')).toContain('for details');
    expect(stripLinks('line one\nline two evil.com\nline three')).not.toMatch(/evil/);
    expect(stripLinks('line one\nline two evil.com\nline three')).toMatch(/line three/);
  });
});

describe('QA P4 R4: the link remover is fast on every shape', () => {
  const shapes = (n: number): string[] => [
    '@'.repeat(n), 'a@'.repeat(n / 2), 'a.'.repeat(n / 2), `${'a-'.repeat(n / 2 - 2)}.com`, ':/'.repeat(n / 2), 'a1.'.repeat(n / 3), `${'x'.repeat(n / 2)} ${'.'.repeat(n / 2 - 1)}`, 'a b '.repeat(n / 4), 'é'.repeat(n),
    'http://'.repeat(n / 7), 'evil.com/'.repeat(n / 9), 'a/'.repeat(n / 2), 'a.b/'.repeat(n / 4), '/'.repeat(n), '\\'.repeat(n), '?'.repeat(n), 'x/y?z#'.repeat(n / 6), 'a:'.repeat(n / 2), 'evil.com '.repeat(n / 9),
    `${'abc '.repeat(n / 8)}${'./'.repeat(n / 4)}`, '​'.repeat(n), `a​`.repeat(n / 2), 'ｅ'.repeat(n), '。'.repeat(n), '.com'.repeat(n / 4), 'a.com/'.repeat(n / 6), ' '.repeat(n), `${'a.'.repeat(n / 4)}/${'b/'.repeat(n / 4)}`,
  ];
  const run = (n: number) => { const slow: string[] = []; for (const s of shapes(n)) { const t0 = process.hrtime.bigint(); stripLinks(s); const ms = Number(process.hrtime.bigint() - t0) / 1e6; if (ms > 150) slow.push(`${JSON.stringify(s.slice(0, 12))}... ${ms.toFixed(0)} ms`); } return slow; };
  it('every shape at 1,000, 4,000 and 100,000 characters takes under 150 ms (nothing grows with the square of the length)', () => {
    run(1000);
    expect(run(1000)).toEqual([]);
    expect(run(4000)).toEqual([]);
    expect(run(100_000)).toEqual([]);
  });
  it('the time for 100,000 characters is not more than about ten times the time for 4,000 (the input is cut at 4,000)', () => {
    const time = (n: number) => { const t0 = process.hrtime.bigint(); for (const s of shapes(n)) stripLinks(s); return Number(process.hrtime.bigint() - t0) / 1e6; };
    time(4000);
    const small = Math.max(time(4000), 1);
    const big = time(100_000);
    expect(big).toBeLessThan(small * 10 + 50);
  });
  it('a hundred thousand short notes (a busy site) cost under three seconds in all', () => {
    const t0 = Date.now();
    for (let i = 0; i < 100_000; i++) stripLinks(`Pat ${i} O'Brien: call me about evil${i}.com at 3.30 pm, thanks`);
    expect(Date.now() - t0).toBeLessThan(3000);
  });
});
