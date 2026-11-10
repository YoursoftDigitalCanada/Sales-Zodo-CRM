jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn(),
  loadEmployee: jest.fn(),
}));

jest.mock('../../src/modules/emails/emails.service', () => ({
  emailsService: {
    updateMailboxSettings: jest.fn(),
    createMailAccount: jest.fn(),
    updateMailAccount: jest.fn(),
  },
}));

jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({
  mailAccountsRepository: { list: jest.fn(), settings: jest.fn(), setDefault: jest.fn(), disconnect: jest.fn() },
}));

jest.mock('../../src/modules/settings/settings.service', () => ({
  settingsService: {
    sendTestEmail: jest.fn(),
  },
}));

jest.mock('../../src/common/services/imap-poller.service', () => ({
  imapPoller: {},
}));

jest.mock('../../src/modules/audit/audit.service', () => ({
  auditService: {},
}));

import emailsRouter from '../../src/modules/emails/emails.routes';
import settingsRouter from '../../src/modules/settings/settings.routes';
import { authenticate, loadEmployee } from '../../src/common/middleware/auth.middleware';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { emailsService } from '../../src/modules/emails/emails.service';
import { settingsService } from '../../src/modules/settings/settings.service';

type Method = 'get' | 'put' | 'post' | 'delete';

function route(router: any, method: Method, path: string) {
  const layer = router.stack.find((candidate: any) => (
    candidate.route?.path === path && candidate.route?.methods?.[method]
  ));
  if (!layer) throw new Error(`Missing ${method.toUpperCase()} ${path}`);
  return layer.route;
}

function request(permissions: string[], body: Record<string, unknown> = {}, userId = 'user-a') {
  return {
    permissions,
    employee: { role: { name: 'Sales', isSystemRole: false } },
    user: { userId, tenantId: 'tenant-a' },
    context: { userId, tenantId: 'tenant-a' },
    body,
    query: {},
    params: {},
  } as any;
}

async function dispatch(selectedRoute: any, req: any) {
  const res = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
  let error: any;

  for (const layer of selectedRoute.stack) {
    const next = jest.fn();
    await layer.handle(req, res, next);
    if (!next.mock.calls.length) break;
    error = next.mock.calls[0][0];
    if (error) break;
  }

  return { error, res };
}

describe('mail configuration route authorization', () => {
  const mailboxUpdate = () => route(emailsRouter, 'put', '/mailbox/settings');
  const testSend = () => route(settingsRouter, 'post', '/email/test');
  const mailWrites: Array<{ router: any; method: Method; path: string }> = [
    { router: emailsRouter, method: 'put', path: '/mailbox/settings' },
    { router: emailsRouter, method: 'post', path: '/accounts' },
    { router: emailsRouter, method: 'delete', path: '/accounts/:id' },
    { router: settingsRouter, method: 'post', path: '/email/smtp' },
    { router: settingsRouter, method: 'post', path: '/email/signature-assets/:kind' },
    { router: settingsRouter, method: 'delete', path: '/email/signature-assets/:kind' },
    { router: settingsRouter, method: 'post', path: '/email/imap' },
    { router: settingsRouter, method: 'post', path: '/email/test' },
  ];

  it('keeps authentication and employee loading ahead of route permissions', () => {
    for (const router of [emailsRouter, settingsRouter]) {
      expect((router as any).stack[0].handle).toBe(authenticate);
      expect((router as any).stack[1].handle).toBe(loadEmployee);
    }
  });

  it.each(mailWrites)('denies view-only and empty permissions for $method $path', async ({ router, method, path }) => {
    const selectedRoute = route(router, method, path);
    for (const permissions of [[PERMISSIONS.EMAILS_VIEW], [PERMISSIONS.SETTINGS_VIEW], []]) {
      const { error, res } = await dispatch(selectedRoute, request(permissions));
      expect(error).toMatchObject({ statusCode: 403 });
      expect(res.json).not.toHaveBeenCalled();
    }
  });

  it.each(mailWrites)('allows send or integration management for $method $path', async ({ router, method, path }) => {
    const guard = route(router, method, path).stack[0].handle;
    for (const permission of [PERMISSIONS.EMAILS_SEND, PERMISSIONS.SETTINGS_MANAGE_INTEGRATIONS]) {
      const next = jest.fn();
      await guard(request([permission]), {}, next);
      expect(next).toHaveBeenCalledWith();
    }
  });

  it('does not treat a custom Admin role as the system Admin', async () => {
    const req = request([PERMISSIONS.EMAILS_VIEW]);
    req.employee.role = { name: 'Admin', isSystemRole: false };
    expect((await dispatch(testSend(), req)).error).toMatchObject({ statusCode: 403 });
  });

  it('keeps the system Owner permission bypass', async () => {
    const req = request([]);
    req.employee.role = { name: 'Owner', isSystemRole: true };
    const next = jest.fn();

    await mailboxUpdate().stack[0].handle(req, {}, next);

    expect(next).toHaveBeenCalledWith();
  });

  it('preserves read-only access to mailbox and email settings', async () => {
    for (const [router, path] of [
      [emailsRouter, '/mailbox/settings'],
      [settingsRouter, '/email'],
    ] as const) {
      const next = jest.fn();
      await route(router, 'get', path).stack[0].handle(request([PERMISSIONS.EMAILS_VIEW]), {}, next);
      expect(next).toHaveBeenCalledWith();
    }

    const settingsView = jest.fn();
    await route(settingsRouter, 'get', '/email').stack[0].handle(request([PERMISSIONS.SETTINGS_VIEW]), {}, settingsView);
    expect(settingsView).toHaveBeenCalledWith();
  });

  it('updates only the mailbox selected by trusted request context', async () => {
    const update = emailsService.updateMailboxSettings as jest.Mock;
    update.mockResolvedValue({});
    const req = request([PERMISSIONS.EMAILS_SEND], {
      smtp: { host: 'smtp.example.com' },
      tenantId: 'tenant-b',
      userId: 'user-b',
    });

    const { error, res } = await dispatch(mailboxUpdate(), req);

    expect(error).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(update).toHaveBeenCalledWith('user-a', { smtp: { host: 'smtp.example.com' } });
  });

  it('creates a personal account only for the authenticated user and tenant', async () => {
    const create = emailsService.createMailAccount as jest.Mock;
    create.mockResolvedValue({ id: 'account-a' });
    const req = request([PERMISSIONS.EMAILS_SEND], {
      address: 'sales@example.com',
      smtp: { host: 'smtp.example.com', username: 'sales@example.com', password: 'test' },
      userId: 'user-b', tenantId: 'tenant-b',
    });

    const { error } = await dispatch(route(emailsRouter, 'post', '/accounts'), req);

    expect(error).toBeUndefined();
    expect(create).toHaveBeenCalledWith('user-a', 'tenant-a', 'sales@example.com', {
      smtp: { host: 'smtp.example.com', username: 'sales@example.com', password: 'test' },
    });
  });

  it('sends a test email through the current user mailbox, not a supplied user or tenant', async () => {
    const send = settingsService.sendTestEmail as jest.Mock;
    send.mockResolvedValue({ delivered: true });
    const req = request([PERMISSIONS.SETTINGS_MANAGE_INTEGRATIONS], {
      toEmail: 'recipient@example.com',
      tenantId: 'tenant-b',
      userId: 'user-b',
    });

    const { error, res } = await dispatch(testSend(), req);

    expect(error).toBeUndefined();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(send).toHaveBeenCalledWith('user-a', 'recipient@example.com');
  });
});
