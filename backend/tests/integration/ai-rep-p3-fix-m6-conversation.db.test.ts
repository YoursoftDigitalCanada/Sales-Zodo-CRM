/**
 * Fix round 1 (M6): the lead conversation shows an email's subject and body only to the owner of its mailbox,
 * the rule the Emails module applies. Runs only when AI_REP_QA_DATABASE_URL equals DATABASE_URL (a throwaway database).
 */
import { randomUUID } from 'crypto';

jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));

const url = process.env.AI_REP_QA_DATABASE_URL;
const describeDb = url && process.env.DATABASE_URL === url ? describe : describe.skip;

describeDb('conversation: email visibility follows the mailbox', () => {
  let prisma: any;
  const run = randomUUID().slice(0, 6);
  const tenantId = `fix-m6-conv-${run}`;
  const userIds: string[] = [];
  let me: any; let other: any; let lead: any;

  beforeAll(async () => {
    prisma = require('../../src/config/database').prisma;
    await prisma.tenant.create({ data: { id: tenantId, name: tenantId, slug: tenantId } as any });
    for (const key of ['me', 'other']) {
      const u = await prisma.user.create({ data: { email: `${key}-${run}@qa.invalid`, passwordHash: 'x', firstName: key, lastName: 'Fix' } as any });
      userIds.push(u.id);
      if (key === 'me') me = u; else other = u;
    }
    lead = await prisma.lead.create({ data: { tenantId, firstName: 'Lead', lastName: 'Fix', email: `l-${run}@acme-qa.invalid`, phone: '+16475591000' } as any });
    const mk = (subject: string, owner: string | null, min: number) => prisma.email.create({ data: { tenantId, leadId: lead.id, fromAddress: 'a@x.test', toAddresses: [], subject, bodyText: `body of ${subject}`, status: 'SENT', folder: 'SENT', sentAt: new Date(Date.UTC(2026, 5, 1, 10, min)), mailboxOwnerUserId: owner } });
    await mk('mine', me.id, 1);
    await mk('theirs', other.id, 2);
    await mk('nobody', null, 3);
  }, 60_000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.email.deleteMany({ where: { tenantId } });
    await prisma.lead.deleteMany({ where: { tenantId } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
    await prisma.$disconnect();
  }, 60_000);

  it("shows the caller's own mailbox in full and hides everyone else's subject and body", async () => {
    const { conversation } = require('../../src/modules/ai-rep/ai-rep.messages');
    const res = await conversation(tenantId, lead.id, { userId: me.id }, {});
    expect(res.items).toHaveLength(3);
    const text = JSON.stringify(res);
    expect(text).toContain('body of mine');
    expect(text).not.toContain('body of theirs');
    expect(text).not.toContain('body of nobody');
    expect(text).not.toContain('"theirs"');
    const hidden = res.items.filter((i: any) => i.restricted);
    expect(hidden).toHaveLength(2);
    expect(hidden.every((i: any) => i.title === 'Email from another mailbox' && i.text === '')).toBe(true);
  });

  it('shows nothing of any email to a caller without a user', async () => {
    const { conversation } = require('../../src/modules/ai-rep/ai-rep.messages');
    const res = await conversation(tenantId, lead.id, { userId: null }, {});
    expect(JSON.stringify(res)).not.toMatch(/body of/);
  });
});
