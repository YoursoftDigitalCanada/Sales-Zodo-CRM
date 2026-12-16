/**
 * QA: AI Sales Rep, Phase 1 Task 10 (API) — routes, guards and controller edges.
 * The service and settings modules are mocked so this checks only what the API
 * layer does: which routes exist, which guards run, who counts as admin, which
 * actor/tenant is handed to the service, and input validation.
 */
const svc = {
  enroll: jest.fn(),
  approve: jest.fn(),
  pause: jest.fn(),
  resume: jest.fn(),
  stop: jest.fn(),
  takeover: jest.fn(),
  overview: jest.fn(),
  list: jest.fn(),
  forLead: jest.fn(),
  pauseAll: jest.fn(),
  resumeAll: jest.fn(),
};
const getSettingsMock = jest.fn();
const updateSettingsMock = jest.fn();
const suggestedProductsMock = jest.fn();

jest.mock('../../src/config/database', () => ({ prisma: {} }));
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/modules/ai-rep/ai-rep.service', () => ({ aiRepService: svc }));
jest.mock('../../src/modules/ai-rep/ai-rep.settings', () => ({
  getSettings: (...a: unknown[]) => getSettingsMock(...a),
  updateSettings: (...a: unknown[]) => updateSettingsMock(...a),
  suggestedProducts: (...a: unknown[]) => suggestedProductsMock(...a),
  knowledgeReady: (k: any) => Boolean(k?.pitch && k?.callToAction && k?.products?.length),
}));

import fs from 'fs';
import path from 'path';
import { aiRepController } from '../../src/modules/ai-rep/ai-rep.controller';
import { ROUTE_MODULE_MAP } from '../../src/common/constants/modules.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const UUID_A = '11111111-1111-4111-8111-111111111111';
const UUID_B = '22222222-2222-4222-8222-222222222222';

type Role = { isSystemRole: boolean; name: string };
const ROLES: Record<string, Role> = {
  owner: { isSystemRole: true, name: 'Owner' },
  admin: { isSystemRole: true, name: 'Admin' },
  fakeAdmin: { isSystemRole: false, name: 'Admin' }, // custom role that is merely called "Admin"
  manager: { isSystemRole: true, name: 'Manager' },
  sales: { isSystemRole: false, name: 'Sales' },
};

function makeReq(opts: { tenantId?: string; role?: Role; body?: any; query?: any; params?: any; modules?: string[]; hasFullAccess?: boolean } = {}) {
  const tenantId = opts.tenantId ?? 'tenant-a';
  return {
    body: opts.body,
    query: opts.query ?? {},
    params: opts.params ?? {},
    context: { tenantId },
    tenant: { id: tenantId, settings: { enabledModules: opts.modules ?? ['ai-assistant', 'leads'] } },
    permissions: ['sales_assistant.view'],
    dataAccess: { hasFullAccess: opts.hasFullAccess ?? false, canAccessAllLeads: false, employeeId: 'emp-1', allowedClientIds: [], allowedProjectIds: [] },
    employee: { id: 'emp-1', role: opts.role ?? ROLES.sales },
    user: { userId: 'user-1' },
  } as any;
}

async function call(handler: any, req: any) {
  const json = jest.fn();
  const next = jest.fn();
  handler(req, { json } as any, next);
  for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  return { json, next, error: next.mock.calls[0]?.[0], data: json.mock.calls[0]?.[0]?.data };
}

beforeEach(() => {
  jest.clearAllMocks();
  for (const fn of Object.values(svc)) fn.mockResolvedValue({ ok: true });
  getSettingsMock.mockResolvedValue({ enabled: false, knowledge: { products: [] } });
  updateSettingsMock.mockResolvedValue({ enabled: false, knowledge: {} });
  suggestedProductsMock.mockResolvedValue([]);
});

// ---------------------------------------------------------------------------
describe('routes and mounting', () => {
  // Load the real router with guards stubbed only enough to import.
  let router: any;
  beforeAll(() => {
    jest.isolateModules(() => {
      router = require('../../src/modules/ai-rep/ai-rep.routes').default;
    });
  });

  const expected: Array<[string, string]> = [
    ['get', '/settings'],
    ['put', '/settings'],
    ['get', '/overview'],
    ['get', '/enrollments'],
    ['post', '/enrollments'],
    ['get', '/leads/:leadId'],
    ['post', '/enrollments/:id/approve'],
    ['post', '/enrollments/:id/pause'],
    ['post', '/enrollments/:id/resume'],
    ['post', '/enrollments/:id/stop'],
    ['post', '/enrollments/:id/takeover'],
    ['post', '/pause-all'],
    ['post', '/resume-all'],
  ];

  it.each(expected)('%s %s exists', (method, routePath) => {
    const route = router.stack.find((l: any) => l.route?.path === routePath && l.route.methods?.[method]);
    expect(route).toBeDefined();
  });

  it('has no routes beyond the spec (nothing extra exposed)', () => {
    const routes = router.stack.filter((l: any) => l.route).map((l: any) => `${Object.keys(l.route.methods)[0]} ${l.route.path}`);
    // Phase 2 (calls) adds these; every one is covered in ai-rep-calls-api.spec.ts.
    const phase2 = ['get /calls', 'get /calls/connection', 'put /calls/connection', 'delete /calls/connection', 'post /calls/connection/test', 'get /calls/:id', 'get /calls/:id/recording', 'post /leads/:leadId/do-not-call'];
    // Phase 3 (WhatsApp and SMS) adds these; every one is covered in ai-rep-p3-api.db.test.ts.
    const phase3 = [
      'get /messaging/summary', 'get /messaging/connection', 'put /messaging/connection', 'delete /messaging/connection', 'post /messaging/connection/test',
      'get /messaging/templates', 'post /messaging/templates', 'put /messaging/templates/:id', 'delete /messaging/templates/:id',
      'post /messaging/test', 'get /messaging/overview', 'get /leads/:leadId/messaging', 'put /leads/:leadId/messaging-consent',
      'post /leads/:leadId/do-not-message', 'get /leads/:leadId/conversation', 'post /leads/:leadId/messages',
    ];
    // The channels work (Meta WhatsApp, one-click AI calling) adds these; every one is covered in ai-rep-channels-*.db.test.ts.
    const channels = [
      'get /calls/provisioning', 'post /calls/provisioning/enable', 'post /calls/provisioning/reconnect', 'delete /calls/provisioning',
      'put /calls/provisioning/twilio', 'delete /calls/provisioning/twilio', 'post /calls/provisioning/test-call', 'put /calls/provisioning/voice',
      'get /messaging/meta', 'put /messaging/meta', 'delete /messaging/meta', 'post /messaging/meta/test', 'post /messaging/meta/verify-token/rotate',
      'post /messaging/meta/templates/sync', 'put /messaging/whatsapp-provider',
    ];
    // Phase 4 (meeting booking) adds these; every one is covered in ai-rep-p4-*.db.test.ts.
    const phase4 = [
      'get /booking/availability', 'put /booking/availability', 'post /booking/availability/regenerate-link',
      'get /booking/meetings', 'post /booking/meetings/:id/cancel', 'get /booking/meetings/:id/slots', 'post /booking/meetings/:id/reschedule',
      // Part C (results): owner or admin only, covered in ai-rep-p4-reports-api.db.test.ts.
      'get /reports/results', 'get /reports/settings', 'put /reports/settings',
    ];
    expect(routes.sort()).toEqual([...expected.map(([m, p]) => `${m} ${p}`), ...phase2, ...phase3, ...channels, ...phase4].sort());
  });

  it('runs loadEmployee, loadDataAccess and the sales_assistant.view permission before every route', () => {
    const middlewares = router.stack.filter((l: any) => !l.route).map((l: any) => l.handle.name);
    expect(middlewares[0]).toBe('loadEmployee');
    expect(middlewares[1]).toBe('loadDataAccess');
    expect(middlewares.length).toBe(3);
  });

  it('the permission middleware refuses a user without sales_assistant.view', async () => {
    const perm = router.stack.filter((l: any) => !l.route)[2].handle;
    const next = jest.fn();
    await perm({ permissions: [PERMISSIONS.LEADS_VIEW], employee: { role: ROLES.sales } } as any, {} as any, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('the permission middleware lets a granted user through', async () => {
    const perm = router.stack.filter((l: any) => !l.route)[2].handle;
    const next = jest.fn();
    await perm({ permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW], employee: { role: ROLES.sales } } as any, {} as any, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('is mapped to the ai-assistant module so the module guard does not refuse or bypass it', () => {
    expect(ROUTE_MODULE_MAP['ai-rep']).toEqual(['ai-assistant']);
  });

  it('is mounted at /ai-rep on the protected router, and /ai-agent and /ai still are', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../src/routes/index.ts'), 'utf8');
    expect(src).toMatch(/protectedRouter\.use\('\/ai-rep', aiRepRoutes\)/);
    expect(src).toMatch(/protectedRouter\.use\('\/ai-agent', aiAgentRoutes\)/);
    expect(src).toMatch(/protectedRouter\.use\('\/ai', salesAIRoutes\)/);
    // not on the public router
    const publicPart = src.split('const protectedRouter')[0];
    expect(publicPart).not.toMatch(/aiRepRoutes\)/);
  });
});

// ---------------------------------------------------------------------------
describe('who counts as admin', () => {
  it.each([['owner'], ['admin']])('system role %s may save settings and pause/resume everything', async (role) => {
    for (const name of ['updateSettings', 'pauseAll', 'resumeAll']) {
      const { error } = await call((aiRepController as any)[name], makeReq({ role: ROLES[role], body: {} }));
      expect(error).toBeUndefined();
    }
    expect(updateSettingsMock).toHaveBeenCalledTimes(1);
    expect(svc.pauseAll).toHaveBeenCalledWith('tenant-a', 'user-1');
    expect(svc.resumeAll).toHaveBeenCalledWith('tenant-a', 'user-1');
  });

  it.each([['fakeAdmin'], ['manager'], ['sales']])('%s is refused on every admin route', async (role) => {
    for (const name of ['updateSettings', 'pauseAll', 'resumeAll']) {
      const { error } = await call((aiRepController as any)[name], makeReq({ role: ROLES[role], body: { enabled: true } }));
      expect(error?.statusCode).toBe(403);
    }
    expect(updateSettingsMock).not.toHaveBeenCalled();
    expect(svc.pauseAll).not.toHaveBeenCalled();
    expect(svc.resumeAll).not.toHaveBeenCalled();
  });

  it('a request with no employee (no role) is not an admin', async () => {
    const req = makeReq({ body: {} });
    req.employee = undefined;
    const { error } = await call(aiRepController.updateSettings, req);
    expect(error?.statusCode).toBe(403);
  });
});

// ---------------------------------------------------------------------------
describe('tenant and actor handed to the service', () => {
  it('the tenant always comes from the request context, never body or query', async () => {
    await call(aiRepController.enroll, makeReq({ tenantId: 'tenant-b', body: { leadIds: [UUID_A] } }));
    expect(svc.enroll).toHaveBeenCalledWith('tenant-b', [UUID_A], expect.anything());

    const q = await call(aiRepController.list, makeReq({ tenantId: 'tenant-b', query: { tenantId: 'tenant-a' } }));
    expect(q.error?.statusCode).toBe(400); // unknown query key refused
    expect(svc.list).not.toHaveBeenCalled();
  });

  it('a non-admin passes its lead access filter on every lead-scoped call', async () => {
    const req = () => makeReq({ role: ROLES.sales, params: { id: UUID_A, leadId: UUID_B }, body: { leadIds: [UUID_B] } });
    const actor = { userId: 'user-1', leadWhere: { assignedToId: 'emp-1' } };
    await call(aiRepController.overview, req());
    await call(aiRepController.list, req());
    await call(aiRepController.enroll, req());
    await call(aiRepController.forLead, req());
    await call(aiRepController.approve, req());
    for (const name of ['pause', 'resume', 'stop', 'takeover'] as const) await call(aiRepController[name], req());

    expect(svc.overview).toHaveBeenCalledWith('tenant-a', actor);
    expect(svc.list).toHaveBeenCalledWith('tenant-a', expect.anything(), actor);
    expect(svc.enroll).toHaveBeenCalledWith('tenant-a', [UUID_B], actor);
    expect(svc.forLead).toHaveBeenCalledWith('tenant-a', UUID_B, actor);
    for (const name of ['pause', 'resume', 'stop', 'takeover'] as const) {
      expect(svc[name]).toHaveBeenCalledWith('tenant-a', UUID_A, actor);
    }
  });

  it('an admin passes no lead filter (sees every lead in its own tenant)', async () => {
    await call(aiRepController.overview, makeReq({ role: ROLES.owner }));
    expect(svc.overview).toHaveBeenCalledWith('tenant-a', { userId: 'user-1', leadWhere: undefined });
  });

  it('a non-admin with no employee id gets a deny-all filter, not an open one', async () => {
    const req = makeReq({ role: ROLES.sales });
    req.dataAccess.employeeId = undefined;
    await call(aiRepController.overview, req);
    const actor = svc.overview.mock.calls[0][1];
    expect(actor.leadWhere).toBeDefined();
    expect(Object.keys(actor.leadWhere).length).toBeGreaterThan(0);
  });

  it.each([
    ['overview', {}],
    ['list', {}],
    ['getSettings', {}],
    ['enroll', { body: { leadIds: [UUID_A] } }],
    ['pause', { params: { id: UUID_A } }],
  ])('%s is refused when the tenant has the ai-assistant module off', async (name, extra) => {
    const { error } = await call((aiRepController as any)[name], makeReq({ modules: ['leads'], ...(extra as object) }));
    expect(error?.statusCode).toBe(403);
    expect(Object.values(svc).every((fn) => fn.mock.calls.length === 0)).toBe(true);
    expect(getSettingsMock).not.toHaveBeenCalled();
  });

  it('an admin cannot change settings of a tenant whose ai-assistant module is off', async () => {
    const { error } = await call(aiRepController.updateSettings, makeReq({ role: ROLES.owner, modules: ['leads'], body: { paused: true } }));
    expect(error?.statusCode).toBe(403);
    expect(updateSettingsMock).not.toHaveBeenCalled();
  });

  it('a mismatched tenant context (context vs loaded tenant) is refused', async () => {
    const req = makeReq({ role: ROLES.owner });
    req.tenant.id = 'tenant-other';
    const { error } = await call(aiRepController.overview, req);
    expect(error?.statusCode).toBe(403);
  });
});

// ---------------------------------------------------------------------------
describe('validation edges', () => {
  const bad = async (handler: any, req: any) => {
    const { error } = await call(handler, req);
    expect(error?.statusCode).toBe(400);
  };

  it('list: limit 0, negative, fraction, non-number; cursor not a uuid; q too long; lower-case status; repeated status', async () => {
    await bad(aiRepController.list, makeReq({ query: { limit: '0' } }));
    await bad(aiRepController.list, makeReq({ query: { limit: '-1' } }));
    await bad(aiRepController.list, makeReq({ query: { limit: '1.5' } }));
    await bad(aiRepController.list, makeReq({ query: { limit: 'ten' } }));
    await bad(aiRepController.list, makeReq({ query: { cursor: 'abc' } }));
    await bad(aiRepController.list, makeReq({ query: { q: 'x'.repeat(121) } }));
    await bad(aiRepController.list, makeReq({ query: { status: 'active' } }));
    await bad(aiRepController.list, makeReq({ query: { status: ['ACTIVE', 'PAUSED'] } }));
    expect(svc.list).not.toHaveBeenCalled();
  });

  it('list: valid filters are passed through with limit coerced to a number', async () => {
    const { error } = await call(aiRepController.list, makeReq({ query: { status: 'PENDING_APPROVAL', q: '  acme ', limit: '100', cursor: UUID_A } }));
    expect(error).toBeUndefined();
    expect(svc.list).toHaveBeenCalledWith('tenant-a', { status: 'PENDING_APPROVAL', q: 'acme', limit: 100, cursor: UUID_A }, expect.anything());
  });

  it.each(['PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'WAITING_HUMAN', 'COMPLETED', 'STOPPED'])('list accepts status %s', async (status) => {
    const { error } = await call(aiRepController.list, makeReq({ query: { status } }));
    expect(error).toBeUndefined();
  });

  it('enroll: missing body, non-array, null, nested objects, numbers', async () => {
    await bad(aiRepController.enroll, makeReq({ body: undefined }));
    await bad(aiRepController.enroll, makeReq({ body: {} }));
    await bad(aiRepController.enroll, makeReq({ body: { leadIds: UUID_A } }));
    await bad(aiRepController.enroll, makeReq({ body: { leadIds: null } }));
    await bad(aiRepController.enroll, makeReq({ body: { leadIds: [{ id: UUID_A }] } }));
    await bad(aiRepController.enroll, makeReq({ body: { leadIds: [123] } }));
    await bad(aiRepController.enroll, makeReq({ body: [UUID_A] }));
    expect(svc.enroll).not.toHaveBeenCalled();
  });

  it('enroll: exactly 200 ids is allowed', async () => {
    const ids = Array.from({ length: 200 }, (_, i) => `11111111-1111-4111-8111-${String(i).padStart(12, '0')}`);
    const { error } = await call(aiRepController.enroll, makeReq({ body: { leadIds: ids } }));
    expect(error).toBeUndefined();
    expect(svc.enroll).toHaveBeenCalledWith('tenant-a', ids, expect.anything());
  });

  it('approve: no body means "send the draft as is"', async () => {
    const { error } = await call(aiRepController.approve, makeReq({ params: { id: UUID_A }, body: undefined }));
    expect(error).toBeUndefined();
    expect(svc.approve).toHaveBeenCalledWith('tenant-a', UUID_A, undefined, expect.anything());
  });

  it('approve: whitespace-only subject/body, oversized subject/body, wrong types are refused', async () => {
    const id = { id: UUID_A };
    await bad(aiRepController.approve, makeReq({ params: id, body: { subject: '   ' } }));
    await bad(aiRepController.approve, makeReq({ params: id, body: { body: '\n\t ' } }));
    await bad(aiRepController.approve, makeReq({ params: id, body: { subject: 'x'.repeat(301) } }));
    await bad(aiRepController.approve, makeReq({ params: id, body: { body: 'x'.repeat(20001) } }));
    await bad(aiRepController.approve, makeReq({ params: id, body: { subject: 5 } }));
    await bad(aiRepController.approve, makeReq({ params: id, body: { bodyHtml: '<script>' } }));
    await bad(aiRepController.approve, makeReq({ params: { id: 'nope' }, body: {} }));
    expect(svc.approve).not.toHaveBeenCalled();
  });

  it('approve: edits are trimmed before they reach the service', async () => {
    await call(aiRepController.approve, makeReq({ params: { id: UUID_A }, body: { subject: '  Hi  ', body: '  Hello there  ' } }));
    expect(svc.approve).toHaveBeenCalledWith('tenant-a', UUID_A, { subject: 'Hi', body: 'Hello there' }, expect.anything());
  });

  it.each([['pause'], ['resume'], ['stop'], ['takeover'], ['approve']])('%s refuses a missing, SQL-ish or path-traversal id', async (name) => {
    for (const id of [undefined, '', "1' OR '1'='1", '../settings', UUID_A + 'x']) {
      await bad((aiRepController as any)[name], makeReq({ params: { id }, body: {} }));
    }
    expect((svc as any)[name]).not.toHaveBeenCalled();
  });

  it('updateSettings hands the raw body to the settings validator (which is strict) and the tenant from context', async () => {
    await call(aiRepController.updateSettings, makeReq({ role: ROLES.owner, tenantId: 'tenant-z', body: { tenantId: 'tenant-a', paused: true } }));
    expect(updateSettingsMock).toHaveBeenCalledWith('tenant-z', 'user-1', { tenantId: 'tenant-a', paused: true });
  });
});

// ---------------------------------------------------------------------------
describe('GET /settings', () => {
  it('returns knowledgeReady, aiConfigured and suggestions only while there are no products', async () => {
    suggestedProductsMock.mockResolvedValue([{ name: 'Roof repair' }]);
    let r = await call(aiRepController.getSettings, makeReq());
    expect(r.data).toMatchObject({ knowledgeReady: false, suggestedProducts: [{ name: 'Roof repair' }] });
    expect(typeof r.data.aiConfigured).toBe('boolean');

    getSettingsMock.mockResolvedValue({ enabled: true, knowledge: { pitch: 'p', callToAction: 'c', products: [{ name: 'A' }] } });
    r = await call(aiRepController.getSettings, makeReq());
    expect(r.data).toMatchObject({ knowledgeReady: true, suggestedProducts: [] });
    expect(suggestedProductsMock).toHaveBeenCalledTimes(1);
  });

  it('a service error is passed to next (never swallowed, never a hanging request)', async () => {
    getSettingsMock.mockRejectedValue(new Error('db down'));
    const r = await call(aiRepController.getSettings, makeReq());
    expect(r.error?.message).toBe('db down');
    expect(r.json).not.toHaveBeenCalled();
  });
});
