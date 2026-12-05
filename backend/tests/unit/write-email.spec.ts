const create = jest.fn();
const seen: any[] = [];
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/config', () => {
  const actual = jest.requireActual('../../src/config');
  return { ...actual, config: { ...actual.config, ai: { ...actual.config.ai, openaiApiKey: 'test-key', openaiModel: 'gpt-4o-mini' } } };
});
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  openai: () => ({ chat: { completions: { create: (params: unknown) => { seen.push(JSON.parse(JSON.stringify(params))); return create(params); } } } }),
  countTokens: jest.fn(),
}));
const smtp = { signature: '', senderName: 'Rakesh Dhawan', senderEmail: 'info@yoursoftdigital.ca' };
jest.mock('../../src/modules/emails/mailbox.repository', () => ({
  mailboxRepository: { getRuntimeConfig: jest.fn(async () => ({ tenantId: 't1', mailboxAddress: 'info@yoursoftdigital.ca', smtp })) },
}));
jest.mock('../../src/config/database', () => ({
  prisma: {
    tenant: { findUnique: jest.fn().mockResolvedValue({ name: 'Yoursoft', settings: { companyProfile: { workspaceName: 'Yoursoft Digital Inc.' } } }) },
    employee: { findFirst: jest.fn().mockResolvedValue({ position: null, user: { firstName: 'Rakesh', lastName: 'Dhawan', email: 'rakesh@yoursoftdigital.ca' } }) },
    service: { findMany: jest.fn().mockResolvedValue([{ name: 'Website design', description: 'Fast, mobile-friendly sites', category: null }]) },
    lead: { findFirst: jest.fn().mockResolvedValue({ id: 'l1', firstName: 'Charles', lastName: 'Simard', companyName: 'Galerie Simard', website: 'galeriesimard.com', city: 'Montréal', state: 'QC', country: null, location: null, industry: 'Art gallery', email: 'charles@galeriesimard.com', status: 'NEW', leadSource: null, notes: null }) },
    contact: { findFirst: jest.fn().mockResolvedValue(null) },
    client: { findFirst: jest.fn().mockResolvedValue(null) },
    email: { findMany: jest.fn().mockResolvedValue([{ fromAddress: 'info@yoursoftdigital.ca', subject: 'Website ideas for Galerie Simard', bodyText: 'Hi Charles, ...', sentAt: new Date('2026-11-20'), receivedAt: null, createdAt: new Date('2026-11-20'), folder: 'SENT' }]) },
  },
}));

import { emailMarkdownToHtml, stripClosing, writeEmailService } from '../../src/modules/sales-ai/write-email.service';

const draft = (subject: string, body: string) => ({ choices: [{ message: { content: JSON.stringify({ subject, body }), refusal: null } }], usage: { prompt_tokens: 1, completion_tokens: 1 } });

beforeEach(() => { create.mockReset(); seen.length = 0; smtp.signature = ''; });

it('turns the restricted markdown into safe HTML', () => {
  expect(emailMarkdownToHtml('Hi <b>x</b>,\n\n- **Design:** fast\n- SEO\n\nThanks')).toBe(
    '<p style="margin:0 0 12px">Hi &lt;b&gt;x&lt;/b&gt;,</p><ul style="margin:0 0 12px;padding-left:22px"><li style="margin:0 0 4px"><strong>Design:</strong> fast</li><li style="margin:0 0 4px">SEO</li></ul><p style="margin:0 0 12px">Thanks</p>',
  );
});

it('drops a closing the model added anyway', () => {
  expect(stripClosing('Hi Sam,\n\nShall we talk?\n\nBest regards,\n[Your Name]')).toBe('Hi Sam,\n\nShall we talk?');
});

it('writes from CRM facts, retries on placeholders and signs with verified details', async () => {
  create
    .mockResolvedValueOnce(draft('Quick idea', 'Hi Charles,\n\nI am [Your Name] from [Your Company].'))
    .mockResolvedValueOnce(draft('Following up on my note about Galerie Simard', 'Hi Charles,\n\nI wanted to follow up on my note from November 20.\n\nWould a 10–15 minute call work?'));
  const result = await writeEmailService.write('t1', 'u1', undefined, { instruction: 'follow up on my last email', to: 'charles@galeriesimard.com' });

  const prompt = seen[0].messages[1].content as string;
  expect(prompt).toContain('Galerie Simard');
  expect(prompt).toContain('Montréal, QC');
  expect(prompt).toContain('Website design');
  expect(prompt).toContain('Subject: Website ideas for Galerie Simard');
  expect(create).toHaveBeenCalledTimes(2);
  expect(result.subject).toBe('Following up on my note about Galerie Simard');
  expect(result.bodyText).toContain('Best regards,\nRakesh Dhawan\nYoursoft Digital Inc.\nhttps://yoursoftdigital.ca');
  expect(result.bodyText).not.toMatch(/\[/);
  expect(result.recipient).toEqual({ type: 'lead', id: 'l1', name: 'Charles Simard' });
});

it('leaves company lines to the mailbox signature when there is one', async () => {
  smtp.signature = 'Rakesh Dhawan\nYoursoft Digital Inc.';
  create.mockResolvedValueOnce(draft('Hello', 'Hi Charles,\n\nShort note.'));
  const result = await writeEmailService.write('t1', 'u1', undefined, { instruction: 'say hello', to: 'charles@galeriesimard.com' });
  expect(result.bodyText.endsWith('Short note.\n\nBest regards,')).toBe(true);
});

it('needs a draft to refine', async () => {
  await expect(writeEmailService.write('t1', 'u1', undefined, { refine: 'shorter' })).rejects.toThrow('no draft');
});
