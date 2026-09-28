import { serviceQuerySchema } from '../../src/modules/services/services.validators';

describe('service list filters', () => {
  it('parses inactive as false instead of truthy string true', () => {
    const parsed = serviceQuerySchema.parse({ query: { page: '2', limit: '20', isActive: 'false' } });
    expect(parsed.query).toMatchObject({ page: 2, limit: 20, isActive: false });
  });

  it('rejects invalid active-state filters', () => {
    expect(() => serviceQuerySchema.parse({ query: { isActive: 'maybe' } })).toThrow();
  });
});
