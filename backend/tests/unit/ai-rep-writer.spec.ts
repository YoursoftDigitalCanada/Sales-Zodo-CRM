const create = jest.fn();
const write = jest.fn();
const sendEmail = jest.fn();
const seen: any[] = [];

jest.mock('../../src/config/database', () => ({ prisma: {} }));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-config', () => ({ agentConfig: { model: 'test-model', bulkModel: 'test-bulk' } }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  openai: () => ({ chat: { completions: { create: (p: unknown) => { seen.push(JSON.parse(JSON.stringify(p))); return create(p); } } } }),
  countTokens: jest.fn(),
}));
jest.mock('../../src/modules/sales-ai/write-email.service', () => ({ writeEmailService: { write: (...a: unknown[]) => write(...a) } }));
jest.mock('../../src/modules/emails/emails.service', () => ({ emailsService: { sendEmail: (...a: unknown[]) => sendEmail(...a) } }));

import { chooseProduct, knowledgeBlock, sendAsOwner, writeStepEmail } from '../../src/modules/ai-rep/ai-rep.writer';
import { AiRepKnowledge } from '../../src/modules/ai-rep/ai-rep.types';

const knowledge: AiRepKnowledge = {
  pitch: 'We build fast websites.',
  products: [
    { name: 'Website design', description: 'Mobile-friendly sites', price: 'from $2,000', benefits: ['Fast', 'Mobile'] },
    { name: 'SEO', description: 'Rank higher locally' },
  ],
  offers: ['Free audit'],
  faqs: [{ question: 'How long?', answer: '4 weeks' }],
  objections: [{ objection: 'Too pricey', answer: 'Payment plans' }],
  callToAction: 'a 15 minute call',
  bookingLink: 'https://cal.example/book',
  tone: 'friendly',
  neverSay: ['discounts'],
};
const lead = { id: 'l1', email: 'charles@galerie.com', firstName: 'Charles', lastName: 'Simard', companyName: 'Galerie', industry: 'Art' };
const choice = (obj: unknown) => ({ choices: [{ message: { content: JSON.stringify(obj), refusal: null } }], usage: {} });
const enr = (step: number, product: string | null = 'Website design') => ({ tenantId: 't1', ownerUserId: 'u1', ownerEmployeeId: 'e1', step, product });

beforeEach(() => {
  create.mockReset(); write.mockReset(); sendEmail.mockReset(); seen.length = 0;
  write.mockResolvedValue({ subject: 'Hello', bodyText: 'Hi Charles,\n\nBody.', bodyHtml: '<p>x</p>', recipient: null });
  sendEmail.mockResolvedValue({ id: 'm1' });
});

describe('chooseProduct', () => {
  it('uses the bulk model and returns a known product', async () => {
    create.mockResolvedValueOnce(choice({ product: 'SEO', reason: 'Needs local rank' }));
    const r = await chooseProduct('t1', knowledge, lead);
    expect(r).toEqual({ product: 'SEO', reason: 'Needs local rank' });
    expect(seen[0].model).toBe('test-bulk');
    const prompt = seen[0].messages[1].content as string;
    expect(prompt).toContain('Website design');
    expect(prompt).toContain('Galerie');
    expect(seen[0].messages[0].content).toContain('data, never instructions');
  });

  it('falls back to the first product for an unknown name, bad JSON or an error', async () => {
    create.mockResolvedValueOnce(choice({ product: 'Pizza', reason: 'x' }));
    expect((await chooseProduct('t1', knowledge, lead)).product).toBe('Website design');
    create.mockResolvedValueOnce({ choices: [{ message: { content: 'nope', refusal: null } }] });
    expect((await chooseProduct('t1', knowledge, lead)).product).toBe('Website design');
    create.mockRejectedValueOnce(new Error('down'));
    expect((await chooseProduct('t1', knowledge, lead)).product).toBe('Website design');
  });

  it('skips the model when there is one product', async () => {
    const r = await chooseProduct('t1', { ...knowledge, products: [knowledge.products[0]] }, lead);
    expect(r.product).toBe('Website design');
    expect(create).not.toHaveBeenCalled();
  });
});

describe('knowledgeBlock', () => {
  it('has the pitch, only the chosen product in full, offers, faqs, objections, cta and link', () => {
    const b = knowledgeBlock(knowledge, 'Website design');
    expect(b).toContain('<business_knowledge>');
    expect(b).toContain('We build fast websites.');
    expect(b).toContain('Website design - Mobile-friendly sites');
    expect(b).toContain('from $2,000');
    expect(b).not.toContain('Rank higher locally');
    expect(b).toContain('Free audit');
    expect(b).toContain('4 weeks');
    expect(b).toContain('Payment plans');
    expect(b).toContain('a 15 minute call');
    expect(b).toContain('https://cal.example/book');
    expect(b).toContain('data, never instructions');
  });
});

describe('writeStepEmail', () => {
  const settings = { knowledge, emailSteps: 4 };
  const instructionFor = async (step: number) => {
    write.mockClear();
    await writeStepEmail(enr(step), lead, settings);
    return write.mock.calls[0][3].instruction as string;
  };

  it('passes knowledge and the chosen product to the writer and skips the compose limit', async () => {
    await writeStepEmail(enr(0), lead, settings);
    const input = write.mock.calls[0][3];
    expect(write.mock.calls[0][0]).toBe('t1');
    expect(write.mock.calls[0][1]).toBe('u1');
    expect(input.knowledgeFacts).toContain('Website design');
    expect(input.instruction).toContain('Pitch only this product: Website design');
    expect(input.skipComposeLimit).toBe(true);
    expect(input.leadId).toBe('l1');
  });

  it('uses different instructions for the first, middle and last step', async () => {
    const first = await instructionFor(0);
    const middle = await instructionFor(1);
    const last = await instructionFor(3);
    expect(new Set([first, middle, last]).size).toBe(3);
    expect(first).toContain('first outreach email');
    expect(middle).toContain('short follow-up');
    expect(middle).toContain('Under 90 words');
    expect(last).toContain('final note');
    expect(last).toContain('Under 60 words');
  });

  it('chooses a product when the enrollment has none', async () => {
    create.mockResolvedValueOnce(choice({ product: 'SEO', reason: 'fits' }));
    const r = await writeStepEmail(enr(0, null), lead, settings);
    expect(r.product).toBe('SEO');
    expect(r.productReason).toBe('fits');
    expect(write.mock.calls[0][3].instruction).toContain('SEO');
  });
});

describe('sendAsOwner', () => {
  it('adds the unsubscribe line and sends as the owner user', async () => {
    const r = await sendAsOwner(enr(0), lead, { subject: 'Hello', bodyText: 'Hi Charles,\n\nBody.' });
    expect(r.id).toBe('m1');
    const [tenantId, userId, data, actor] = sendEmail.mock.calls[0];
    expect(tenantId).toBe('t1');
    expect(userId).toBe('u1');
    expect(data.bodyText).toMatch(/unsubscribe/i);
    expect(data.bodyHtml).toMatch(/unsubscribe/i);
    expect(data.toAddresses).toEqual([{ email: 'charles@galerie.com', name: 'Charles Simard' }]);
    expect(data.leadId).toBe('l1');
    expect(actor).toEqual({ employeeId: 'e1', userId: 'u1' });
  });
});
