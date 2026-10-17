import { redactRequestPath } from '../../src/common/middleware/requestLogger.middleware';

describe('request log path redaction', () => {
  it('hides public contract signing bearer tokens', () => {
    expect(redactRequestPath('/api/v1/public/contracts/secret-token/pdf'))
      .toBe('/api/v1/public/contracts/:token/pdf');
    expect(redactRequestPath('/contract/sign/secret-token'))
      .toBe('/contract/sign/:token');
  });

  it('preserves ordinary API paths', () => {
    expect(redactRequestPath('/api/v1/contracts/contract-1'))
      .toBe('/api/v1/contracts/contract-1');
  });
});
