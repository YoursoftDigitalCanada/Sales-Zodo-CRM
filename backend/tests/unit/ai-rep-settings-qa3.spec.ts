// QA round 3: conditional writes for "on" vs "knowledge" (T2-QA-3).
// The Prisma mock honours the extra `where` conditions (enabled, knowledge
// equals) the way PostgreSQL does, and throws P2025 when they do not match.

type Row = Record<string, any>;
const rows = new Map<string, Row>();
const updates: any[] = [];
const hooks: { afterRead?: (tenantId: string) => void } = {};

const defaults = () => ({
  enabled: false, paused: false, mode: 'APPROVE_FIRST', autoAssignNewLeads: false, knowledge: {},
  emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
  maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false, updatedByUserId: null,
});
const clone = <T>(v: T): T => (v == null ? v : JSON.parse(JSON.stringify(v)));
const canon = (v: any): string =>
  v && typeof v === 'object'
    ? Array.isArray(v) ? `[${v.map(canon).join(',')}]` : `{${Object.keys(v).sort().map((k) => `${k}:${canon(v[k])}`).join(',')}}`
    : JSON.stringify(v);

jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepSettings: {
      findUnique: jest.fn(async (args: any) => {
        const r = clone(rows.get(args.where.tenantId) ?? null);
        hooks.afterRead?.(args.where.tenantId);
        return r;
      }),
      create: jest.fn(async (args: any) => {
        const row = { id: `s-${args.data.tenantId}`, ...defaults(), ...args.data };
        rows.set(args.data.tenantId, row);
        return clone(row);
      }),
      update: jest.fn(async (args: any) => {
        updates.push(clone(args));
        const { tenantId, ...cond } = args.where;
        const current = rows.get(tenantId);
        const ok =
          current &&
          Object.entries(cond).every(([k, v]: [string, any]) =>
            v && typeof v === 'object' && 'equals' in v ? canon(current[k]) === canon(v.equals) : current[k] === v,
          );
        if (!ok) throw Object.assign(new Error('Record to update not found.'), { code: 'P2025' });
        const next = { ...current, ...clone(args.data) };
        rows.set(tenantId, next);
        return clone(next);
      }),
    },
    service: { findMany: jest.fn(async () => []) },
  },
}));

import { knowledgeReady, updateSettings } from '../../src/modules/ai-rep/ai-rep.settings';

const ready = {
  pitch: 'We build fast websites for local shops.',
  callToAction: 'a 15-minute call',
  products: [{ name: 'Website design', description: 'Fast, mobile friendly sites' }],
};
const ready2 = { ...ready, pitch: 'Different pitch, still ready.' };
const seed = (tenantId: string, extra: Row = {}) => rows.set(tenantId, { id: `s-${tenantId}`, tenantId, ...defaults(), ...extra });

beforeEach(() => {
  rows.clear();
  updates.length = 0;
  hooks.afterRead = undefined;
});

describe('T2-QA-3 conditional writes', () => {
  it('switching on while another admin empties the knowledge right after the read is rejected (400 on retry)', async () => {
    seed('t1', { enabled: false, knowledge: ready });
    let once = true;
    hooks.afterRead = (t) => {
      if (once) { once = false; rows.get(t)!.knowledge = { pitch: '' }; }
    };
    await expect(updateSettings('t1', 'a', { enabled: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(rows.get('t1')!.enabled).toBe(false);
  });

  it('a draft knowledge save while another admin switches on right after the read is rejected (400 on retry)', async () => {
    seed('t1', { enabled: false, knowledge: ready });
    let once = true;
    hooks.afterRead = (t) => {
      if (once) { once = false; rows.get(t)!.enabled = true; }
    };
    await expect(updateSettings('t1', 'b', { knowledge: { pitch: '' } })).rejects.toMatchObject({ statusCode: 400 });
    expect(knowledgeReady(rows.get('t1')!.knowledge)).toBe(true);
  });

  it('gives up after 3 attempts with a 409 and leaves the row off', async () => {
    seed('t1', { enabled: false, knowledge: ready });
    let n = 0;
    hooks.afterRead = (t) => { n += 1; rows.get(t)!.knowledge = n % 2 ? ready2 : ready; };
    await expect(updateSettings('t1', 'a', { enabled: true })).rejects.toMatchObject({ statusCode: 409 });
    expect(updates).toHaveLength(3);
    expect(rows.get('t1')!.enabled).toBe(false);
  });

  it('switching on succeeds on retry when the other admin saved knowledge that is still ready', async () => {
    seed('t1', { enabled: false, knowledge: ready });
    let once = true;
    hooks.afterRead = (t) => { if (once) { once = false; rows.get(t)!.knowledge = ready2; } };
    const s = await updateSettings('t1', 'a', { enabled: true });
    expect(s.enabled).toBe(true);
    expect(rows.get('t1')!.knowledge).toEqual(ready2);
  });

  it('pause, switch off and other settings saves carry no extra condition (never 409)', async () => {
    seed('t1', { enabled: true, knowledge: ready });
    hooks.afterRead = (t) => { rows.get(t)!.knowledge = { pitch: '' }; rows.get(t)!.enabled = !rows.get(t)!.enabled; };
    await updateSettings('t1', 'a', { paused: true });
    await updateSettings('t1', 'a', { enabled: false });
    await updateSettings('t1', 'a', { maxPerTenantPerDay: 5 });
    for (const u of updates) expect(Object.keys(u.where)).toEqual(['tenantId']);
  });

  it('enabling with ready knowledge in the same save needs no condition', async () => {
    seed('t1', { enabled: false, knowledge: {} });
    hooks.afterRead = (t) => { rows.get(t)!.knowledge = { pitch: 'x' }; };
    const s = await updateSettings('t1', 'a', { enabled: true, knowledge: ready });
    expect(s.enabled).toBe(true);
    expect(updates[0].where).toEqual({ tenantId: 't1' });
  });

  it('every conditional write still includes the tenant id', async () => {
    seed('t1', { enabled: false, knowledge: ready });
    await updateSettings('t1', 'a', { enabled: true });
    seed('t2', { enabled: false, knowledge: ready });
    await updateSettings('t2', 'b', { knowledge: { pitch: '' } });
    expect(updates.map((u) => u.where.tenantId)).toEqual(['t1', 't2']);
    expect(updates[1].where.enabled).toBe(false);
  });

  it('a validation error is not retried (one read, no write)', async () => {
    seed('t1', { enabled: false, knowledge: {} });
    let reads = 0;
    hooks.afterRead = () => { reads += 1; };
    await expect(updateSettings('t1', 'a', { enabled: true })).rejects.toMatchObject({ statusCode: 400 });
    expect(reads).toBe(1);
    expect(updates).toHaveLength(0);
  });
});
