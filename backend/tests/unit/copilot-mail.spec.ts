jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({ mailAccountsRepository: { runtime: jest.fn() } }));
jest.mock('../../src/modules/emails/emails.service', () => ({ emailsService: { sendEmail: jest.fn() } }));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
    AutomationSideEffectUncertainError: class AutomationSideEffectUncertainError extends Error {},
    automationIdempotencyService: { buildKey: jest.fn().mockReturnValue('send-key'), runOnce: jest.fn() },
}));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
    getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { copilotMailService } from '../../src/modules/copilot/copilot-mail.service';
import { mailAccountsRepository } from '../../src/modules/emails/mail-accounts.repository';
import { emailsService } from '../../src/modules/emails/emails.service';
import { automationIdempotencyService } from '../../src/modules/automation/automation-idempotency.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const accountId = '11111111-1111-4111-8111-111111111111';
const request = { context: { tenantId: 'tenant-a', userId: 'user-a' }, employee: { id: 'employee-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'letterbox'] } },
    dataAccess: { hasFullAccess: false, employeeId: 'employee-a' } } as any;
const input = { mailAccountId: accountId, to: ['buyer@example.com'], subject: 'Hello', bodyText: 'A useful note.' };
let state: any;
function access(allowed = true) { return new CopilotAccess({ ...request, permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...(allowed ? [PERMISSIONS.EMAILS_SEND] : [])] } as any); }

beforeEach(() => {
    jest.clearAllMocks();
    state = {};
    (mailAccountsRepository.runtime as jest.Mock).mockResolvedValue({ tenantId: 'tenant-a', accountId, smtp: { host: 'smtp.test', user: 'seller@example.com', pass: 'secret', senderEmail: 'seller@example.com' } });
    (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
    (copilotSessionService.setState as jest.Mock).mockImplementation(async (_t, _e, value) => { state = value; });
    (copilotSessionService.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
    (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async (_t, _e, kind, nonce) => {
        if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
        const action = state.pendingAction; state = {}; return action;
    });
    (automationIdempotencyService.runOnce as jest.Mock).mockImplementation(async (_t, _k, _m, fn) => ({ executed: true, result: await fn() }));
    (emailsService.sendEmail as jest.Mock).mockResolvedValue({ id: 'mail-a' });
});

it('previews the exact mailbox, recipients and no attachments before sending once', async () => {
    const preview = await copilotMailService.preview(request, access(), input);
    expect(preview).toMatchObject({ from: 'seller@example.com', to: ['buyer@example.com'], attachments: [] });
    expect(emailsService.sendEmail).not.toHaveBeenCalled();
    expect(await copilotMailService.confirm(request, access(), preview.nonce)).toMatchObject({ status: 'sent', emailId: 'mail-a' });
    expect(emailsService.sendEmail).toHaveBeenCalledTimes(1);
    await expect(copilotMailService.confirm(request, access(), preview.nonce)).rejects.toMatchObject({ statusCode: 409 });
});

it('rejects attachments, wrong tenant mailbox, and revoked send permission', async () => {
    await expect(copilotMailService.preview(request, access(), { ...input, attachments: ['secret.pdf'] })).rejects.toBeTruthy();
    (mailAccountsRepository.runtime as jest.Mock).mockResolvedValueOnce({ tenantId: 'tenant-b', accountId, smtp: { host: 'smtp.test', user: 'x', pass: 'x' } });
    await expect(copilotMailService.preview(request, access(), input)).rejects.toMatchObject({ statusCode: 400 });
    const preview = await copilotMailService.preview(request, access(), input);
    await expect(copilotMailService.confirm(request, access(false), preview.nonce)).rejects.toMatchObject({ statusCode: 403 });
    expect(emailsService.sendEmail).not.toHaveBeenCalled();
});

it('requires fresh review when mailbox sender changes', async () => {
    const preview = await copilotMailService.preview(request, access(), input);
    (mailAccountsRepository.runtime as jest.Mock).mockResolvedValueOnce({ tenantId: 'tenant-a', accountId, smtp: { host: 'smtp.test', user: 'other@example.com', pass: 'secret', senderEmail: 'other@example.com' } });
    await expect(copilotMailService.confirm(request, access(), preview.nonce)).rejects.toMatchObject({ statusCode: 409 });
    expect(emailsService.sendEmail).not.toHaveBeenCalled();
});

it('marks an ambiguous SMTP outcome for review without retrying', async () => {
    const preview = await copilotMailService.preview(request, access(), input);
    (emailsService.sendEmail as jest.Mock).mockRejectedValue(new Error('SMTP password secret-token failed'));
    const error = await copilotMailService.confirm(request, access(), preview.nonce).catch((cause: Error) => cause);
    expect(error.message).toContain('outcome is uncertain');
    expect(error.message).not.toContain('secret-token');
    expect(emailsService.sendEmail).toHaveBeenCalledTimes(1);
    await expect(copilotMailService.confirm(request, access(), preview.nonce)).rejects.toMatchObject({ statusCode: 409 });
});
