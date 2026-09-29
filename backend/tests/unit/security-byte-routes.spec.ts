jest.mock('../../src/common/middleware/auth.middleware', () => ({
  authenticate: jest.fn(), loadEmployee: jest.fn(),
}));
jest.mock('../../src/common/middleware/validate.middleware', () => ({
  validate: () => jest.fn(),
}));
jest.mock('../../src/common/middleware/multer.config', () => ({ uploadSingle: jest.fn() }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { warn: jest.fn() } }));
jest.mock('../../src/modules/files/files.controller', () => ({
  filesController: new Proxy({}, { get: () => jest.fn() }),
}));
jest.mock('../../src/modules/documents/documents.controller', () => ({
  documentsController: new Proxy({}, { get: () => jest.fn() }),
}));
jest.mock('../../src/modules/forms/forms.controller', () => ({
  formsController: new Proxy({}, { get: () => jest.fn() }),
}));

import filesRouter from '../../src/modules/files/files.routes';
import documentsRouter from '../../src/modules/documents/documents.routes';
import formsRouter from '../../src/modules/forms/forms.routes';

function guardFor(router: any, method: string, path: string) {
  const layer = router.stack.find((item: any) => item.route?.path === path && item.route.methods?.[method]);
  if (!layer) throw new Error(`Missing ${method.toUpperCase()} ${path}`);
  return layer.route.stack[0].handle;
}

describe('security-sensitive route permissions', () => {
  it.each([
    ['files download', filesRouter, 'get', '/:id/download'],
    ['files preview', filesRouter, 'get', '/:id/preview'],
    ['documents download', documentsRouter, 'get', '/:id/download'],
    ['documents preview', documentsRouter, 'get', '/:id/preview'],
  ])('requires files.download for %s', async (_name, router, method, path) => {
    const guard = guardFor(router, method as string, path as string);
    const next = jest.fn();
    const base = { employee: { role: { name: 'Sales' } } };

    await guard({ ...base, permissions: ['files.view'] }, {}, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });

    next.mockClear();
    await guard({ ...base, permissions: ['files.download'] }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });

  it('requires Forms submission access for CSV export', async () => {
    const guard = guardFor(formsRouter, 'get', '/:id/submissions/export');
    const next = jest.fn();
    const base = { employee: { role: { name: 'Sales' } } };

    await guard({ ...base, permissions: ['leads.view', 'lead-sources.view'] }, {}, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });

    next.mockClear();
    await guard({ ...base, permissions: ['forms.submissions.view'] }, {}, next);
    expect(next).toHaveBeenCalledWith();
  });
});
