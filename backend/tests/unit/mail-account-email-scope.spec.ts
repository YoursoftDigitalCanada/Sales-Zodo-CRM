jest.mock('../../src/config/database', () => ({
  prisma: {
    email: { findMany: jest.fn(), count: jest.fn(), create: jest.fn() },
  },
}));

import { prisma } from '../../src/config/database';
import { emailsRepository } from '../../src/modules/emails/emails.repository';

const db = prisma as any;

describe('mail account message isolation', () => {
  beforeEach(() => jest.clearAllMocks());

  it('limits folder listings to the selected account and owner', async () => {
    db.email.findMany.mockResolvedValue([]);
    db.email.count.mockResolvedValue(0);

    await emailsRepository.findMany('tenant-a', 'user-a', { mailAccountId: 'account-a', folder: 'INBOX' });

    expect(db.email.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-a', mailboxOwnerUserId: 'user-a', mailAccountId: 'account-a', folder: 'INBOX',
      }),
    }));
  });

  it('stores sent messages in the account selected for delivery', async () => {
    db.email.create.mockResolvedValue({ id: 'email-a' });

    await emailsRepository.send('tenant-a', {
      toAddresses: [{ email: 'buyer@example.com' }], subject: 'Hello',
    }, { mailboxOwnerUserId: 'user-a', mailAccountId: 'account-a' });

    expect(db.email.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-a', mailboxOwnerUserId: 'user-a', mailAccountId: 'account-a', folder: 'SENT',
      }),
    }));
  });
});
