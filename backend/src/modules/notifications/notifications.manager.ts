import { NotificationType } from '@prisma/client';
import { notificationsService } from './notifications.service';
import { NotificationCreateOptions } from './notifications.dto';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { config } from '../../config';
import { activityLogger } from '../../common/services/activity-logger.service';
import { normalizeSmsPhone, smsService } from '../../common/services/sms.service';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { DEFAULT_NOTIFICATION_SETTINGS } from '../settings/settings.constants';

export type LeadAssignmentChannelStatus = 'delivered' | 'failed' | 'skipped';

export interface LeadAssignmentChannelResult {
  status: LeadAssignmentChannelStatus;
  reason?: string;
  providerId?: string;
  providerStatus?: string;
}

export interface LeadAssignmentNotificationResult {
  recipientResolved: boolean;
  channels: {
    inApp: LeadAssignmentChannelResult;
    email: LeadAssignmentChannelResult;
    sms: LeadAssignmentChannelResult;
  };
}

type LeadAssignmentNotificationInput = {
  kind: 'single' | 'bulk';
  assigneeUserId: string;
  tenantId: string;
  assignedByName: string;
  leadId?: string;
  leadName?: string;
  leadCount?: number;
};

type LeadAssignmentContent = {
  title: string;
  message: string;
  actionPath: string;
  absoluteUrl: string;
  emailSubject: string;
  emailHtml: string;
  emailText: string;
  smsText: string;
  entityId: string;
  metadata: Record<string, string | number>;
};

const skippedChannel = (reason: string): LeadAssignmentChannelResult => ({
  status: 'skipped',
  reason,
});

const maskEmail = (email: string): string => {
  const [localPart, domain] = email.split('@');
  if (!localPart || !domain) return '***';
  return `${localPart.slice(0, 1)}***@${domain}`;
};

const maskPhone = (phone: string): string => {
  const digits = phone.replace(/\D/g, '');
  return digits.length >= 4 ? `***${digits.slice(-4)}` : '***';
};

const escapeHtml = (value: string): string => value
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#039;');

const errorName = (error: unknown): string => error instanceof Error ? error.name : 'UnknownError';

/**
 * Notification Manager
 * High-level notification operations with business logic
 */
export class NotificationsManager {
  /**
   * Create a notification (convenience method)
   */
  async createNotification(
    options: NotificationCreateOptions & { tenantId?: string }
  ): Promise<void> {
    try {
      // Get tenant ID from user if not provided
      let tenantId = options.tenantId;
      
      if (!tenantId) {
        const user = await prisma.user.findUnique({
          where: { id: options.userId },
          select: { tenantId: true },
        });
        tenantId = user?.tenantId || undefined;
      }

      if (!tenantId) {
        logger.warn('Cannot create notification without tenant context', { userId: options.userId });
        return;
      }

      await notificationsService.create({
        userId: options.userId,
        tenantId,
        title: options.title,
        message: options.message,
        type: options.type || 'INFO',
        actionUrl: options.actionUrl,
        actionLabel: options.actionLabel,
        metadata: options.metadata,
      });
    } catch (error) {
      logger.error('Failed to create notification', { error, options });
    }
  }

  /**
   * Notify about lead assignment
   */
  async notifyLeadAssigned(
    assigneeUserId: string,
    tenantId: string,
    leadId: string,
    leadName: string,
    assignedByName: string
  ): Promise<LeadAssignmentNotificationResult> {
    return this.deliverLeadAssignmentNotification({
      kind: 'single',
      assigneeUserId,
      tenantId,
      leadId,
      leadName,
      assignedByName,
    });
  }

  /**
   * Notify an employee about a bulk lead assignment through configured channels.
   */
  async notifyBulkLeadsAssigned(
    assigneeUserId: string,
    tenantId: string,
    leadCount: number,
    assignedByName: string
  ): Promise<LeadAssignmentNotificationResult> {
    return this.deliverLeadAssignmentNotification({
      kind: 'bulk',
      assigneeUserId,
      tenantId,
      leadCount,
      assignedByName,
    });
  }

  private async deliverLeadAssignmentNotification(
    input: LeadAssignmentNotificationInput
  ): Promise<LeadAssignmentNotificationResult> {
    const result: LeadAssignmentNotificationResult = {
      recipientResolved: false,
      channels: {
        inApp: skippedChannel('Assignee has not been resolved'),
        email: skippedChannel('Assignee has not been resolved'),
        sms: skippedChannel('Assignee has not been resolved'),
      },
    };

    let assignee: {
      id: string;
      email: string;
      phone: string | null;
      firstName: string;
      lastName: string;
    } | null = null;

    try {
      assignee = await prisma.user.findFirst({
        where: {
          id: input.assigneeUserId,
          status: { notIn: ['INACTIVE', 'SUSPENDED'] },
          employees: {
            some: {
              tenantId: input.tenantId,
              isActive: true,
            },
          },
        },
        select: {
          id: true,
          email: true,
          phone: true,
          firstName: true,
          lastName: true,
        },
      });
    } catch (error) {
      logger.error('[LeadAssignmentNotification] Failed to resolve assignee', {
        tenantId: input.tenantId,
        assigneeUserId: input.assigneeUserId,
        error: errorName(error),
      });
    }

    if (!assignee) {
      result.channels.inApp = { status: 'failed', reason: 'Assignee is not an active member of this workspace' };
      await this.logLeadAssignmentDelivery(input, result);
      return result;
    }

    result.recipientResolved = true;
    const content = this.buildLeadAssignmentContent(input, assignee.firstName);

    try {
      await notificationsService.create({
        userId: assignee.id,
        tenantId: input.tenantId,
        title: content.title,
        message: content.message,
        type: 'INFO',
        actionUrl: content.actionPath,
        actionLabel: input.kind === 'single' ? 'View Lead' : 'View Leads',
        metadata: content.metadata,
      });
      result.channels.inApp = { status: 'delivered' };
    } catch (error) {
      result.channels.inApp = { status: 'failed', reason: 'In-app notification could not be persisted' };
      logger.error('[LeadAssignmentNotification] In-app delivery failed', {
        tenantId: input.tenantId,
        entityId: content.entityId,
        assigneeUserId: assignee.id,
        error: errorName(error),
      });
    }

    let preferences: { emailNotifications: boolean; smsNotifications: boolean } | null = null;
    try {
      const settingsRecord = await prisma.tenantSettings.findUnique({
        where: { tenantId: input.tenantId },
        select: { notificationSettings: true },
      });
      const rawSettings = typeof settingsRecord?.notificationSettings === 'object' && settingsRecord.notificationSettings
        ? settingsRecord.notificationSettings as Record<string, unknown>
        : {};
      preferences = {
        emailNotifications: Boolean(
          rawSettings.emailNotifications
          ?? rawSettings.email
          ?? DEFAULT_NOTIFICATION_SETTINGS.emailNotifications,
        ),
        smsNotifications: Boolean(
          rawSettings.smsNotifications
          ?? DEFAULT_NOTIFICATION_SETTINGS.smsNotifications,
        ),
      };
    } catch (error) {
      logger.error('[LeadAssignmentNotification] Workspace preferences unavailable', {
        tenantId: input.tenantId,
        entityId: content.entityId,
        error: errorName(error),
      });
    }

    if (!preferences) {
      result.channels.email = skippedChannel('Workspace notification settings are unavailable');
      result.channels.sms = skippedChannel('Workspace notification settings are unavailable');
    } else {
      result.channels.email = await this.deliverLeadAssignmentEmail(
        input,
        assignee,
        content,
        preferences.emailNotifications,
      );
      result.channels.sms = await this.deliverLeadAssignmentSms(
        input,
        assignee,
        content,
        preferences.smsNotifications,
      );
    }

    await this.logLeadAssignmentDelivery(input, result, {
      email: maskEmail(assignee.email),
      phone: assignee.phone ? maskPhone(assignee.phone) : undefined,
    });
    return result;
  }

  private async deliverLeadAssignmentEmail(
    input: LeadAssignmentNotificationInput,
    assignee: { id: string; email: string },
    content: LeadAssignmentContent,
    enabled: boolean,
  ): Promise<LeadAssignmentChannelResult> {
    if (!enabled) {
      return skippedChannel('Workspace email notifications are disabled');
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(assignee.email)) {
      return skippedChannel('Assignee email address is invalid');
    }

    try {
      const delivery = await tenantMailerService.sendSignupEmail({
        to: assignee.email,
        subject: content.emailSubject,
        html: content.emailHtml,
        text: content.emailText,
        relatedEntityType: 'Lead',
        relatedEntityId: content.entityId,
      });

      if (!delivery.sent) {
        logger.error('[LeadAssignmentNotification] Email provider rejected delivery', {
          tenantId: input.tenantId,
          entityId: content.entityId,
          recipient: maskEmail(assignee.email),
        });
        return { status: 'failed', reason: 'Email provider rejected delivery' };
      }

      return { status: 'delivered' };
    } catch (error) {
      logger.error('[LeadAssignmentNotification] Email delivery failed', {
        tenantId: input.tenantId,
        entityId: content.entityId,
        recipient: maskEmail(assignee.email),
        error: errorName(error),
      });
      return { status: 'failed', reason: 'Email delivery failed' };
    }
  }

  private async deliverLeadAssignmentSms(
    input: LeadAssignmentNotificationInput,
    assignee: { id: string; phone: string | null },
    content: LeadAssignmentContent,
    enabled: boolean,
  ): Promise<LeadAssignmentChannelResult> {
    if (!enabled) {
      return skippedChannel('Workspace SMS notifications are disabled');
    }

    const normalizedPhone = normalizeSmsPhone(assignee.phone || '');
    if (!normalizedPhone) {
      return skippedChannel('Assignee phone is missing or not in E.164 format');
    }

    try {
      const delivery = await smsService.sendSmsDetailed({
        to: normalizedPhone,
        message: content.smsText,
        tenantId: input.tenantId,
        from: config.twilio.phoneNumber,
        messagingServiceSid: config.twilio.messagingServiceSid,
      });

      if (!delivery.sent) {
        logger.error('[LeadAssignmentNotification] SMS provider rejected delivery', {
          tenantId: input.tenantId,
          entityId: content.entityId,
          recipient: maskPhone(normalizedPhone),
          errorCode: delivery.errorCode,
        });
        return {
          status: 'failed',
          reason: 'SMS provider rejected delivery',
          providerStatus: delivery.status,
        };
      }

      return {
        status: 'delivered',
        providerId: delivery.sid,
        providerStatus: delivery.status,
      };
    } catch (error) {
      logger.error('[LeadAssignmentNotification] SMS delivery failed', {
        tenantId: input.tenantId,
        entityId: content.entityId,
        recipient: maskPhone(normalizedPhone),
        error: errorName(error),
      });
      return { status: 'failed', reason: 'SMS delivery failed' };
    }
  }

  private buildLeadAssignmentContent(
    input: LeadAssignmentNotificationInput,
    recipientFirstName: string,
  ): LeadAssignmentContent {
    const assignedByName = input.assignedByName.trim() || 'A team member';
    const firstName = recipientFirstName.trim() || 'there';
    const frontendUrl = config.frontend.url.replace(/\/+$/, '');

    if (input.kind === 'bulk') {
      const leadCount = Math.max(0, Math.floor(input.leadCount || 0));
      const actionPath = '/leads?assignedToMe=true';
      const absoluteUrl = `${frontendUrl}${actionPath}`;
      const title = 'Leads Assigned';
      const message = `${assignedByName} assigned ${leadCount} leads to you.`;
      const emailSubject = `${leadCount} new leads assigned to you`;
      const emailText = `Hi ${firstName},\n\n${message}\n\nOpen your assigned leads: ${absoluteUrl}\n\nThis is an internal ZODO Sales workspace notification.`;

      return {
        title,
        message,
        actionPath,
        absoluteUrl,
        emailSubject,
        emailText,
        emailHtml: this.buildAssignmentEmailHtml(firstName, title, message, absoluteUrl, 'Open assigned leads'),
        smsText: `ZODO Sales: ${message} Open: ${absoluteUrl}`,
        entityId: `bulk-lead-assignment:${input.assigneeUserId}`,
        metadata: { type: 'leads_assigned', leadCount },
      };
    }

    const leadId = input.leadId || 'unknown';
    const leadName = input.leadName?.trim() || 'Untitled lead';
    const actionPath = `/leads/${encodeURIComponent(leadId)}`;
    const absoluteUrl = `${frontendUrl}${actionPath}`;
    const title = 'New Lead Assigned';
    const message = `${assignedByName} assigned lead "${leadName}" to you.`;
    const emailSubject = `New lead assigned: ${leadName}`;
    const emailText = `Hi ${firstName},\n\n${message}\n\nOpen the lead in ZODO Sales: ${absoluteUrl}\n\nThis is an internal ZODO Sales workspace notification.`;

    return {
      title,
      message,
      actionPath,
      absoluteUrl,
      emailSubject,
      emailText,
      emailHtml: this.buildAssignmentEmailHtml(firstName, title, message, absoluteUrl, 'Open lead'),
      smsText: `ZODO Sales: ${assignedByName} assigned ${leadName} to you. Open: ${absoluteUrl}`,
      entityId: leadId,
      metadata: { type: 'lead_assigned', leadId },
    };
  }

  private buildAssignmentEmailHtml(
    firstName: string,
    title: string,
    message: string,
    absoluteUrl: string,
    actionLabel: string,
  ): string {
    return `<!doctype html>
<html lang="en">
  <body style="margin:0;background:#f4f6fb;font-family:Arial,sans-serif;color:#172033">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f6fb;padding:32px 16px">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e7f0;border-radius:8px">
            <tr><td style="padding:28px 32px 12px;font-size:14px;font-weight:700;color:#6d4aff">ZODO SALES</td></tr>
            <tr><td style="padding:0 32px 8px;font-size:24px;font-weight:700">${escapeHtml(title)}</td></tr>
            <tr><td style="padding:8px 32px;font-size:15px;line-height:1.6">Hi ${escapeHtml(firstName)},</td></tr>
            <tr><td style="padding:4px 32px 24px;font-size:15px;line-height:1.6">${escapeHtml(message)}</td></tr>
            <tr><td style="padding:0 32px 28px"><a href="${escapeHtml(absoluteUrl)}" style="display:inline-block;background:#6d4aff;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:12px 18px;border-radius:6px">${escapeHtml(actionLabel)}</a></td></tr>
            <tr><td style="padding:20px 32px;border-top:1px solid #e3e7f0;font-size:12px;line-height:1.5;color:#697386">This is an internal workspace notification. No message was sent to the lead.</td></tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
  }

  private async logLeadAssignmentDelivery(
    input: LeadAssignmentNotificationInput,
    result: LeadAssignmentNotificationResult,
    recipient?: { email?: string; phone?: string },
  ): Promise<void> {
    const hasFailure = !result.recipientResolved
      || Object.values(result.channels).some((channel) => channel.status === 'failed');
    const entityId = input.kind === 'single'
      ? input.leadId || 'unknown'
      : `bulk-lead-assignment:${input.assigneeUserId}`;

    await activityLogger.log({
      tenantId: input.tenantId,
      entityType: 'Lead',
      entityId,
      action: hasFailure ? 'UPDATE' : 'CREATE',
      module: 'notifications',
      description: hasFailure
        ? 'Lead assignment notification completed with delivery failures'
        : 'Lead assignment notification channels processed',
      metadata: {
        notificationType: input.kind === 'single' ? 'lead_assigned' : 'leads_assigned',
        assigneeUserId: input.assigneeUserId,
        recipientResolved: result.recipientResolved,
        recipient: {
          email: recipient?.email,
          phone: recipient?.phone,
        },
        channels: result.channels,
      },
    });
  }

  /**
   * Notify about task assignment
   */
  async notifyTaskAssigned(
    assigneeUserId: string,
    tenantId: string,
    taskId: string,
    taskTitle: string,
    assignedByName: string
  ): Promise<void> {
    await this.createNotification({
      userId: assigneeUserId,
      tenantId,
      title: 'New Task Assigned',
      message: `${assignedByName} assigned task "${taskTitle}" to you.`,
      type: 'INFO',
      actionUrl: `/tasks/${taskId}`,
      actionLabel: 'View Task',
      metadata: { taskId, type: 'task_assigned' },
    });
  }

  /**
   * Notify about task due soon
   */
  async notifyTaskDueSoon(
    userId: string,
    tenantId: string,
    taskId: string,
    taskTitle: string,
    dueDate: Date
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: 'Task Due Soon',
      message: `Task "${taskTitle}" is due on ${dueDate.toLocaleDateString()}.`,
      type: 'WARNING',
      actionUrl: `/tasks/${taskId}`,
      actionLabel: 'View Task',
      metadata: { taskId, dueDate: dueDate.toISOString(), type: 'task_due_soon' },
    });
  }

  /**
   * Notify about expense approval request
   */
  async notifyExpenseApprovalRequest(
    approverUserId: string,
    tenantId: string,
    expenseId: string,
    expenseTitle: string,
    amount: number,
    currency: string,
    submittedByName: string
  ): Promise<void> {
    await this.createNotification({
      userId: approverUserId,
      tenantId,
      title: 'Expense Approval Request',
      message: `${submittedByName} submitted expense "${expenseTitle}" (${currency} ${amount.toFixed(2)}) for approval.`,
      type: 'INFO',
      actionUrl: `/bookkeeping?expenseId=${encodeURIComponent(expenseId)}`,
      actionLabel: 'Review in Bookkeeping',
      metadata: { expenseId, amount, currency, type: 'expense_approval_request' },
    });
  }

  /**
   * Notify about expense approval/rejection
   */
  async notifyExpenseDecision(
    userId: string,
    tenantId: string,
    expenseId: string,
    expenseTitle: string,
    approved: boolean,
    approverName: string,
    notes?: string
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: approved ? 'Expense Approved' : 'Expense Rejected',
      message: `Your expense "${expenseTitle}" has been ${approved ? 'approved' : 'rejected'} by ${approverName}.${notes ? ` Note: ${notes}` : ''}`,
      type: approved ? 'SUCCESS' : 'WARNING',
      actionUrl: `/bookkeeping?expenseId=${encodeURIComponent(expenseId)}`,
      actionLabel: 'View in Bookkeeping',
      metadata: { expenseId, approved, type: 'expense_decision' },
    });
  }

  /**
   * Notify about invoice payment
   */
  async notifyInvoicePaid(
    userId: string,
    tenantId: string,
    invoiceId: string,
    invoiceNumber: string,
    amount: number,
    currency: string,
    clientName: string
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: 'Invoice Paid',
      message: `Invoice ${invoiceNumber} for ${clientName} (${currency} ${amount.toFixed(2)}) has been paid.`,
      type: 'SUCCESS',
      actionUrl: `/invoice/${invoiceId}`,
      actionLabel: 'View Invoice',
      metadata: { invoiceId, amount, currency, type: 'invoice_paid' },
    });
  }

  /**
   * Notify about invoice overdue
   */
  async notifyInvoiceOverdue(
    userId: string,
    tenantId: string,
    invoiceId: string,
    invoiceNumber: string,
    amount: number,
    currency: string,
    clientName: string,
    daysOverdue: number
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: 'Invoice Overdue',
      message: `Invoice ${invoiceNumber} for ${clientName} (${currency} ${amount.toFixed(2)}) is ${daysOverdue} days overdue.`,
      type: 'ERROR',
      actionUrl: `/invoice/${invoiceId}`,
      actionLabel: 'View Invoice',
      metadata: { invoiceId, amount, currency, daysOverdue, type: 'invoice_overdue' },
    });
  }

  /**
   * Notify about new booking
   */
  async notifyNewBooking(
    userId: string,
    tenantId: string,
    bookingId: string,
    bookingTitle: string,
    startTime: Date,
    guestName: string
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: 'New Booking',
      message: `New booking "${bookingTitle}" with ${guestName} on ${startTime.toLocaleDateString()} at ${startTime.toLocaleTimeString()}.`,
      type: 'INFO',
      actionUrl: `/bookings/${bookingId}`,
      actionLabel: 'View Booking',
      metadata: { bookingId, startTime: startTime.toISOString(), type: 'new_booking' },
    });
  }

  /**
   * Notify about calendar event reminder
   */
  async notifyEventReminder(
    userId: string,
    tenantId: string,
    eventId: string,
    eventTitle: string,
    startTime: Date,
    minutesBefore: number
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: 'Event Reminder',
      message: `Reminder: "${eventTitle}" starts in ${minutesBefore} minutes.`,
      type: 'INFO',
      actionUrl: `/calendar?event=${eventId}`,
      actionLabel: 'View Event',
      metadata: { eventId, startTime: startTime.toISOString(), type: 'event_reminder' },
    });
  }

  /**
   * Notify about new chat message
   */
  async notifyNewChatMessage(
    userId: string,
    tenantId: string,
    roomId: string,
    senderName: string,
    messagePreview: string
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title: 'New Message',
      message: `${senderName}: ${messagePreview.substring(0, 100)}${messagePreview.length > 100 ? '...' : ''}`,
      type: 'INFO',
      actionUrl: `/chats?conversationId=${encodeURIComponent(roomId)}`,
      actionLabel: 'Open Chat',
      metadata: { roomId, type: 'new_chat_message' },
    });
  }

  /**
   * Notify about project status change
   */
  async notifyProjectStatusChange(
    userIds: string[],
    tenantId: string,
    projectId: string,
    projectName: string,
    oldStatus: string,
    newStatus: string,
    changedByName: string
  ): Promise<void> {
    for (const userId of userIds) {
      await this.createNotification({
        userId,
        tenantId,
        title: 'Deal Status Updated',
        message: `${changedByName} changed deal "${projectName}" status from ${oldStatus} to ${newStatus}.`,
        type: 'INFO',
        actionUrl: `/deals?dealId=${encodeURIComponent(projectId)}`,
        actionLabel: 'View Deal',
        metadata: { dealId: projectId, projectId, oldStatus, newStatus, type: 'deal_status_change' },
      });
    }
  }

  /**
   * Notify about system/admin message
   */
  async notifySystem(
    userId: string,
    tenantId: string,
    title: string,
    message: string,
    actionUrl?: string
  ): Promise<void> {
    await this.createNotification({
      userId,
      tenantId,
      title,
      message,
      type: 'SYSTEM',
      actionUrl,
      metadata: { type: 'system' },
    });
  }

  /**
   * Broadcast notification to all users in tenant
   */
  async broadcastToTenant(
    tenantId: string,
    title: string,
    message: string,
    type: NotificationType = 'INFO',
    actionUrl?: string
  ): Promise<number> {
    // Get all active employees in tenant
    const employees = await prisma.employee.findMany({
      where: { tenantId, isActive: true },
      select: { userId: true },
    });

    const userIds = employees.map((e) => e.userId);

    return notificationsService.createForUsers(userIds, tenantId, {
      title,
      message,
      type,
      actionUrl,
      metadata: { type: 'broadcast' },
    });
  }

  /**
   * Notify about account security event
   */
  async notifySecurityEvent(
    userId: string,
    tenantId: string,
    event: 'password_changed' | 'login_new_device' | 'account_locked' | 'suspicious_activity',
    details?: string
  ): Promise<void> {
    const titles: Record<string, string> = {
      password_changed: 'Password Changed',
      login_new_device: 'New Device Login',
      account_locked: 'Account Temporarily Locked',
      suspicious_activity: 'Suspicious Activity Detected',
    };

    const messages: Record<string, string> = {
      password_changed: 'Your password has been successfully changed.',
      login_new_device: 'A new device was used to log into your account.',
      account_locked: 'Your account has been temporarily locked due to multiple failed login attempts.',
      suspicious_activity: 'Suspicious activity was detected on your account.',
    };

    await this.createNotification({
      userId,
      tenantId,
      title: titles[event],
      message: details || messages[event],
      type: event === 'password_changed' ? 'SUCCESS' : 'WARNING',
      actionUrl: '/settings/security',
      actionLabel: 'Review Security',
      metadata: { event, type: 'security' },
    });
  }
}

export const notificationManager = new NotificationsManager();
