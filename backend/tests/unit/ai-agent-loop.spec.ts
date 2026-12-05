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
  sortReplies: jest.fn(),
  summarizeBriefing: jest.fn(),
}));
const rows = new Map<string, any>();
const plain = (data: any) => ({ ...JSON.parse(JSON.stringify(data)), ...(data.pending && !data.pending.actions ? { pending: null } : {}) });
const matches = (row: any, where: any) => Object.entries(where).every(([k, v]) => row[k] === v);
jest.mock('../../src/config/database', () => ({
  prisma: {
    aiAgentConversation: {
      findFirst: jest.fn(async ({ where }: any) => [...rows.values()].find((r) => matches(r, where)) || null),
      create: jest.fn(async ({ data }: any) => { const row = { ...plain(data), createdAt: new Date(), updatedAt: new Date() }; rows.set(data.id, row); return row; }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = [...rows.values()].find((r) => matches(r, where));
        if (row) Object.assign(row, plain(data), { updatedAt: new Date() });
        return { count: row ? 1 : 0 };
      }),
      findMany: jest.fn(async ({ where }: any) => [...rows.values()].filter((r) => r.tenantId === where.tenantId && r.employeeId === where.employeeId)
        .map((r) => ({ ...r, lastMessageAt: new Date(r.lastMessageAt), createdAt: new Date(r.createdAt) }))),
      deleteMany: jest.fn(async ({ where }: any) => { const row = [...rows.values()].find((r) => matches(r, where)); if (row) rows.delete(row.id); return { count: row ? 1 : 0 }; }),
    },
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
const usage = { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 };
const call = (id: string, name: string, args: unknown) => ({ id, type: 'function', function: { name, arguments: JSON.stringify(args) } });
const reply = (content: string | null, calls: unknown[] = []) => ({
  choices: [{ index: 0, message: { role: 'assistant', content, refusal: null, ...(calls.length ? { tool_calls: calls } : {}) }, finish_reason: calls.length ? 'tool_calls' : 'stop' }],
  usage,
});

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
});

it('runs reads at once and holds writes for approval', async () => {
  create
    .mockResolvedValueOnce(reply('Looking it up.', [call('tu1', 'search_crm', { query: 'Acme' })]))
    .mockResolvedValueOnce(reply(null, [call('tu2', 'create_task', { title: 'Call Acme', priority: 'HIGH' })]));

  const first = await agentService.chat(ctx(), { message: 'Make me a task to call Acme' });
  expect(prisma.lead.findMany).toHaveBeenCalled();
  expect(first.status).toBe('needs_approval');
  expect(first.actions).toHaveLength(1);
  expect(first.actions[0]).toMatchObject({ id: 'tu2', tool: 'create_task', kind: 'write' });
  expect(first.actions[0].preview.fields).toEqual(expect.arrayContaining([{ label: 'Task', value: 'Call Acme' }]));
  expect(tasksService.create).not.toHaveBeenCalled();

  // The second model call saw the search result.
  const secondCall = seen[1];
  expect(secondCall.messages[0]).toMatchObject({ role: 'system' });
  expect(secondCall.messages.at(-2)).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'tu1' }] });
  expect(secondCall.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tu1', content: expect.stringContaining('Acme') });
  expect(secondCall.model).toBe('gpt-4o-mini');
  expect(secondCall.tools[0]).toMatchObject({ type: 'function', function: { name: expect.any(String) } });

  create.mockResolvedValueOnce(reply('Done — the task is on your list.'));
  const second = await agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu2', approve: true }] });
  expect(tasksService.create).toHaveBeenCalledWith('t1', expect.objectContaining({ title: 'Call Acme', priority: 'HIGH', assignedToId: EMP }), EMP);
  expect(second.completed).toEqual([{ tool: 'create_task', ok: true, summary: 'Task created' }]);
  expect(second.reply).toContain('Done');
  expect(prisma.auditLog.create).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ module: 'ai-agent', description: expect.stringMatching(/^via AI: /) }) }));

  // Approving the same thing again does nothing: the pending list is gone.
  await expect(agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu2', approve: true }] })).rejects.toThrow(/nothing waiting/);
  expect(tasksService.create).toHaveBeenCalledTimes(1);
});

it('saves the conversation so it can be reopened', async () => {
  create.mockResolvedValueOnce(reply(null, [call('tu11', 'create_task', { title: 'Call Acme' })]))
    .mockResolvedValueOnce(reply('Task added.'));
  const first = await agentService.chat(ctx(), { message: 'Remind me to call Acme about the roof quote' });
  expect(first.title).toBe('Remind me to call Acme about the roof quote');
  expect(first.userEntry).toMatchObject({ role: 'user', text: 'Remind me to call Acme about the roof quote' });

  const list = await agentService.list(ctx(), {});
  expect(list.find((c) => c.id === first.conversationId)).toMatchObject({ needsApproval: true, preview: expect.stringContaining('Waiting for your OK') });

  const saved = await agentService.get(ctx(), first.conversationId);
  expect(saved?.transcript.map((e) => e.role)).toEqual(['user', 'assistant']);
  expect(saved?.pendingActionIds).toEqual(['tu11']);

  await agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu11', approve: true }] });
  const after = await agentService.get(ctx(), first.conversationId);
  expect(after?.pendingActionIds).toEqual([]);
  expect(after?.transcript[1].decided).toEqual({ tu11: true });
  expect(after?.transcript.at(-1)).toMatchObject({ role: 'assistant', text: 'Task added.', completed: [{ tool: 'create_task', ok: true }] });

  // Another employee cannot open it.
  const other = ctx();
  other.actor = { ...other.actor, employeeId: '22222222-2222-4222-8222-222222222222' };
  expect(await agentService.get(other, first.conversationId)).toBeNull();
  expect(await agentService.discard(other, first.conversationId)).toBe(false);

  expect(await agentService.update(ctx(), first.conversationId, { title: 'Acme roof', pinned: true })).toBe(true);
  expect((await agentService.get(ctx(), first.conversationId))?.title).toBe('Acme roof');
  expect(await agentService.discard(ctx(), first.conversationId)).toBe(true);
  expect(await agentService.get(ctx(), first.conversationId)).toBeNull();
});

it('keeps the question and a failure note when the AI call fails', async () => {
  create.mockRejectedValueOnce(new Error('network down'));
  await expect(agentService.chat(ctx(), { message: 'hello there' })).rejects.toThrow('network down');
  const list = await agentService.list(ctx(), {});
  const saved = await agentService.get(ctx(), list.find((c) => c.title === 'hello there')!.id);
  expect(saved?.transcript.map((e) => [e.role, Boolean(e.error)])).toEqual([['user', false], ['assistant', true]]);
});

it('never sends a declined email', async () => {
  create.mockResolvedValueOnce(reply(null, [call('tu9', 'send_email', { to: 'sam@acme.ca', subject: 'Hi', body: 'Hello Sam' })]));
  const first = await agentService.chat(ctx(), { message: 'Email Sam' });
  expect(first.actions[0]).toMatchObject({ tool: 'send_email', kind: 'send' });

  create.mockResolvedValueOnce(reply('OK, not sent.'));
  await agentService.decide(ctx(), { conversationId: first.conversationId, decisions: [{ id: 'tu9', approve: false }] });
  expect(emailsService.sendEmail).not.toHaveBeenCalled();
  const lastCall = seen[1];
  expect(lastCall.messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tu9', content: expect.stringContaining('declined') });
});

it('does not offer email tools to users without email permission', async () => {
  create.mockResolvedValueOnce(reply(null, [call('tu5', 'send_email', { to: 'sam@acme.ca', subject: 'Hi', body: 'Hello' })]))
    .mockResolvedValueOnce(reply('I cannot send email for you.'));
  const result = await agentService.chat(ctx({ draft: false, send: false }), { message: 'Email Sam' });
  expect(seen[0].tools.map((t: { function: { name: string } }) => t.function.name)).not.toContain('send_email');
  expect(result.status).toBe('done');
  expect(seen[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tu5', content: expect.stringMatching(/^Error: /) });
});

it('moving on without deciding marks the actions as not done', async () => {
  create.mockResolvedValueOnce(reply(null, [call('tu7', 'create_task', { title: 'Call' })]));
  const first = await agentService.chat(ctx(), { message: 'task please' });
  create.mockResolvedValueOnce(reply('Sure.'));
  await agentService.chat(ctx(), { conversationId: first.conversationId, message: 'actually never mind' });
  const declined = await agentService.get(ctx(), first.conversationId);
  expect(declined?.transcript[1].decided).toEqual({ tu7: false });
  const messages = seen[1].messages;
  expect(messages.at(-2)).toMatchObject({ role: 'tool', tool_call_id: 'tu7', content: expect.stringContaining('not approve') });
  expect(messages.at(-1)).toEqual({ role: 'user', content: 'actually never mind' });
  expect(tasksService.create).not.toHaveBeenCalled();
});

it('rejects invalid tool input without running it', async () => {
  create.mockResolvedValueOnce(reply(null, [call('tu3', 'create_task', { title: '' })]))
    .mockResolvedValueOnce(reply('What should the task say?'));
  const result = await agentService.chat(ctx(), { message: 'task' });
  expect(result.status).toBe('done');
  expect(seen[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tu3', content: expect.stringContaining('Invalid input') });
});

it('answers a tool call whose arguments are not valid JSON', async () => {
  create.mockResolvedValueOnce(reply(null, [{ id: 'tu4', type: 'function', function: { name: 'search_crm', arguments: '{"query":' } }]))
    .mockResolvedValueOnce(reply('Let me try that again.'));
  const result = await agentService.chat(ctx(), { message: 'find acme' });
  expect(result.status).toBe('done');
  expect(seen[1].messages.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'tu4', content: expect.stringContaining('not valid JSON') });
});
