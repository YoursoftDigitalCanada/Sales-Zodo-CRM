// QA round 2: partial writes, stored-data tolerance and races in AI Rep settings.
// Prisma is mocked with a small per-tenant store so tenant isolation and
// interleaved (concurrent) saves can be checked deterministically.

type Row = Record<string, any>;
const rows = new Map<string, Row>();
const calls: { findUnique: any[]; create: any[]; update: any[] } = { findUnique: [], create: [], update: [] };
const hooks: { beforeUpdate?: () => Promise<void>; createError?: any } = {};
const serviceFindMany = jest.fn();

const defaults = () => ({
  enabled: false, paused: false, mode: 'APPROVE_FIRST', autoAssignNewLeads: false, knowledge: {},
  emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false, updatedByUserId: null,
});
const clone = <T>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepSettings: {
      findUnique: jest.fn(async (args: any) => {
        calls.findUnique.push(args);
        return clone(rows.get(args.where.tenantId) ?? null);
      }),
      create: jest.fn(async (args: any) => {
        calls.create.push(args);
        if (hooks.createError) {
          const e = hooks.createError;
          hooks.createError = undefined;
          throw e;
        }
        if (rows.has(args.data.tenantId)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
        const row = { id: `s-${args.data.tenantId}`, ...defaults(), ...args.data };
        rows.set(args.data.tenantId, row);
        return clone(row);
      }),
      update: jest.fn(async (args: any) => {
        calls.update.push(args);
        if (hooks.beforeUpdate) await hooks.beforeUpdate();
        const current = rows.get(args.where.tenantId);
        if (!current) throw Object.assign(new Error('Record not found'), { code: 'P2025' });
        const next = { ...current, ...clone(args.data) };
        rows.set(args.where.tenantId, next);
        return clone(next);
      }),
    },
    service: { findMany: (...a: unknown[]) => serviceFindMany(...a) },
  },
}));

import { getSettings, knowledgeReady, updateSettings } from '../../src/modules/ai-rep/ai-rep.settings';

const ready = {
  pitch: 'We build fast websites for local shops.',
  callToAction: 'a 15-minute call',
  products: [{ name: 'Website design', description: 'Fast, mobile friendly sites' }],
};
const seed = (tenantId: string, extra: Row = {}) => rows.set(tenantId, { id: `s-${tenantId}`, tenantId, ...defaults(), ...extra });
const bad = (tenant: string, patch: unknown, msg?: RegExp) =>
  expect(updateSettings(tenant, 'u1', patch)).rejects.toMatchObject({
    statusCode: 400,
    ...(msg ? { message: expect.stringMatching(msg) } : {}),
  });

/** Makes every update wait until `n` updates are waiting, so all reads happen first. */
function interleave(n: number) {
  let release!: () => void;
  const gate = new Promise<void>((r) => { release = r; });
  let waiting = 0;
  hooks.beforeUpdate = async () => {
    waiting += 1;
    if (waiting === n) release();
    await gate;
  };
}

beforeEach(() => {
  rows.clear();
  calls.findUnique = [];
  calls.create = [];
  calls.update = [];
  hooks.beforeUpdate = undefined;
  hooks.createError = undefined;
  serviceFindMany.mockReset();
});

describe('minimal writes', () => {
  it('writes only the patched field plus the editor', async () => {
    seed('t1');
    await updateSettings('t1', 'u1', { paused: true });
    expect(calls.update[0].data).toEqual({ paused: true, updatedByUserId: 'u1' });
    expect(calls.update[0].where).toEqual({ tenantId: 't1' });
  });

  it('an empty patch writes only the editor', async () => {
    seed('t1');
    await updateSettings('t1', null, {});
    expect(calls.update[0].data).toEqual({ updatedByUserId: null });
  });

  it('emailSteps alone also writes its stepGapDays partner, and the reverse', async () => {
    seed('t1');
    await updateSettings('t1', 'u1', { stepGapDays: [0, 3, 7, 13] });
    expect(calls.update[0].data).toEqual({ emailSteps: 4, stepGapDays: [0, 3, 7, 13], updatedByUserId: 'u1' });
  });

  it('quietEnd alone also writes quietStart', async () => {
    seed('t1');
    await updateSettings('t1', 'u1', { quietEnd: '17:30' });
    expect(calls.update[0].data).toEqual({ quietStart: '09:00', quietEnd: '17:30', updatedByUserId: 'u1' });
  });

  it('sendDays are sorted when written and untouched when not patched', async () => {
    seed('t1', { sendDays: [5, 1, 3] });
    await updateSettings('t1', 'u1', { maxPerLeadPerDay: 2 });
    expect(calls.update[0].data).not.toHaveProperty('sendDays');
    expect(rows.get('t1')!.sendDays).toEqual([5, 1, 3]);
    await updateSettings('t1', 'u1', { sendDays: [6, 0, 2] });
    expect(rows.get('t1')!.sendDays).toEqual([0, 2, 6]);
  });

  it('knowledge is written only when the save sends knowledge', async () => {
    seed('t1');
    await updateSettings('t1', 'u1', { mode: 'AUTOPILOT', autoAssignNewLeads: true, allowPersonalEmails: true });
    expect(calls.update[0].data).not.toHaveProperty('knowledge');
    await updateSettings('t1', 'u1', { knowledge: ready });
    expect(calls.update[1].data.knowledge.pitch).toBe(ready.pitch);
  });
});

describe('stored data that no longer passes validation', () => {
  const brokenKnowledge = { ...ready, legacyField: 1 };

  it('pause works and does not wipe stored knowledge that no longer parses', async () => {
    seed('t1', { enabled: true, knowledge: brokenKnowledge });
    const s = await updateSettings('t1', 'u1', { paused: true });
    expect(s.paused).toBe(true);
    expect(rows.get('t1')!.knowledge).toEqual(brokenKnowledge);
  });

  it('an unrelated settings save works and keeps the stored knowledge', async () => {
    seed('t1', { enabled: true, knowledge: brokenKnowledge });
    await updateSettings('t1', 'u1', { maxPerTenantPerDay: 7, quietStart: '08:00' });
    expect(rows.get('t1')).toMatchObject({ maxPerTenantPerDay: 7, quietStart: '08:00', knowledge: brokenKnowledge, enabled: true });
  });

  it('switching off works and keeps the stored knowledge', async () => {
    seed('t1', { enabled: true, knowledge: brokenKnowledge });
    await updateSettings('t1', 'u1', { enabled: false });
    expect(rows.get('t1')).toMatchObject({ enabled: false, knowledge: brokenKnowledge });
  });

  it('switching on with stored knowledge that no longer parses is blocked', async () => {
    seed('t1', { enabled: false, knowledge: brokenKnowledge });
    await bad('t1', { enabled: true }, /Still missing/);
    expect(rows.get('t1')!.enabled).toBe(false);
  });

  it('sending valid knowledge replaces the broken stored knowledge', async () => {
    seed('t1', { enabled: true, knowledge: brokenKnowledge });
    await updateSettings('t1', 'u1', { knowledge: ready });
    expect(rows.get('t1')!.knowledge).not.toHaveProperty('legacyField');
  });

  it('pause works when stored stepGapDays, sendDays or the window are broken', async () => {
    seed('t1', { enabled: true, knowledge: ready, stepGapDays: null, sendDays: [1, 1, 'x'], quietStart: '19:00', quietEnd: '08:00' });
    const s = await updateSettings('t1', 'u1', { paused: true });
    expect(s.paused).toBe(true);
    expect(rows.get('t1')).toMatchObject({ stepGapDays: null, sendDays: [1, 1, 'x'], quietStart: '19:00' });
  });

  it('a save that touches a broken pair must fix the whole pair', async () => {
    seed('t1', { stepGapDays: null, quietStart: '19:00', quietEnd: '08:00' });
    await bad('t1', { emailSteps: 2 }, /stepGapDays/);
    await updateSettings('t1', 'u1', { emailSteps: 2, stepGapDays: [0, 4] });
    await bad('t1', { quietEnd: '18:30' }, /quietStart/);
    await updateSettings('t1', 'u1', { quietStart: '09:00', quietEnd: '18:30' });
    expect(rows.get('t1')).toMatchObject({ emailSteps: 2, stepGapDays: [0, 4], quietStart: '09:00', quietEnd: '18:30' });
  });
});

describe('ready rule after the fix', () => {
  it('knowledge save while on must still be ready', async () => {
    seed('t1', { enabled: true, knowledge: ready });
    await bad('t1', { knowledge: { pitch: 'only a pitch' } }, /call to action, at least one product/);
    expect(rows.get('t1')!.knowledge).toEqual(ready);
  });

  it('knowledge save while off may be incomplete (draft)', async () => {
    seed('t1');
    const s = await updateSettings('t1', 'u1', { knowledge: { pitch: 'draft' } });
    expect(s.knowledge.pitch).toBe('draft');
    expect(s.enabled).toBe(false);
  });

  it('switching on with incomplete knowledge in the same save is blocked', async () => {
    seed('t1');
    await bad('t1', { enabled: true, knowledge: { pitch: 'x', callToAction: 'y' } }, /at least one product/);
    expect(calls.update).toHaveLength(0);
  });

  it('re-sending enabled: true while already on with ready knowledge works', async () => {
    seed('t1', { enabled: true, knowledge: ready });
    const s = await updateSettings('t1', 'u1', { enabled: true, paused: false });
    expect(s.enabled).toBe(true);
  });

  it('switching off and clearing knowledge in one save works', async () => {
    seed('t1', { enabled: true, knowledge: ready });
    const s = await updateSettings('t1', 'u1', { enabled: false, knowledge: {} });
    expect(s).toMatchObject({ enabled: false });
    expect(knowledgeReady(s.knowledge)).toBe(false);
  });
});

describe('concurrent saves (round 2)', () => {
  it('pause and a knowledge save at the same time keep both', async () => {
    seed('t1', { enabled: true, knowledge: ready });
    interleave(2);
    const k2 = { ...ready, pitch: 'New pitch' };
    await Promise.all([updateSettings('t1', 'a', { paused: true }), updateSettings('t1', 'b', { knowledge: k2 })]);
    expect(rows.get('t1')).toMatchObject({ paused: true, enabled: true });
    expect(rows.get('t1')!.knowledge.pitch).toBe('New pitch');
  });

  it('three different-field saves at once all survive', async () => {
    seed('t1');
    interleave(3);
    await Promise.all([
      updateSettings('t1', 'a', { paused: true }),
      updateSettings('t1', 'b', { mode: 'AUTOPILOT' }),
      updateSettings('t1', 'c', { quietEnd: '17:00' }),
    ]);
    expect(rows.get('t1')).toMatchObject({ paused: true, mode: 'AUTOPILOT', quietEnd: '17:00' });
  });

  it('two saves of the email plan at once leave a matching steps/gaps pair', async () => {
    seed('t1');
    interleave(2);
    await Promise.all([
      updateSettings('t1', 'a', { emailSteps: 3, stepGapDays: [0, 2, 4] }),
      updateSettings('t1', 'b', { stepGapDays: [0, 1, 2, 3] }),
    ]);
    const r = rows.get('t1')!;
    expect(r.stepGapDays).toHaveLength(r.emailSteps);
  });

  it('switching on while another admin empties the knowledge never leaves it on with empty knowledge', async () => {
    // Stored: off, knowledge ready. Admin A switches on (ready check passes on
    // what A read). Admin B, at the same time, saves draft knowledge while the
    // feature is still off (no ready check). Both writes land.
    seed('t1', { enabled: false, knowledge: ready });
    interleave(2);
    const results = await Promise.allSettled([
      updateSettings('t1', 'a', { enabled: true }),
      updateSettings('t1', 'b', { knowledge: { pitch: '' } }),
    ]);
    const r = rows.get('t1')!;
    // Invariant from the spec: the feature is never on with knowledge that is not ready.
    // Either one save is rejected, or the end state is consistent.
    expect(r.enabled && !knowledgeReady(r.knowledge)).toBe(false);
    expect(results.some((x) => x.status === 'fulfilled')).toBe(true);
  });
});

describe('tenant isolation (round 2)', () => {
  it('a pause in one tenant never writes another tenant', async () => {
    seed('t1', { enabled: true, knowledge: ready });
    seed('t2', { enabled: true, knowledge: ready });
    await updateSettings('t1', 'u1', { paused: true });
    expect(rows.get('t2')!.paused).toBe(false);
    for (const c of calls.update) expect(c.where).toEqual({ tenantId: 't1' });
  });

  it('getSettings for an unknown tenant creates its own default (off) row', async () => {
    const s = await getSettings('t9');
    expect(s).toMatchObject({ tenantId: 't9', enabled: false, paused: false });
    expect(calls.create[0].data).toEqual({ tenantId: 't9' });
  });
});
