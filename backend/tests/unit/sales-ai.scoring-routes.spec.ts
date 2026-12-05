jest.mock('../../src/common/middleware/auth.middleware', () => ({ loadEmployee: jest.fn() }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { warn: jest.fn() } }));
jest.mock('../../src/modules/sales-ai/sales-ai.controller', () => ({
  salesAIController: {
    salesChat: jest.fn(), scoreLead: jest.fn(), generateEmail: jest.fn(),
    dealInsights: jest.fn(), summarizeActivity: jest.fn(),
    followUpSuggestions: jest.fn(), queryCRM: jest.fn(), writeEmail: jest.fn(),
  },
}));

import router, { scoreLeadSchema } from '../../src/modules/sales-ai/sales-ai.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

describe('lead scoring HTTP protections', () => {
  const leadId = '11111111-1111-4111-8111-111111111111';
  const route = (router as any).stack.find((layer: any) => layer.route?.path === '/score-lead').route;
  const scoringGuard = route.stack[0].handle;
  const leadViewGuard = route.stack[1].handle;
  const updateGuard = route.stack[3].handle;

  it('requires the dedicated lead-scoring permission as well as lead access', async () => {
    const next = jest.fn();
    await scoringGuard({ body: { leadId }, permissions: [PERMISSIONS.LEADS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    next.mockClear();
    await scoringGuard({ body: { leadId }, permissions: [PERMISSIONS.LEAD_SCORING_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith();

    next.mockClear();
    await leadViewGuard({ body: { leadId }, permissions: [PERMISSIONS.LEAD_SCORING_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));
  });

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

describe('Sales AI feature permissions', () => {
  const guardFor = (path: string) =>
    (router as any).stack.find((layer: any) => layer.route?.path === path).route.stack[0].handle;

  it.each([
    ['/sales-chat', PERMISSIONS.SALES_ASSISTANT_VIEW],
    ['/query-crm', PERMISSIONS.SALES_ASSISTANT_VIEW],
    ['/generate-email', PERMISSIONS.EMAIL_GENERATOR_VIEW],
    ['/deal-insights', PERMISSIONS.DEAL_INSIGHTS_VIEW],
  ])('%s requires %s', async (path, permission) => {
    const guard = guardFor(path);
    const next = jest.fn();

    await guard({ body: {}, permissions: [PERMISSIONS.ANALYTICS_VIEW, PERMISSIONS.LEADS_VIEW, PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.EMAILS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    next.mockClear();
    await guard({ body: {}, permissions: [permission] }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('requires deal update permission before persisting generated insights', async () => {
    const route = (router as any).stack.find((layer: any) => layer.route?.path === '/deal-insights').route;
    const updateGuard = route.stack[3].handle;
    const next = jest.fn();

    await updateGuard({ body: {}, permissions: [PERMISSIONS.PROJECTS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith();

    next.mockClear();
    await updateGuard({ body: { confirmUpdate: true }, permissions: [PERMISSIONS.PROJECTS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    next.mockClear();
    await updateGuard({ body: { confirmUpdate: true }, permissions: [PERMISSIONS.PROJECTS_UPDATE] }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('requires deal view permission when Sales Assistant receives deal context', async () => {
    const route = (router as any).stack.find((layer: any) => layer.route?.path === '/sales-chat').route;
    const dealContextGuard = route.stack[2].handle;
    const next = jest.fn();

    await dealContextGuard({ body: { message: 'hello' }, permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith();

    next.mockClear();
    await dealContextGuard({ body: { message: 'review', dealId: 'deal-1' }, permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 403 }));

    next.mockClear();
    await dealContextGuard({ body: { message: 'review', dealId: 'deal-1' }, permissions: [PERMISSIONS.PROJECTS_VIEW] }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });
});
