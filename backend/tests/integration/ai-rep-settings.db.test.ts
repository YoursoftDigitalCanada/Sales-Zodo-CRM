// QA: AI Sales Rep settings against a real PostgreSQL database.
// Opt-in: runs only with AI_REP_DB_TESTS=1 and DATABASE_URL pointing at a
// throwaway database that has every migration applied. Never a shared one.

import { randomUUID } from 'crypto';

const run = process.env.AI_REP_DB_TESTS === '1';
const d = run ? describe : describe.skip;

d('ai-rep settings (database)', () => {
  // Required lazily so the skipped suite never opens a connection.
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { prisma } = require('../../src/config/database');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const settings = require('../../src/modules/ai-rep/ai-rep.settings');
  const prefix = `qa-${randomUUID().slice(0, 8)}-`;
  const ready = {
    pitch: 'We build fast websites.',
    callToAction: 'a 15-minute call',
    products: [{ name: 'Website design', description: 'Fast sites' }],
  };

  afterAll(async () => {
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it('the database defaults equal DEFAULT_SETTINGS (feature off)', async () => {
    const s = await settings.getSettings(`${prefix}a`);
    const { knowledge, ...rest } = settings.DEFAULT_SETTINGS;
    expect(s).toMatchObject(rest);
    expect(s.enabled).toBe(false);
    expect(knowledge).toEqual({});
  });

  it('parallel first reads for a new tenant create exactly one row', async () => {
    const tenantId = `${prefix}race`;
    const out = await Promise.all(Array.from({ length: 8 }, () => settings.getSettings(tenantId)));
    expect(new Set(out.map((s: any) => s.id)).size).toBe(1);
    expect(await prisma.aiRepSettings.count({ where: { tenantId } })).toBe(1);
  });

  it('saves JSON fields and reads them back', async () => {
    const tenantId = `${prefix}json`;
    await settings.updateSettings(tenantId, null, {
      enabled: true, knowledge: ready, emailSteps: 3, stepGapDays: [0, 2, 9], sendDays: [5, 1],
    });
    const s = await settings.getSettings(tenantId);
    expect(s).toMatchObject({ enabled: true, emailSteps: 3, stepGapDays: [0, 2, 9], sendDays: [1, 5] });
    expect(s.knowledge.products[0].name).toBe('Website design');
  });

  it('saving one tenant does not touch another', async () => {
    await settings.updateSettings(`${prefix}t1`, null, { mode: 'AUTOPILOT' });
    const other = await settings.getSettings(`${prefix}t2`);
    expect(other.mode).toBe('APPROVE_FIRST');
  });

  it('parallel saves of different fields keep both changes', async () => {
    const tenantId = `${prefix}lost`;
    await settings.getSettings(tenantId);
    await Promise.all([
      settings.updateSettings(tenantId, 'a', { paused: true }),
      settings.updateSettings(tenantId, 'b', { maxPerTenantPerDay: 25 }),
    ]);
    const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    expect(row).toMatchObject({ paused: true, maxPerTenantPerDay: 25 });
  });
});
