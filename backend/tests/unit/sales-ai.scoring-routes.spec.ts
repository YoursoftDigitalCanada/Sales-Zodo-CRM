jest.mock('../../src/common/middleware/auth.middleware', () => ({ loadEmployee: jest.fn() }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { warn: jest.fn() } }));
jest.mock('../../src/modules/sales-ai/sales-ai.controller', () => ({
  salesAIController: {
    salesChat: jest.fn(), scoreLead: jest.fn(), generateEmail: jest.fn(),
    dealInsights: jest.fn(), summarizeActivity: jest.fn(),
    followUpSuggestions: jest.fn(), queryCRM: jest.fn(),
  },
}));

import router, { scoreLeadSchema } from '../../src/modules/sales-ai/sales-ai.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

describe('lead scoring HTTP protections', () => {
  const leadId = '11111111-1111-4111-8111-111111111111';
  const route = (router as any).stack.find((layer: any) => layer.route?.path === '/score-lead').route;
  const updateGuard = route.stack[2].handle;

  it('strips internal autoUpdate and caller-supplied scores', () => {
    expect(scoreLeadSchema.parse({ body: { leadId, autoUpdate: true, score: 100 } })).toEqual({ body: { leadId } });
  });

  it.each([{ leadId: 'not-a-uuid' }, { leadId, confirmUpdate: 'true' }])('rejects invalid scoring requests', (body) => {
    expect(scoreLeadSchema.safeParse({ body }).success).toBe(false);
  });

  it('allows a read-only user to preview but not apply', async () => {
    const next = jest.fn();
    await updateGuard({ body: { leadId }, permissions: [PERMISSIONS.LEADS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith();
    next.mockClear();
    await updateGuard({ body: { leadId, confirmUpdate: true }, permissions: [PERMISSIONS.LEADS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

  it('allows explicit apply with lead-update permission', async () => {
    const next = jest.fn();
    await updateGuard({ body: { leadId, confirmUpdate: true }, permissions: [PERMISSIONS.LEADS_UPDATE] }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });
});
