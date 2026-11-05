jest.mock('../../src/modules/contracts/contracts.controller', () => {
  const handler = jest.fn();
  return { contractsController: {
    listTemplates: handler, getTemplate: handler, createTemplate: handler, updateTemplate: handler, deleteTemplate: handler,
    getMany: handler, create: handler, importDraft: handler, uploadReadyPdf: handler, prepareReadyPdf: handler, getById: handler, downloadPdf: handler, update: handler, delete: handler,
    updateStatus: handler, send: handler, resendOwner: handler, sign: handler, decline: handler, saveDocument: handler, createInvoice: handler,
  } };
});

jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn((_req, _res, next) => next()),
  loadEmployee: jest.fn((_req, _res, next) => next()),
}));

import router from '../../src/modules/contracts/contracts.routes';
import { PERMISSIONS } from '../../src/common/constants/permissions';

function route(method: string, path: string) {
  return (router as any).stack.find((layer: any) => layer.route?.path === path && layer.route?.methods?.[method]).route;
}

describe('contract template routes', () => {
  it('registers template paths before the contract ID route', () => {
    const paths = (router as any).stack.map((layer: any) => layer.route?.path);
    expect(paths.indexOf('/templates')).toBeLessThan(paths.indexOf('/:id'));
    expect(paths.indexOf('/templates/:id')).toBeLessThan(paths.indexOf('/:id'));
  });

  it.each([
    ['get', '/templates', PERMISSIONS.CONTRACTS_VIEW],
    ['get', '/templates/:id', PERMISSIONS.CONTRACTS_VIEW],
    ['post', '/templates', PERMISSIONS.CONTRACTS_CREATE],
    ['put', '/templates/:id', PERMISSIONS.CONTRACTS_UPDATE],
    ['patch', '/templates/:id', PERMISSIONS.CONTRACTS_UPDATE],
    ['delete', '/templates/:id', PERMISSIONS.CONTRACTS_DELETE],
    ['post', '/:id/resend-owner', PERMISSIONS.CONTRACTS_UPDATE],
    ['post', '/:id/ready-pdf', PERMISSIONS.CONTRACTS_UPDATE],
    ['post', '/:id/ready-pdf/prepare', PERMISSIONS.CONTRACTS_UPDATE],
  ])('requires %s %s permission', async (method, path, permission) => {
    const guard = route(method, path).stack[0].handle;
    const request = (permissions: string[]) => ({
      permissions,
      employee: { role: { name: 'Sales', isSystemRole: false } },
      user: { userId: 'user-1' },
    }) as any;
    const denied = jest.fn();
    const allowed = jest.fn();

    await guard(request([]), {}, denied);
    await guard(request([permission]), {}, allowed);

    expect(denied.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    expect(allowed).toHaveBeenCalledWith();
  });
});

describe('contract import route', () => {
  it('registers import before contract IDs and requires authenticated employee context', () => {
    const stack = (router as any).stack;
    const paths = stack.map((layer: any) => layer.route?.path);
    expect(paths.indexOf('/import-draft')).toBeLessThan(paths.indexOf('/:id'));
    const middleware = require('../../src/common/middleware/auth.middleware');
    expect(stack[0].handle).toBe(middleware.authenticate);
    expect(stack[1].handle).toBe(middleware.loadEmployee);
  });

  it('requires contracts.create, not merely view access', async () => {
    const guard = route('post', '/import-draft').stack[0].handle;
    const req = (permissions: string[]) => ({
      permissions, employee: { role: { name: 'Sales', isSystemRole: false } }, user: { userId: 'user-1' },
    }) as any;
    const denied = jest.fn();
    const allowed = jest.fn();
    await guard(req([PERMISSIONS.CONTRACTS_VIEW]), {}, denied);
    await guard(req([PERMISSIONS.CONTRACTS_CREATE]), {}, allowed);
    expect(denied.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
    expect(allowed).toHaveBeenCalledWith();
    expect(route('post', '/import-draft').stack).toHaveLength(4);
  });
});
