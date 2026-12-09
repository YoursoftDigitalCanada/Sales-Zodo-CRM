const store: { row: any } = { row: null };
const connFind = jest.fn();
jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepSettings: {
      findUnique: jest.fn(async () => store.row),
      create: jest.fn(async ({ data }: any) => {
        store.row = {
          id: 's1', enabled: false, paused: false, mode: 'APPROVE_FIRST', autoAssignNewLeads: false, knowledge: {},
          emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
          maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false, plan: null, callsEnabled: false, callStart: '09:30',
          callEnd: '17:30', callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, voiceAgentId: null, updatedByUserId: null, ...data,
        };
        return store.row;
      }),
      update: jest.fn(async ({ data }: any) => { store.row = { ...store.row, ...data }; return store.row; }),
    },
    aiRepVoiceConnection: { findUnique: (...a: unknown[]) => connFind(...a) },
    service: { findMany: jest.fn() },
  },
}));

import { Prisma } from '@prisma/client';
import { prisma } from '../../src/config/database';
import { getSettings, updateSettings } from '../../src/modules/ai-rep/ai-rep.settings';
import { nextPlanAction, planPosition, resolvePlan } from '../../src/modules/ai-rep/ai-rep.plan';

const rejects = (patch: unknown, text?: RegExp) =>
  expect(updateSettings('t1', 'u1', patch)).rejects.toMatchObject({ statusCode: 400, ...(text ? { message: expect.stringMatching(text) } : {}) });

beforeEach(() => { store.row = null; connFind.mockReset(); connFind.mockResolvedValue({ enabled: true }); });

describe('calling settings (C6)', () => {
  it('start off with the designed defaults', async () => {
    expect(await getSettings('t1')).toMatchObject({ callsEnabled: false, callStart: '09:30', callEnd: '17:30', callDays: [1, 2, 3, 4, 5], maxCallAttempts: 3, maxCallsPerDay: 50, plan: null, voiceAgentId: null });
  });

  it('saves hours, days and limits, sorted and validated', async () => {
    const s = await updateSettings('t1', 'u1', { callStart: '10:00', callEnd: '16:00', callDays: [3, 1, 2], maxCallAttempts: 2, maxCallsPerDay: 10 });
    expect(s).toMatchObject({ callStart: '10:00', callEnd: '16:00', callDays: [1, 2, 3], maxCallAttempts: 2, maxCallsPerDay: 10 });
    await rejects({ callStart: '9:30' });
    await rejects({ callStart: '18:00', callEnd: '09:00' });
    await rejects({ callEnd: '09:00' }); // earlier than the stored start (10:00)
    await rejects({ callDays: [] });
    await rejects({ callDays: [1, 1] });
    await rejects({ maxCallAttempts: 0 });
    await rejects({ maxCallAttempts: 11 });
    await rejects({ maxCallsPerDay: 1001 });
    await rejects({ unknownField: 1 });
  });

  it('switching calls on needs a saved connection and a voice agent', async () => {
    connFind.mockResolvedValue(null);
    await rejects({ callsEnabled: true, voiceAgentId: 'agent1' }, /Connect the AI calling service/);
    connFind.mockResolvedValue({ enabled: true });
    await rejects({ callsEnabled: true }, /voice agent/);
    const s = await updateSettings('t1', 'u1', { callsEnabled: true, voiceAgentId: ' agent1 ' });
    expect(s).toMatchObject({ callsEnabled: true, voiceAgentId: 'agent1' });
    // switching off is never blocked
    connFind.mockResolvedValue(null);
    expect((await updateSettings('t1', 'u1', { callsEnabled: false })).callsEnabled).toBe(false);
    // an empty voice agent clears it
    expect((await updateSettings('t1', 'u1', { voiceAgentId: '' })).voiceAgentId).toBeNull();
  });

  it('stores a valid plan and clears it with null (back to the email-only plan)', async () => {
    const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 3 }];
    await updateSettings('t1', 'u1', { plan });
    expect(store.row.plan).toEqual(plan);
    await updateSettings('t1', 'u1', { plan: null });
    expect((prisma.aiRepSettings.update as jest.Mock).mock.calls.at(-1)[0].data.plan).toBe(Prisma.JsonNull);
  });

  it('rejects a bad plan', async () => {
    await rejects({ plan: [] });
    await rejects({ plan: [{ channel: 'SMS', day: 0 }] });
    await rejects({ plan: [{ channel: 'EMAIL', day: 1 }] }); // first day must be 0
    await rejects({ plan: [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 5 }, { channel: 'EMAIL', day: 2 }] });
    await rejects({ plan: [{ channel: 'CALL', day: 0 }] }); // needs an email
    await rejects({ plan: [{ channel: 'EMAIL', day: 0, extra: 1 }] });
    await rejects({ plan: Array.from({ length: 13 }, (_, i) => ({ channel: 'EMAIL', day: i })) });
  });

  it('a calls-only save does not touch the email settings', async () => {
    await getSettings('t1');
    await updateSettings('t1', 'u1', { maxCallsPerDay: 5 });
    const data = (prisma.aiRepSettings.update as jest.Mock).mock.calls.at(-1)[0].data;
    expect(Object.keys(data).sort()).toEqual(['maxCallsPerDay', 'updatedByUserId']);
  });
});

describe('plan helpers (C6)', () => {
  const base = { emailSteps: 3, stepGapDays: [0, 3, 7] };
  it('builds the plan from emailSteps and stepGapDays when none is stored', () => {
    expect(resolvePlan({ ...base, plan: null })).toEqual({ custom: false, steps: [{ channel: 'EMAIL', day: 0 }, { channel: 'EMAIL', day: 3 }, { channel: 'EMAIL', day: 7 }] });
  });
  it('uses a stored plan, and ignores a broken one', () => {
    const plan = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }];
    expect(resolvePlan({ ...base, plan })).toEqual({ custom: true, steps: plan });
    expect(resolvePlan({ ...base, plan: [{ channel: 'X' }] }).custom).toBe(false);
  });
  it('position counts emails for the default plan and every finished step for a custom one', () => {
    expect(planPosition({ step: 2, planStep: 5 }, false)).toBe(2);
    expect(planPosition({ step: 2, planStep: 5 }, true)).toBe(5);
    expect(planPosition({ step: 2, planStep: 0 }, true)).toBe(2);
  });
  it('the gap to the next step is the difference of their days; after the last, the last gap again', () => {
    const steps = [{ channel: 'EMAIL', day: 0 }, { channel: 'CALL', day: 1 }, { channel: 'EMAIL', day: 4 }] as const;
    const now = new Date('2026-12-09T15:00:00Z');
    expect(nextPlanAction([...steps], 0, now)).toEqual({ at: new Date('2026-12-10T15:00:00Z'), channel: 'CALL' });
    expect(nextPlanAction([...steps], 1, now)).toEqual({ at: new Date('2026-12-12T15:00:00Z'), channel: 'EMAIL' });
    expect(nextPlanAction([...steps], 2, now)).toEqual({ at: new Date('2026-12-12T15:00:00Z'), channel: 'EMAIL' });
  });
});
