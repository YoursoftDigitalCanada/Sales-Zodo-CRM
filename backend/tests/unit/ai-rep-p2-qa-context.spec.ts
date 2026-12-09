// QA (Phase 2, C4): the start-call request built from the knowledge and history.
const eventsFind = jest.fn();
const create = jest.fn();
jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEvent: { findMany: (...a: unknown[]) => eventsFind(...a) },
    user: { findFirst: jest.fn().mockResolvedValue({ firstName: 'Rakesh' }) },
    tenant: { findUnique: jest.fn().mockResolvedValue({ name: 'Yoursoft Digital' }) },
  },
}));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  countTokens: jest.fn(),
  openai: () => ({ chat: { completions: { create: (...a: unknown[]) => create(...a) } } }),
}));
jest.mock('../../src/modules/emails/emails.service', () => ({ emailsService: {} }));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({
  productLines: (p: any) => `Product: ${p.name} - ${p.description}`,
}));

import { buildStartCallRequest, summariseHistory } from '../../src/modules/ai-rep/voice/call-context';

const long = (n: number) => 'x'.repeat(n);
const enrollment = { id: 'e1', tenantId: 't1', ownerUserId: 'u1', leadId: 'l1', startedAt: new Date('2026-12-01T00:00:00Z'), product: 'Website care' };
const lead = { id: 'l1', firstName: 'Priya', lastName: 'Shah', companyName: 'Shah Dental', email: 'p@shah.example' };

beforeEach(() => {
  eventsFind.mockReset().mockResolvedValue([]);
  create.mockReset();
});

describe('start-call request', () => {
  const knowledge: any = {
    pitch: long(5000),
    products: [{ name: 'Website care', description: long(5000), price: '$99' }],
    offers: Array.from({ length: 30 }, () => long(900)),
    faqs: Array.from({ length: 40 }, () => ({ question: long(900), answer: long(5000) })),
    objections: Array.from({ length: 25 }, () => ({ objection: long(900), answer: long(5000) })),
    callToAction: long(900),
    neverSay: Array.from({ length: 30 }, () => long(500)),
    notes: 'INTERNAL: do not read out',
  };
  it('respects the platform size limits and sends no internal fields', async () => {
    const r: any = await buildStartCallRequest({ enrollment, lead, knowledge, product: 'Website care', to: '+14165550123', timeZone: 'America/Toronto', agentId: 'a1', idempotencyKey: 'e1:attempt-1' });
    expect(r.context.pitch.length).toBeLessThanOrEqual(2000);
    expect(r.context.productDetails.length).toBeLessThanOrEqual(2000);
    expect(r.context.faqs).toHaveLength(20);
    expect(r.context.objections).toHaveLength(10);
    for (const f of r.context.faqs) expect(f.answer.length).toBeLessThanOrEqual(2000);
    expect(r.context.callerName).toBe('Rakesh from Yoursoft Digital');
    expect(JSON.stringify(r)).not.toContain('INTERNAL');
    expect(r.lead).toEqual({ name: 'Priya Shah', company: 'Shah Dental', email: 'p@shah.example', timezone: 'America/Toronto' });
    expect(r.externalLeadId).toBe('l1');
    expect(r.idempotencyKey).toBe('e1:attempt-1');
  });
  it('a failing model still gives a plain history (the call is not blocked)', async () => {
    eventsFind.mockResolvedValue([{ summary: 'AI Sales Rep sent email 1', createdAt: new Date('2026-12-03T10:00:00Z') }]);
    create.mockRejectedValue(new Error('model down'));
    expect(await summariseHistory(enrollment)).toContain('sent email 1');
  });
  it('history is built from this run only and this tenant only', async () => {
    await summariseHistory(enrollment);
    expect(eventsFind.mock.calls[0][0].where).toMatchObject({ tenantId: 't1', enrollmentId: 'e1', createdAt: { gte: enrollment.startedAt } });
  });
  it('a lead without a name uses the company, then "there"', async () => {
    const a: any = await buildStartCallRequest({ enrollment, lead: { ...lead, firstName: null, lastName: null }, knowledge: { ...knowledge, faqs: [], objections: [] }, product: 'Website care', to: '+1', timeZone: 'UTC', agentId: 'a', idempotencyKey: 'k' });
    expect(a.lead.name).toBe('Shah Dental');
    const b: any = await buildStartCallRequest({ enrollment, lead: { ...lead, firstName: null, lastName: null, companyName: null }, knowledge: { ...knowledge, faqs: [], objections: [] }, product: 'Website care', to: '+1', timeZone: 'UTC', agentId: 'a', idempotencyKey: 'k' });
    expect(b.lead.name).toBe('there');
  });
});
