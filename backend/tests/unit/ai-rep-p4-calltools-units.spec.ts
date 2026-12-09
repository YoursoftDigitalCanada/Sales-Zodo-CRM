/** AI Sales Rep Phase 4 B2: the pure parts of the call tools (answer shape, product matching, slot text). */
jest.mock('../../src/config/database', () => ({ prisma: {} }));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

import { findProduct, isoInZone, isToolName, plain, shapeReply, spokenTime, TOOL_NAMES } from '../../src/modules/ai-rep/voice/call-tools';

describe('plain and shapeReply (the answer the platform accepts)', () => {
  it('removes markup characters and control characters and keeps one short line', () => {
    expect(plain('  <b>Hello</b>\n{x} [y] `z`\u0000 world  ', 100)).toBe('b Hello /b x y z world');
    expect(plain('a'.repeat(500), 240)).toHaveLength(240);
    expect(plain(null, 10)).toBe('');
  });

  it('keeps the message at 1-240 characters and gives an empty one a fixed text', () => {
    expect(shapeReply({ success: true, message: 'x'.repeat(400) }).message).toHaveLength(240);
    expect(shapeReply({ success: true, message: '   ' }).message).toBe('Done.');
    expect(shapeReply({ success: false, message: '<>' }).message).toBe('That did not work.');
  });

  it('flattens data to the contract: 3 levels, 12 keys, 5 items, 300 characters, 2000 in all, safe text', () => {
    const wide = Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`k${i}`, 'v']));
    const out = shapeReply({ success: true, message: 'ok', data: { wide, list: [1, 2, 3, 4, 5, 6, 7], text: `<i>${'t'.repeat(400)}</i>`, deep: { a: { b: { c: 1 } } }, fn: (() => 1) as never } });
    const data = out.data as Record<string, any>;
    expect(Object.keys(data.wide)).toHaveLength(12);
    expect(data.list).toHaveLength(5);
    expect(data.text.length).toBeLessThanOrEqual(300);
    expect(data.text).not.toMatch(/[<>]/);
    expect(data.deep.a).toEqual({}); // the third level holds only plain values
    expect('fn' in data).toBe(false);
    // Too much data is dropped whole, never cut in the middle.
    const big = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, 'x'.repeat(250)]));
    expect(shapeReply({ success: true, message: 'ok', data: big }).data).toBeUndefined();
    expect(shapeReply({ success: true, message: 'ok', data: {} }).data).toBeUndefined();
  });
});

describe('findProduct', () => {
  const products = [{ name: 'Growth plan' }, { name: 'Starter kit' }, { name: 'Enterprise Support' }, { name: 'SEO audit' }];
  it('matches exactly, by part of the name, and by shared words', () => {
    expect(findProduct(products, 'GROWTH PLAN')?.name).toBe('Growth plan');
    expect(findProduct(products, 'the growth')?.name).toBe('Growth plan');
    expect(findProduct(products, 'enterprise')?.name).toBe('Enterprise Support');
    expect(findProduct(products, 'support for enterprise customers')?.name).toBe('Enterprise Support');
  });
  it('returns nothing for an unknown or empty name', () => {
    expect(findProduct(products, 'quantum toaster')).toBeNull();
    expect(findProduct(products, '  ')).toBeNull();
    expect(findProduct([], 'growth')).toBeNull();
  });
});

describe('slot text', () => {
  const at = new Date('2026-12-14T15:00:00Z');
  it('writes the instant with the zone offset the AI sends back', () => {
    expect(isoInZone(at, 'America/Toronto')).toBe('2026-12-14T10:00:00-05:00');
    expect(isoInZone(at, 'Asia/Kolkata')).toBe('2026-12-14T20:30:00+05:30');
    expect(isoInZone(new Date('2026-07-14T15:00:00Z'), 'America/Toronto')).toBe('2026-07-14T11:00:00-04:00');
    expect(new Date(isoInZone(at, 'Asia/Kolkata')).getTime()).toBe(at.getTime());
  });
  it('says a time for speaking', () => {
    expect(spokenTime(at, 'America/Toronto')).toBe('Monday 14 December at 10:00 AM');
  });
  it('knows its five tools', () => {
    expect([...TOOL_NAMES]).toEqual(['get_product_info', 'check_availability', 'book_meeting', 'request_callback', 'mark_do_not_call']);
    expect(isToolName('book_meeting')).toBe(true);
    expect(isToolName('constructor')).toBe(false);
  });
});
