import { prisma } from '../../config/database';
import { BadRequestError } from '../../common/errors/HttpErrors';
import {
  EmailEncryption,
  MailboxConfigStatusDto,
  MailboxSettingsResponseDto,
  UpdateMailboxSettingsDto,
} from './emails.dto';
import { mailAccountsRepository } from './mail-accounts.repository';

export interface MailboxRuntimeConfig {
  tenantId: string;
  userId: string;
  mailboxAddress: string | null;
  smtp: {
    host: string;
    port: number;
    user: string;
    pass: string;
    encryption: EmailEncryption;
    senderName: string;
    senderEmail: string;
    signature?: string;
    signatureLogoUrl?: string;
    signatureImageUrl?: string;
  };
  imap: {
    host: string;
    port: number;
    user: string;
    pass: string;
    encryption: EmailEncryption;
  };
}

const EMPTY_SETTINGS: MailboxSettingsResponseDto = {
  mailboxAddress: null,
  smtp: {
    host: '', port: 587, username: '', passwordMasked: '', encryption: 'STARTTLS',
    senderName: '', senderEmail: '', signature: '', signatureLogoUrl: '', signatureImageUrl: '', configured: false,
  },
  imap: {
    host: '', port: 993, username: '', passwordMasked: '', encryption: 'SSL/TLS', configured: false,
  },
};

function hasSmtp(config: MailboxRuntimeConfig | null): config is MailboxRuntimeConfig {
  return Boolean(config?.smtp.host && config.smtp.user && config.smtp.pass);
}

export class MailboxRepository {
  async getMailboxSettings(userId: string): Promise<MailboxSettingsResponseDto> {
    const account = await mailAccountsRepository.getDefault(userId);
    return account ? mailAccountsRepository.settings(userId, account.id) : EMPTY_SETTINGS;
  }

  async updateMailboxSettings(userId: string, data: UpdateMailboxSettingsDto): Promise<MailboxSettingsResponseDto> {
    const account = await mailAccountsRepository.getDefault(userId);
    if (account) return mailAccountsRepository.update(userId, account.id, data);

    const user = await prisma.user.findUnique({ where: { id: userId }, select: { tenantId: true, email: true } });
    if (!user?.tenantId) throw new BadRequestError('Mailbox owner not found');
    const address = data.smtp?.senderEmail || data.smtp?.username || data.imap?.username || user.email;
    return mailAccountsRepository.create(userId, user.tenantId, address, data);
  }

  async getConfigStatus(userId: string): Promise<MailboxConfigStatusDto> {
    const settings = await this.getMailboxSettings(userId);
    return {
      smtpConfigured: settings.smtp.configured,
      imapConfigured: settings.imap.configured,
      mailboxAddress: settings.mailboxAddress,
    };
  }

  async getRuntimeConfig(userId: string): Promise<MailboxRuntimeConfig | null> {
    const account = await mailAccountsRepository.getDefault(userId);
    return account ? mailAccountsRepository.runtime(userId, account.id) : null;
  }

  async findConfiguredSmtpForTenant(tenantId: string, preferredUserId?: string): Promise<MailboxRuntimeConfig | null> {
    if (preferredUserId) {
      const preferred = await this.getRuntimeConfig(preferredUserId);
      if (preferred?.tenantId === tenantId && hasSmtp(preferred)) return preferred;
    }
    const users = await prisma.user.findMany({
      where: { tenantId, status: 'ACTIVE' },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'asc' }],
      select: { id: true },
    });
    for (const user of users) {
      const config = await this.getRuntimeConfig(user.id);
      if (config?.tenantId === tenantId && hasSmtp(config)) return config;
    }
    return null;
  }

  async findConfiguredSmtpForTenantByRoleNames(
    tenantId: string,
    roleNames: string[],
    preferredUserId?: string,
  ): Promise<MailboxRuntimeConfig | null> {
    const names = new Set(roleNames.map((name) => name.trim().toLowerCase()).filter(Boolean));
    const users = await prisma.user.findMany({
      where: { tenantId, status: 'ACTIVE', employees: { some: { tenantId, isActive: true } } },
      orderBy: [{ updatedAt: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        employees: {
          where: { tenantId, isActive: true },
          select: { role: { select: { name: true, isSystemRole: true } } },
        },
      },
    });
    if (preferredUserId) users.sort((a, b) => Number(b.id === preferredUserId) - Number(a.id === preferredUserId));
    for (const user of users) {
      if (!user.employees.some((employee) => employee.role.isSystemRole && names.has(employee.role.name.trim().toLowerCase()))) continue;
      const config = await this.getRuntimeConfig(user.id);
      if (config?.tenantId === tenantId && hasSmtp(config)) return config;
    }
    return null;
  }

  async listUsersWithImapConfigured(): Promise<MailboxRuntimeConfig[]> {
    return mailAccountsRepository.listConfiguredImap();
  }
}

export const mailboxRepository = new MailboxRepository();
