jest.mock('../../src/config/database', () => ({
  prisma: {
    mailAccount: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
    user: { findFirst: jest.fn() },
    $transaction: jest.fn(),
  },
}));

jest.mock('../../src/common/utils/secret-crypto', () => ({
  encryptSecret: (value: string) => `encrypted:${value}`,
  decryptSecret: (value: string) => value.replace(/^encrypted:/, ''),
  isMaskedSecret: (value: string) => value === '••••••••',
}));

import { prisma } from '../../src/config/database';
import { mailAccountsRepository } from '../../src/modules/emails/mail-accounts.repository';

const db = prisma as any;

describe('personal mail accounts', () => {
  beforeEach(() => jest.clearAllMocks());

  it('scopes account access to the signed-in owner', async () => {
    db.mailAccount.findFirst.mockResolvedValue(null);

    await expect(mailAccountsRepository.get('user-a', 'account-b')).rejects.toMatchObject({ statusCode: 404 });
    expect(db.mailAccount.findFirst).toHaveBeenCalledWith({
      where: { id: 'account-b', ownerUserId: 'user-a', isActive: true },
    });
  });

  it('stores each new account credential encrypted and makes the first account default', async () => {
    db.user.findFirst.mockResolvedValue({ id: 'user-a' });
    db.mailAccount.findUnique.mockResolvedValue(null);
    db.mailAccount.findFirst.mockResolvedValue(null);
    db.mailAccount.create.mockImplementation(({ data }: any) => Promise.resolve({ id: 'account-a', ...data }));

    const result = await mailAccountsRepository.create('user-a', 'tenant-a', ' A@Example.com ', {
      smtp: { host: 'smtp.example.com', username: 'a@example.com', password: 'smtp-secret' },
      imap: { host: 'imap.example.com', username: 'a@example.com', password: 'imap-secret' },
    });

    expect(db.mailAccount.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        address: 'a@example.com', ownerUserId: 'user-a', tenantId: 'tenant-a', isDefault: true,
        smtp: expect.objectContaining({ username: 'encrypted:a@example.com', password: 'encrypted:smtp-secret' }),
        imap: expect.objectContaining({ password: 'encrypted:imap-secret' }),
      }),
    }));
    expect(result.smtp.passwordMasked).toBe('••••••••');
    expect(result.imap.passwordMasked).toBe('••••••••');
  });

  it('does not return disconnected accounts to the switcher', async () => {
    db.mailAccount.findMany.mockResolvedValue([]);
    expect(await mailAccountsRepository.list('user-a')).toEqual([]);
    expect(db.mailAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { ownerUserId: 'user-a', isActive: true },
    }));
  });

  it('rejects connecting one inbox under a different sender address', async () => {
    await expect(mailAccountsRepository.create('user-a', 'tenant-a', 'alias@example.com', {
      smtp: { username: 'owner@example.com' },
    })).rejects.toMatchObject({ statusCode: 400 });
    expect(db.mailAccount.create).not.toHaveBeenCalled();
  });
});
