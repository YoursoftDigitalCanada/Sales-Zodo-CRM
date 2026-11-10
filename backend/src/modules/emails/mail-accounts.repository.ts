import { MailAccount, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { decryptSecret, encryptSecret, isMaskedSecret } from '../../common/utils/secret-crypto';
import { normalizeImapTransportConfig, normalizeSmtpTransportConfig } from '../../common/utils/email-transport';
import type { MailboxRuntimeConfig } from './mailbox.repository';
import { MailboxSettingsResponseDto, UpdateMailboxSettingsDto } from './emails.dto';

type JsonMap = Record<string, unknown>;
const MASKED = '••••••••';

function object(value: unknown): JsonMap {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonMap : {};
}

function secret(existing: unknown, next: string | undefined): string {
  if (next === undefined || isMaskedSecret(next)) return String(existing || '');
  return next ? encryptSecret(next) : '';
}

function mergeSettings(existing: MailAccount | null, data: UpdateMailboxSettingsDto) {
  const previousSmtp = object(existing?.smtp);
  const previousImap = object(existing?.imap);
  const smtp = {
    ...previousSmtp, ...data.smtp,
    username: secret(previousSmtp.username, data.smtp?.username),
    password: secret(previousSmtp.password, data.smtp?.password),
  };
  const imap = {
    ...previousImap, ...data.imap,
    username: secret(previousImap.username, data.imap?.username),
    password: secret(previousImap.password, data.imap?.password),
  };
  return { smtp: smtp as Prisma.InputJsonValue, imap: imap as Prisma.InputJsonValue };
}

function toSettings(account: MailAccount): MailboxSettingsResponseDto {
  const smtp = object(account.smtp);
  const imap = object(account.imap);
  const smtpUser = decryptSecret(String(smtp.username || ''));
  const smtpPass = decryptSecret(String(smtp.password || ''));
  const imapUser = decryptSecret(String(imap.username || ''));
  const imapPass = decryptSecret(String(imap.password || ''));
  const normalizedSmtp = normalizeSmtpTransportConfig({
    host: String(smtp.host || ''), port: Number(smtp.port || 587), username: smtpUser,
    encryption: String(smtp.encryption || 'STARTTLS'), senderName: String(smtp.senderName || account.displayName || ''),
    senderEmail: account.address,
  });
  const normalizedImap = normalizeImapTransportConfig({
    host: String(imap.host || ''), port: Number(imap.port || 993), username: imapUser,
    encryption: String(imap.encryption || 'SSL/TLS'),
  });
  return {
    mailboxAddress: account.address,
    smtp: {
      host: normalizedSmtp.host, port: normalizedSmtp.port, username: smtpUser,
      passwordMasked: smtpPass ? MASKED : '', encryption: normalizedSmtp.encryption as any,
      senderName: normalizedSmtp.senderName, senderEmail: account.address,
      signature: String(smtp.signature || ''), signatureLogoUrl: String(smtp.signatureLogoUrl || ''),
      signatureImageUrl: String(smtp.signatureImageUrl || ''),
      configured: Boolean(normalizedSmtp.host && smtpUser && smtpPass),
    },
    imap: {
      host: normalizedImap.host, port: normalizedImap.port, username: imapUser,
      passwordMasked: imapPass ? MASKED : '', encryption: normalizedImap.encryption as any,
      configured: Boolean(normalizedImap.host && imapUser && imapPass),
    },
  };
}

function toRuntime(account: MailAccount): MailboxRuntimeConfig & { accountId: string } {
  const smtp = object(account.smtp);
  const imap = object(account.imap);
  const settings = toSettings(account);
  return {
    accountId: account.id, tenantId: account.tenantId, userId: account.ownerUserId,
    mailboxAddress: account.address,
    smtp: {
      host: settings.smtp.host, port: settings.smtp.port,
      user: decryptSecret(String(smtp.username || '')),
      pass: decryptSecret(String(smtp.password || '')),
      encryption: settings.smtp.encryption,
      senderName: settings.smtp.senderName, senderEmail: account.address,
      signature: settings.smtp.signature,
      signatureLogoUrl: settings.smtp.signatureLogoUrl,
      signatureImageUrl: settings.smtp.signatureImageUrl,
    },
    imap: {
      host: settings.imap.host, port: settings.imap.port,
      user: decryptSecret(String(imap.username || '')),
      pass: decryptSecret(String(imap.password || '')),
      encryption: settings.imap.encryption,
    },
  };
}

export class MailAccountsRepository {
  async list(userId: string) {
    const accounts = await prisma.mailAccount.findMany({
      where: { ownerUserId: userId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      include: { _count: { select: { emails: { where: { folder: 'INBOX', isRead: false, deletedAt: null } } } } },
    });
    return accounts.map((account) => {
      const settings = toSettings(account);
      return {
        id: account.id, address: account.address, displayName: account.displayName,
        isDefault: account.isDefault, unreadCount: account._count.emails,
        smtpConfigured: settings.smtp.configured, imapConfigured: settings.imap.configured,
      };
    });
  }

  async get(userId: string, accountId: string) {
    const account = await prisma.mailAccount.findFirst({
      where: { id: accountId, ownerUserId: userId, isActive: true },
    });
    if (!account) throw new NotFoundError('Mail account not found');
    return account;
  }

  async getDefault(userId: string) {
    return prisma.mailAccount.findFirst({
      where: { ownerUserId: userId, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async resolve(userId: string, accountId?: string) {
    const account = accountId ? await this.get(userId, accountId) : await this.getDefault(userId);
    if (!account) throw new BadRequestError('Connect a mail account first');
    return account;
  }

  async settings(userId: string, accountId: string) {
    return toSettings(await this.get(userId, accountId));
  }

  async runtime(userId: string, accountId?: string) {
    return toRuntime(await this.resolve(userId, accountId));
  }

  async create(userId: string, tenantId: string, address: string, data: UpdateMailboxSettingsDto) {
    const normalizedAddress = address.trim().toLowerCase();
    const smtpLogin = data.smtp?.username?.trim().toLowerCase();
    const imapLogin = data.imap?.username?.trim().toLowerCase();
    for (const login of [smtpLogin, imapLogin]) {
      if (login?.includes('@') && login !== normalizedAddress) {
        throw new BadRequestError('The mail account address must match its SMTP and IMAP email login');
      }
    }
    const owner = await prisma.user.findFirst({ where: { id: userId, tenantId, status: 'ACTIVE' }, select: { id: true } });
    if (!owner) throw new NotFoundError('Mailbox owner not found');
    const existing = await prisma.mailAccount.findUnique({ where: { ownerUserId_address: { ownerUserId: userId, address: normalizedAddress } } });
    if (existing?.isActive) throw new BadRequestError('This email address is already connected');
    const settings = mergeSettings(existing || null, data);
    const first = !(await this.getDefault(userId));
    const account = existing
      ? await prisma.mailAccount.update({ where: { id: existing.id }, data: { ...settings, isActive: true, isDefault: first } })
      : await prisma.mailAccount.create({ data: { ...settings, tenantId, ownerUserId: userId, address: normalizedAddress, displayName: data.smtp?.senderName || null, isDefault: first } });
    return { id: account.id, ...toSettings(account) };
  }

  async update(userId: string, accountId: string, data: UpdateMailboxSettingsDto) {
    const account = await this.get(userId, accountId);
    const updated = await prisma.mailAccount.update({
      where: { id: account.id },
      data: { ...mergeSettings(account, data), displayName: data.smtp?.senderName ?? account.displayName },
    });
    return { id: updated.id, ...toSettings(updated) };
  }

  async setDefault(userId: string, accountId: string) {
    const account = await this.get(userId, accountId);
    await prisma.$transaction([
      prisma.mailAccount.updateMany({ where: { ownerUserId: userId, isDefault: true }, data: { isDefault: false } }),
      prisma.mailAccount.update({ where: { id: account.id }, data: { isDefault: true } }),
    ]);
  }

  async disconnect(userId: string, accountId: string) {
    const account = await this.get(userId, accountId);
    await prisma.mailAccount.update({ where: { id: account.id }, data: { isActive: false, isDefault: false } });
    if (account.isDefault) {
      const replacement = await this.getDefault(userId);
      if (replacement) await this.setDefault(userId, replacement.id);
    }
  }

  async listConfiguredImap() {
    const accounts = await prisma.mailAccount.findMany({
      where: { isActive: true, owner: { status: 'ACTIVE' } },
    });
    return accounts.map(toRuntime).filter((account) => Boolean(account.imap.host && account.imap.user && account.imap.pass));
  }
}

export const mailAccountsRepository = new MailAccountsRepository();
