const leadFindMany = jest.fn();
const projectFindFirst = jest.fn();
const activityLog = jest.fn();
const llmGenerate = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findMany: leadFindMany },
    project: { findFirst: projectFindFirst },
  },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: activityLog },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { on: jest.fn(), emit: jest.fn() },
}));

jest.mock('../../src/modules/copilot/llm-adapter.service', () => ({
  llmAdapterService: {
    generate: llmGenerate,
    isAvailable: jest.fn(() => false),
    getSystemPrompt: jest.fn(() => ''),
  },
}));

jest.mock('../../src/modules/leads/lead-scoring', () => ({
  getLeadScore: jest.fn(),
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import { eventBus } from '../../src/common/events/event-bus';
import { llmAdapterService } from '../../src/modules/copilot/llm-adapter.service';
import { salesAIService } from '../../src/modules/sales-ai/sales-ai.service';

describe('Sales AI query data permissions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    leadFindMany.mockResolvedValue([]);
    projectFindFirst.mockResolvedValue(null);
    activityLog.mockResolvedValue(undefined);
    llmGenerate.mockResolvedValue(null);
  });

  it('does not query lead data without lead view access', async () => {
    await expect(salesAIService.queryCRM(
      'tenant-1',
      { query: 'show hot leads' },
      'employee-1',
      [PERMISSIONS.SALES_ASSISTANT_VIEW],
    )).rejects.toMatchObject({ statusCode: 403 });

    expect(leadFindMany).not.toHaveBeenCalled();
  });

  it('queries only the current tenant when lead access is present', async () => {
    await salesAIService.queryCRM(
      'tenant-1',
      { query: 'show hot leads' },
      'employee-1',
      [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW],
    );

    expect(leadFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', temperature: 'HOT' },
    }));
  });

  it('loads an explicitly linked deal through the tenant-scoped Sales Assistant path', async () => {
    projectFindFirst.mockResolvedValue({
      id: 'deal-1',
      name: 'Annual software subscription',
      dealStatus: 'Negotiation',
      dealValue: 12000,
      expectedDealValue: null,
      contractValue: null,
      expectedClosureDate: null,
      nextStep: 'Confirm procurement review',
      client: { clientName: 'Acme' },
      tasks: [],
    });

    const result = await salesAIService.salesChat(
      'tenant-1',
      { message: 'What should I do next?', dealId: 'deal-1' },
      'employee-1',
      [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.PROJECTS_VIEW],
    );

    expect(projectFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null },
    }));
    expect(result.records).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'Deal', id: 'deal-1' }),
    ]));
    expect(result.answer).toContain('Confirm procurement review');
  });

  it('does not fall back to generic data when a linked deal is outside the tenant', async () => {
    await expect(salesAIService.salesChat(
      'tenant-1',
      { message: 'Review this deal', dealId: 'other-tenant-deal' },
      'employee-1',
      [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.PROJECTS_VIEW],
    )).rejects.toMatchObject({ statusCode: 404 });
  });

  it('does not report a deterministic answer as AI-generated when the provider fails', async () => {
    (llmAdapterService.isAvailable as jest.Mock).mockReturnValue(true);
    llmGenerate.mockResolvedValue(null);

    const result = await salesAIService.salesChat(
      'tenant-1',
      { message: 'Show hot leads' },
      'employee-1',
      [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.LEADS_VIEW],
    );

    expect(result.aiAvailable).toBe(false);
    expect(result.answer).toContain('hot leads');
  });

  it('does not send proposal events to an external model without a user action', () => {
    salesAIService.initializeAutomation();

    expect(eventBus.on).not.toHaveBeenCalledWith('proposal.sent', expect.any(Function));
  });
});
