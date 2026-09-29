import rolesRouter from '../../src/modules/roles/roles.routes';

function permissionFieldGuard(method: 'post' | 'put', path: string) {
  const routeLayer = (rolesRouter as any).stack.find((layer: any) =>
    layer.route?.path === path && layer.route?.methods?.[method],
  );
  if (!routeLayer) throw new Error(`${method.toUpperCase()} ${path} not registered`);
  return routeLayer.route.stack[1].handle as (req: any, res: any, next: jest.Mock) => Promise<void>;
}

describe('default-role assignment guard', () => {
  it.each([
    ['post', '/'],
    ['put', '/:id'],
  ] as const)('requires assignment permission for %s %s isDefault', async (method, path) => {
    const next = jest.fn();
    await permissionFieldGuard(method, path)({
      body: { isDefault: true },
      permissions: ['roles.create', 'roles.update'],
      employee: { role: { name: 'Sales', isSystemRole: false } },
    }, {}, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 403 });
  });
});
