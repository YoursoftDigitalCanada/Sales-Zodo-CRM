const leadFindMany = jest.fn();
const leadFindFirst = jest.fn();
const leadUpdateMany = jest.fn();
const enrFindMany = jest.fn();
const enrFindFirst = jest.fn();
const enrCreate = jest.fn();
const enrUpdateMany = jest.fn();
const enrCount = jest.fn();
const enrGroupBy = jest.fn();
const eventFindMany = jest.fn();
const eventCount = jest.fn();
const employeeFindFirst = jest.fn();
const settingsFindUnique = jest.fn();
const settingsUpdate = jest.fn();
const getSettings = jest.fn();
const guardCheck = jest.fn();
const sendAsOwner = jest.fn();
const logEvent = jest.fn();
const queryRaw = jest.fn();
const busHandlers: Record<string, (e: any) => Promise<void>> = {};

jest.mock('../../src/config/database', () => ({
  prisma: {
    $queryRaw: (...a: unknown[]) => queryRaw(...a), // the enrollment search runs among enrolled leads in one query
    lead: {
      findMany: (...a: unknown[]) => leadFindMany(...a),
      findFirst: (...a: unknown[]) => leadFindFirst(...a),
      updateMany: (...a: unknown[]) => leadUpdateMany(...a),
    },
    aiRepEnrollment: {
      findMany: (...a: unknown[]) => enrFindMany(...a),
      findFirst: (...a: unknown[]) => enrFindFirst(...a),
      create: (...a: unknown[]) => enrCreate(...a),
      updateMany: (...a: unknown[]) => enrUpdateMany(...a),
      count: (...a: unknown[]) => enrCount(...a),
      groupBy: (...a: unknown[]) => enrGroupBy(...a),
    },
    aiRepEvent: { findMany: (...a: unknown[]) => eventFindMany(...a), count: (...a: unknown[]) => eventCount(...a) },
    employee: { findFirst: (...a: unknown[]) => employeeFindFirst(...a) },
    aiRepSettings: {
      findUnique: (...a: unknown[]) => settingsFindUnique(...a),
      update: (...a: unknown[]) => settingsUpdate(...a),
    },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: (name: string, fn: (e: any) => Promise<void>) => { busHandlers[name] = fn; } },
}));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.settings');
  return { knowledgeMissing: actual.knowledgeMissing, getSettings: (...a: unknown[]) => getSettings(...a) };
});
jest.mock('../../src/modules/ai-rep/ai-rep.guard', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.guard');
  return {
    addWorkingDays: actual.addWorkingDays,
    resolveTimeZone: async () => 'America/Toronto',
    check: (...a: unknown[]) => guardCheck(...a),
  };
});
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({ sendAsOwner: (...a: unknown[]) => sendAsOwner(...a) }));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: (...a: unknown[]) => logEvent(...a) }));

import { aiRepService } from '../../src/modules/ai-rep/ai-rep.service';

const READY = {
  enabled: true,
  paused: false,
  mode: 'APPROVE_FIRST',
  autoAssignNewLeads: true,
  emailSteps: 4,
  stepGapDays: [0, 3, 7, 12],
  quietStart: '09:00',
  quietEnd: '18:00',
  sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1,
  maxPerTenantPerDay: 100,
  allowPersonalEmails: false,
  knowledge: { pitch: 'We help', callToAction: 'a call', products: [{ name: 'CRM', description: 'd' }] },
};

const lead = (over: Record<string, unknown> = {}) => ({
  id: 'l1',
  firstName: 'Ada',
  lastName: 'Lovelace',
  companyName: 'Acme',
  email: 'ada@acme.com',
  status: 'NEW',
  doNotContact: false,
  assignedTo: { id: 'emp1', userId: 'u-owner' },
  ...over,
});

const actor = { userId: 'u-admin' };

beforeEach(() => {
  jest.resetAllMocks();
  getSettings.mockResolvedValue(READY);
  leadFindMany.mockResolvedValue([lead()]);
  enrFindMany.mockResolvedValue([]);
  enrCreate.mockImplementation(async ({ data }) => ({ id: 'e1', ...data }));
  enrUpdateMany.mockResolvedValue({ count: 1 });
  logEvent.mockResolvedValue({});
  employeeFindFirst.mockResolvedValue({ id: 'emp-admin' });
});

// ---------------------------------------------------------------------------
// QA Task 9: extra edge cases (mocked database). See also
// tests/integration/ai-rep-service.test.ts for the real-Postgres checks.
// ---------------------------------------------------------------------------

describe('QA: enroll edge cases', () => {
  it('feature off: no lead query, no write, every id skipped', async () => {
    getSettings.mockResolvedValue({ ...READY, enabled: false });
    const r = await aiRepService.enroll('t1', ['l1', 'l2'], actor);
    expect(r.map((x) => x.enrolled)).toEqual([false, false]);
    expect(leadFindMany).not.toHaveBeenCalled();
    expect(enrCreate).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
  });

  it('empty, null-ish and non-string ids are refused', async () => {
    await expect(aiRepService.enroll('t1', [], actor)).rejects.toThrow(/at least one/i);
    await expect(aiRepService.enroll('t1', ['', null as any, 5 as any], actor)).rejects.toThrow(/at least one/i);
  });

  it('exactly 200 distinct ids are accepted (duplicates do not count)', async () => {
    leadFindMany.mockResolvedValue([]);
    const ids = Array.from({ length: 200 }, (_, i) => `l${i}`);
    const r = await aiRepService.enroll('t1', [...ids, ...ids], actor);
    expect(r).toHaveLength(200);
  });

  it.each(['WON', 'LOST', 'DUPLICATE', 'UNQUALIFIED', 'OUT_OF_SERVICE_AREA'])('skips a lead with closed status %s', async (status) => {
    leadFindMany.mockResolvedValue([lead({ status })]);
    const [r] = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r).toMatchObject({ enrolled: false, reason: expect.stringContaining(status) });
    expect(enrCreate).not.toHaveBeenCalled();
  });

  it.each([null, '', '   '])('skips a lead with email %p', async (email) => {
    leadFindMany.mockResolvedValue([lead({ email })]);
    const [r] = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r).toMatchObject({ enrolled: false, reason: expect.stringMatching(/no email/i) });
  });

  it('skips a do-not-contact lead', async () => {
    leadFindMany.mockResolvedValue([lead({ doNotContact: true })]);
    const [r] = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r).toMatchObject({ enrolled: false, reason: expect.stringMatching(/do not contact/i) });
  });

  it.each(['NOT_INTERESTED', 'TAKEN_OVER', 'NO_RESPONSE', 'UNREACHABLE', null])(
    're-enrols a STOPPED lead whose outcome was %p (only OPTED_OUT is final)',
    async (outcome) => {
      enrFindMany.mockResolvedValue([{ id: 'e-old', tenantId: 't1', leadId: 'l1', status: 'STOPPED', outcome }]);
      enrFindFirst.mockResolvedValue({ id: 'e-old', tenantId: 't1', leadId: 'l1', status: 'ACTIVE', step: 0 });
      const [r] = await aiRepService.enroll('t1', ['l1'], actor);
      expect(r).toMatchObject({ enrolled: true, enrollmentId: 'e-old' });
      const call = enrUpdateMany.mock.calls[0][0];
      expect(call.where).toMatchObject({ id: 'e-old', tenantId: 't1' });
      expect(call.data).toMatchObject({ step: 0, outcome: null, status: 'ACTIVE' });
    },
  );

  it('system enrol (auto-assign / automation) never falls back to a person and never looks up an employee', async () => {
    leadFindMany.mockResolvedValue([lead({ assignedTo: null })]);
    const [r] = await aiRepService.enroll('t1', ['l1'], { userId: null, system: true });
    expect(r).toMatchObject({ enrolled: false, reason: 'Lead has no owner' });
    expect(employeeFindFirst).not.toHaveBeenCalled();
  });

  it('enrolling never sends anything by itself', async () => {
    await aiRepService.enroll('t1', ['l1'], actor);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(guardCheck).not.toHaveBeenCalled();
  });

  it('a non-unique database error is not swallowed', async () => {
    enrCreate.mockRejectedValue(Object.assign(new Error('db down'), { code: 'P1001' }));
    await expect(aiRepService.enroll('t1', ['l1'], actor)).rejects.toThrow('db down');
  });
});

describe('QA: pause / resume keep a hand-over with the person', () => {
  const base = {
    id: 'e1', tenantId: 't1', leadId: 'l1', ownerUserId: 'u-owner', ownerEmployeeId: 'emp1',
    step: 1, leaseUntil: null, nextActionAt: new Date(Date.now() - 60_000),
  };

  it('WAITING_HUMAN with a REPLY draft -> pause -> resume -> WAITING_HUMAN', async () => {
    enrFindFirst.mockResolvedValue({ ...base, status: 'PAUSED', outcome: null, pendingDraft: { subject: 'Re', bodyText: 'x', kind: 'REPLY' } });
    expect((await aiRepService.resume('t1', 'e1', actor)).status).toBe('WAITING_HUMAN');
  });

  it('WAITING_HUMAN after interested -> pause -> resume -> WAITING_HUMAN', async () => {
    enrFindFirst.mockResolvedValue({ ...base, status: 'PAUSED', outcome: 'INTERESTED', pendingDraft: null });
    expect((await aiRepService.resume('t1', 'e1', actor)).status).toBe('WAITING_HUMAN');
  });

  it('WAITING_HUMAN after wrong_person / other (no draft, no outcome) -> pause -> resume -> still WAITING_HUMAN', async () => {
    enrFindFirst.mockResolvedValue({ ...base, status: 'WAITING_HUMAN', outcome: null, pendingDraft: null });
    const paused = await aiRepService.pause('t1', 'e1', actor);
    expect(paused.status).toBe('PAUSED');
    enrFindFirst.mockResolvedValue({ ...paused });
    const resumed = await aiRepService.resume('t1', 'e1', actor);
    // The engine sends only from ACTIVE; resuming to ACTIVE would email a lead the AI handed to a person.
    expect(resumed.status).toBe('WAITING_HUMAN');
  });

  it('resume of an overdue ACTIVE lead makes it due now, not in the past', async () => {
    enrFindFirst.mockResolvedValue({ ...base, status: 'PAUSED', outcome: null, pendingDraft: null, nextActionAt: new Date('2020-01-01') });
    const r = await aiRepService.resume('t1', 'e1', actor);
    expect(r.status).toBe('ACTIVE');
    expect(r.nextActionAt!.getTime()).toBeGreaterThan(Date.now() - 5_000);
  });
});

describe('QA: approve edge cases', () => {
  const pending = {
    id: 'e1', tenantId: 't1', leadId: 'l1', status: 'PENDING_APPROVAL', ownerUserId: 'u-owner', ownerEmployeeId: 'emp1',
    step: 0, outcome: null, leaseUntil: null, nextActionAt: null,
    pendingDraft: { subject: 'Hi', bodyText: 'Body', kind: 'STEP' },
  };
  beforeEach(() => {
    enrFindFirst.mockResolvedValue({ ...pending });
    leadFindFirst.mockResolvedValue({ id: 'l1', firstName: 'Ada', lastName: null, companyName: 'Acme', email: 'ada@acme.com', timezone: null, doNotContact: false });
    guardCheck.mockResolvedValue({ ok: true });
    sendAsOwner.mockResolvedValue({ id: 'mail1' });
  });

  it('a blank edited subject or body is refused before anything is claimed or sent', async () => {
    await expect(aiRepService.approve('t1', 'e1', { subject: '   ' }, actor)).rejects.toThrow(/subject and a body/i);
    await expect(aiRepService.approve('t1', 'e1', { body: '' }, actor)).rejects.toThrow(/subject and a body/i);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(enrUpdateMany).not.toHaveBeenCalled();
  });

  it('a guard STOP block refuses with the reason and frees the lease', async () => {
    guardCheck.mockResolvedValue({ ok: false, block: 'STOP', reason: 'Lead is marked do not contact', outcome: 'OPTED_OUT' });
    await expect(aiRepService.approve('t1', 'e1', undefined, actor)).rejects.toThrow(/do not contact/i);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(enrUpdateMany.mock.calls.some((c) => c[0].data.leaseUntil === null)).toBe(true);
  });

  it('a send failure frees the lease and does not log EMAIL_SENT', async () => {
    sendAsOwner.mockRejectedValue(new Error('SMTP down'));
    await expect(aiRepService.approve('t1', 'e1', undefined, actor)).rejects.toThrow('SMTP down');
    expect(logEvent.mock.calls.map((c) => c[1])).not.toContain('EMAIL_SENT');
    expect(enrUpdateMany.mock.calls.at(-1)![0].data).toEqual({ leaseUntil: null });
  });

  it('approve refuses ACTIVE / PAUSED / STOPPED enrollments even if a draft is stored', async () => {
    for (const status of ['ACTIVE', 'PAUSED', 'STOPPED', 'COMPLETED']) {
      enrFindFirst.mockResolvedValue({ ...pending, status });
      await expect(aiRepService.approve('t1', 'e1', undefined, actor)).rejects.toThrow(/no draft/i);
    }
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('approve of another tenant enrollment is not found and touches nothing', async () => {
    enrFindFirst.mockResolvedValue(null);
    await expect(aiRepService.approve('t2', 'e1', undefined, actor)).rejects.toThrow(/not found/i);
    expect(enrFindFirst.mock.calls[0][0].where).toEqual({ id: 'e1', tenantId: 't2' });
    expect(enrUpdateMany).not.toHaveBeenCalled();
  });
});

describe('QA: list limits', () => {
  beforeEach(() => {
    enrFindMany.mockResolvedValue([]);
    leadFindMany.mockResolvedValue([]);
  });
  it.each([
    [undefined, 26],
    [0, 26],
    [-5, 2],
    [1.7, 2],
    [100, 101],
    [100000, 101],
    [Number.NaN, 26],
  ])('limit %p asks the database for %p rows', async (limit, take) => {
    await aiRepService.list('t1', { limit: limit as number }, actor);
    expect(enrFindMany.mock.calls.at(-1)![0].take).toBe(take);
  });

  it('a search with no matching lead returns nothing (not everything)', async () => {
    queryRaw.mockResolvedValueOnce([]);
    enrFindMany.mockClear();
    const r = await aiRepService.list('t1', { q: 'nobody' }, actor);
    expect(r.items).toEqual([]);
    expect(enrFindMany).not.toHaveBeenCalled(); // nothing matched in the query: no page is read
  });
});

describe('QA: auto-assign', () => {
  beforeAll(() => aiRepService.initializeAutomation());

  it('enrols with system=true and no user, and never with an access filter', async () => {
    settingsFindUnique.mockResolvedValue({ enabled: true, autoAssignNewLeads: true });
    await busHandlers['lead.created']({ tenantId: 't1', leadId: 'l1' });
    expect(leadFindMany.mock.calls[0][0].where).toEqual({ tenantId: 't1', id: { in: ['l1'] } });
    expect(enrCreate.mock.calls[0][0].data).toMatchObject({ enrolledByUserId: null, ownerUserId: 'u-owner' });
  });

  it('enabled=true but autoAssignNewLeads=false: nothing', async () => {
    settingsFindUnique.mockResolvedValue({ enabled: true, autoAssignNewLeads: false });
    await busHandlers['lead.created']({ tenantId: 't1', leadId: 'l1' });
    expect(getSettings).not.toHaveBeenCalled();
    expect(enrCreate).not.toHaveBeenCalled();
  });

  it('autoAssignNewLeads=true but feature off: nothing', async () => {
    settingsFindUnique.mockResolvedValue({ enabled: false, autoAssignNewLeads: true });
    await busHandlers['lead.created']({ tenantId: 't1', leadId: 'l1' });
    expect(enrCreate).not.toHaveBeenCalled();
  });
});
