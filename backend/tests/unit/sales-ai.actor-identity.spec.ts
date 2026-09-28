jest.mock('../../src/modules/sales-ai/sales-ai.service', () => ({
  salesAIService: {
    salesChat: jest.fn(), scoreLead: jest.fn(), generateEmail: jest.fn(),
    dealInsights: jest.fn(), summarizeActivity: jest.fn(),
    followUpSuggestions: jest.fn(), queryCRM: jest.fn(),
  },
}));
jest.mock('../../src/common/utils/responseFormatter', () => ({ sendSuccess: jest.fn() }));

import { salesAIController } from '../../src/modules/sales-ai/sales-ai.controller';
import { salesAIService } from '../../src/modules/sales-ai/sales-ai.service';

describe('Sales AI actor identity', () => {
  const request = {
    context: { tenantId: 'tenant-1' },
    user: { userId: 'user-1' },
    employee: { id: 'employee-1', userId: 'user-1' },
    body: { leadId: 'lead-1', confirmUpdate: true },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    (salesAIService.scoreLead as jest.Mock).mockResolvedValue({ score: 50 });
    (salesAIService.generateEmail as jest.Mock).mockResolvedValue({ subject: 'Draft' });
  });

  it('passes the authenticated User ID to lead scoring, not the Employee ID', async () => {
    salesAIController.scoreLead(request as any, {} as any, jest.fn());
    await Promise.resolve();
    expect(salesAIService.scoreLead).toHaveBeenCalledWith('tenant-1', request.body, 'user-1');
  });

  it('passes the authenticated User ID to generated email drafts', async () => {
    salesAIController.generateEmail(request as any, {} as any, jest.fn());
    await Promise.resolve();
    expect(salesAIService.generateEmail).toHaveBeenCalledWith('tenant-1', request.body, 'user-1');
  });
});
