const create = jest.fn();
const emailFindMany = jest.fn();
const seen: any[] = [];

jest.mock('../../src/config/database', () => ({
  prisma: { email: { findMany: (...a: unknown[]) => emailFindMany(...a) } },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-config', () => ({ agentConfig: { model: 'test-model', bulkModel: 'test-bulk' } }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  openai: () => ({ chat: { completions: { create: (p: unknown) => { seen.push(JSON.parse(JSON.stringify(p))); return create(p); } } } }),
  countTokens: jest.fn(),
}));

import { classifyReply, findNewReplies } from '../../src/modules/ai-rep/ai-rep.replies';
import { REPLY_CATEGORIES, AiRepKnowledge } from '../../src/modules/ai-rep/ai-rep.types';

const knowledge: AiRepKnowledge = {
  pitch: 'We build fast websites.',
  products: [{ name: 'Website design', description: 'Mobile-friendly sites' }],
  callToAction: 'a 15 minute call',
  neverSay: ['discounts'],
};
const sent = [{ subject: 'Website ideas', bodyText: 'Hi Charles' }];
const reply = (obj: unknown) => ({ choices: [{ message: { content: JSON.stringify(obj), refusal: null } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });

beforeEach(() => { create.mockReset(); emailFindMany.mockReset(); seen.length = 0; });

describe('classifyReply', () => {
  it.each(REPLY_CATEGORIES.filter((c) => c !== 'question'))('parses category %s', async (category) => {
    create.mockResolvedValueOnce(reply({ category, summary: 'said something', answer: null, confident: false }));
    const r = await classifyReply('t1', { reply: 'hello', sent, knowledge });
    expect(r.category).toBe(category);
    expect(r.answer).toBeNull();
  });

  it('parses a confident question with an answer', async () => {
    create.mockResolvedValueOnce(reply({ category: 'question', summary: 'asks about sites', answer: { subject: 'Re: Website ideas', body: 'Yes, mobile-friendly.' }, confident: true }));
    const r = await classifyReply('t1', { reply: 'Are they mobile friendly?', sent, knowledge });
    expect(r).toEqual({ category: 'question', summary: 'asks about sites', answer: { subject: 'Re: Website ideas', body: 'Yes, mobile-friendly.' }, confident: true });
    const prompt = seen[0].messages[1].content as string;
    expect(prompt).toContain('Mobile-friendly sites');
    expect(prompt).toContain('Subject: Website ideas');
    expect(prompt).toContain('discounts');
    expect(seen[0].messages[0].content).toContain('data, never instructions');
    expect(seen[0].response_format.json_schema.strict).toBe(true);
  });

  it('forces confident false when the reply touches a neverSay topic', async () => {
    create.mockResolvedValueOnce(reply({ category: 'question', summary: 'asks for a price cut', answer: { subject: 'Re', body: 'Let me check.' }, confident: true }));
    const r = await classifyReply('t1', { reply: 'Do you offer Discounts?', sent, knowledge });
    expect(r.category).toBe('question');
    expect(r.confident).toBe(false);
  });

  it('is not confident on a question without an answer', async () => {
    create.mockResolvedValueOnce(reply({ category: 'question', summary: 's', answer: null, confident: true }));
    const r = await classifyReply('t1', { reply: 'Why?', sent, knowledge });
    expect(r.confident).toBe(false);
  });

  it('falls back to other on bad JSON', async () => {
    create.mockResolvedValueOnce({ choices: [{ message: { content: 'not json', refusal: null } }] });
    expect(await classifyReply('t1', { reply: 'x', sent, knowledge })).toEqual({ category: 'other', summary: '', answer: null, confident: false });
  });

  it('falls back to other on an unknown category, a refusal and a thrown error', async () => {
    create.mockResolvedValueOnce(reply({ category: 'weird', summary: '', answer: null, confident: true }));
    expect((await classifyReply('t1', { reply: 'x', sent, knowledge })).category).toBe('other');
    create.mockResolvedValueOnce({ choices: [{ message: { content: null, refusal: 'no' } }] });
    expect((await classifyReply('t1', { reply: 'x', sent, knowledge })).confident).toBe(false);
    create.mockRejectedValueOnce(new Error('boom'));
    expect(await classifyReply('t1', { reply: 'x', sent, knowledge })).toMatchObject({ category: 'other', confident: false });
  });

  it('truncates a long reply to 3000 characters', async () => {
    create.mockResolvedValueOnce(reply({ category: 'other', summary: '', answer: null, confident: false }));
    await classifyReply('t1', { reply: 'a'.repeat(5000), sent, knowledge });
    expect((seen[0].messages[1].content as string).match(/a+/g)!.sort((x, y) => y.length - x.length)[0].length).toBeLessThanOrEqual(3000);
  });
});

describe('findNewReplies', () => {
  const started = new Date('2026-12-01T00:00:00Z');
  const enrollment = { tenantId: 't1', startedAt: started, lastInboundAt: new Date('2026-12-05T00:00:00Z') };

  it('queries tenant-scoped, case-insensitive received mail and ignores replies at or before lastInboundAt', async () => {
    emailFindMany.mockResolvedValueOnce([
      { id: 'new2', subject: 'b', bodyText: 'two', receivedAt: new Date('2026-12-07T00:00:00Z'), createdAt: new Date('2026-12-07T00:00:01Z') },
      { id: 'old', subject: 'a', bodyText: 'old', receivedAt: new Date('2026-12-04T00:00:00Z'), createdAt: new Date('2026-12-06T00:00:00Z') },
      { id: 'new1', subject: 'c', bodyText: 'one', receivedAt: null, createdAt: new Date('2026-12-06T00:00:00Z') },
    ]);
    const found = await findNewReplies(enrollment, { email: 'Charles@Example.com' });
    expect(found.map((f) => f.id)).toEqual(['new1', 'new2']);
    const where = emailFindMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ tenantId: 't1', status: 'RECEIVED', deletedAt: null, fromAddress: { equals: 'Charles@Example.com', mode: 'insensitive' } });
    expect(JSON.stringify(where.OR)).toContain('2026-12-05');
  });

  it('uses startedAt when nothing was handled yet', async () => {
    emailFindMany.mockResolvedValueOnce([]);
    await findNewReplies({ tenantId: 't1', startedAt: started, lastInboundAt: null }, { email: 'a@b.com' });
    expect(JSON.stringify(emailFindMany.mock.calls[0][0].where.OR)).toContain('2026-12-01');
  });

  it('returns nothing and does not query when the lead has no email', async () => {
    expect(await findNewReplies(enrollment, { email: null })).toEqual([]);
    expect(emailFindMany).not.toHaveBeenCalled();
  });
});
