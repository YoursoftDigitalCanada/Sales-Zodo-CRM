jest.mock('../../src/config/redis', () => ({ getRedisClient: () => null }));
jest.mock('../../src/config/database', () => ({
  prisma: {
    aiFollowUpStep: { findUnique: jest.fn(), count: jest.fn() },
    aiFollowUpSequence: { update: jest.fn(), findMany: jest.fn() },
    emailSuppression: { findUnique: jest.fn(), upsert: jest.fn(), findMany: jest.fn() },
    email: { findFirst: jest.fn(), updateMany: jest.fn() },
  },
}));

import { prisma } from '../../src/config/database';
import {
  buildOutreachBody, isPersonalEmail, outreachService, readUnsubscribeToken, unsubscribeToken,
} from '../../src/modules/ai-agent/outreach.service';
import { robotsTxtAllows } from '../../src/modules/ai-agent/lead-finder/safe-fetch';

const db = prisma as unknown as Record<string, Record<string, jest.Mock>>;

beforeEach(() => {
  jest.clearAllMocks();
  process.env.PUBLIC_API_URL = 'https://sales.example.test';
  process.env.UNSUBSCRIBE_SECRET = 'test-secret';
});

describe('unsubscribe links', () => {
  it('round-trips the tenant and address', () => {
    const token = unsubscribeToken('tenant-1', ' Owner@Acme.CA ');
    expect(readUnsubscribeToken(token)).toEqual({ tenantId: 'tenant-1', email: 'owner@acme.ca' });
  });

  it('rejects a tampered token', () => {
    const token = unsubscribeToken('tenant-1', 'owner@acme.ca');
    const [payload, signature] = token.split('.');
    const forged = Buffer.from('tenant-2|owner@acme.ca').toString('base64url');
    expect(readUnsubscribeToken(`${forged}.${signature}`)).toBeNull();
    expect(readUnsubscribeToken(`${payload}.x${signature.slice(1)}`)).toBeNull();
    expect(readUnsubscribeToken('garbage')).toBeNull();
  });

  it('adds an unsubscribe link to outreach mail', () => {
    const body = buildOutreachBody('tenant-1', 'owner@acme.ca', 'Hi Sam,\n\nQuick question.');
    expect(body.bodyText).toContain('https://sales.example.test/api/v1/public/unsubscribe/');
    expect(body.bodyHtml).toContain('Unsubscribe</a>');
    expect(body.bodyHtml).toContain('<p>Hi Sam,</p>');
  });

  it('escapes HTML in the body', () => {
    expect(buildOutreachBody('t', 'a@b.ca', '<script>x</script>').bodyHtml).not.toContain('<script>');
  });
});

describe('personal addresses', () => {
  it('flags free-mail domains only', () => {
    expect(isPersonalEmail('sam@gmail.com')).toBe(true);
    expect(isPersonalEmail('sam@Hotmail.ca')).toBe(true);
    expect(isPersonalEmail('sam@acmeroofing.ca')).toBe(false);
  });
});

describe('scheduled follow-up gate', () => {
  const sequence = { id: 'seq-1', tenantId: 'tenant-1', recipientEmail: 'owner@acme.ca', status: 'ACTIVE', stopReason: null, startedAt: new Date('2026-12-01') };

  it('lets ordinary drafts through', async () => {
    db.aiFollowUpStep.findUnique.mockResolvedValue(null);
    await expect(outreachService.holdReasonForScheduledDraft({ id: 'e1', tenantId: 'tenant-1' })).resolves.toBeNull();
  });

  it('stops the sequence when the lead replied', async () => {
    db.aiFollowUpStep.findUnique.mockResolvedValue({ sequence });
    db.emailSuppression.findUnique.mockResolvedValue(null);
    db.email.findFirst.mockResolvedValue({ id: 'reply-1' });
    db.aiFollowUpSequence.update.mockResolvedValue({ ...sequence, status: 'STOPPED', steps: [{ emailId: 'e1' }, { emailId: 'e2' }] });
    db.email.updateMany.mockResolvedValue({ count: 1 });

    await expect(outreachService.holdReasonForScheduledDraft({ id: 'e1', tenantId: 'tenant-1' })).resolves.toMatch(/replied/);
    expect(db.aiFollowUpSequence.update).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'STOPPED', stopReason: 'Lead replied' }) }));
    expect(db.email.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['e1', 'e2'] }, status: 'DRAFT' }, data: { scheduledFor: null } });
  });

  it('stops the sequence when the address is on the do-not-email list', async () => {
    db.aiFollowUpStep.findUnique.mockResolvedValue({ sequence });
    db.emailSuppression.findUnique.mockResolvedValue({ id: 's1' });
    db.aiFollowUpSequence.update.mockResolvedValue({ ...sequence, steps: [] });
    db.email.updateMany.mockResolvedValue({ count: 0 });
    await expect(outreachService.holdReasonForScheduledDraft({ id: 'e1', tenantId: 'tenant-1' })).resolves.toMatch(/do-not-email/);
  });

  it('holds steps of a stopped sequence', async () => {
    db.aiFollowUpStep.findUnique.mockResolvedValue({ sequence: { ...sequence, status: 'STOPPED', stopReason: 'Unsubscribed' } });
    await expect(outreachService.holdReasonForScheduledDraft({ id: 'e1', tenantId: 'tenant-1' })).resolves.toMatch(/Unsubscribed/);
  });

  it('sends when there is no reply', async () => {
    db.aiFollowUpStep.findUnique.mockResolvedValue({ sequence });
    db.emailSuppression.findUnique.mockResolvedValue(null);
    db.email.findFirst.mockResolvedValue(null);
    db.aiFollowUpStep.count.mockResolvedValue(2);
    await expect(outreachService.holdReasonForScheduledDraft({ id: 'e1', tenantId: 'tenant-1' })).resolves.toBeNull();
    expect(db.aiFollowUpSequence.update).not.toHaveBeenCalled();
  });
});

describe('robots.txt', () => {
  const robots = [
    'User-agent: Googlebot', 'Disallow: /',
    '', 'User-agent: *', 'Disallow: /private', 'Allow: /private/contact', 'Disallow: /*.pdf$',
  ].join('\n');

  it('applies only the * group, longest rule wins', () => {
    expect(robotsTxtAllows(robots, ['/', '/contact', '/private', '/private/contact', '/menu.pdf', '/menu.pdf.html'])).toEqual({
      '/': true, '/contact': true, '/private': false, '/private/contact': true, '/menu.pdf': false, '/menu.pdf.html': true,
    });
  });

  it('blocks everything with Disallow: /', () => {
    expect(robotsTxtAllows('User-agent: *\nDisallow: /', ['/', '/contact'])).toEqual({ '/': false, '/contact': false });
  });
});
