// QA round 3: "on" vs "knowledge" races in AI Sales Rep settings on a real
// PostgreSQL database (re-verifies T2-QA-3 and hunts for new holes in the
// conditional writes). Opt-in: runs only with AI_REP_DB_TESTS=1 and
// DATABASE_URL pointing at a throwaway database with every migration applied.

import { randomUUID } from 'crypto';

const run = process.env.AI_REP_DB_TESTS === '1';
const d = run ? describe : describe.skip;

d('ai-rep settings round 3 (database)', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { prisma } = require('../../src/config/database');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const settings = require('../../src/modules/ai-rep/ai-rep.settings');
  const prefix = `qa3-${randomUUID().slice(0, 8)}-`;
  const ready = {
    pitch: 'We build fast websites.',
    callToAction: 'a 15-minute call',
    products: [{ name: 'Website design', description: 'Fast sites' }],
  };
  const ready2 = {
    pitch: 'We run paid ads that pay back.',
    callToAction: 'a free audit',
    products: [{ name: 'Google Ads', description: 'Managed campaigns' }],
  };

  const broken = (row: any) => row.enabled && !settings.knowledgeReady(row.knowledge);

  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: { startsWith: prefix } } });
    await prisma.$disconnect();
  });

  it('T2-QA-3: switching on while another admin saves empty knowledge, 30 rounds, never on with knowledge not ready', async () => {
    let bad = 0;
    for (let i = 0; i < 30; i++) {
      const tenantId = `${prefix}en${i}`;
      await prisma.aiRepSettings.create({ data: { tenantId, enabled: false, knowledge: ready } });
      const out = await Promise.allSettled([
        settings.updateSettings(tenantId, 'a', { enabled: true }),
        settings.updateSettings(tenantId, 'b', { knowledge: { pitch: '' } }),
      ]);
      // At least one save must succeed; a failure is a 400 (not ready) or 409.
      expect(out.some((o) => o.status === 'fulfilled')).toBe(true);
      for (const o of out) if (o.status === 'rejected') expect([400, 409]).toContain((o.reason as any).statusCode);
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
      if (broken(row)) bad += 1;
    }
    expect(bad).toBe(0);
  });

  it('T2-QA-3 reversed order of the calls, 30 rounds', async () => {
    let bad = 0;
    for (let i = 0; i < 30; i++) {
      const tenantId = `${prefix}rev${i}`;
      await prisma.aiRepSettings.create({ data: { tenantId, enabled: false, knowledge: ready } });
      await Promise.allSettled([
        settings.updateSettings(tenantId, 'b', { knowledge: { pitch: '' } }),
        settings.updateSettings(tenantId, 'a', { enabled: true }),
      ]);
      if (broken(await prisma.aiRepSettings.findUnique({ where: { tenantId } }))) bad += 1;
    }
    expect(bad).toBe(0);
  });

  it('mixed storm (enable, empty knowledge, ready knowledge, switch off, pause) keeps the invariant, 20 rounds', async () => {
    let bad = 0;
    for (let i = 0; i < 20; i++) {
      const tenantId = `${prefix}storm${i}`;
      await prisma.aiRepSettings.create({ data: { tenantId, enabled: false, knowledge: ready } });
      const ops = [
        () => settings.updateSettings(tenantId, 'a', { enabled: true }),
        () => settings.updateSettings(tenantId, 'b', { knowledge: { pitch: '' } }),
        () => settings.updateSettings(tenantId, 'c', { knowledge: ready2 }),
        () => settings.updateSettings(tenantId, 'd', { enabled: true }),
        () => settings.updateSettings(tenantId, 'e', { knowledge: { pitch: 'only a pitch' } }),
        () => settings.updateSettings(tenantId, 'f', { paused: true }),
        () => settings.updateSettings(tenantId, 'g', { enabled: false }),
        () => settings.updateSettings(tenantId, 'h', { enabled: true, knowledge: ready }),
      ];
      // rotate the order each round
      const order = ops.map((_, k) => ops[(k + i) % ops.length]);
      const out = await Promise.allSettled(order.map((op) => op()));
      for (const o of out) if (o.status === 'rejected') expect([400, 409]).toContain((o.reason as any).statusCode);
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
      if (broken(row)) bad += 1;
      expect(row.paused).toBe(true);
    }
    expect(bad).toBe(0);
  });

  it('switching on keeps retrying and ends in 409 (feature stays off) when knowledge keeps changing under it', async () => {
    const tenantId = `${prefix}conflict`;
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: false, knowledge: ready } });
    const realFind = prisma.aiRepSettings.findUnique.bind(prisma.aiRepSettings);
    let flip = 0;
    jest.spyOn(prisma.aiRepSettings, 'findUnique').mockImplementation(async (args: any) => {
      const row = await realFind(args);
      // Another admin saves different (still ready) knowledge right after every read.
      flip += 1;
      await prisma.$executeRawUnsafe(
        'UPDATE "AiRepSettings" SET "knowledge" = $1::jsonb WHERE "tenantId" = $2',
        JSON.stringify(flip % 2 ? ready2 : ready),
        tenantId,
      );
      return row;
    });
    await expect(settings.updateSettings(tenantId, 'a', { enabled: true })).rejects.toMatchObject({ statusCode: 409 });
    jest.restoreAllMocks();
    const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    expect(row.enabled).toBe(false);
  });

  it('a draft knowledge save while off is re-checked (400) when the feature was switched on right after its read', async () => {
    const tenantId = `${prefix}flipon`;
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: false, knowledge: ready } });
    const realFind = prisma.aiRepSettings.findUnique.bind(prisma.aiRepSettings);
    let first = true;
    jest.spyOn(prisma.aiRepSettings, 'findUnique').mockImplementation(async (args: any) => {
      const row = await realFind(args);
      if (first) {
        first = false;
        await prisma.aiRepSettings.updateMany({ where: { tenantId }, data: { enabled: true } });
      }
      return row;
    });
    await expect(settings.updateSettings(tenantId, 'b', { knowledge: { pitch: '' } })).rejects.toMatchObject({ statusCode: 400 });
    jest.restoreAllMocks();
    const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    expect(row).toMatchObject({ enabled: true });
    expect(settings.knowledgeReady(row.knowledge)).toBe(true);
  });

  it('switching on works when stored knowledge was written with a different key order and spacing (no false 409)', async () => {
    const tenantId = `${prefix}keyorder`;
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: false } });
    await prisma.$executeRawUnsafe(
      'UPDATE "AiRepSettings" SET "knowledge" = $1::jsonb WHERE "tenantId" = $2',
      '{ "products": [ {"description":"Fast sites","name":"Website design"} ],   "callToAction":"a 15-minute call", "pitch":"We build fast websites." }',
      tenantId,
    );
    const s = await settings.updateSettings(tenantId, 'a', { enabled: true });
    expect(s.enabled).toBe(true);
  });

  it('switching on with large, unicode knowledge (20 products at max length) succeeds and keeps the knowledge byte-for-byte', async () => {
    const tenantId = `${prefix}big`;
    const big = {
      pitch: 'é'.repeat(600),
      callToAction: '📞'.repeat(80),
      products: Array.from({ length: 20 }, (_, i) => ({
        name: `${i}-${'ü'.repeat(70)}`,
        description: 'd'.repeat(500),
        benefits: Array.from({ length: 6 }, () => 'b'.repeat(160)),
      })),
      faqs: Array.from({ length: 40 }, () => ({ question: 'q'.repeat(300), answer: 'a "\\'.repeat(250) })),
    };
    await settings.updateSettings(tenantId, 'a', { knowledge: big });
    const before = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    const s = await settings.updateSettings(tenantId, 'a', { enabled: true });
    expect(s.enabled).toBe(true);
    const after = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    expect(after.knowledge).toEqual(before.knowledge);
  });

  it('switching on is still blocked when stored knowledge is the JSON null literal', async () => {
    const tenantId = `${prefix}jsonnull`;
    await prisma.aiRepSettings.create({ data: { tenantId, enabled: false } });
    await prisma.$executeRawUnsafe(`UPDATE "AiRepSettings" SET "knowledge" = 'null'::jsonb WHERE "tenantId" = $1`, tenantId);
    await expect(settings.updateSettings(tenantId, 'a', { enabled: true })).rejects.toMatchObject({ statusCode: 400 });
    const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
    expect(row.enabled).toBe(false);
  });

  it('a race in one tenant never changes another tenant', async () => {
    const t1 = `${prefix}iso1`;
    const t2 = `${prefix}iso2`;
    await prisma.aiRepSettings.create({ data: { tenantId: t1, enabled: false, knowledge: ready } });
    await prisma.aiRepSettings.create({ data: { tenantId: t2, enabled: false, knowledge: ready2 } });
    await Promise.allSettled([
      settings.updateSettings(t1, 'a', { enabled: true }),
      settings.updateSettings(t1, 'b', { knowledge: { pitch: '' } }),
    ]);
    const other = await prisma.aiRepSettings.findUnique({ where: { tenantId: t2 } });
    expect(other).toMatchObject({ enabled: false, knowledge: ready2 });
  });

  it('pause and switch off never get a 409 while knowledge saves run at the same time', async () => {
    for (let i = 0; i < 10; i++) {
      const tenantId = `${prefix}nop409${i}`;
      await prisma.aiRepSettings.create({ data: { tenantId, enabled: true, knowledge: ready } });
      const out = await Promise.allSettled([
        settings.updateSettings(tenantId, 'a', { paused: true }),
        settings.updateSettings(tenantId, 'b', { knowledge: ready2 }),
        settings.updateSettings(tenantId, 'c', { enabled: false }),
        settings.updateSettings(tenantId, 'd', { knowledge: ready }),
      ]);
      expect(out[0].status).toBe('fulfilled');
      expect(out[2].status).toBe('fulfilled');
      const row = await prisma.aiRepSettings.findUnique({ where: { tenantId } });
      expect(row).toMatchObject({ paused: true, enabled: false });
    }
  });
});
