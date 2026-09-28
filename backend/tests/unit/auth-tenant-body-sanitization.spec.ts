import { stripTenantFromBody } from '../../src/common/middleware/sanitize-body.middleware';

describe('tenant request-body sanitization', () => {
  it('removes tenantId from nested objects and arrays without changing business fields', () => {
    const request = {
      body: {
        tenantId: 'spoofed-root',
        name: 'QA-20260928-agent-1',
        records: [
          { tenantId: 'spoofed-row-1', email: 'qa-one@example.test' },
          { nested: { tenantId: 'spoofed-row-2', value: 42 } },
        ],
      },
    } as any;
    const next = jest.fn();

    stripTenantFromBody(request, {} as any, next);

    expect(request.body).toEqual({
      name: 'QA-20260928-agent-1',
      records: [
        { email: 'qa-one@example.test' },
        { nested: { value: 42 } },
      ],
    });
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('handles absent request bodies', () => {
    const request = {} as any;
    const next = jest.fn();

    stripTenantFromBody(request, {} as any, next);

    expect(next).toHaveBeenCalledTimes(1);
  });
});
