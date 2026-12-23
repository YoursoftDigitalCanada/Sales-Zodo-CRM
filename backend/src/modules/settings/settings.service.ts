import { BadRequestError } from '../../common/errors/HttpErrors';
import { prisma } from '../../config/database';
import { mailerService } from '../../common/services/mailer.service';
import { imapPoller } from '../../common/services/imap-poller.service';
import { mailboxRepository } from '../emails/mailbox.repository';
import { settingsManager } from './settings.manager';
import { settingsRepository } from './settings.repository';
import { config } from '../../config';
import fs from 'fs/promises';
import path from 'path';
import sharp from 'sharp';
import { BILLING_PLANS, normalizeBillingCycle, normalizePlanKey } from './settings.constants';
import {
  type BillingInvoiceDto,
  type EmailSettingsResponseDto,
  type UpdateBillingPlanDto,
  toBillingResponseDto,
  toCompanyProfileDto,
  toEmailSettingsDto,
  toGeneralSettingsDto,
  toWorkspaceSettingsResponseDto,
  type UpdateCompanyProfileDto,
  type UpdateGeneralSettingsDto,
  type UpdateImapSettingsDto,
  type UpdateNotificationSettingsDto,
  type UpdateSecuritySettingsDto,
  type UpdateSettingsDto,
  type UpdateSmtpSettingsDto,
} from './settings.dto';

export class SettingsService {
  private buildNextBillingDate(billingCycle: 'MONTHLY' | 'YEARLY', fromDate: Date = new Date()): Date {
    const nextDate = new Date(fromDate);

    if (billingCycle === 'YEARLY') {
      nextDate.setFullYear(nextDate.getFullYear() + 1);
      return nextDate;
    }

    nextDate.setMonth(nextDate.getMonth() + 1);
    return nextDate;
  }

  private async buildEmailSettingsResponse(tenantId: string, userId: string): Promise<EmailSettingsResponseDto> {
    const settings = await settingsRepository.ensure(tenantId);
    const workspaceEmail = toEmailSettingsDto(settings);
    const mailboxSettings = await mailboxRepository.getMailboxSettings(userId);

    return {
      smtp: {
        host: mailboxSettings.smtp.host,
        port: mailboxSettings.smtp.port,
        username: mailboxSettings.smtp.username,
        passwordMasked: mailboxSettings.smtp.passwordMasked,
        encryption: mailboxSettings.smtp.encryption,
        senderName: mailboxSettings.smtp.senderName,
        senderEmail: mailboxSettings.smtp.senderEmail,
        signature: mailboxSettings.smtp.signature || workspaceEmail.smtp.signature || '',
        signatureLogoUrl: mailboxSettings.smtp.signatureLogoUrl,
        signatureImageUrl: mailboxSettings.smtp.signatureImageUrl,
        configured: mailboxSettings.smtp.configured,
      },
      imap: {
        host: mailboxSettings.imap.host,
        port: mailboxSettings.imap.port,
        username: mailboxSettings.imap.username,
        passwordMasked: mailboxSettings.imap.passwordMasked,
        encryption: mailboxSettings.imap.encryption,
        configured: mailboxSettings.imap.configured,
      },
      mailboxAddress: mailboxSettings.mailboxAddress,
      templates: workspaceEmail.templates,
    };
  }

  async get(tenantId: string) {
    const settings = await settingsRepository.ensure(tenantId);
    return toWorkspaceSettingsResponseDto(settings);
  }

  async update(tenantId: string, data: UpdateSettingsDto) {
    const settings = await settingsRepository.update(tenantId, data);
    return toWorkspaceSettingsResponseDto(settings);
  }

  async getGeneral(tenantId: string) {
    const settings = await settingsRepository.ensure(tenantId);
    return toGeneralSettingsDto(settings);
  }

  async updateGeneral(tenantId: string, data: UpdateGeneralSettingsDto) {
    const settings = await settingsRepository.update(tenantId, { general: data });
    return toGeneralSettingsDto(settings);
  }

  async getCompany(tenantId: string) {
    const settings = await settingsRepository.ensure(tenantId);
    return toCompanyProfileDto(settings);
  }

  async updateCompany(tenantId: string, data: UpdateCompanyProfileDto) {
    const settings = await settingsRepository.update(tenantId, { company: data });
    return toCompanyProfileDto(settings);
  }

  async updateCompanyLogo(tenantId: string, logoPath: string) {
    const settings = await settingsRepository.updateCompanyLogo(tenantId, logoPath);
    return toCompanyProfileDto(settings);
  }

  async getBilling(tenantId: string) {
    const context = await settingsManager.getBillingContext(tenantId);
    return toBillingResponseDto(context);
  }

  async getBillingInvoices(tenantId: string): Promise<BillingInvoiceDto[]> {
    const context = await settingsManager.getBillingContext(tenantId);
    const subscription = context.subscription;

    if (!subscription) {
      return [];
    }

    const billing = toBillingResponseDto(context);
    const invoices: BillingInvoiceDto[] = [];

    if (Number(subscription.totalPaid || 0) > 0) {
      invoices.push({
        id: `${subscription.id}-latest-paid`,
        label: `${billing.name} plan payments received`,
        amount: Number(subscription.totalPaid),
        status: 'PAID',
        billedAt: subscription.startDate,
        dueAt: subscription.startDate,
      });
    }

    if (subscription.nextBillingDate && billing.currentRate > 0 && billing.status !== 'CANCELLED') {
      invoices.push({
        id: `${subscription.id}-upcoming`,
        label: billing.status === 'TRIAL'
          ? 'Trial conversion'
          : billing.billingCycle === 'YEARLY'
            ? 'Upcoming yearly renewal'
            : 'Upcoming monthly renewal',
        amount: billing.currentRate,
        status: 'UPCOMING',
        billedAt: null,
        dueAt: subscription.nextBillingDate,
      });
    }

    return invoices;
  }

  /**
   * Ask for a plan or billing-cycle change. It is recorded as pending and does NOT change the
   * active plan, limits or modules: those switch only once payment for it is confirmed
   * (activatePaidPlan in plan-activation.ts). Choosing the plan already active clears any
   * pending request.
   */
  async updateBilling(tenantId: string, data: UpdateBillingPlanDto) {
    const planKey = normalizePlanKey(data.planType);
    const billingCycle = normalizeBillingCycle(data.billingCycle);
    const now = new Date();
    const [currentSubscription, tenant] = await Promise.all([
      prisma.subscription.findUnique({
        where: { tenantId },
        select: { id: true, planType: true, billingCycle: true, status: true },
      }),
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { subscriptionTier: true } }),
    ]);

    const isActivePlan = Boolean(
      currentSubscription
      && currentSubscription.status !== 'CANCELLED'
      && normalizePlanKey(currentSubscription.planType) === planKey
      && normalizeBillingCycle(currentSubscription.billingCycle) === billingCycle
      && String(currentSubscription.planType || '').toUpperCase() === planKey,
    );

    if (isActivePlan) {
      await prisma.subscription.update({
        where: { tenantId },
        data: { pendingPlanType: null, pendingBillingCycle: null, pendingRequestedAt: null },
      });
      return this.getBilling(tenantId);
    }

    const pending = { pendingPlanType: planKey, pendingBillingCycle: billingCycle, pendingRequestedAt: now };
    if (currentSubscription) {
      await prisma.subscription.update({ where: { tenantId }, data: pending });
    } else {
      // No subscription row yet: create one that mirrors the workspace's current tier, so
      // creating it changes nothing about what the workspace can use today.
      await prisma.subscription.create({
        data: {
          tenantId,
          planType: String(tenant?.subscriptionTier || 'TRIAL'),
          status: 'TRIAL',
          startDate: now,
          ...pending,
        },
      });
    }

    return this.getBilling(tenantId);
  }

  /** Withdraw a plan change that is still waiting for payment. */
  async cancelPendingBillingChange(tenantId: string) {
    const existing = await prisma.subscription.findUnique({ where: { tenantId }, select: { pendingPlanType: true } });
    if (!existing?.pendingPlanType) {
      throw new BadRequestError('There is no plan change waiting for payment.');
    }
    await prisma.subscription.update({
      where: { tenantId },
      data: { pendingPlanType: null, pendingBillingCycle: null, pendingRequestedAt: null },
    });
    return this.getBilling(tenantId);
  }

  async cancelBillingSubscription(tenantId: string) {
    const existingSubscription = await prisma.subscription.findUnique({
      where: { tenantId },
      select: {
        id: true,
      },
    });

    if (!existingSubscription) {
      throw new BadRequestError('No billing subscription exists for this workspace yet');
    }

    await prisma.subscription.update({
      where: { tenantId },
      data: {
        status: 'CANCELLED',
        cancelledAt: new Date(),
        nextBillingDate: null,
      },
    });

    return this.getBilling(tenantId);
  }

  async reactivateBillingSubscription(tenantId: string) {
    const existingSubscription = await prisma.subscription.findUnique({
      where: { tenantId },
    });

    if (!existingSubscription) {
      throw new BadRequestError('No billing subscription exists for this workspace yet');
    }

    const planKey = normalizePlanKey(existingSubscription.planType);
    const billingCycle = normalizeBillingCycle(existingSubscription.billingCycle);
    const plan = BILLING_PLANS[planKey];

    await prisma.$transaction([
      prisma.subscription.update({
        where: { tenantId },
        data: {
          planType: planKey,
          billingCycle,
          monthlyRate: plan.monthlyPrice,
          status: 'ACTIVE',
          cancelledAt: null,
          nextBillingDate: this.buildNextBillingDate(billingCycle),
        },
      }),
      prisma.tenant.update({
        where: { id: tenantId },
        data: {
          subscriptionTier: planKey.toLowerCase(),
        },
      }),
    ]);

    return this.getBilling(tenantId);
  }

  async getEmailSettings(tenantId: string, userId: string) {
    return this.buildEmailSettingsResponse(tenantId, userId);
  }

  async updateSmtpSettings(tenantId: string, userId: string, data: UpdateSmtpSettingsDto) {
    await mailboxRepository.updateMailboxSettings(userId, {
      smtp: {
        host: data.host,
        port: data.port,
        username: data.username,
        password: data.password,
        encryption: data.encryption,
        senderName: data.senderName,
        senderEmail: data.senderEmail,
        signature: data.signature,
      },
    });

    const emailSettings = await this.buildEmailSettingsResponse(tenantId, userId);

    // Test SMTP connection after saving
    const mailbox = await mailboxRepository.getRuntimeConfig(userId);
    let connectionTest: { ok: boolean; error?: string } = { ok: false, error: 'SMTP credentials are incomplete' };
    if (mailbox?.smtp.host && mailbox.smtp.user && mailbox.smtp.pass) {
      connectionTest = await mailerService.testSmtpConnection({
        host: mailbox.smtp.host,
        port: mailbox.smtp.port,
        user: mailbox.smtp.user,
        pass: mailbox.smtp.pass,
        encryption: mailbox.smtp.encryption,
      });
    }

    return { ...emailSettings, connectionTest };
  }

  async updateSignatureAsset(
    tenantId: string,
    userId: string,
    kind: 'logo' | 'signature',
    publicPath: string | null,
  ) {
    const mailbox = await mailboxRepository.getRuntimeConfig(userId);
    if (!mailbox || mailbox.tenantId !== tenantId) {
      throw new BadRequestError('Mailbox does not belong to this workspace');
    }

    const current = await mailboxRepository.getMailboxSettings(userId);
    const previousPath = kind === 'logo'
      ? current.smtp.signatureLogoUrl
      : current.smtp.signatureImageUrl;

    await mailboxRepository.updateMailboxSettings(userId, {
      smtp: kind === 'logo'
        ? { signatureLogoUrl: publicPath || '' }
        : { signatureImageUrl: publicPath || '' },
    });

    if (previousPath && previousPath !== publicPath && previousPath.startsWith(`/uploads/${tenantId}/settings/`)) {
      const relativePath = previousPath.replace(/^\/uploads\/?/, '');
      const absolutePath = path.resolve(config.upload.uploadPath, relativePath);
      await fs.unlink(absolutePath).catch(() => undefined);
    }

    return this.buildEmailSettingsResponse(tenantId, userId);
  }

  async normalizeAndUpdateSignatureAsset(
    tenantId: string,
    userId: string,
    kind: 'logo' | 'signature',
    file: Express.Multer.File,
  ) {
    const parsedPath = path.parse(file.path);
    const normalizedPath = path.join(parsedPath.dir, `${parsedPath.name}-email.png`);

    try {
      await sharp(file.path, { density: 192 })
        .rotate()
        .resize({
          width: kind === 'logo' ? 480 : 640,
          height: kind === 'logo' ? 160 : 220,
          fit: 'inside',
          withoutEnlargement: true,
        })
        .png({ compressionLevel: 9 })
        .toFile(normalizedPath);
    } catch {
      await fs.unlink(file.path).catch(() => undefined);
      throw new BadRequestError('The uploaded image could not be processed. Use a valid SVG, PNG, JPG, or JPEG file.');
    }

    await fs.unlink(file.path).catch(() => undefined);
    const publicPath = `/uploads/${tenantId}/settings/${path.basename(normalizedPath)}`;
    return this.updateSignatureAsset(tenantId, userId, kind, publicPath);
  }

  async updateImapSettings(tenantId: string, userId: string, data: UpdateImapSettingsDto) {
    await mailboxRepository.updateMailboxSettings(userId, {
      imap: {
        host: data.host,
        port: data.port,
        username: data.username,
        password: data.password,
        encryption: data.encryption,
      },
    });

    const emailSettings = await this.buildEmailSettingsResponse(tenantId, userId);
    const syncResult = await imapPoller.fetchForUser(userId);

    return { ...emailSettings, syncResult };
  }

  async sendTestEmail(userId: string, toEmail: string) {
    const mailbox = await mailboxRepository.getRuntimeConfig(userId);
    const smtp = mailbox?.smtp;

    if (!smtp?.host || !smtp.user || !smtp.pass) {
      throw new BadRequestError('Configure your personal SMTP mailbox before sending a test email');
    }

    const delivery = await mailerService.sendMailWithConfigDetailed(
      {
        host: smtp.host,
        port: smtp.port,
        user: smtp.user,
        pass: smtp.pass,
        encryption: smtp.encryption,
        senderName: smtp.senderName,
        senderEmail: smtp.senderEmail || smtp.user,
      },
      {
        to: toEmail,
        subject: 'Your Soft CRM test email',
        html: `<p>This is a successful SMTP test for your workspace.</p><p>Sent at ${new Date().toISOString()}</p>`,
        text: `This is a successful SMTP test for your workspace. Sent at ${new Date().toISOString()}`,
      }
    );

    if (!delivery.sent) {
      throw new BadRequestError(
        `Unable to send test email with your personal SMTP mailbox. ${delivery.error || 'Check the SMTP username, password, host, and port.'}`,
      );
    }

    return {
      delivered: true,
      recipient: toEmail,
    };
  }

  async getNotifications(tenantId: string) {
    const settings = await settingsRepository.ensure(tenantId);
    return toWorkspaceSettingsResponseDto(settings).notifications;
  }

  async updateNotifications(tenantId: string, data: UpdateNotificationSettingsDto) {
    const settings = await settingsRepository.update(tenantId, { notifications: data });
    return toWorkspaceSettingsResponseDto(settings).notifications;
  }

  async getSecurity(tenantId: string) {
    const settings = await settingsRepository.ensure(tenantId);
    return toWorkspaceSettingsResponseDto(settings).security;
  }

  async updateSecurity(tenantId: string, data: UpdateSecuritySettingsDto) {
    const settings = await settingsRepository.update(tenantId, { security: data });
    return toWorkspaceSettingsResponseDto(settings).security;
  }
}

export const settingsService = new SettingsService();
