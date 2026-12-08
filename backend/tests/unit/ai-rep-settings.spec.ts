const store: { row: any } = { row: null };
const serviceFindMany = jest.fn();
jest.mock('../../src/config/database', () => ({
  prisma: {
    aiRepSettings: {
      findUnique: jest.fn(async () => store.row),
      create: jest.fn(async ({ data }: any) => {
        store.row = {
          id: 's1', enabled: false, paused: false, mode: 'APPROVE_FIRST', autoAssignNewLeads: false, knowledge: {},
          emailSteps: 4, stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
          maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false, updatedByUserId: null, ...data,
        };
        return store.row;
      }),
      update: jest.fn(async ({ data }: any) => { store.row = { ...store.row, ...data }; return store.row; }),
    },
    service: { findMany: (...a: unknown[]) => serviceFindMany(...a) },
  },
}));

import { getSettings, knowledgeMissing, knowledgeReady, suggestedProducts, updateSettings } from '../../src/modules/ai-rep/ai-rep.settings';

const readyKnowledge = {
  pitch: 'We build fast websites for local shops.',
  callToAction: 'a 15-minute call',
  products: [{ name: 'Website design', description: 'Fast, mobile friendly sites' }],
};
const rejects = (patch: unknown) => expect(updateSettings('t1', 'u1', patch)).rejects.toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' });

beforeEach(() => { store.row = null; serviceFindMany.mockReset(); });

it('creates the default row, switched off', async () => {
  const s = await getSettings('t1');
  expect(s).toMatchObject({
    tenantId: 't1', enabled: false, paused: false, mode: 'APPROVE_FIRST', autoAssignNewLeads: false, emailSteps: 4,
    stepGapDays: [0, 3, 7, 12], quietStart: '09:00', quietEnd: '18:00', sendDays: [1, 2, 3, 4, 5],
    maxPerLeadPerDay: 1, maxPerTenantPerDay: 100, allowPersonalEmails: false,
  });
  expect(s.knowledge.products).toEqual([]);
});

it('saves valid changes and records who saved', async () => {
  const s = await updateSettings('t1', 'u1', { mode: 'AUTOPILOT', maxPerTenantPerDay: 20, sendDays: [3, 1, 2] });
  expect(s).toMatchObject({ mode: 'AUTOPILOT', maxPerTenantPerDay: 20, sendDays: [1, 2, 3], updatedByUserId: 'u1' });
});

it('rejects unknown fields and bad modes', async () => {
  await rejects({ nope: 1 });
  await rejects({ mode: 'ROBOT' });
});

it('validates emailSteps and stepGapDays together', async () => {
  await rejects({ emailSteps: 0 });
  await rejects({ emailSteps: 7, stepGapDays: [0, 1, 2, 3, 4, 5, 6] });
  await rejects({ emailSteps: 3 }); // gaps still has 4 values
  await rejects({ stepGapDays: [1, 3, 7, 12] }); // first must be 0
  await rejects({ stepGapDays: [0, 3, 3, 12] }); // ascending
  await rejects({ stepGapDays: [0, 3, 7, 61] }); // each <= 60
  const ok = await updateSettings('t1', 'u1', { emailSteps: 2, stepGapDays: [0, 5] });
  expect(ok.stepGapDays).toEqual([0, 5]);
});

it('validates times and days', async () => {
  await rejects({ quietStart: '9:00' });
  await rejects({ quietEnd: '24:00' });
  await rejects({ quietStart: '18:00', quietEnd: '09:00' });
  await rejects({ quietStart: '10:00', quietEnd: '10:00' });
  await rejects({ sendDays: [] });
  await rejects({ sendDays: [7] });
});

it('validates limits', async () => {
  await rejects({ maxPerLeadPerDay: 0 });
  await rejects({ maxPerTenantPerDay: 0 });
  await rejects({ maxPerTenantPerDay: 1.5 });
});

it('enforces the knowledge field limits', async () => {
  await rejects({ knowledge: { ...readyKnowledge, pitch: 'x'.repeat(601) } });
  await rejects({ knowledge: { ...readyKnowledge, callToAction: 'x'.repeat(161) } });
  await rejects({ knowledge: { ...readyKnowledge, products: Array.from({ length: 21 }, (_, i) => ({ name: `P${i}`, description: 'd' })) } });
  await rejects({ knowledge: { ...readyKnowledge, products: [{ name: 'x'.repeat(81), description: 'd' }] } });
  await rejects({ knowledge: { ...readyKnowledge, products: [{ name: 'a', description: 'd', benefits: Array(7).fill('b') }] } });
  await rejects({ knowledge: { ...readyKnowledge, offers: Array(6).fill('o') } });
  await rejects({ knowledge: { ...readyKnowledge, faqs: Array.from({ length: 41 }, () => ({ question: 'q', answer: 'a' })) } });
  await rejects({ knowledge: { ...readyKnowledge, objections: Array.from({ length: 21 }, () => ({ objection: 'q', answer: 'a' })) } });
  await rejects({ knowledge: { ...readyKnowledge, neverSay: Array(16).fill('legal') } });
  await rejects({ knowledge: { ...readyKnowledge, bookingLink: 'http://example.com/book' } });
  await rejects({ knowledge: { ...readyKnowledge, tone: 'rude' } });
  const ok = await updateSettings('t1', 'u1', { knowledge: { ...readyKnowledge, bookingLink: 'https://example.com/book', tone: 'formal' } });
  expect(ok.knowledge.bookingLink).toBe('https://example.com/book');
});

it('knows when the knowledge is ready', () => {
  expect(knowledgeReady(readyKnowledge)).toBe(true);
  expect(knowledgeMissing({})).toEqual(['pitch', 'call to action', 'at least one product']);
  expect(knowledgeMissing({ ...readyKnowledge, pitch: '  ' })).toEqual(['pitch']);
  expect(knowledgeMissing({ ...readyKnowledge, callToAction: '' })).toEqual(['call to action']);
  expect(knowledgeMissing({ ...readyKnowledge, products: [] })).toEqual(['at least one product']);
  expect(knowledgeMissing(null)).toHaveLength(3);
});

it('blocks switching on until the knowledge is ready, and lists what is missing', async () => {
  await expect(updateSettings('t1', 'u1', { enabled: true })).rejects.toThrow(/pitch, call to action, at least one product/);
  expect(store.row.enabled).toBe(false);
  await updateSettings('t1', 'u1', { knowledge: { pitch: 'We help.', products: [], callToAction: '' } });
  await expect(updateSettings('t1', 'u1', { enabled: true })).rejects.toThrow(/call to action, at least one product/);
  const on = await updateSettings('t1', 'u1', { enabled: true, knowledge: readyKnowledge });
  expect(on.enabled).toBe(true);
});

it('does not let knowledge be wiped while the feature is on', async () => {
  await updateSettings('t1', 'u1', { enabled: true, knowledge: readyKnowledge });
  await expect(updateSettings('t1', 'u1', { knowledge: {} })).rejects.toMatchObject({ statusCode: 400, code: 'BAD_REQUEST' });
  expect(store.row.knowledge.pitch).toBe(readyKnowledge.pitch);
});

it('writes only the fields a save changes (plus cross-field partners)', async () => {
  const { prisma } = jest.requireMock('../../src/config/database');
  await getSettings('t1');
  prisma.aiRepSettings.update.mockClear();
  await updateSettings('t1', 'u1', { paused: true });
  expect(prisma.aiRepSettings.update.mock.calls[0][0].data).toEqual({ paused: true, updatedByUserId: 'u1' });
  await updateSettings('t1', 'u1', { emailSteps: 2, stepGapDays: [0, 5] });
  await updateSettings('t1', 'u1', { quietEnd: '17:00' });
  expect(prisma.aiRepSettings.update.mock.calls[2][0].data).toEqual({ quietStart: '09:00', quietEnd: '17:00', updatedByUserId: 'u1' });
  await updateSettings('t1', 'u1', { sendDays: [5, 1] });
  expect(prisma.aiRepSettings.update.mock.calls[3][0].data).toEqual({ sendDays: [1, 5], updatedByUserId: 'u1' });
});

it('keeps stored knowledge that no longer parses when other fields are saved', async () => {
  const legacy = { ...readyKnowledge, legacyField: 1 };
  await getSettings('t1');
  store.row = { ...store.row, enabled: true, knowledge: legacy };
  const paused = await updateSettings('t1', 'u1', { paused: true });
  expect(paused.paused).toBe(true);
  await updateSettings('t1', 'u1', { maxPerTenantPerDay: 20 });
  expect(store.row.knowledge).toEqual(legacy);
});

it('suggests products from active services, scoped to the tenant, max 20', async () => {
  serviceFindMany.mockResolvedValue([
    { name: ' Website design ', description: 'Fast sites', basePrice: 1200 },
    { name: 'SEO', description: null, basePrice: null },
  ]);
  const out = await suggestedProducts('t1');
  expect(serviceFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: 't1', isActive: true }, take: 20 }));
  expect(out).toEqual([
    { name: 'Website design', description: 'Fast sites', price: 'from $1,200' },
    { name: 'SEO', description: '' },
  ]);
});
