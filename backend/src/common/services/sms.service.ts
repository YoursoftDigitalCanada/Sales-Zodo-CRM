import { logger } from '../utils/logger';
import { config } from '../../config';
import twilio from 'twilio';

export type SmsDeliveryResult = {
  sent: boolean;
  sid?: string;
  status?: string;
  error?: string;
  errorCode?: string;
};

export const normalizeSmsPhone = (phone: string): string | null => {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, '');
  if (!trimmed.startsWith('+') || !/^[1-9]\d{7,14}$/.test(digits)) {
    return null;
  }
  return `+${digits}`;
};

const maskPhone = (phone: string): string => phone.length > 4
  ? `${'*'.repeat(Math.max(0, phone.length - 4))}${phone.slice(-4)}`
  : '****';

/**
 * SMS Service backed by Twilio Programmable Messaging when configured.
 */
export class SmsService {
  private readonly client?: ReturnType<typeof twilio>;

  constructor() {
    const { accountSid, authToken } = config.twilio;

    if (accountSid && authToken) {
      this.client = twilio(accountSid, authToken);
      logger.info('📱 SMS service initialized with Twilio');
      return;
    }

    logger.warn('📱 SMS service initialized without Twilio credentials');
  }

  /**
   * Preserve the existing boolean API while using the configured Twilio sender.
   */
  async sendSms(opts: {
    to: string;
    message: string;
    tenantId?: string;
  }): Promise<boolean> {
    const result = await this.sendSmsDetailed({
      ...opts,
      from: config.twilio.phoneNumber,
      messagingServiceSid: config.twilio.messagingServiceSid,
      requireE164: false,
    });
    return result.sent;
  }

  async sendSmsDetailed(opts: {
    to: string;
    message: string;
    tenantId?: string;
    from?: string;
    messagingServiceSid?: string;
    statusCallback?: string;
    requireE164?: boolean;
  }): Promise<SmsDeliveryResult> {
    try {
      const cleanPhone = opts.requireE164 === false
        ? opts.to.replace(/[^+\d]/g, '')
        : normalizeSmsPhone(opts.to);
      if (!cleanPhone || cleanPhone.length < 7) {
        logger.warn('[SMS] Invalid E.164 phone number, skipping', { to: maskPhone(opts.to) });
        return { sent: false, error: 'Invalid E.164 phone number' };
      }

      if (!opts.message.trim()) {
        logger.warn('[SMS] Empty message, skipping', { to: maskPhone(cleanPhone) });
        return { sent: false, error: 'SMS message cannot be empty' };
      }

      const messagingServiceSid = opts.messagingServiceSid ?? config.twilio.messagingServiceSid;
      const from = opts.from ?? config.twilio.phoneNumber;
      if (!this.client || (!messagingServiceSid && !from)) {
        logger.error('[SMS] Twilio is not configured with credentials and an eligible sender.');
        return { sent: false, error: 'Twilio credentials or sender are not configured' };
      }

      const message = await this.client.messages.create({
        to: cleanPhone,
        body: opts.message,
        ...(messagingServiceSid ? { messagingServiceSid } : { from }),
        ...(opts.statusCallback ? { statusCallback: opts.statusCallback } : {}),
      });

      logger.info('📱 SMS sent via Twilio', {
        to: maskPhone(cleanPhone),
        sid: message.sid,
        status: message.status,
        messageLength: opts.message.length,
        tenantId: opts.tenantId,
      });

      return {
        sent: true,
        sid: message.sid,
        status: message.status,
      };
    } catch (err: any) {
      logger.error('[SMS] Twilio send failed:', {
        to: maskPhone(opts.to),
        error: err.message,
        code: err.code,
        status: err.status,
      });
      return {
        sent: false,
        error: err.message || 'Twilio SMS delivery failed',
        errorCode: err.code ? String(err.code) : undefined,
      };
    }
  }
}

export const smsService = new SmsService();
