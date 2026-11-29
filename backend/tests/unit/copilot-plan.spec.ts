jest.mock('../../src/config/database', () => ({ prisma: { lead: { findFirst: jest.fn() } } }));
jest.mock('../../src/modules/tasks/tasks.service', () => ({ tasksService: { create: jest.fn() } }));
jest.mock('../../src/modules/emails/emails.service', () => ({ emailsService: { saveDraft: jest.fn() } }));
jest.mock('../../src/modules/emails/mail-accounts.repository', () => ({ mailAccountsRepository: { runtime: jest.fn() } }));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({ automationIdempotencyService: {
  buildKey: jest.fn((_t, _e, _type, _id, step) => step), runOnce: jest.fn(),
} }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { prisma } from '../../src/config/database';
import { tasksService } from '../../src/modules/tasks/tasks.service';
import { emailsService } from '../../src/modules/emails/emails.service';
import { mailAccountsRepository } from '../../src/modules/emails/mail-accounts.repository';
import { automationIdempotencyService } from '../../src/modules/automation/automation-idempotency.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { copilotPlanService } from '../../src/modules/copilot/copilot-plan.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';

const leadId = '11111111-1111-4111-8111-111111111111';
const mailAccountId = '22222222-2222-4222-8222-222222222222';
const req = { context: { tenantId: 'tenant-a', userId: 'user-a' }, employee: { id: 'employee-a', userId: 'user-a' },
  tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'leads', 'tasks', 'letterbox'] } },
  permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.TASKS_CREATE, PERMISSIONS.EMAILS_SEND],
  dataAccess: { hasFullAccess: false, employeeId: 'employee-a', allowedLeadIds: [leadId] } } as any;
const input = { leadId, mailAccountId, taskTitle: 'Call buyer', dueDate: '2099-01-01T10:00:00Z', subject: 'Following up', bodyText: 'Hello buyer.' };
let state: any;

beforeEach(() => {
  jest.clearAllMocks(); state = {};
  (prisma.lead.findFirst as jest.Mock).mockResolvedValue({ id: leadId, firstName: 'Jane', lastName: 'Doe', email: 'buyer@example.com' });
  (mailAccountsRepository.runtime as jest.Mock).mockResolvedValue({ tenantId: 'tenant-a', accountId: mailAccountId, smtp: { host: 'smtp.test', user: 'seller@example.com', pass: 'secret' } });
  (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
  (copilotSessionService.setState as jest.Mock).mockImplementation(async (_t, _e, value) => { state = value; });
  (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async (_t, _e, kind, nonce) => {
    if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
    const value = state.pendingAction; state = {}; return value;
  });
  (automationIdempotencyService.runOnce as jest.Mock).mockImplementation(async (_t, _k, _m, fn) => ({ executed: true, result: await fn() }));
  (tasksService.create as jest.Mock).mockResolvedValue({ id: 'task-a' });
  (emailsService.saveDraft as jest.Mock).mockResolvedValue({ id: 'draft-a' });
});

const access = () => new CopilotAccess(req);

it('previews and creates task plus unsent draft once', async () => {
  const preview = await copilotPlanService.preview(req, access(), input);
  expect(preview.steps[1]).toMatchObject({ type: 'mail_draft', to: 'buyer@example.com', attachments: [] });
  expect(tasksService.create).not.toHaveBeenCalled();
  expect(await copilotPlanService.confirm(req, access(), preview.nonce)).toMatchObject({ status: 'complete', completed: [{ id: 'task-a' }, { id: 'draft-a' }] });
  await expect(copilotPlanService.confirm(req, access(), preview.nonce)).rejects.toMatchObject({ statusCode: 409 });
});

it('stops when lead recipient changes', async () => {
  const preview = await copilotPlanService.preview(req, access(), input);
  (prisma.lead.findFirst as jest.Mock).mockResolvedValueOnce({ id: leadId, firstName: 'Jane', lastName: 'Doe', email: 'other@example.com' });
  await expect(copilotPlanService.confirm(req, access(), preview.nonce)).rejects.toMatchObject({ statusCode: 409 });
  expect(tasksService.create).not.toHaveBeenCalled();
});

it('reports a partial failure without repeating effects', async () => {
  const preview = await copilotPlanService.preview(req, access(), input);
  (emailsService.saveDraft as jest.Mock).mockRejectedValue(new Error('mailbox unavailable'));
  expect(await copilotPlanService.confirm(req, access(), preview.nonce)).toMatchObject({ status: 'partial', completed: [{ type: 'task', id: 'task-a' }] });
  await expect(copilotPlanService.confirm(req, access(), preview.nonce)).rejects.toMatchObject({ statusCode: 409 });
});
