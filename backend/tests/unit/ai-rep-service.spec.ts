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
const busHandlers: Record<string, (e: any) => Promise<void>> = {};

const queryRaw = jest.fn();
jest.mock('../../src/config/database', () => ({
  prisma: {
    $queryRaw: (...a: unknown[]) => queryRaw(...a),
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

describe('aiRepService.enroll', () => {
  it('enrols a lead with the assigned employee as owner and logs ENROLLED', async () => {
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r).toEqual([{ leadId: 'l1', enrolled: true, enrollmentId: 'e1' }]);
    expect(enrCreate.mock.calls[0][0].data).toMatchObject({
      tenantId: 't1', leadId: 'l1', ownerUserId: 'u-owner', ownerEmployeeId: 'emp1', status: 'ACTIVE', step: 0, enrolledByUserId: 'u-admin',
    });
    expect(logEvent).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' }), 'ENROLLED', expect.any(String), expect.anything());
  });

  it('uses the enrolling user as owner for an unassigned lead', async () => {
    leadFindMany.mockResolvedValue([lead({ assignedTo: null })]);
    await aiRepService.enroll('t1', ['l1'], actor);
    expect(enrCreate.mock.calls[0][0].data).toMatchObject({ ownerUserId: 'u-admin', ownerEmployeeId: 'emp-admin' });
  });

  it('skips an unassigned lead for auto-assign with "Lead has no owner"', async () => {
    leadFindMany.mockResolvedValue([lead({ assignedTo: null })]);
    const r = await aiRepService.enroll('t1', ['l1'], { userId: null, system: true });
    expect(r[0]).toEqual({ leadId: 'l1', enrolled: false, reason: 'Lead has no owner' });
    expect(enrCreate).not.toHaveBeenCalled();
  });

  it('skips everything when the feature is off', async () => {
    getSettings.mockResolvedValue({ ...READY, enabled: false });
    const r = await aiRepService.enroll('t1', ['l1', 'l2'], actor);
    expect(r.every((x) => !x.enrolled && /switched off/.test(x.reason!))).toBe(true);
    expect(leadFindMany).not.toHaveBeenCalled();
  });

  it('skips everything when the knowledge is not ready', async () => {
    getSettings.mockResolvedValue({ ...READY, knowledge: { pitch: '', callToAction: '', products: [] } });
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r[0].reason).toMatch(/knowledge is not ready/i);
  });

  it.each([
    ['not found', [], 'Lead not found'],
    ['no email', [lead({ email: ' ' })], 'Lead has no email address'],
    ['do not contact', [lead({ doNotContact: true })], 'Lead is marked do not contact'],
    ['closed status', [lead({ status: 'LOST' })], 'Lead status is LOST'],
  ])('skips a lead that is %s', async (_n, rows, reason) => {
    leadFindMany.mockResolvedValue(rows);
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r[0]).toEqual({ leadId: 'l1', enrolled: false, reason });
  });

  it('skips a lead already enrolled and still open', async () => {
    enrFindMany.mockResolvedValue([{ id: 'e0', leadId: 'l1', status: 'ACTIVE', outcome: null }]);
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r[0]).toEqual({ leadId: 'l1', enrolled: false, reason: 'Already enrolled' });
  });

  it('resets a stopped enrollment (step 0, new startedAt)', async () => {
    enrFindMany.mockResolvedValue([{ id: 'e0', leadId: 'l1', status: 'STOPPED', outcome: 'NOT_INTERESTED' }]);
    enrFindFirst.mockResolvedValue({ id: 'e0', tenantId: 't1', leadId: 'l1', ownerUserId: 'u-owner' });
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r[0]).toEqual({ leadId: 'l1', enrolled: true, enrollmentId: 'e0' });
    const call = enrUpdateMany.mock.calls[0][0];
    expect(call.where).toMatchObject({ id: 'e0', tenantId: 't1' });
    expect(call.data).toMatchObject({ status: 'ACTIVE', step: 0, outcome: null, stopReason: null, endedAt: null });
    expect(call.data.startedAt).toBeInstanceOf(Date);
    expect(enrCreate).not.toHaveBeenCalled();
  });

  it('re-enrols a completed enrollment', async () => {
    enrFindMany.mockResolvedValue([{ id: 'e0', leadId: 'l1', status: 'COMPLETED', outcome: 'NO_RESPONSE' }]);
    enrFindFirst.mockResolvedValue({ id: 'e0', tenantId: 't1', leadId: 'l1', ownerUserId: 'u-owner' });
    expect((await aiRepService.enroll('t1', ['l1'], actor))[0].enrolled).toBe(true);
  });

  it('never re-enrols a lead that opted out', async () => {
    enrFindMany.mockResolvedValue([{ id: 'e0', leadId: 'l1', status: 'STOPPED', outcome: 'OPTED_OUT' }]);
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r[0].enrolled).toBe(false);
    expect(enrUpdateMany).not.toHaveBeenCalled();
  });

  it('treats a unique-key race as already enrolled', async () => {
    enrCreate.mockRejectedValue(Object.assign(new Error('dup'), { code: 'P2002' }));
    const r = await aiRepService.enroll('t1', ['l1'], actor);
    expect(r[0].reason).toBe('Already enrolled');
  });

  it('filters leads by the access where clause and the tenant', async () => {
    const leadWhere = { assignedToId: 'emp9' };
    await aiRepService.enroll('t1', ['l1'], { userId: 'u9', leadWhere });
    expect(JSON.stringify(leadFindMany.mock.calls[0][0].where)).toContain('"tenantId":"t1"');
    expect(JSON.stringify(leadFindMany.mock.calls[0][0].where)).toContain('"assignedToId":"emp9"');
    leadFindMany.mockResolvedValue([]);
    expect((await aiRepService.enroll('t1', ['l1'], { userId: 'u9', leadWhere }))[0].reason).toBe('Lead not found');
  });

  it('validates the batch size', async () => {
    await expect(aiRepService.enroll('t1', [], actor)).rejects.toThrow();
    await expect(aiRepService.enroll('t1', Array.from({ length: 201 }, (_, i) => `l${i}`), actor)).rejects.toThrow();
  });
});

describe('aiRepService actions', () => {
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

  it('approve sends the draft through the guard, then schedules the next step', async () => {
    const r = await aiRepService.approve('t1', 'e1', { subject: 'Edited' }, actor);
    expect(guardCheck).toHaveBeenCalled();
    expect(sendAsOwner).toHaveBeenCalledWith(expect.anything(), expect.anything(), { subject: 'Edited', bodyText: 'Body' });
    expect(r.status).toBe('ACTIVE');
    expect(r.step).toBe(1);
    const types = logEvent.mock.calls.map((c) => c[1]);
    expect(types).toEqual(['DRAFT_APPROVED', 'EMAIL_SENT']);
  });

  it('approve does not send when the guard says not now, and frees the lease', async () => {
    guardCheck.mockResolvedValue({ ok: false, retryAt: new Date() });
    await expect(aiRepService.approve('t1', 'e1', undefined, actor)).rejects.toThrow(/try again later/i);
    expect(sendAsOwner).not.toHaveBeenCalled();
    expect(enrUpdateMany.mock.calls.some((c) => c[0].data.leaseUntil === null)).toBe(true);
  });

  it('approve refuses when there is no draft', async () => {
    enrFindFirst.mockResolvedValue({ ...pending, pendingDraft: null });
    await expect(aiRepService.approve('t1', 'e1', undefined, actor)).rejects.toThrow(/no draft/i);
  });

  it('approve refuses when another worker holds the row', async () => {
    enrUpdateMany.mockResolvedValueOnce({ count: 0 });
    await expect(aiRepService.approve('t1', 'e1', undefined, actor)).rejects.toThrow(/being processed/i);
    expect(sendAsOwner).not.toHaveBeenCalled();
  });

  it('a person approving a reply draft sends it without adding a step', async () => {
    enrFindFirst.mockResolvedValue({ ...pending, status: 'WAITING_HUMAN', step: 2, pendingDraft: { subject: 'Re', bodyText: 'Answer', kind: 'REPLY' } });
    const r = await aiRepService.approve('t1', 'e1', undefined, actor);
    expect(r.step).toBe(2);
    expect(r.status).toBe('ACTIVE');
    expect(logEvent.mock.calls.map((c) => c[1])).toEqual(['DRAFT_APPROVED', 'AUTO_REPLIED']);
  });

  it('pause, resume, stop and takeover change the status and log the event', async () => {
    enrFindFirst.mockResolvedValue({ ...pending, status: 'ACTIVE', pendingDraft: null });
    expect((await aiRepService.pause('t1', 'e1', actor)).status).toBe('PAUSED');
    expect(logEvent.mock.calls.at(-1)![1]).toBe('PAUSED');

    enrFindFirst.mockResolvedValue({ ...pending, status: 'PAUSED', pendingDraft: null });
    expect((await aiRepService.resume('t1', 'e1', actor)).status).toBe('ACTIVE');

    enrFindFirst.mockResolvedValue({ ...pending, status: 'PAUSED' });
    expect((await aiRepService.resume('t1', 'e1', actor)).status).toBe('PENDING_APPROVAL');

    enrFindFirst.mockResolvedValue({ ...pending, status: 'ACTIVE' });
    const stopped = await aiRepService.stop('t1', 'e1', actor);
    expect(stopped.status).toBe('STOPPED');

    enrFindFirst.mockResolvedValue({ ...pending, status: 'ACTIVE' });
    const taken = await aiRepService.takeover('t1', 'e1', actor);
    expect(taken.outcome).toBe('TAKEN_OVER');
    expect(logEvent.mock.calls.at(-1)![1]).toBe('TAKEN_OVER');
  });

  describe('resume follows the owner the lead has now', () => {
    const paused = { ...pending, status: 'PAUSED', pendingDraft: null, outcome: null, ownerUserId: 'u-old', ownerEmployeeId: 'emp-old' };

    it('a lead given to somebody else is worked from the new owner', async () => {
      enrFindFirst.mockResolvedValue({ ...paused });
      leadFindFirst.mockResolvedValue({ id: 'l1', assignedTo: { id: 'emp-new', userId: 'u-new' } });
      const r = await aiRepService.resume('t1', 'e1', actor);
      expect(r).toMatchObject({ status: 'ACTIVE', ownerUserId: 'u-new', ownerEmployeeId: 'emp-new' });
      expect(enrUpdateMany.mock.calls.at(-1)![0].data).toMatchObject({ ownerUserId: 'u-new', ownerEmployeeId: 'emp-new' });
      expect(leadFindFirst.mock.calls.at(-1)![0].where).toEqual({ id: paused.leadId, tenantId: 't1' });
      expect(logEvent.mock.calls.at(-1)![2]).toMatch(/new owner/);
    });

    it.each([
      ['the same owner', { assignedTo: { id: 'emp-old', userId: 'u-old' } }],
      ['no owner', { assignedTo: null }],
      ['a deleted lead', null],
    ])('%s: the owner stays as it was', async (_name, lead) => {
      enrFindFirst.mockResolvedValue({ ...paused });
      leadFindFirst.mockResolvedValue(lead);
      const r = await aiRepService.resume('t1', 'e1', actor);
      expect(r).toMatchObject({ status: 'ACTIVE', ownerUserId: 'u-old', ownerEmployeeId: 'emp-old' });
      expect(enrUpdateMany.mock.calls.at(-1)![0].data).not.toHaveProperty('ownerUserId');
    });

    it('a draft written in the first owner\'s name keeps that owner', async () => {
      enrFindFirst.mockResolvedValue({ ...paused, pendingDraft: { subject: 'Hi', bodyText: 'x', kind: 'STEP' } });
      leadFindFirst.mockResolvedValue({ id: 'l1', assignedTo: { id: 'emp-new', userId: 'u-new' } });
      expect(await aiRepService.resume('t1', 'e1', actor)).toMatchObject({ status: 'PENDING_APPROVAL', ownerUserId: 'u-old' });
    });
  });

  it('refuses invalid transitions', async () => {
    enrFindFirst.mockResolvedValue({ ...pending, status: 'STOPPED' });
    await expect(aiRepService.pause('t1', 'e1', actor)).rejects.toThrow();
    await expect(aiRepService.stop('t1', 'e1', actor)).rejects.toThrow();
    enrFindFirst.mockResolvedValue({ ...pending, status: 'ACTIVE' });
    await expect(aiRepService.resume('t1', 'e1', actor)).rejects.toThrow();
  });

  it('is tenant scoped and hides enrollments for leads the user cannot access', async () => {
    enrFindFirst.mockResolvedValue({ ...pending, status: 'ACTIVE' });
    leadFindFirst.mockResolvedValue(null);
    await expect(aiRepService.pause('t1', 'e1', { userId: 'u9', leadWhere: { assignedToId: 'emp9' } })).rejects.toThrow(/not found/i);
    expect(enrFindFirst.mock.calls[0][0].where).toEqual({ id: 'e1', tenantId: 't1' });
    enrFindFirst.mockResolvedValue(null);
    await expect(aiRepService.stop('t2', 'e1', actor)).rejects.toThrow(/not found/i);
  });

  it('pauseAll and resumeAll flip the global switch for the tenant', async () => {
    await aiRepService.pauseAll('t1', 'u-admin');
    expect(settingsUpdate).toHaveBeenLastCalledWith({ where: { tenantId: 't1' }, data: { paused: true, updatedByUserId: 'u-admin' } });
    await aiRepService.resumeAll('t1', 'u-admin');
    expect(settingsUpdate).toHaveBeenLastCalledWith({ where: { tenantId: 't1' }, data: { paused: false, updatedByUserId: 'u-admin' } });
  });
});

describe('aiRepService reads', () => {
  it('overview restricts to accessible leads for non-admin users (the lead ids travel as one array value, never an IN list)', async () => {
    enrFindMany.mockResolvedValue([{ leadId: 'l1' }, { leadId: 'l2' }]);
    leadFindMany.mockResolvedValue([{ id: 'l1' }]);
    queryRaw.mockImplementation(async (query: { sql?: string; strings?: string[]; values?: unknown[] }) => {
      const text = (query.strings ?? [query.sql ?? '']).join('?');
      if (/GROUP BY "status"/.test(text)) return [{ status: 'ACTIVE', n: BigInt(3) }];
      if (/COUNT\(\*\)/.test(text)) return [{ n: BigInt(2) }];
      return [];
    });
    const o = await aiRepService.overview('t1', { userId: 'u9', leadWhere: { assignedToId: 'emp9' } });
    expect(o.counts).toEqual({ ACTIVE: 3 });
    expect(o.emailsSentToday).toBe(2);
    expect(o.latestEvents).toEqual([]);
    // every scoped query carries the visible lead ids as a single array value
    const arrays = queryRaw.mock.calls.map((c) => (c[0].values as unknown[]).find((v) => Array.isArray(v) && v[0] === 'l1'));
    expect(arrays.length).toBeGreaterThanOrEqual(7);
    expect(arrays.every((v) => Array.isArray(v) && v.length === 1)).toBe(true);
    expect(enrGroupBy).not.toHaveBeenCalled();
  });

  it('list pages with a cursor and attaches lead names', async () => {
    enrFindMany.mockResolvedValue([
      { id: 'e1', leadId: 'l1', status: 'ACTIVE' },
      { id: 'e2', leadId: 'l2', status: 'ACTIVE' },
    ]);
    leadFindMany.mockResolvedValue([{ id: 'l1', firstName: 'Ada', lastName: 'L', companyName: 'Acme', email: 'a@acme.com' }]);
    const r = await aiRepService.list('t1', { limit: 1, status: 'ACTIVE' }, actor);
    expect(r.items).toHaveLength(1);
    expect(r.items[0].lead).toMatchObject({ name: 'Ada L', companyName: 'Acme' });
    expect(r.nextCursor).toBe('e1');
    expect(enrFindMany.mock.calls[0][0].where).toEqual({ tenantId: 't1', status: 'ACTIVE' });
  });

  it('list can be limited to some leads, still inside the caller\'s visible leads', async () => {
    enrFindMany.mockResolvedValue([]);
    leadFindMany.mockResolvedValue([]);
    await aiRepService.list('t1', { leadIds: ['l1', 'l2'] }, actor);
    expect(enrFindMany.mock.calls[0][0].where).toEqual({ tenantId: 't1', leadId: { in: ['l1', 'l2'] } });

    // A rep who sees some leads: the access condition is the lead query itself, and one query lists the page
    // (the matching lead ids are one array value, never an IN list of ids).
    enrFindMany.mockReset();
    leadFindMany.mockReset();
    queryRaw.mockReset();
    leadFindMany.mockResolvedValue([{ id: 'l1' }]);
    queryRaw.mockResolvedValue([{ id: 'e1' }]);
    enrFindMany.mockResolvedValue([{ id: 'e1', leadId: 'l1' }]);
    await aiRepService.list('t1', { leadIds: ['l1', 'l2'] }, { userId: 'u9', leadWhere: { assignedToId: 'emp9' } });
    expect(leadFindMany.mock.calls[0][0].where).toEqual({ AND: [{ tenantId: 't1' }, { assignedToId: 'emp9' }] });
    const sql = queryRaw.mock.calls[0][0];
    expect(sql.values).toEqual(expect.arrayContaining([['l1'], ['l1', 'l2']]));
  });

  it('forLead says how many emails the plan has (the lead card shows "1 of 4")', async () => {
    leadFindFirst.mockResolvedValue({ id: 'l1' });
    enrFindFirst.mockResolvedValue({ id: 'e1', tenantId: 't1', leadId: 'l1', step: 1 });
    eventFindMany.mockResolvedValue([]);
    expect((await aiRepService.forLead('t1', 'l1', actor)).enrollment).toMatchObject({ step: 1, emailSteps: 4 });
  });

  it('forLead returns null for no enrollment and hides inaccessible leads', async () => {
    leadFindFirst.mockResolvedValue({ id: 'l1' });
    enrFindFirst.mockResolvedValue(null);
    expect(await aiRepService.forLead('t1', 'l1', actor)).toEqual({ enrollment: null, events: [] });
    leadFindFirst.mockResolvedValue(null);
    await expect(aiRepService.forLead('t1', 'l1', actor)).rejects.toThrow(/not found/i);
  });
});

describe('auto-assign', () => {
  const fire = () => busHandlers['lead.created']({ tenantId: 't1', leadId: 'l1', leadName: 'Ada' });

  beforeEach(() => {
    aiRepService.initializeAutomation();
  });

  it('listens to lead.created', () => {
    expect(typeof busHandlers['lead.created']).toBe('function');
  });

  it('does nothing when the feature is off or auto-assign is off, and creates no settings row', async () => {
    settingsFindUnique.mockResolvedValue(null);
    await fire();
    settingsFindUnique.mockResolvedValue({ enabled: true, autoAssignNewLeads: false });
    await fire();
    settingsFindUnique.mockResolvedValue({ enabled: false, autoAssignNewLeads: true });
    await fire();
    expect(enrCreate).not.toHaveBeenCalled();
    expect(getSettings).not.toHaveBeenCalled();
  });

  it('enrols the new lead when enabled and auto-assign is on', async () => {
    settingsFindUnique.mockResolvedValue({ enabled: true, autoAssignNewLeads: true });
    await fire();
    expect(enrCreate).toHaveBeenCalledTimes(1);
    expect(enrCreate.mock.calls[0][0].data).toMatchObject({ tenantId: 't1', leadId: 'l1', enrolledByUserId: null });
  });

  it('never throws into the event bus', async () => {
    settingsFindUnique.mockRejectedValue(new Error('db down'));
    await expect(fire()).resolves.toBeUndefined();
  });
});
