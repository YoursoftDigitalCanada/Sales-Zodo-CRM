import { verifyTotp } from '../../src/modules/super-admin/totp';

describe('super admin TOTP', () => {
  it('accepts an RFC-compatible six-digit code in the active time window', () => {
    // RFC 6238 shared secret, whose 8-digit code at 59 seconds is 94287082.
    expect(verifyTotp(
      '287082',
      'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ',
      59_000,
    )).toBe(true);
  });

  it('rejects malformed and incorrect codes', () => {
    expect(verifyTotp('287083', 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe(false);
    expect(verifyTotp('not-a-code', 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', 59_000)).toBe(false);
  });
});
