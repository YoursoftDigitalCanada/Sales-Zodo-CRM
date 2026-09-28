jest.mock('../../src/modules/timeline/timeline.controller', () => ({
  timelineController: {
    getEntityTimeline: jest.fn(),
    getRelatedTimeline: jest.fn(),
  },
}));

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

jest.mock('../../src/common/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { PERMISSIONS } from '../../src/common/constants/permissions';
import {
  requireEntityTimelinePermission,
  requireRelatedTimelinePermission,
} from '../../src/modules/timeline/timeline.routes';

function request(entityType: string, permissions: string[]) {
  return {
    params: { entityType, entityId: 'entity-1' },
    permissions,
    employee: {
      role: { name: 'Employee', isSystemRole: false },
    },
    user: { userId: 'user-1' },
  } as any;
}

describe('timeline permissions', () => {
  it('requires the view permission for the requested entity type', () => {
    const next = jest.fn();
    requireEntityTimelinePermission(
      request('Project', [PERMISSIONS.CLIENTS_VIEW]),
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });

  it('allows a single-entity timeline with its matching permission', () => {
    const next = jest.fn();
    requireEntityTimelinePermission(
      request('Project', [PERMISSIONS.PROJECTS_VIEW]),
      {} as any,
      next,
    );

    expect(next).toHaveBeenCalledWith();
  });

  it('requires every data permission exposed by a related client timeline', () => {
    const next = jest.fn();
    requireRelatedTimelinePermission(
      request('Client', [
        PERMISSIONS.CLIENTS_VIEW,
        PERMISSIONS.LEADS_VIEW,
        PERMISSIONS.PROJECTS_VIEW,
      ]),
      {} as any,
      next,
    );

    expect(next.mock.calls[0]?.[0]).toMatchObject({
      statusCode: 403,
      message: expect.stringContaining(PERMISSIONS.INVOICES_VIEW),
    });
  });

  it('allows related client timelines when all linked entity permissions are present', () => {
    const next = jest.fn();
    requireRelatedTimelinePermission(
      request('Client', [
        PERMISSIONS.CLIENTS_VIEW,
        PERMISSIONS.LEADS_VIEW,
        PERMISSIONS.PROJECTS_VIEW,
        PERMISSIONS.INVOICES_VIEW,
      ]),
      {} as any,
      next,
    );

    expect(next).toHaveBeenCalledWith();
  });
});
