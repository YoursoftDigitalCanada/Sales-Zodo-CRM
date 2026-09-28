jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findFirst: jest.fn(), update: jest.fn() },
    task: { count: jest.fn() },
    email: { count: jest.fn() },
    salesCall: { count: jest.fn() },
    calendarEvent: { count: jest.fn() },
  },
}));
jest.mock('../../src/modules/copilot/llm-adapter.service', () => ({ llmAdapterService: { isAvailable: () => false } }));
jest.mock('../../src/common/services/activity-logger.service', () => ({ activityLogger: { log: jest.fn() } }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn() } }));

import { Prisma } from '@prisma/client';
import { prisma } from '../../src/config/database';
import { calculateLeadScore, getLeadScore } from '../../src/modules/leads/lead-scoring';
import { SalesAIService } from '../../src/modules/sales-ai/sales-ai.service';
import { LeadAutomationService } from '../../src/modules/leads/lead-automation.service';
import { UpdateLeadSchema } from '@contracts/lead';
import { activityLogger } from '../../src/common/services/activity-logger.service';
import { eventBus } from '../../src/common/events/event-bus';

const db = prisma as any;
const noActivity = { tasks: 0, emails: 0, calls: 0, meetings: 0 };
const demoLead = {
  id: 'lead-1', email: 'demo@example.com', phone: '+14165550100',
  companySize: '1-5', buyingIntent: 'High', productInterest: 'Sales CRM',
  potentialValue: new Prisma.Decimal(0),
};

describe('shared lead scoring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    db.lead.findFirst.mockResolvedValue(demoLead);
    for (const model of ['task', 'email', 'salesCall', 'calendarEvent']) db[model].count.mockResolvedValue(0);
    db.lead.update.mockResolvedValue({});
  });

  it('does not award budget points for a zero Decimal or small-team fit points', () => {
    const result = calculateLeadScore(demoLead, noActivity);
    expect(result.score).toBe(48);
    expect(result.reasons.join(' ')).not.toMatch(/Budget|Company size/);
    expect(result).toMatchObject({ scoreMax: 100, scoringMethod: 'rules' });
  });

  it.each(['1-5', '1-10', '1 - 5', '1\u201310'])('treats small team range %s consistently', (companySize) => {
    expect(calculateLeadScore({ ...demoLead, companySize }, noActivity).score).toBe(48);
  });

  it('adds known positive value and caps engagement and the total', () => {
    const result = calculateLeadScore({
      ...demoLead, leadSourceId: 'source-1', leadSource: { name: 'Website' },
      companySize: '51-200', industry: 'Software', potentialValue: new Prisma.Decimal(200),
      purchaseTimeline: 'Immediate',
    }, { tasks: 100, emails: 100, calls: 100, meetings: 100 });
    expect(result.score).toBe(100);
    expect(result.temperature).toBe('HOT');
  });

  it('only counts completed work, sent/received mail and completed meetings', async () => {
    await getLeadScore('tenant-1', 'lead-1');
    expect(db.lead.findFirst).toHaveBeenCalledWith({ where: { id: 'lead-1', tenantId: 'tenant-1' }, include: { leadSource: true } });
    expect(db.task.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', leadId: 'lead-1', status: { in: ['COMPLETED', 'DONE'] } } });
    expect(db.email.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', leadId: 'lead-1', status: { in: ['SENT', 'RECEIVED'] } } });
    expect(db.calendarEvent.count).toHaveBeenCalledWith({ where: { tenantId: 'tenant-1', leadId: 'lead-1', status: 'COMPLETED', eventType: 'MEETING' } });
  });

  it('previews without writing and rejects a missing/other-tenant lead', async () => {
    const service = new SalesAIService();
    await expect(service.scoreLead('tenant-1', { leadId: 'lead-1' })).resolves.toMatchObject({ leadId: 'lead-1', score: 48 });
    expect(db.lead.update).not.toHaveBeenCalled();
    db.lead.findFirst.mockResolvedValue(null);
    await expect(service.scoreLead('tenant-other', { leadId: 'lead-1', confirmUpdate: true })).rejects.toThrow('Lead not found');
    expect(db.lead.update).not.toHaveBeenCalled();
  });

  it('automatic and explicit scoring persist the same 0-100 result', async () => {
    const service = new SalesAIService();
    const result = await service.scoreLead('tenant-1', { leadId: 'lead-1', confirmUpdate: true });
    await new LeadAutomationService().scoreAndSave('tenant-1', 'lead-1');
    expect(db.lead.update).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: { id: 'lead-1', tenantId: 'tenant-1' }, data: expect.objectContaining({ leadScore: result.score, leadScoreScale: 100 }),
    }));
    expect(db.lead.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'lead-1', tenantId: 'tenant-1' }, data: { leadScore: result.score, leadScoreScale: 100 },
    });
  });

  it('uses the owner User ID for automatic scoring audit records', async () => {
    const service = new SalesAIService();
    const on = jest.spyOn(eventBus, 'on').mockImplementation(() => eventBus);
    service.initializeAutomation();
    const leadCreated = on.mock.calls.find(([name]) => name === 'lead.created')?.[1];
    expect(leadCreated).toBeDefined();

    await leadCreated!({ tenantId: 'tenant-1', leadId: 'lead-1', leadName: 'QA Lead', ownerId: 'employee-1', ownerUserId: 'user-1' });

    expect(activityLogger.log).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1', entityId: 'lead-1', userId: 'user-1',
    }));
    on.mockRestore();
  });

  it.each([0, 1, 10, 64, 100])('accepts a persisted score of %s in ordinary updates', (leadScore) => {
    expect(UpdateLeadSchema.safeParse({ leadScore }).success).toBe(true);
  });

  it.each([-1, 101, 2.5])('rejects invalid score %s', (leadScore) => {
    expect(UpdateLeadSchema.safeParse({ leadScore }).success).toBe(false);
  });
});
