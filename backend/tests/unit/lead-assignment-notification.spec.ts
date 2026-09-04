const createNotification = jest.fn();
const sendEmail = jest.fn();
const sendSms = jest.fn();
const logActivity = jest.fn();
const findUser = jest.fn();
const findSettings = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    user: { findFirst: findUser, findUnique: jest.fn() },
    tenantSettings: { findUnique: findSettings },
  },
}));

jest.mock('../../src/config', () => ({
  config: {
    frontend: { url: 'https://sales.zodo.ca' },
    twilio: {
      phoneNumber: '+15550001111',
      messagingServiceSid: 'MG00000000000000000000000000000000',
    },
  },
}));

jest.mock('../../src/modules/notifications/notifications.service', () => ({
  notificationsService: { create: createNotification },
}));

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendSignupEmail: sendEmail },
}));

jest.mock('../../src/common/services/sms.service', () => ({
  normalizeSmsPhone: (phone: string) => phone.startsWith('+') ? phone : null,
  smsService: { sendSmsDetailed: sendSms },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: logActivity },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { NotificationsManager } from '../../src/modules/notifications/notifications.manager';

describe('lead assignment notifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    findUser.mockResolvedValue({
      id: 'user-sales',
      email: 'sales@example.com',
      phone: '+15552223333',
      firstName: 'Sales',
      lastName: 'Agent',
    });
    findSettings.mockResolvedValue({
      notificationSettings: { emailNotifications: true, smsNotifications: true },
    });
    createNotification.mockResolvedValue({ id: 'notification-1' });
    sendEmail.mockResolvedValue({ sent: true });
    sendSms.mockResolvedValue({ sent: true, sid: 'SM-test', status: 'queued' });
    logActivity.mockResolvedValue(undefined);
  });

  it('delivers one assignment through in-app, email, and SMS channels', async () => {
    const manager = new NotificationsManager();
    const result = await manager.notifyLeadAssigned(
      'user-sales',
      'tenant-1',
      'lead-1',
      'Acme Expansion',
      'Dispatch Manager',
    );

    expect(createNotification).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      userId: 'user-sales',
      actionUrl: '/leads/lead-1',
    }));
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'sales@example.com',
      relatedEntityId: 'lead-1',
    }));
    expect(sendSms).toHaveBeenCalledWith(expect.objectContaining({
      to: '+15552223333',
      tenantId: 'tenant-1',
    }));
    expect(result.channels).toEqual({
      inApp: { status: 'delivered' },
      email: { status: 'delivered' },
      sms: { status: 'delivered', providerId: 'SM-test', providerStatus: 'queued' },
    });
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      module: 'notifications',
      entityId: 'lead-1',
    }));
  });

  it('always creates the in-app alert but respects disabled external channels', async () => {
    findSettings.mockResolvedValue({
      notificationSettings: { emailNotifications: false, smsNotifications: false },
    });

    const manager = new NotificationsManager();
    const result = await manager.notifyBulkLeadsAssigned(
      'user-sales',
      'tenant-1',
      4,
      'Dispatch Manager',
    );

    expect(createNotification).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
    expect(sendSms).not.toHaveBeenCalled();
    expect(result.channels.email).toMatchObject({ status: 'skipped' });
    expect(result.channels.sms).toMatchObject({ status: 'skipped' });
  });
});
