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
  it('pause works on an enabled row whose stored knowledge no longer parses, and keeps it', async () => {
    const tenantId = `${prefix}legacy`;
    const legacy = { ...ready, legacyField: 1 };
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: true, knowledge: legacy } });
    const s = await settings.updateSettings(tenantId, 'u1', { paused: true });
    expect(s.paused).toBe(true);
    const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    expect(row).toMatchObject({ paused: true, enabled: true, knowledge: legacy });
  });

  it('pause works when stored JSON lists are broken', async () => {
    const tenantId = `${prefix}brokenjson`;
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: true, knowledge: ready, stepGapDays: 'oops', sendDays: [1, 1] } });
    const s = await settings.updateSettings(tenantId, 'u1', { paused: true });
    expect(s.paused).toBe(true);
  });

  it('parallel saves across many fields all survive (10 rounds)', async () => {
    for (let i = 0; i < 10; i++) {
      const tenantId = `${prefix}many${i}`;
      await settings.getSettings(tenantId);
      await Promise.all([
        settings.updateSettings(tenantId, 'a', { paused: true }),
        settings.updateSettings(tenantId, 'b', { maxPerTenantPerDay: 25 }),
        settings.updateSettings(tenantId, 'c', { quietEnd: '17:00' }),
        settings.updateSettings(tenantId, 'd', { emailSteps: 2, stepGapDays: [0, 5] }),
      ]);
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
      expect(row).toMatchObject({ paused: true, maxPerTenantPerDay: 25, quietEnd: '17:00', emailSteps: 2, stepGapDays: [0, 5] });
    }
  });

  it('switching on while another admin empties the knowledge never leaves it on with empty knowledge', async () => {
    let broken = 0;
    for (let i = 0; i < 5; i++) {
      const tenantId = `${prefix}enrace${i}`;
      await prisma.aiRepSettings.create({ data: { tenantId, enabled: false, knowledge: ready } });
      await Promise.allSettled([
        settings.updateSettings(tenantId, 'a', { enabled: true }),
        settings.updateSettings(tenantId, 'b', { knowledge: { pitch: '' } }),
      ]);
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
      if (row.enabled && !settings.knowledgeReady(row.knowledge)) broken += 1;
    }
    expect(broken).toBe(0);
  });
});
