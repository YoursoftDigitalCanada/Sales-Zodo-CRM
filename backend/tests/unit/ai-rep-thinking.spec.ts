// The AI thinks before it answers and before each planned contact. The model is scripted; the engine, the guard and the
// safety checks on what it wants to send are real.
const create = jest.fn();
const enrollmentUpdate = jest.fn();
const enrollmentFind = jest.fn();
const leadFind = jest.fn();
const eventCount = jest.fn();
const eventFind = jest.fn();
const emailFind = jest.fn();
const availabilityFind = jest.fn();
const getSettings = jest.fn();
const findNewReplies = jest.fn();
const classifyReply = jest.fn();
const sendAsOwner = jest.fn();
const writeStepEmail = jest.fn();
const logEvent = jest.fn();
const notify = jest.fn();
const taskCreate = jest.fn();
const runCallStep = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: { findUnique: (...a: unknown[]) => enrollmentFind(...a), updateMany: (...a: unknown[]) => enrollmentUpdate(...a) },
    lead: { findFirst: (...a: unknown[]) => leadFind(...a), updateMany: async () => ({ count: 1 }) },
    aiRepEvent: { count: (...a: unknown[]) => eventCount(...a), findMany: (...a: unknown[]) => eventFind(...a) },
    aiRepAvailability: { findFirst: (...a: unknown[]) => availabilityFind(...a) },
    aiRepCall: { findMany: async () => [], findFirst: async () => null },
    aiRepMessage: { findMany: async () => [] },
    email: { findMany: (...a: unknown[]) => emailFind(...a) },
    leadActivity: { create: async () => ({}) },
    tenant: { findUnique: async () => ({ timezone: 'America/Toronto' }) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-agent/agent-llm', () => ({ openai: () => ({ chat: { completions: { create: (...a: unknown[]) => create(...a) } } }), countTokens: async () => undefined }));
jest.mock('../../src/modules/emails/mailbox.repository', () => ({ mailboxRepository: { getRuntimeConfig: async () => ({ tenantId: 't1', smtp: { host: 'h', user: 'u', pass: 'p' }, outbound: { host: 'h', user: 'u', pass: 'p' } }) } }));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => ({ getSettings: (...a: unknown[]) => getSettings(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.guard', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/ai-rep.guard'),
  ownerMailboxReady: async () => true,
  resolveTimeZone: async () => 'America/Toronto',
}));
jest.mock('../../src/modules/ai-rep/ai-rep.replies', () => ({
  ...jest.requireActual('../../src/modules/ai-rep/ai-rep.replies'),
  findNewReplies: (...a: unknown[]) => findNewReplies(...a),
  classifyReply: (...a: unknown[]) => classifyReply(...a),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.call-engine', () => ({ handleOpenCall: async () => null, runCallStep: (...a: unknown[]) => runCallStep(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({
  chooseProduct: async () => ({ product: 'Zodo', reason: '' }),
  writeStepEmail: (...a: unknown[]) => writeStepEmail(...a),
  sendAsOwner: (...a: unknown[]) => sendAsOwner(...a),
}));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));
jest.mock('../../src/modules/ai-agent/agent-limits', () => ({ consumeLimit: async () => 1, readUsage: async () => 0, recordUsage: async () => undefined }));
jest.mock('../../src/modules/ai-agent/outreach.service', () => ({ outreachService: { isSuppressed: async () => false, suppress: async () => undefined }, isPersonalEmail: () => false, buildOutreachBody: () => ({}) }));
jest.mock('../../src/modules/notifications/notifications.service', () => ({ notificationsService: { create: (...a: unknown[]) => notify(...a) } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: (...a: unknown[]) => taskCreate(...a) } }));

import { processEnrollment } from '../../src/modules/ai-rep/ai-rep.engine';
import { safeMessage } from '../../src/modules/ai-rep/ai-rep.reply-brain';

const NOW = new Date('2026-12-16T18:15:00Z'); // Wednesday 13:15 in Toronto
const NIGHT = new Date('2026-12-17T03:00:00Z'); // Wednesday 22:00 in Toronto
const knowledge = {
  pitch: 'Sales CRM', products: [{ name: 'Zodo', description: 'CRM', price: '$49 per month' }], callToAction: 'a short demo',
  bookingLink: 'https://zodo.ca/demo', neverSay: ['refunds'],
};
const settings = (over = {}) => ({
  enabled: true, paused: false, mode: 'AUTOPILOT', knowledge, emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00',
  sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: true, bookingEnabled: false, callsEnabled: false,
  callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], smsEnabled: false, whatsappEnabled: false, voiceAgentId: null, maxCallAttempts: 3, plan: null, ...over,
});
const enrollment = (over = {}) => ({
  id: 'e1', tenantId: 't1', leadId: 'l1', status: 'ACTIVE', ownerUserId: 'u1', ownerEmployeeId: null, product: 'Zodo', productReason: '', step: 1, planStep: 1,
  nextActionAt: new Date('2026-12-18T15:00:00Z'), nextActionType: null, lastInboundAt: null, pendingDraft: null, failureCount: 0, leaseUntil: null,
  startedAt: new Date('2026-12-16T15:00:00Z'), offeredSlots: null, bookingAttempts: 0, callAttempts: 0, phoneBad: false, messageDueAt: null, ...over,
});
const lead = { id: 'l1', tenantId: 't1', firstName: 'Ana', lastName: 'Diaz', email: 'ana@acme.com', companyName: 'Acme', industry: null, website: null, productInterest: null, serviceType: null, notes: null, status: 'CONTACTED', timezone: 'America/Toronto', doNotContact: false, phone: '+12362341294', mobileNo: null, country: 'CA', smsConsent: false, whatsappConsent: false };
const says = (o: object) => create.mockResolvedValue({ usage: {}, choices: [{ message: { content: JSON.stringify(o) } }] });
const reply = (o: object = {}) => ({ what_they_want: 'x', thinking: 'They want to learn more and are free this week.', move: 'reply', follow_up_days: 0, message: 'Hi Ana, happy to help. What do you use today?', facts_supported: true, ...o });
const updates = () => Object.assign({}, ...enrollmentUpdate.mock.calls.map((c) => c[0].data));
const types = () => logEvent.mock.calls.map((c) => c[1]);

beforeEach(() => {
  jest.clearAllMocks();
  enrollmentFind.mockImplementation(async () => enrollment());
  enrollmentUpdate.mockResolvedValue({ count: 1 });
  leadFind.mockResolvedValue(lead);
  // One outreach email went out today already.
  eventCount.mockImplementation(async (a) => (JSON.stringify(a.where.type).includes('EMAIL_SENT') ? 1 : 0));
  eventFind.mockResolvedValue([]);
  emailFind.mockResolvedValue([]);
  availabilityFind.mockResolvedValue(null);
  getSettings.mockResolvedValue(settings());
  findNewReplies.mockImplementation(async () => [{ id: 'm1', subject: 'Re: Discover Zodo', bodyText: 'I would be interested in learning more.', at: new Date('2026-12-16T18:10:00Z') }]);
  classifyReply.mockResolvedValue({ category: 'interested', summary: 'Wants to know more', answer: null, confident: false });
  sendAsOwner.mockResolvedValue({ id: 's1' });
  writeStepEmail.mockResolvedValue({ subject: 'S', bodyText: 'B', bodyHtml: '', product: 'Zodo', productReason: '' });
  runCallStep.mockResolvedValue({ outcome: 'call_started' });
});

describe('a reply', () => {
  it('an interested reply with only an HTML body, on the day of the first email: read, thought about and answered by the AI', async () => {
    findNewReplies.mockResolvedValue([{ id: 'm1', subject: 'Re: Discover Zodo', bodyText: '', at: new Date('2026-12-16T18:10:00Z') }]);
    emailFind.mockResolvedValue([{ id: 'm1', bodyHtml: '<div>HI</div><div>I would be interested in learning more.</div>' }]);
    says(reply());
    expect(await processEnrollment('e1', NOW)).toEqual({ outcome: 'reply', detail: 'auto_replied' });
    expect(classifyReply.mock.calls[0][1].reply).toContain('interested in learning more');
    expect(create.mock.calls[0][0].messages[1].content).toContain('interested in learning more');
    expect(sendAsOwner.mock.calls[0][2]).toMatchObject({ subject: 'Re: Discover Zodo', bodyText: expect.stringContaining('What do you use today') });
    expect(updates().status).toBeUndefined();
    expect(types()).toEqual(['REPLY_RECEIVED', 'AUTO_REPLIED']);
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it('outside the sending hours: the answer is kept, then sent first thing', async () => {
    says(reply());
    expect((await processEnrollment('e1', NIGHT)).detail).toBe('answer_scheduled');
    expect(sendAsOwner).not.toHaveBeenCalled();
    const { pendingDraft, nextActionAt } = updates();
    findNewReplies.mockResolvedValue([]);
    enrollmentFind.mockResolvedValue(enrollment({ pendingDraft, nextActionAt }));
    expect(await processEnrollment('e1', new Date(nextActionAt.getTime() + 60_000))).toEqual({ outcome: 'sent', detail: 'answer' });
    expect(sendAsOwner).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a price that is not in the knowledge', { message: 'It is only $19 per month.' }],
    ['an unknown link', { message: 'See https://evil.example/x' }],
    ['a forbidden topic', { message: 'We offer refunds.' }],
    ['facts the AI is not sure of', { facts_supported: false }],
  ])('never sends %s: a person takes over', async (_n, over) => {
    says(reply(over));
    expect((await processEnrollment('e1', NOW)).detail).toBe('handover');
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(updates().status).toBe('WAITING_HUMAN');
  });

  it('a known price may be told', () => {
    expect(safeMessage('It is $49 per month. Book here: https://zodo.ca/demo.', knowledge)).toContain('$49');
  });

  it('"write to me next month": waits that long', async () => {
    says(reply({ move: 'follow_up_later', follow_up_days: 30, message: '' }));
    expect((await processEnrollment('e1', NOW)).detail).toBe('follow_up_later');
    expect(updates().nextActionAt.toISOString()).toBe('2027-01-15T18:15:00.000Z');
  });

  it.each(['unsubscribe', 'out_of_office'])('%s keeps its fixed rule: the AI is not asked', async (category) => {
    classifyReply.mockResolvedValue({ category, summary: '', answer: null, confident: true });
    await processEnrollment('e1', NOW);
    expect(create).not.toHaveBeenCalled();
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('a refusal is never answered back', async () => {
    classifyReply.mockResolvedValue({ category: 'not_interested', summary: '', answer: null, confident: true });
    says(reply());
    expect((await processEnrollment('e1', NOW)).detail).toBe('not_interested');
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('approve first: the answer waits for the owner', async () => {
    getSettings.mockResolvedValue(settings({ mode: 'APPROVE_FIRST' }));
    says(reply());
    expect((await processEnrollment('e1', NOW)).detail).toBe('handover');
    expect(updates().pendingDraft).toMatchObject({ kind: 'REPLY' });
  });

  it('asked to be phoned: the call is next, only when calls are possible', async () => {
    const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'EMAIL', day: 3 }];
    getSettings.mockResolvedValue(settings({ plan, callsEnabled: true, voiceAgentId: 'a1' }));
    says(reply({ move: 'call', message: '' }));
    expect((await processEnrollment('e1', NOW)).detail).toBe('call_next');
    expect(updates()).toMatchObject({ nextActionType: 'CALL', nextActionAt: NOW });
    getSettings.mockResolvedValue(settings({ plan }));
    expect((await processEnrollment('e1', NOW)).detail).not.toBe('call_next');
  });
});

describe('a planned step', () => {
  const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'EMAIL', day: 3 }, { channel: 'EMAIL', day: 7 }];
  const step = (o: object) => ({ thinking: 'No answer by email, so a call is better.', move: 'CALL', focus: 'the demo', wait_days: 0, ...o });
  beforeEach(() => {
    findNewReplies.mockResolvedValue([]);
    eventCount.mockResolvedValue(0);
    enrollmentFind.mockImplementation(async () => enrollment({ nextActionAt: new Date('2026-12-16T18:00:00Z') }));
    getSettings.mockResolvedValue(settings({ plan, callsEnabled: true, voiceAgentId: 'a1' }));
  });
  const offered = () => create.mock.calls[0][0].response_format.json_schema.schema.properties.move.enum;

  it('the AI may call instead of the planned email, and says why', async () => {
    says(step({}));
    expect((await processEnrollment('e1', NOW)).outcome).toBe('call_started');
    expect(runCallStep.mock.calls[0][3][1].channel).toBe('CALL');
    expect(logEvent.mock.calls[0][2]).toContain('decided to call Ana Diaz: No answer by email');
  });

  it('a channel that is switched off is not offered, and cannot be chosen', async () => {
    getSettings.mockResolvedValue(settings({ plan }));
    says(step({}));
    expect((await processEnrollment('e1', NOW)).outcome).toBe('sent');
    expect(offered()).toEqual(['EMAIL', 'WAIT', 'HAND_OVER']);
    expect(runCallStep).not.toHaveBeenCalled();
  });

  it('may wait once per step, then must act', async () => {
    says(step({ move: 'WAIT', wait_days: 2 }));
    expect((await processEnrollment('e1', NOW)).detail).toBe('ai_waits');
    expect(updates().nextActionAt.toISOString()).toBe('2026-12-18T18:15:00.000Z');
    create.mockClear();
    eventFind.mockResolvedValue([{ type: 'DECIDED', channel: null, summary: '', metadata: { move: 'WAIT', position: 1 }, createdAt: NOW }]);
    await processEnrollment('e1', new Date('2026-12-18T18:20:00Z'));
    expect(offered()).not.toContain('WAIT');
  });

  it('a step that was decided already is not thought about or logged twice', async () => {
    eventFind.mockResolvedValue([{ type: 'DECIDED', channel: 'CALL', summary: '', metadata: { move: 'CALL', position: 1 }, createdAt: NOW }]);
    expect((await processEnrollment('e1', NOW)).outcome).toBe('call_started');
    expect(create).not.toHaveBeenCalled();
    expect(types()).not.toContain('DECIDED');
  });

  it('when the AI fails, the plan goes on as written; the focus reaches the writer when it works', async () => {
    create.mockRejectedValue(new Error('down'));
    expect((await processEnrollment('e1', NOW)).outcome).toBe('sent');
    says(step({ move: 'EMAIL' }));
    await processEnrollment('e1', NOW);
    expect(writeStepEmail.mock.calls[1][2].focus).toBe('the demo');
  });

  it('approve first: the first contact is not changed by the AI', async () => {
    getSettings.mockResolvedValue(settings({ plan, mode: 'APPROVE_FIRST', callsEnabled: true, voiceAgentId: 'a1' }));
    enrollmentFind.mockResolvedValue(enrollment({ step: 0, planStep: 0, nextActionAt: null }));
    expect((await processEnrollment('e1', NOW)).outcome).toBe('draft_ready');
    expect(create).not.toHaveBeenCalled();
  });
});
