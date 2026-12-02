jest.mock('../../src/common/utils/responseFormatter', () => ({ sendSuccess: jest.fn() }));
jest.mock('../../src/modules/copilot/context-resolver.service', () => ({ contextResolverService: { resolve: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-intelligence.service', () => ({ copilotIntelligenceService: { generateResponse: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-permission.guard', () => ({ copilotPermissionGuard: { forRequest: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: { appendMessage: jest.fn(), getState: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-sdk-pilot.service', () => ({
  sdkPilotEnabled: jest.fn(() => false), isLeadCreateIntent: jest.fn(() => true), isLeadReadIntent: jest.fn(() => false),
  runLeadCreatePilot: jest.fn(), runReadOnlyLeadPilot: jest.fn(), runTaskCreatePilot: jest.fn(), runTaskReassignPilot: jest.fn(),
}));
jest.mock('../../src/modules/copilot/copilot-crm-action.service', () => ({ copilotCRMActionService: { tryHandle: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-lead-create.service', () => ({ copilotLeadCreateService: { tryHandle: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-discovery-chat.service', () => ({ copilotDiscoveryChatService: { tryHandle: jest.fn().mockResolvedValue(null) } }));
jest.mock('../../src/modules/copilot/copilot-task-create.service', () => ({ copilotTaskCreateService: { tryHandle: jest.fn() }, isTaskCreateIntent: jest.fn(() => false) }));
jest.mock('../../src/modules/copilot/copilot-task-reassign.service', () => ({ copilotTaskReassignService: { tryHandle: jest.fn() }, isTaskReassignIntent: jest.fn(() => false) }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn() } }));

import { copilotController } from '../../src/modules/copilot/copilot.controller';
import { contextResolverService } from '../../src/modules/copilot/context-resolver.service';
import { copilotPermissionGuard } from '../../src/modules/copilot/copilot-permission.guard';
import { copilotLeadCreateService } from '../../src/modules/copilot/copilot-lead-create.service';
import { sendSuccess } from '../../src/common/utils/responseFormatter';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { runLeadCreatePilot, runTaskCreatePilot, sdkPilotEnabled } from '../../src/modules/copilot/copilot-sdk-pilot.service';
import { copilotTaskCreateService, isTaskCreateIntent } from '../../src/modules/copilot/copilot-task-create.service';
import { copilotTaskReassignService, isTaskReassignIntent } from '../../src/modules/copilot/copilot-task-reassign.service';
import { runTaskReassignPilot } from '../../src/modules/copilot/copilot-sdk-pilot.service';

it('routes explicit discovery without generating CRM results', async () => {
  jest.clearAllMocks();
  (copilotSessionService.getState as jest.Mock).mockResolvedValue({});
  const requireLead = jest.fn();
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ require: requireLead });
  const req = { body: { message: 'Find 10 roofing companies in Toronto' }, context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(requireLead).toHaveBeenCalledWith('leads', 'view');
  expect(contextResolverService.resolve).not.toHaveBeenCalled();
  expect(sendSuccess).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ answer: expect.stringContaining('No external search was run') }));
});

it('lets a create-only user start a lead workflow without hydrating read context', async () => {
  const requireContext = jest.fn();
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-a', requireContext });
  (copilotLeadCreateService.tryHandle as jest.Mock).mockResolvedValue({
    answer: 'What is the lead\'s full name?', suggestedActions: [], suggestedFollowUps: [],
  });
  const req = {
    body: { message: 'Create a lead', context: { module: 'leads' } },
    context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' },
  } as any;
  const next = jest.fn();

  await copilotController.ask(req, {} as any, next);

  expect(next).not.toHaveBeenCalled();
  expect(requireContext).not.toHaveBeenCalled();
  expect(contextResolverService.resolve).not.toHaveBeenCalled();
  expect(sendSuccess).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
    answer: 'What is the lead\'s full name?', context: expect.objectContaining({ module: 'leads' }),
  }));
});

it('starts an SDK lead dialogue and leaves the CRM write flow in the backend', async () => {
  (sdkPilotEnabled as jest.Mock).mockReturnValue(true);
  (copilotSessionService.getState as jest.Mock).mockResolvedValue({});
  (runLeadCreatePilot as jest.Mock).mockResolvedValue({ answer: "What is the lead's full name?", suggestedActions: [], suggestedFollowUps: [] });
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-a', requireContext: jest.fn() });
  const req = { body: { message: 'Create a lead' }, context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(runLeadCreatePilot).toHaveBeenCalledTimes(1);
  expect(copilotLeadCreateService.tryHandle).not.toHaveBeenCalled();
  expect(contextResolverService.resolve).not.toHaveBeenCalled();
});

it('continues a pending lead dialogue through the existing CRM service', async () => {
  (sdkPilotEnabled as jest.Mock).mockReturnValue(true);
  (copilotSessionService.getState as jest.Mock).mockResolvedValue({ pendingAction: { kind: 'lead_create' } });
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-a', requireContext: jest.fn() });
  (copilotLeadCreateService.tryHandle as jest.Mock).mockResolvedValue({ answer: 'What is their work email?', suggestedActions: [], suggestedFollowUps: [] });
  const req = { body: { message: 'Create a lead' }, context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(runLeadCreatePilot).not.toHaveBeenCalled();
  expect(copilotLeadCreateService.tryHandle).toHaveBeenCalledTimes(1);
});

it('falls back to the CRM lead dialogue when the SDK cannot start', async () => {
  (sdkPilotEnabled as jest.Mock).mockReturnValue(true);
  (copilotSessionService.getState as jest.Mock).mockResolvedValue({});
  (runLeadCreatePilot as jest.Mock).mockResolvedValue(null);
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-a', requireContext: jest.fn() });
  (copilotLeadCreateService.tryHandle as jest.Mock).mockResolvedValue({ answer: "What is the lead's full name?", suggestedActions: [], suggestedFollowUps: [] });
  const req = { body: { message: 'Create a lead' }, context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(runLeadCreatePilot).toHaveBeenCalledTimes(1);
  expect(copilotLeadCreateService.tryHandle).toHaveBeenCalledTimes(1);
});

it('routes a new task through the SDK but keeps the CRM dialogue as the write owner', async () => {
  jest.clearAllMocks();
  (sdkPilotEnabled as jest.Mock).mockReturnValue(true);
  (isTaskCreateIntent as jest.Mock).mockReturnValue(true);
  (copilotSessionService.getState as jest.Mock).mockResolvedValue({});
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-a', requireContext: jest.fn() });
  (copilotLeadCreateService.tryHandle as jest.Mock).mockResolvedValue(null);
  (runTaskCreatePilot as jest.Mock).mockResolvedValue({ answer: 'What is the task title?', suggestedActions: [], suggestedFollowUps: [] });
  const req = { body: { message: 'Create a task', context: { module: 'tasks' } }, context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(runTaskCreatePilot).toHaveBeenCalledTimes(1);
  expect(copilotTaskCreateService.tryHandle).not.toHaveBeenCalled();
  expect(contextResolverService.resolve).not.toHaveBeenCalled();
});

it('does not enable the task action for tenants outside the SDK pilot', async () => {
  jest.clearAllMocks();
  (sdkPilotEnabled as jest.Mock).mockReturnValue(false);
  (isTaskCreateIntent as jest.Mock).mockReturnValue(true);
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-b', requireContext: jest.fn() });
  (copilotLeadCreateService.tryHandle as jest.Mock).mockResolvedValue(null);
  (contextResolverService.resolve as jest.Mock).mockResolvedValue({ module: 'general', aiContext: {} });
  const { copilotIntelligenceService } = require('../../src/modules/copilot/copilot-intelligence.service');
  (copilotIntelligenceService.generateResponse as jest.Mock).mockResolvedValue({ answer: 'Pilot unavailable', suggestedActions: [], suggestedFollowUps: [] });
  const req = { body: { message: 'Create a task' }, context: { tenantId: 'tenant-b' }, employee: { id: 'employee-b' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(runTaskCreatePilot).not.toHaveBeenCalled();
  expect(copilotTaskCreateService.tryHandle).not.toHaveBeenCalled();
});

it('starts task reassignment via the SDK and keeps CRM record checks in the backend', async () => {
  jest.clearAllMocks();
  (sdkPilotEnabled as jest.Mock).mockReturnValue(true);
  (isTaskCreateIntent as jest.Mock).mockReturnValue(false);
  (isTaskReassignIntent as jest.Mock).mockReturnValue(true);
  (copilotSessionService.getState as jest.Mock).mockResolvedValue({});
  (copilotPermissionGuard.forRequest as jest.Mock).mockReturnValue({ tenantId: 'tenant-a', requireContext: jest.fn() });
  (copilotLeadCreateService.tryHandle as jest.Mock).mockResolvedValue(null);
  (copilotTaskCreateService.tryHandle as jest.Mock).mockResolvedValue(null);
  (runTaskReassignPilot as jest.Mock).mockResolvedValue({ answer: 'Which task?', suggestedActions: [], suggestedFollowUps: [] });
  const req = { body: { message: 'Reassign task', context: { module: 'tasks' } }, context: { tenantId: 'tenant-a' }, employee: { id: 'employee-a' } } as any;
  const next = jest.fn();
  await copilotController.ask(req, {} as any, next);
  expect(next).not.toHaveBeenCalled();
  expect(runTaskReassignPilot).toHaveBeenCalledTimes(1);
  expect(copilotTaskReassignService.tryHandle).not.toHaveBeenCalled();
  expect(contextResolverService.resolve).not.toHaveBeenCalled();
});
