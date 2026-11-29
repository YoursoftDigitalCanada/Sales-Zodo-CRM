jest.mock('../../src/config/database', () => ({ prisma: {
  client: { findMany: jest.fn(), findFirst: jest.fn() },
  contact: { findMany: jest.fn(), findFirst: jest.fn() },
  employee: { findMany: jest.fn(), findFirst: jest.fn(), count: jest.fn() },
  project: { findFirst: jest.fn() },
  calendarEvent: { findFirst: jest.fn() },
} }));
jest.mock('../../src/modules/projects/projects.service', () => ({ projectsService: { createDeal: jest.fn(), moveDealStage: jest.fn() } }));
jest.mock('../../src/modules/meetings/meetings.service', () => ({ meetingsService: { create: jest.fn() } }));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { copilotSalesWorkflowService } from '../../src/modules/copilot/copilot-sales-workflow.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { prisma } from '../../src/config/database';
import { projectsService } from '../../src/modules/projects/projects.service';
import { meetingsService } from '../../src/modules/meetings/meetings.service';

const accountId = '11111111-1111-4111-8111-111111111111';
const contactId = '22222222-2222-4222-8222-222222222222';
const employeeId = '33333333-3333-4333-8333-333333333333';
const dealId = '44444444-4444-4444-8444-444444444444';
const req = { employee: { id: employeeId, userId: 'user-a', role: { name: 'Sales', isSystemRole: false } } } as any;
let state: any;

function access(grants: string[]) {
  return new CopilotAccess({
    ...req, context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'projects', 'clients', 'contacts', 'calendar', 'users'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...grants],
    dataAccess: { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [accountId], allowedProjectIds: [dealId], employeeId, roleName: 'Sales' },
  } as any);
}

async function say(message: string, grants: string[]) {
  return copilotSalesWorkflowService.tryHandle(req, message, access(grants));
}

beforeEach(() => {
  jest.clearAllMocks();
  state = {};
  (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
  (copilotSessionService.setState as jest.Mock).mockImplementation(async (_tenant, _employee, next) => { state = next; });
  (copilotSessionService.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
  (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async (_tenant, _employee, kind, nonce) => {
    if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
    const draft = state.pendingAction;
    state = {};
    return draft;
  });
  (prisma.client.findMany as jest.Mock).mockResolvedValue([{ id: accountId, clientName: 'Acme' }]);
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ id: accountId });
  (prisma.contact.findMany as jest.Mock).mockResolvedValue([{ id: contactId, contactName: 'Jane Doe' }]);
  (prisma.contact.findFirst as jest.Mock).mockResolvedValue({ id: contactId });
  (prisma.employee.findMany as jest.Mock).mockResolvedValue([{ id: employeeId, user: { firstName: 'Sam', lastName: 'Rep' } }]);
  (prisma.employee.findFirst as jest.Mock).mockResolvedValue({ id: employeeId });
  (prisma.employee.count as jest.Mock).mockResolvedValue(1);
  (prisma.project.findFirst as jest.Mock).mockResolvedValue({ id: dealId, name: 'Acme CRM', dealStatus: 'Qualification', clientId: accountId, dealValue: 1200 });
  (prisma.calendarEvent.findFirst as jest.Mock).mockResolvedValue(null);
  (projectsService.createDeal as jest.Mock).mockResolvedValue({ id: dealId });
  (projectsService.moveDealStage as jest.Mock).mockResolvedValue({ id: dealId });
  (meetingsService.create as jest.Mock).mockResolvedValue({ id: 'meeting-a' });
});

it('creates a deal only after account/contact/owner review and confirmation', async () => {
  const grants = [PERMISSIONS.PROJECTS_CREATE, PERMISSIONS.CLIENTS_VIEW, PERMISSIONS.CONTACTS_VIEW];
  await say('Create a deal', grants);
  await say('Acme CRM', grants);
  await say('Acme', grants);
  await say('jane@acme.ca', grants);
  await say('1200', grants);
  await say('me', grants);
  expect((await say('2099-12-01', grants))?.answer).toContain('Review deal');
  expect(projectsService.createDeal).not.toHaveBeenCalled();
  expect((await say('yes', grants))?.answer).toContain('Created deal');
  expect(projectsService.createDeal).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ clientId: accountId, contactId, dealValue: 1200, dealOwnerId: employeeId }), 'user-a');
  expect(await say('yes', grants)).toBeNull();
});

it('blocks inaccessible contact and permission revocation before deal creation', async () => {
  const grants = [PERMISSIONS.PROJECTS_CREATE, PERMISSIONS.CLIENTS_VIEW, PERMISSIONS.CONTACTS_VIEW];
  await say('Create deal', grants);
  await say('Acme CRM', grants);
  await say('Acme', grants);
  (prisma.contact.findMany as jest.Mock).mockResolvedValueOnce([]);
  expect((await say('jane@acme.ca', grants))?.answer).toContain('No accessible contact');
  await say('jane@acme.ca', grants);
  await say('1200', grants);
  await say('me', grants);
  await say('2099-12-01', grants);
  await expect(say('yes', [PERMISSIONS.CLIENTS_VIEW, PERMISSIONS.CONTACTS_VIEW])).rejects.toMatchObject({ statusCode: 403 });
  (prisma.contact.findFirst as jest.Mock).mockResolvedValueOnce(null);
  expect((await say('yes', grants))?.answer).toContain('no longer accessible');
  expect(projectsService.createDeal).not.toHaveBeenCalled();
});

it('moves a visible deal through the lifecycle service after review', async () => {
  const grants = [PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.PROJECTS_UPDATE];
  expect((await say(`Move deal ${dealId} to Proposal Sent`, grants))?.answer).toContain('Review stage change');
  expect(projectsService.moveDealStage).not.toHaveBeenCalled();
  expect((await say('yes', grants))?.answer).toContain('Moved');
  expect(projectsService.moveDealStage).toHaveBeenCalledWith(dealId, 'tenant-a', 'Proposal Sent', {}, 'user-a');
  expect(prisma.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.any(Array) }) }));
});

it('requires a lost reason and rejects stale stages', async () => {
  const grants = [PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.PROJECTS_UPDATE];
  expect((await say(`Move deal ${dealId} to Lost`, grants))?.answer).toContain('Why was');
  await say('Budget changed', grants);
  (prisma.project.findFirst as jest.Mock).mockResolvedValueOnce({ id: dealId, name: 'Acme CRM', dealStatus: 'Negotiation', clientId: accountId });
  expect((await say('yes', grants))?.answer).toContain('stage changed');
  expect(projectsService.moveDealStage).not.toHaveBeenCalled();
});

it('explains downstream effects before a Won stage confirmation', async () => {
  const grants = [PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.PROJECTS_UPDATE];
  const preview = await say(`Move deal ${dealId} to Won`, grants);
  expect(preview?.answer).toContain('downstream billing');
  expect(projectsService.moveDealStage).not.toHaveBeenCalled();
});

it('requires a booked deal meeting before moving to Demo Scheduled', async () => {
  const grants = [PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.PROJECTS_UPDATE];
  expect((await say(`Move deal ${dealId} to Demo Scheduled`, grants))?.answer).toContain('Book a meeting');
  expect(projectsService.moveDealStage).not.toHaveBeenCalled();
  (prisma.calendarEvent.findFirst as jest.Mock).mockResolvedValue({ id: 'meeting-a' });
  expect((await say(`Move deal ${dealId} to Demo Scheduled`, grants))?.answer).toContain('reuse the booked meeting');
  (prisma.calendarEvent.findFirst as jest.Mock).mockResolvedValue(null);
  expect((await say('yes', grants))?.answer).toContain('no longer scheduled');
  expect(projectsService.moveDealStage).not.toHaveBeenCalled();
});

it('checks meeting time, attendees and scheduling conflicts before booking', async () => {
  const grants = [PERMISSIONS.MEETINGS_CREATE, PERMISSIONS.PROJECTS_VIEW];
  await say('Book a meeting', grants);
  await say('Acme demo', grants);
  await say(dealId, grants);
  await say('2099-12-01T14:00:00-05:00', grants);
  await say('2099-12-01T15:00:00-05:00', grants);
  await say('America/Toronto', grants);
  expect((await say('me', grants))?.answer).toContain('Review meeting');
  (prisma.calendarEvent.findFirst as jest.Mock).mockResolvedValueOnce({ id: 'busy' });
  expect((await say('yes', grants))?.answer).toContain('already busy');
  expect(meetingsService.create).not.toHaveBeenCalled();
  expect((await say('yes', grants))?.answer).toContain('Booked');
  expect(meetingsService.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ referenceDoctype: 'Deal', referenceDocname: dealId, attendeeIds: [employeeId] }), employeeId);
});

it('rejects invalid timezone and requires permission to name another attendee', async () => {
  const grants = [PERMISSIONS.MEETINGS_CREATE, PERMISSIONS.PROJECTS_VIEW];
  await say('Schedule meeting', grants);
  await say('Demo', grants);
  await say(dealId, grants);
  await say('2099-12-01T14:00:00-05:00', grants);
  await say('2099-12-01T15:00:00-05:00', grants);
  expect((await say('Not/AZone', grants))?.answer).toContain('valid IANA timezone');
  await say('America/Toronto', grants);
  await expect(say('other@acme.ca', grants)).rejects.toMatchObject({ statusCode: 403 });
  expect(meetingsService.create).not.toHaveBeenCalled();
});
