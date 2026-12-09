const leadFindFirst = jest.fn();
const enrFindFirst = jest.fn();
const enrUpdateMany = jest.fn();
const eventCreate = jest.fn();
const getSettingsMock = jest.fn();
const updateSettingsMock = jest.fn();
const settingsUpdate = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findFirst: (...a: unknown[]) => leadFindFirst(...a), findMany: jest.fn().mockResolvedValue([]) },
    aiRepEnrollment: {
      findFirst: (...a: unknown[]) => enrFindFirst(...a),
      findMany: jest.fn().mockResolvedValue([]),
      updateMany: (...a: unknown[]) => enrUpdateMany(...a),
    },
    aiRepEvent: { create: (...a: unknown[]) => eventCreate(...a) },
    aiRepSettings: { update: (...a: unknown[]) => settingsUpdate(...a) },
  },
}));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/ai-rep.events', () => ({ logEvent: jest.fn() }));
jest.mock('../../src/modules/ai-rep/ai-rep.writer', () => ({ sendAsOwner: jest.fn() }));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => {
  const actual = jest.requireActual('../../src/modules/ai-rep/ai-rep.settings');
  return {
    knowledgeMissing: actual.knowledgeMissing,
    knowledgeReady: actual.knowledgeReady,
    suggestedProducts: jest.fn().mockResolvedValue([{ name: 'Roof repair' }]),
    getSettings: (...a: unknown[]) => getSettingsMock(...a),
    updateSettings: (...a: unknown[]) => updateSettingsMock(...a),
  };
});

import { aiRepController } from '../../src/modules/ai-rep/ai-rep.controller';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

function makeReq(opts: { tenantId?: string; admin?: boolean; body?: any; query?: any; params?: any; hasFullAccess?: boolean } = {}) {
  const tenantId = opts.tenantId ?? 'tenant-a';
  return {
    body: opts.body ?? {},
    query: opts.query ?? {},
    params: opts.params ?? {},
    context: { tenantId },
    tenant: { id: tenantId, settings: { enabledModules: ['ai-assistant'] } },
    permissions: ['sales_assistant.view'],
    dataAccess: { hasFullAccess: opts.hasFullAccess ?? false, canAccessAllLeads: false, employeeId: 'emp-1' },
    employee: { id: 'emp-1', role: { isSystemRole: Boolean(opts.admin), name: opts.admin ? 'Admin' : 'Sales' } },
    user: { userId: 'user-1' },
  } as any;
}

async function call(handler: any, req: any) {
  const json = jest.fn();
  const next = jest.fn();
  handler(req, { json } as any, next);
  await new Promise((r) => setImmediate(r));
  return { json, next, error: next.mock.calls[0]?.[0] };
}

beforeEach(() => {
  jest.clearAllMocks();
  getSettingsMock.mockResolvedValue({ enabled: false, knowledge: { products: [] } });
});

describe('validation', () => {
  it('rejects an empty or oversized enrol list and unknown keys', async () => {
    expect((await call(aiRepController.enroll, makeReq({ body: { leadIds: [] } }))).error?.statusCode).toBe(400);
    const tooMany = Array.from({ length: 201 }, () => UUID_A);
    expect((await call(aiRepController.enroll, makeReq({ body: { leadIds: tooMany } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.enroll, makeReq({ body: { leadIds: ['not-a-uuid'] } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.enroll, makeReq({ body: { leadIds: [UUID_A], tenantId: 'x' } }))).error?.statusCode).toBe(400);
  });

  it('rejects bad list filters, bad ids and bad approve edits', async () => {
    expect((await call(aiRepController.list, makeReq({ query: { status: 'NOPE' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.list, makeReq({ query: { limit: '500' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.list, makeReq({ query: { leadIds: 'not-a-uuid' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.pause, makeReq({ params: { id: 'abc' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.forLead, makeReq({ params: { leadId: 'abc' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.approve, makeReq({ params: { id: UUID_A }, body: { subject: '' } }))).error?.statusCode).toBe(400);
    expect((await call(aiRepController.approve, makeReq({ params: { id: UUID_A }, body: { extra: 1 } }))).error?.statusCode).toBe(400);
  });

  it('an enrol with everything switched off answers per lead, not with an error', async () => {
    const { json, error } = await call(aiRepController.enroll, makeReq({ body: { leadIds: [UUID_A] } }));
    expect(error).toBeUndefined();
    expect(json).toHaveBeenCalledWith({ success: true, data: { results: [{ leadId: UUID_A, enrolled: false, reason: 'AI Sales Rep is switched off' }] } });
  });
});

describe('admin-only routes', () => {
  it.each([['updateSettings'], ['pauseAll'], ['resumeAll']])('%s is forbidden for a non-admin', async (name) => {
    const { error } = await call((aiRepController as any)[name], makeReq({ admin: false, body: { enabled: true } }));
    expect(error?.statusCode).toBe(403);
    expect(updateSettingsMock).not.toHaveBeenCalled();
    expect(settingsUpdate).not.toHaveBeenCalled();
  });

  it('an admin can save settings and pause everything', async () => {
    updateSettingsMock.mockResolvedValue({ enabled: false, knowledge: {} });
    const saved = await call(aiRepController.updateSettings, makeReq({ admin: true, body: { emailSteps: 3 } }));
    expect(saved.error).toBeUndefined();
    expect(updateSettingsMock).toHaveBeenCalledWith('tenant-a', 'user-1', { emailSteps: 3 });

    settingsUpdate.mockResolvedValue({});
    const paused = await call(aiRepController.pauseAll, makeReq({ admin: true }));
    expect(paused.error).toBeUndefined();
    expect(settingsUpdate).toHaveBeenCalledWith({ where: { tenantId: 'tenant-a' }, data: { paused: true, updatedByUserId: 'user-1' } });
  });

  it('any user can read settings, with suggested products while knowledge has none', async () => {
    const { json, error } = await call(aiRepController.getSettings, makeReq());
    expect(error).toBeUndefined();
    const data = json.mock.calls[0][0].data;
    expect(data.knowledgeReady).toBe(false);
    expect(data.suggestedProducts).toEqual([{ name: 'Roof repair' }]);
  });
});

describe('tenant isolation', () => {
  // The database only knows tenant A's enrollment.
  const db = (where: any) => (where.tenantId === 'tenant-a' && where.id === UUID_A ? { id: UUID_A, tenantId: 'tenant-a', leadId: UUID_B, status: 'ACTIVE' } : null);

  beforeEach(() => {
    enrFindFirst.mockImplementation(async ({ where }: any) => db(where));
  });

  it.each([['pause'], ['resume'], ['stop'], ['takeover'], ['approve']])('tenant B cannot %s tenant A\'s enrollment', async (name) => {
    const { error } = await call((aiRepController as any)[name], makeReq({ tenantId: 'tenant-b', admin: true, params: { id: UUID_A } }));
    expect(error?.statusCode).toBe(404);
    expect(enrFindFirst).toHaveBeenCalledWith({ where: { id: UUID_A, tenantId: 'tenant-b' } });
    expect(enrUpdateMany).not.toHaveBeenCalled();
  });

  it('tenant B cannot read tenant A\'s lead enrollment', async () => {
    leadFindFirst.mockImplementation(async ({ where }: any) => (where.tenantId === 'tenant-a' ? { id: UUID_B } : null));
    const { error } = await call(aiRepController.forLead, makeReq({ tenantId: 'tenant-b', admin: true, params: { leadId: UUID_B } }));
    expect(error?.statusCode).toBe(404);
  });

  it('a request without tenant context is refused', async () => {
    const req = makeReq();
    req.context = {};
    const { error } = await call(aiRepController.overview, req);
    expect(error?.statusCode).toBe(403);
  });
});
