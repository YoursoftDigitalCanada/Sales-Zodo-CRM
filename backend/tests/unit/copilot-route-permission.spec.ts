jest.mock('../../src/common/middleware/auth.middleware', () => ({
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

jest.mock('../../src/modules/copilot/copilot.controller', () => ({
  copilotController: {
    ask: jest.fn(), clearHistory: jest.fn(), capabilities: jest.fn(),
    previewMail: jest.fn(), confirmMail: jest.fn(), previewPlan: jest.fn(), confirmPlan: jest.fn(),
    listKnowledge: jest.fn(), createKnowledge: jest.fn(), getKnowledge: jest.fn(),
    reviewKnowledge: jest.fn(), approveKnowledge: jest.fn(), revokeKnowledge: jest.fn(),
  },
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn() },
}));

import router from '../../src/modules/copilot/copilot.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

function permissionHandler(path: string, method: string) {
  const route = (router as any).stack.find(
    (layer: any) => layer.route?.path === path && layer.route.methods?.[method],
  )?.route;
  expect(route).toBeDefined();
  return route.stack[0].handle;
}

describe('copilot route permissions', () => {
  it.each([
    ['/ask', 'post'],
    ['/history', 'delete'],
  ])('requires sales_assistant.view for %s', async (path, method) => {
    const next = jest.fn();
    await permissionHandler(path, method)({
      permissions: [PERMISSIONS.LEADS_VIEW],
      employee: { role: { name: 'Sales', isSystemRole: false } },
    } as any, {} as any, next);

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('allows an explicitly granted assistant', async () => {
    const next = jest.fn();
    await permissionHandler('/ask', 'post')({
      permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW],
      employee: { role: { name: 'Sales', isSystemRole: false } },
    } as any, {} as any, next);

    expect(next).toHaveBeenCalledWith();
  });
});
