import { leadSourceQuerySchema, leadSourceLogQuerySchema } from '../../src/modules/lead-sources/lead-sources.validators';

describe('lead-sources validators', () => {
  it('coerces safe list pagination and strict boolean filters', () => {
    const parsed = leadSourceQuerySchema.parse({
      query: { page: '2', limit: '50', isActive: 'false', sourceType: 'WEBSITE' },
    });

    expect(parsed.query).toMatchObject({
      page: 2,
      limit: 50,
      isActive: false,
      sourceType: 'WEBSITE',
    });
  });

  it('rejects invalid enums, pagination, and ambiguous booleans', () => {
    expect(() => leadSourceQuerySchema.parse({ query: { sourceType: 'ROOFING' } })).toThrow();
    expect(() => leadSourceQuerySchema.parse({ query: { page: '0' } })).toThrow();
    expect(() => leadSourceQuerySchema.parse({ query: { limit: '101' } })).toThrow();
    expect(() => leadSourceQuerySchema.parse({ query: { isActive: 'yes' } })).toThrow();
  });

  it('bounds sync-log pagination', () => {
    expect(leadSourceLogQuerySchema.parse({ query: {} }).query).toMatchObject({ page: 1, limit: 20 });
    expect(() => leadSourceLogQuerySchema.parse({ query: { limit: '201' } })).toThrow();
  });
});
