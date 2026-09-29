import { corsOptions } from '../../src/common/middleware/cors.middleware';

describe('payment preflight', () => {
  it('allows the idempotency header from the Sales CRM browser', () => {
    expect(corsOptions.allowedHeaders).toContain('Idempotency-Key');
  });
});
