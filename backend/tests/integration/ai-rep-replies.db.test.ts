// Database-backed check of findNewReplies (Phase 1 Task 5).
// Runs only against a throwaway local database: set AI_REP_QA_DB=1 and DATABASE_URL.
import { randomUUID } from 'crypto';
import { prisma } from '../../src/config/database';
import { findNewReplies } from '../../src/modules/ai-rep/ai-rep.replies';

const run = process.env.AI_REP_QA_DB === '1' ? describe : describe.skip;

run('findNewReplies against a real database', () => {
  const suffix = randomUUID().slice(0, 8);
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const leadEmail = `Lead.${suffix}@Example.test`;
  const startedAt = new Date('2026-12-01T00:00:00Z');
  const lastInboundAt = new Date('2026-12-05T00:00:00Z');

  const mail = (tenantId: string, id: string, extra: Record<string, unknown>) =>
    prisma.email.create({
      data: {
        id,
        tenantId,
        fromAddress: leadEmail.toLowerCase(),
        toAddresses: [{ email: 'rep@example.test', name: 'Rep' }],
        subject: `subject ${id}`,
        bodyText: `body ${id}`,
        status: 'RECEIVED',
        ...extra,
      } as never,
    });

  const ids = {
    newA: randomUUID(),
    newB: randomUUID(),
    nullReceived: randomUUID(),
    atBoundary: randomUUID(),
    old: randomUUID(),
    sent: randomUUID(),
    deleted: randomUUID(),
    otherSender: randomUUID(),
    otherTenant: randomUUID(),
    oldNullReceived: randomUUID(),
  };

  beforeAll(async () => {
    await prisma.tenant.create({ data: { id: tenantA, name: `QA A ${suffix}`, slug: `qa-a-${suffix}` } as never });
    await prisma.tenant.create({ data: { id: tenantB, name: `QA B ${suffix}`, slug: `qa-b-${suffix}` } as never });
    await mail(tenantA, ids.newA, { receivedAt: new Date('2026-12-06T10:00:00Z') });
    await mail(tenantA, ids.newB, { receivedAt: new Date('2026-12-07T10:00:00Z'), fromAddress: leadEmail.toUpperCase() });
    await mail(tenantA, ids.nullReceived, { receivedAt: null, createdAt: new Date('2026-12-06T12:00:00Z') });
    await mail(tenantA, ids.atBoundary, { receivedAt: lastInboundAt });
    await mail(tenantA, ids.old, { receivedAt: new Date('2026-12-04T00:00:00Z') });
    await mail(tenantA, ids.oldNullReceived, { receivedAt: null, createdAt: new Date('2026-12-04T06:00:00Z') });
    await mail(tenantA, ids.sent, { receivedAt: new Date('2026-12-08T00:00:00Z'), status: 'SENT', folder: 'SENT' });
    await mail(tenantA, ids.deleted, { receivedAt: new Date('2026-12-08T00:00:00Z'), deletedAt: new Date() });
    await mail(tenantA, ids.otherSender, { receivedAt: new Date('2026-12-08T00:00:00Z'), fromAddress: `someone.${suffix}@example.test` });
    await mail(tenantB, ids.otherTenant, { receivedAt: new Date('2026-12-08T00:00:00Z') });
  });

  afterAll(async () => {
    await prisma.email.deleteMany({ where: { tenantId: { in: [tenantA, tenantB] } } });
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantA, tenantB] } } });
    await prisma.$disconnect();
  });

  it('returns only new RECEIVED, non-deleted mail from the lead in this tenant, oldest first, case-insensitively', async () => {
    const found = await findNewReplies({ tenantId: tenantA, startedAt, lastInboundAt }, { email: `  ${leadEmail}  ` });
    expect(found.map((f) => f.id)).toEqual([ids.newA, ids.nullReceived, ids.newB]);
    expect(found[0]).toMatchObject({ subject: `subject ${ids.newA}`, bodyText: `body ${ids.newA}` });
    expect(found[1].at.toISOString()).toBe('2026-12-06T12:00:00.000Z');
  });

  it('uses startedAt when nothing was handled yet', async () => {
    const found = await findNewReplies({ tenantId: tenantA, startedAt, lastInboundAt: null }, { email: leadEmail });
    expect(found.map((f) => f.id)).toEqual([ids.old, ids.oldNullReceived, ids.atBoundary, ids.newA, ids.nullReceived, ids.newB]);
  });

  it('never returns another tenant\'s mail', async () => {
    const found = await findNewReplies({ tenantId: tenantB, startedAt, lastInboundAt }, { email: leadEmail });
    expect(found.map((f) => f.id)).toEqual([ids.otherTenant]);
  });

  it('returns nothing once the newest reply has been handled', async () => {
    const found = await findNewReplies({ tenantId: tenantA, startedAt, lastInboundAt: new Date('2026-12-07T10:00:00Z') }, { email: leadEmail });
    expect(found).toEqual([]);
  });

  it('still returns the newest reply (by received time) when there are more than 20 new ones', async () => {
    const tenantC = randomUUID();
    await prisma.tenant.create({ data: { id: tenantC, name: `QA C ${suffix}`, slug: `qa-c-${suffix}` } as never });
    try {
      // The newest message is synced first (oldest createdAt), then a backlog of 25 older replies.
      const newest = randomUUID();
      await mail(tenantC, newest, { receivedAt: new Date('2026-12-09T00:00:00Z'), createdAt: new Date('2026-12-09T00:00:01Z') });
      for (let i = 0; i < 25; i += 1) {
        await mail(tenantC, randomUUID(), {
          receivedAt: new Date(Date.UTC(2026, 11, 6, 0, i)),
          createdAt: new Date(Date.UTC(2026, 11, 9, 1, i)),
        });
      }
      const found = await findNewReplies({ tenantId: tenantC, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found.length).toBeGreaterThan(0);
      expect(found[found.length - 1].id).toBe(newest);
    } finally {
      await prisma.email.deleteMany({ where: { tenantId: tenantC } });
      await prisma.tenant.deleteMany({ where: { id: tenantC } });
    }
  });
  // Round 2: follow-ups to T5-QA-1.
  const withTenant = async (fn: (tenantId: string) => Promise<void>) => {
    const tenantId = randomUUID();
    const slug = `qa-r2-${randomUUID().slice(0, 8)}`;
    await prisma.tenant.create({ data: { id: tenantId, name: `QA ${slug}`, slug } as never });
    try {
      await fn(tenantId);
    } finally {
      await prisma.email.deleteMany({ where: { tenantId } });
      await prisma.tenant.deleteMany({ where: { id: tenantId } });
    }
  };

  it('returns the newest reply first-synced when there are exactly 21 new ones (one past the limit)', async () => {
    await withTenant(async (tenantId) => {
      const newest = randomUUID();
      await mail(tenantId, newest, { receivedAt: new Date('2026-12-08T23:59:00Z'), createdAt: new Date('2026-12-06T00:00:00Z') });
      for (let i = 0; i < 20; i += 1) {
        await mail(tenantId, randomUUID(), {
          receivedAt: new Date(Date.UTC(2026, 11, 6, 1, i)),
          createdAt: new Date(Date.UTC(2026, 11, 9, 2, i)),
        });
      }
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found).toHaveLength(20);
      expect(found[found.length - 1].id).toBe(newest);
      // oldest first, strictly by the effective time
      const times = found.map((f) => f.at.getTime());
      expect([...times].sort((a, b) => a - b)).toEqual(times);
    });
  });

  it('still returns the newest reply when it has no receivedAt (uses createdAt) and 25 older replies have one', async () => {
    await withTenant(async (tenantId) => {
      const newestNoReceived = randomUUID();
      await mail(tenantId, newestNoReceived, { receivedAt: null, createdAt: new Date('2026-12-09T00:00:00Z') });
      for (let i = 0; i < 25; i += 1) {
        await mail(tenantId, randomUUID(), {
          receivedAt: new Date(Date.UTC(2026, 11, 6, 0, i)),
          createdAt: new Date(Date.UTC(2026, 11, 6, 0, i, 5)),
        });
      }
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found.length).toBeGreaterThan(0);
      // Spec: "receivedAt (or createdAt when null)". This mail is the newest by that key.
      expect(found[found.length - 1].id).toBe(newestNoReceived);
    });
  });

  it('ignores a backfilled old reply (old receivedAt, new createdAt) even with a large backlog', async () => {
    await withTenant(async (tenantId) => {
      for (let i = 0; i < 30; i += 1) {
        await mail(tenantId, randomUUID(), {
          receivedAt: new Date(Date.UTC(2026, 11, 2, 0, i)),
          createdAt: new Date(Date.UTC(2026, 11, 9, 0, i)),
        });
      }
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found).toEqual([]);
    });
  });

  it('maps null subject/body to empty strings and keeps a huge body intact', async () => {
    await withTenant(async (tenantId) => {
      const big = 'x'.repeat(200_000);
      const a = randomUUID();
      const b = randomUUID();
      await mail(tenantId, a, { receivedAt: new Date('2026-12-06T00:00:00Z'), subject: '', bodyText: null });
      await mail(tenantId, b, { receivedAt: new Date('2026-12-07T00:00:00Z'), bodyText: big });
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found.map((f) => f.id)).toEqual([a, b]);
      expect(found[0]).toMatchObject({ subject: '', bodyText: '' });
      expect(found[1].bodyText).toHaveLength(200_000);
    });
  });

  it('is stable for two replies with the same receivedAt and never returns them twice', async () => {
    await withTenant(async (tenantId) => {
      const at = new Date('2026-12-07T00:00:00Z');
      const a = randomUUID();
      const b = randomUUID();
      await mail(tenantId, a, { receivedAt: at, createdAt: new Date('2026-12-07T00:00:01Z') });
      await mail(tenantId, b, { receivedAt: at, createdAt: new Date('2026-12-07T00:00:02Z') });
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(new Set(found.map((f) => f.id))).toEqual(new Set([a, b]));
      expect(found).toHaveLength(2);
      // after handling, setting lastInboundAt to that time hides both
      const after = await findNewReplies({ tenantId, startedAt, lastInboundAt: at }, { email: leadEmail });
      expect(after).toEqual([]);
    });
  });

  it('does not match a lead email as a substring', async () => {
    await withTenant(async (tenantId) => {
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-07T00:00:00Z'), fromAddress: `x${leadEmail.toLowerCase()}` });
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-07T00:00:00Z'), fromAddress: `${leadEmail.toLowerCase()}.evil` });
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail })).toEqual([]);
    });
  });

  it('treats "_" in a lead email literally: a different person\'s mail is not this lead\'s reply', async () => {
    await withTenant(async (tenantId) => {
      // Underscores are common in real addresses. Mail from john.doe must not count as john_doe's reply.
      const lead = `john_doe.${suffix}@example.test`;
      const own = randomUUID();
      await mail(tenantId, own, { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: lead });
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-07T00:00:00Z'), fromAddress: `john.doe.${suffix}@example.test` });
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-07T00:00:00Z'), fromAddress: `johnxdoe.${suffix}@example.test` });
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: lead });
      expect(found.map((f) => f.id)).toEqual([own]);
    });
  });

  it('treats "%" in a lead email literally', async () => {
    await withTenant(async (tenantId) => {
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-07T00:00:00Z'), fromAddress: `abc.${suffix}@example.test` });
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: `%.${suffix}@example.test` })).toEqual([]);
    });
  });

  // Round 3: re-verify the T5-QA-2 / T5-QA-3 fixes and their edges.
  it('escaping does not break a literal match: a lead whose address really contains "_", "%" or "\\" still gets its own reply (case-insensitive)', async () => {
    await withTenant(async (tenantId) => {
      const underscore = randomUUID();
      const percent = randomUUID();
      const backslash = randomUUID();
      await mail(tenantId, underscore, { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: `john_doe.${suffix}@example.test` });
      await mail(tenantId, percent, { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: `a%b.${suffix}@example.test` });
      await mail(tenantId, backslash, { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: `a\\b.${suffix}@example.test` });
      expect((await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: `JOHN_DOE.${suffix}@Example.test` })).map((f) => f.id)).toEqual([underscore]);
      expect((await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: `A%B.${suffix}@example.test` })).map((f) => f.id)).toEqual([percent]);
      expect((await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: `a\\b.${suffix}@example.test` })).map((f) => f.id)).toEqual([backslash]);
    });
  });

  it('treats "\\" in a lead email literally: "a\\_b" does not match "a\\xb" or "axb"', async () => {
    await withTenant(async (tenantId) => {
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: `a\\xb.${suffix}@example.test` });
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: `axb.${suffix}@example.test` });
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: `a_b.${suffix}@example.test` });
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: `a\\_b.${suffix}@example.test` })).toEqual([]);
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: `a\\b.${suffix}@example.test` })).toEqual([]);
    });
  });

  it('a lead email of only "%" or "_" matches nothing', async () => {
    await withTenant(async (tenantId) => {
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-06T00:00:00Z'), fromAddress: 'x' });
      await mail(tenantId, randomUUID(), { receivedAt: new Date('2026-12-06T00:00:00Z') });
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: '%' })).toEqual([]);
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: '_' })).toEqual([]);
      expect(await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: '   ' })).toEqual([]);
    });
  });

  it('T5-QA-3 exact repro: null-receivedAt reply created 2026-12-09 + 25 replies received 2026-12-06 -> last is the null one, 20 results, oldest first', async () => {
    await withTenant(async (tenantId) => {
      const nullOne = randomUUID();
      await mail(tenantId, nullOne, { receivedAt: null, createdAt: new Date('2026-12-09T00:00:00Z') });
      const received: string[] = [];
      for (let i = 0; i < 25; i += 1) {
        const id = randomUUID();
        received.push(id);
        await mail(tenantId, id, { receivedAt: new Date(Date.UTC(2026, 11, 6, 0, i)), createdAt: new Date(Date.UTC(2026, 11, 6, 0, i, 5)) });
      }
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found).toHaveLength(20);
      expect(found[19].id).toBe(nullOne);
      // the 19 newest received rows come before it, in order
      expect(found.slice(0, 19).map((f) => f.id)).toEqual(received.slice(6));
    });
  });

  it('merges many null-receivedAt rows with many received rows and keeps exactly the newest 20 by the effective time, no duplicates', async () => {
    await withTenant(async (tenantId) => {
      const all: { id: string; t: number }[] = [];
      // 25 received rows on even minutes, 25 null rows on odd minutes, all after lastInboundAt.
      for (let i = 0; i < 25; i += 1) {
        const r = randomUUID();
        const t = Date.UTC(2026, 11, 6, 0, i * 2);
        await mail(tenantId, r, { receivedAt: new Date(t), createdAt: new Date(Date.UTC(2026, 11, 9, 5, i)) });
        all.push({ id: r, t });
        const n = randomUUID();
        const tn = Date.UTC(2026, 11, 6, 0, i * 2 + 1);
        await mail(tenantId, n, { receivedAt: null, createdAt: new Date(tn) });
        all.push({ id: n, t: tn });
      }
      const expected = all.sort((a, b) => a.t - b.t).slice(-20).map((x) => x.id);
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found.map((f) => f.id)).toEqual(expected);
      expect(new Set(found.map((f) => f.id)).size).toBe(found.length);
    });
  });

  it('dedupes a null-receivedAt row returned by both queries (19 received + 5 newer null rows)', async () => {
    await withTenant(async (tenantId) => {
      const nulls: string[] = [];
      for (let i = 0; i < 19; i += 1) {
        await mail(tenantId, randomUUID(), { receivedAt: new Date(Date.UTC(2026, 11, 6, 0, i)) });
      }
      for (let i = 0; i < 5; i += 1) {
        const id = randomUUID();
        nulls.push(id);
        await mail(tenantId, id, { receivedAt: null, createdAt: new Date(Date.UTC(2026, 11, 8, 0, i)) });
      }
      const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
      expect(found).toHaveLength(20);
      expect(new Set(found.map((f) => f.id)).size).toBe(20);
      expect(found.slice(-5).map((f) => f.id)).toEqual(nulls);
    });
  });

  it('the second (null-receivedAt) query still respects tenant, status, deletedAt, sender and the since boundary', async () => {
    await withTenant(async (tenantId) => {
      await withTenant(async (otherTenant) => {
        for (let i = 0; i < 20; i += 1) {
          await mail(tenantId, randomUUID(), { receivedAt: new Date(Date.UTC(2026, 11, 6, 0, i)) });
        }
        const late = new Date('2026-12-09T00:00:00Z');
        await mail(otherTenant, randomUUID(), { receivedAt: null, createdAt: late });
        await mail(tenantId, randomUUID(), { receivedAt: null, createdAt: late, status: 'SENT', folder: 'SENT' });
        await mail(tenantId, randomUUID(), { receivedAt: null, createdAt: late, deletedAt: new Date() });
        await mail(tenantId, randomUUID(), { receivedAt: null, createdAt: late, fromAddress: `other.${suffix}@example.test` });
        await mail(tenantId, randomUUID(), { receivedAt: null, createdAt: new Date('2026-12-04T00:00:00Z') });
        await mail(tenantId, randomUUID(), { receivedAt: null, createdAt: lastInboundAt });
        const found = await findNewReplies({ tenantId, startedAt, lastInboundAt }, { email: leadEmail });
        expect(found).toHaveLength(20);
        expect(found.every((f) => f.at.getTime() < Date.UTC(2026, 11, 7))).toBe(true);
      });
    });
  });

});
