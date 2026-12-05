const create = jest.fn();
const seen: any[] = [];
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({
  anthropic: () => ({ beta: { messages: { create: (params: unknown) => { seen.push(JSON.parse(JSON.stringify(params))); return create(params); } } } }),
  countTokens: jest.fn(),
  sortReplies: jest.fn(),
  summarizeBriefing: jest.fn(),
}));
jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findMany: jest.fn().mockResolvedValue([{ id: 'l1', firstName: 'Sam', lastName: 'Lee', companyName: 'Acme', email: 'sam@acme.ca', phone: '4165550199', status: 'NEW', temperature: 'WARM', updatedAt: new Date('2026-12-01') }]) },
    client: { findMany: jest.fn().mockResolvedValue([]) },
    contact: { findMany: jest.fn().mockResolvedValue([]) },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
    emailSuppression: { findUnique: jest.fn().mockResolvedValue(null) },
  },
}));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn().mockResolvedValue({ id: 'task-1', title: 'Call Acme' }) } }));
jest.mock('../../src/modules/leads/leads.service', () => ({ leadsService: { create: jest.fn(), update: jest.fn() } }));
jest.mock('../../src/modules/emails/emails.service', () => ({ emailsService: { sendEmail: jest.fn(), saveDraft: jest.fn() } }));

import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';
import { emailsService } from '../../src/modules/emails/emails.service';
import { agentService } from '../../src/modules/ai-agent/agent.service';
import type { ToolContext } from '../../src/modules/ai-agent/agent-tools';

const EMP = '11111111-1111-4111-8111-111111111111';
const usage = { input_tokens: 10, output_tokens: 5 };
const reply = (content: unknown[], stop_reason = 'tool_use') => ({ content, stop_reason, usage });

function ctx(email = { draft: true, send: true }): ToolContext {
  return {
    access: {
      tenantId: 't1',
      can: () => true,
      require: () => undefined,
      leadWhere: () => ({}), clientWhere: () => ({}), contactWhere: () => ({}),
      dataAccess: { hasFullAccess: true, employeeId: EMP, allowedClientIds: [], allowedProjectIds: [] },
    } as unknown as ToolContext['access'],
    actor: { tenantId: 't1', userId: 'user-1', employeeId: EMP },
    firstName: 'Pat',
    email,
  };
}

beforeEach(() => {
  create.mockReset();
  seen.length = 0;
  (tasksService.create as jest.Mock).mockClear();
  process.env.ANTHROPIC_API_KEY = 'test-key';
});

it('runs reads at once and holds writes for approval', async () => {
  create
    .mockResolvedValueOnce(reply([{ type: 'text', text: 'Looking it up.' }, { type: 'tool_use', id: 'tu1', name: 'search_crm', input: { query: 'Acme' } }]))
    .mockResolvedValueOnce(reply([{ type: 'tool_use', id: 'tu2', name: 'create_task', input: { title: 'Call Acme', priority: 'HIGH' } }]));

  const first = await agentService.chat(ctx(), { message: 'Make me a task to call Acme' });
  expect(prisma.lead.findMany).toHaveBeenCalled();
  expect(first.status).toBe('needs_approval');
  expect(first.actions).toHaveLength(1);
  expect(first.actions[0]).toMatchObject({ id: 'tu2', tool: 'create_task', kind: 'write' });
  expect(first.actions[0].preview.fields).toEqual(expect.arrayContaining([{ label: 'Task', value: 'Call Acme' }]));
  expect(tasksService.create).not.toHaveBeenCalled();

  // The second model call saw the search result.
  const secondCall = seen[1];
  const lastUser = secondCall.messages[secondCall.messages.length - 1];
  expect(lastUser.content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu1' });
  expect(secondCall.model).toBe('claude-sonnet-5-5');
  expect(secondCall.fallbacks).toBe('default');

  create.mockResolvedValueOnce(reply([{ type: 'text', text: 'Done — the task is on your list.' }], 'end_turn'));
  const second = await agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu2', approve: true }] });
  expect(tasksService.create).toHaveBeenCalledWith('t1', expect.objectContaining({ title: 'Call Acme', priority: 'HIGH', assignedToId: EMP }), EMP);
  expect(second.completed).toEqual([{ tool: 'create_task', ok: true, summary: 'Task created' }]);
  expect(second.reply).toContain('Done');
  expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ module: 'ai-agent', description: expect.stringMatching(/^via AI: /) }) }));

  // Approving the same thing again does nothing: the pending list is gone.
  await expect(agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu2', approve: true }] })).rejects.toThrow(/nothing waiting/);
  expect(tasksService.create).toHaveBeenCalledTimes(1);
});

it('never sends a declined email', async () => {
  create.mockResolvedValueOnce(reply([{ type: 'tool_use', id: 'tu9', name: 'send_email', input: { to: 'sam@acme.ca', subject: 'Hi', body: 'Hello Sam' } }]));
  const first = await agentService.chat(ctx(), { message: 'Email Sam' });
  expect(first.actions[0]).toMatchObject({ tool: 'send_email', kind: 'send' });

  create.mockResolvedValueOnce(reply([{ type: 'text', text: 'OK, not sent.' }], 'end_turn'));
  await agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu9', approve: false }] });
  expect(emailsService.sendEmail).not.toHaveBeenCalled();
  const lastCall = seen[1];
  const results = lastCall.messages[lastCall.messages.length - 1].content;
  expect(results[0]).toMatchObject({ tool_use_id: 'tu9', content: expect.stringContaining('declined') });
});

it('does not offer email tools to users without email permission', async () => {
  create.mockResolvedValueOnce(reply([{ type: 'tool_use', id: 'tu5', name: 'send_email', input: { to: 'sam@acme.ca', subject: 'Hi', body: 'Hello' } }]))
    .mockResolvedValueOnce(reply([{ type: 'text', text: 'I cannot send email for you.' }], 'end_turn'));
  const result = await agentService.chat(ctx({ draft: false, send: false }), { message: 'Email Sam' });
  expect(seen[0].tools.map((t: { name: string }) => t.name)).not.toContain('send_email');
  expect(result.status).toBe('done');
  const results = seen[1].messages.at(-1).content;
  expect(results[0]).toMatchObject({ is_error: true, tool_use_id: 'tu5' });
});

it('moving on without deciding marks the actions as not done', async () => {
  create.mockResolvedValueOnce(reply([{ type: 'tool_use', id: 'tu7', name: 'create_task', input: { title: 'Call' } }]));
  const first = await agentService.chat(ctx(), { message: 'task please' });
  create.mockResolvedValueOnce(reply([{ type: 'text', text: 'Sure.' }], 'end_turn'));
  await agentService.chat(ctx(), { conversationId: first.conversationId, message: 'actually never mind' });
  const content = seen[1].messages.at(-1).content;
  expect(content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 'tu7' });
  expect(content[1]).toMatchObject({ type: 'text', text: 'actually never mind' });
  expect(tasksService.create).not.toHaveBeenCalled();
});

it('rejects invalid tool input without running it', async () => {
  create.mockResolvedValueOnce(reply([{ type: 'tool_use', id: 'tu3', name: 'create_task', input: { title: '' } }]))
    .mockResolvedValueOnce(reply([{ type: 'text', text: 'What should the task say?' }], 'end_turn'));
  const result = await agentService.chat(ctx(), { message: 'task' });
  expect(result.status).toBe('done');
  expect(seen[1].messages.at(-1).content[0]).toMatchObject({ is_error: true, content: expect.stringContaining('Invalid input') });
});
