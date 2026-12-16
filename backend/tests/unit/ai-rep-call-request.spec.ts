// The lead asks for a call: the AI finds the details it needs, calls at the right time, and never drops the request.
// The model is scripted; the engine, the time rules and the detail finder are real.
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
const leadUpdate = jest.fn();
const guessFind = jest.fn();
const callFind = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepEnrollment: { findUnique: (...a: unknown[]) => enrollmentFind(...a), updateMany: (...a: unknown[]) => enrollmentUpdate(...a) },
    lead: { findFirst: (...a: unknown[]) => leadFind(...a), updateMany: (...a: unknown[]) => leadUpdate(...a) },
    aiRepEvent: { findFirst: (...a: unknown[]) => guessFind(...a), count: (...a: unknown[]) => eventCount(...a), findMany: (...a: unknown[]) => eventFind(...a) },
    aiRepAvailability: { findFirst: (...a: unknown[]) => availabilityFind(...a) },
    aiRepCall: { findMany: async () => [], findFirst: (...a: unknown[]) => callFind(...a) },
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
import { placeFromAddress, placeFromPhone } from '../../src/modules/ai-rep/voice/zones';
import { validRegionZone } from '../../src/modules/ai-rep/ai-rep.guard';

const NOW = new Date('2026-12-16T18:15:00Z'); // Wednesday 13:15 in Toronto
const NIGHT = new Date('2026-12-17T03:00:00Z'); // Wednesday 22:00 in Toronto
const knowledge = {
  pitch: 'Sales CRM', products: [{ name: 'Zodo', description: 'CRM', price: '$49 per month' }], callToAction: 'a short demo',
  bookingLink: 'https://zodo.ca/demo', neverSay: ['refunds'],
};
const settings = (over = {}) => ({
  enabled: true, paused: false, mode: 'AUTOPILOT', knowledge, emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00',
  sendDays: [1, 2, 3, 4, 5], maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: true, bookingEnabled: false, callsEnabled: false,
  smsEnabled: false, whatsappEnabled: false, voiceAgentId: null, maxCallAttempts: 3, plan: null, ...over,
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

const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'EMAIL', day: 1 }, { channel: 'CALL', day: 3 }, { channel: 'EMAIL', day: 5 }];
const callsOn = (over = {}) => settings({ callsEnabled: true, voiceAgentId: 'v1', plan, callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], ...over });
// The live test lead: a British Columbia number, an address that says nothing, no timezone and no country.
const testLead = (over = {}) => ({ ...lead, timezone: null, country: null, city: '12121', state: '1', zipCode: null, propertyAddress: null, ...over });
const wrote = (bodyText: string) => ({ id: 'm1', subject: 'Re: Zodo', bodyText, at: new Date('2026-12-16T18:10:00Z') });
const call = (o: object = {}) => reply({ move: 'call', message: '', thinking: 'They want a call.', call_at: '', cancel_call: false, lead_phone: '', lead_time_zone: '', ...o });
const promised = (callAt: string, over = {}) => ({ type: 'DECIDED', channel: 'CALL', createdAt: new Date('2026-12-16T17:00:00Z'), summary: 'will call', metadata: { move: 'CALL', requested: true, callAt }, ...over });
// The clock there, not a UTC time: British Columbia's winter offset depends on the age of the timezone data.
const inVancouver = (at: Date) => at.toLocaleString('sv-SE', { timeZone: 'America/Vancouver' });
const FRIDAY = '2026-12-18T22:00:00.000Z';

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
  leadUpdate.mockResolvedValue({ count: 1 });
  guessFind.mockResolvedValue(null);
  callFind.mockResolvedValue(null);
  getSettings.mockResolvedValue(callsOn());
  leadFind.mockImplementation(async () => testLead());
  findNewReplies.mockImplementation(async () => [wrote('Please call me now.')]);
  classifyReply.mockResolvedValue({ category: 'other', summary: 'Wants a call', answer: null, confident: false });
});

describe('"call me now"', () => {
  it('the live case: the timezone is worked out from the area code, saved, shown in the history, and the call is due now', async () => {
    says(call());
    expect(await processEnrollment('e1', NOW)).toEqual({ outcome: 'reply', detail: 'call_next' });
    expect(leadUpdate.mock.calls.map((c) => c[0].data)).toEqual(expect.arrayContaining([{ timezone: 'America/Vancouver' }, { country: 'Canada' }]));
    expect(logEvent.mock.calls.find((c) => c[1] === 'DETAILS_FOUND')![2]).toContain("America/Vancouver, country Canada (from the phone number's area code)");
    expect(updates()).toMatchObject({ nextActionType: 'CALL', nextActionAt: NOW });
    expect(sendAsOwner).not.toHaveBeenCalled();
    const told = create.mock.calls[0][0].messages[1].content;
    expect(told).toContain('ending in 1294');
    expect(told).not.toContain('Missing before');
  });
  it('in the evening: the call waits for the morning, and the note says so when an email may go out', async () => {
    getSettings.mockResolvedValue(callsOn({ quietEnd: '23:30' }));
    says(call());
    await processEnrollment('e1', NIGHT); // after hours in Vancouver
    expect(inVancouver(updates().nextActionAt)).toBe('2026-12-17 09:30:00');
    expect(sendAsOwner.mock.calls[0][2].bodyText).toMatch(/next time I can call is Thursday.*17.*9:30.*ending in 1294/);
  });
  it('at a time they name: planned for that time on their clock, and confirmed', async () => {
    says(call({ call_at: '2026-12-18T14:00' }));
    await processEnrollment('e1', NOW);
    expect(inVancouver(updates().nextActionAt)).toBe('2026-12-18 14:00:00');
    expect(sendAsOwner.mock.calls[0][2].bodyText).toMatch(/I'll call you on Friday/);
    expect(logEvent.mock.calls.find((c) => c[1] === 'DECIDED')![3].metadata).toMatchObject({ requested: true, callAt: updates().nextActionAt.toISOString() });
  });
  it.each(['2026-12-10T14:00', 'Thursday', '2026-11-31T10:00'])('a time that cannot be right (%s) goes to a person, not to a wrong call', async (call_at) => {
    says(call({ call_at }));
    expect(await processEnrollment('e1', NOW)).toMatchObject({ detail: 'handover' });
    expect(runCallStep).not.toHaveBeenCalled();
  });
});

describe('a missing detail', () => {
  it('no number and none in the reply: the AI asks for it', async () => {
    leadFind.mockImplementation(async () => testLead({ phone: null, timezone: 'America/Vancouver' }));
    says(call());
    expect(await processEnrollment('e1', NOW)).toEqual({ outcome: 'reply', detail: 'auto_replied' });
    expect(sendAsOwner.mock.calls[0][2].bodyText).toContain('What number should I call?');
  });
  it('no number but it is in the reply: saved, its place worked out, and called', async () => {
    leadFind.mockImplementation(async () => testLead({ phone: null, timezone: 'America/Vancouver' }));
    findNewReplies.mockImplementation(async () => [wrote('Call me on (604) 555-0199 please')]);
    says(call({ lead_phone: '(604) 555-0199' }));
    expect(await processEnrollment('e1', NOW)).toMatchObject({ detail: 'call_next' });
    expect(leadUpdate.mock.calls.map((c) => c[0].data)).toContainEqual({ phone: '+16045550199' });
  });
  it('a number the model made up is never used', async () => {
    leadFind.mockImplementation(async () => testLead({ phone: null, timezone: 'America/Vancouver' }));
    says(call({ lead_phone: '604 555 0123' }));
    await processEnrollment('e1', NOW);
    expect(leadUpdate.mock.calls.map((c) => JSON.stringify(c[0].data)).join()).not.toContain('5550123');
  });
  it('a different number than the saved one: the owner confirms first', async () => {
    findNewReplies.mockImplementation(async () => [wrote('Call me on 604 555 0199 instead')]);
    says(call({ lead_phone: '604 555 0199' }));
    expect(await processEnrollment('e1', NOW)).toMatchObject({ detail: 'handover' });
    expect(notify.mock.calls[0][0].message).toContain('+16045550199');
  });
  it('the place is in the reply: the timezone is saved and the call goes ahead', async () => {
    leadFind.mockImplementation(async () => testLead({ phone: '+61412345678', country: 'Australia' }));
    says(call({ lead_time_zone: 'Australia/Perth', call_at: '2026-12-18T10:00' }));
    await processEnrollment('e1', NOW);
    expect(updates().nextActionAt.toISOString()).toBe('2026-12-18T02:00:00.000Z');
  });
  it('a timezone a person entered is not replaced', async () => {
    leadFind.mockImplementation(async () => testLead({ timezone: 'America/Toronto' }));
    says(call({ lead_time_zone: 'America/Vancouver' }));
    await processEnrollment('e1', NOW);
    expect(leadUpdate.mock.calls.map((c) => c[0].data)).not.toContainEqual({ timezone: 'America/Vancouver' });
  });
  it('an address the tables do not know goes to the model, and only a sure answer counts', async () => {
    leadFind.mockImplementation(async () => testLead({ phone: '+61412345678', country: 'Australia', city: 'Perth', state: null }));
    create.mockResolvedValueOnce({ usage: {}, choices: [{ message: { content: JSON.stringify({ place: 'Perth', time_zone: 'Australia/Perth', sure: true }) } }] });
    create.mockResolvedValueOnce({ usage: {}, choices: [{ message: { content: JSON.stringify(call()) } }] });
    await processEnrollment('e1', NOW);
    expect(leadUpdate.mock.calls.map((c) => c[0].data)).toContainEqual({ timezone: 'Australia/Perth' });
  });
});

describe('a call that was promised', () => {
  const waiting = (over = {}) => enrollment({ nextActionType: 'CALL', nextActionAt: new Date(FRIDAY), ...over });
  beforeEach(() => {
    enrollmentFind.mockImplementation(async () => waiting());
    eventFind.mockResolvedValue([promised(FRIDAY)]);
  });
  it('keeps its time when the lead only says thanks', async () => {
    findNewReplies.mockImplementation(async () => [wrote('Perfect, thanks!')]);
    says(reply({ message: 'Talk to you then!' }));
    expect(await processEnrollment('e1', NOW)).toMatchObject({ detail: 'auto_replied' });
    expect(updates().nextActionAt.toISOString()).toBe(FRIDAY);
    expect(create.mock.calls[0][0].messages[1].content).toMatch(/already planned for Friday/);
  });
  it('is dropped when they call it off', async () => {
    says(reply({ message: 'No problem.', cancel_call: true }));
    await processEnrollment('e1', NOW);
    expect(updates().nextActionType).toBe('EMAIL');
    expect(logEvent.mock.calls.some((c) => c[3]?.metadata?.cancelsCall)).toBe(true);
  });
  it('is not undone by an automatic away message', async () => {
    classifyReply.mockResolvedValue({ category: 'out_of_office', summary: 'Away', answer: null, confident: true });
    await processEnrollment('e1', NOW);
    expect(updates()).not.toHaveProperty('nextActionAt');
  });
  it('is placed when due although the plan has an email there, without thinking again', async () => {
    findNewReplies.mockResolvedValue([]);
    await processEnrollment('e1', new Date(FRIDAY));
    const args = runCallStep.mock.calls[0];
    expect(args[3][args[4]].channel).toBe('CALL');
    expect(args[6]).toBe(true);
    expect(create).not.toHaveBeenCalled();
  });
  it('is not placed twice: once it reached the phone the plan goes on', async () => {
    findNewReplies.mockResolvedValue([]);
    callFind.mockResolvedValue({ id: 'c1' });
    says({ thinking: 'x', move: 'EMAIL', focus: '', wait_days: 0 });
    await processEnrollment('e1', new Date(FRIDAY));
    expect(runCallStep).not.toHaveBeenCalled();
  });
});

describe('where a number or address is', () => {
  it.each([
    ['+1 236 234 1294', 'America/Vancouver'], ['4165550123', 'America/Toronto'], ['+1 (403) 555-0123', 'America/Edmonton'],
    ['+19155550123', 'America/Denver'], ['+12125550123', 'America/New_York'],
  ])('%s is in %s', (n, zone) => expect(placeFromPhone(n)?.zone).toBe(zone));
  it.each(['+442071234567', '+918012345678', '+18005550123', '+18675550123', '12345', ''])('%s gives no timezone', (n) => expect(placeFromPhone(n)?.zone ?? null).toBeNull());
  it('reads a province, a state and a Canadian postal code, and the address beats the area code', () => {
    expect(placeFromAddress({ state: 'Ontario', phone: '+12362341294', northAmerica: true })?.zone).toBe('America/Toronto');
    expect(placeFromAddress({ zipCode: 'V6B 1A1', northAmerica: false })?.zone).toBe('America/Vancouver');
    expect(placeFromAddress({ state: 'TX', phone: '+19155550123', northAmerica: true })?.zone).toBe('America/Denver');
    expect(placeFromAddress({ state: 'WA', northAmerica: false })).toBeNull(); // Western Australia
  });
  it('every area code belongs to one region, and every timezone is real', () => {
    for (let a = 200; a < 1000; a++) {
      const zone = placeFromPhone(`+1${a}5550123`)?.zone;
      if (zone) expect(validRegionZone(zone)).toBe(zone);
    }
    const src = require('fs').readFileSync(require.resolve('../../src/modules/ai-rep/voice/zones'), 'utf8') as string;
    const codes = [...src.matchAll(/'((?:\d{3} ?)+)'/g)].flatMap((m) => m[1].trim().split(' ')).filter((c) => c.length === 3);
    const lists = codes.filter((c, i) => codes.indexOf(c) !== i);
    expect([...new Set(lists)].sort()).toEqual(['219', '270', '364', '423', '448', '850', '865', '915']); // only the second-zone overrides repeat
  });
});
