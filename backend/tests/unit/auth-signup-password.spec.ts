import { resetPasswordSchema, signupSchema } from '../../src/modules/auth/auth.validators';

const signupBody = (password: string) => ({
  body: {
    name: 'Alex Morgan',
    email: 'alex@example.com',
    password,
    companyName: 'Acme',
    companyType: 'startup',
    phone: '+1 555 010 2200',
    country: 'Canada',
    plan: 'standard',
  },
});

describe('signup password rule', () => {
  it('rejects the old 6-character minimum, like reset password does', () => {
    expect(signupSchema.safeParse(signupBody('abc123')).success).toBe(false);
    expect(resetPasswordSchema.safeParse({ body: { token: 't', password: 'abc123' } }).success).toBe(false);
  });

  it('accepts the same strong password on signup and reset', () => {
    expect(signupSchema.safeParse(signupBody('Sunrise#2026')).success).toBe(true);
    expect(resetPasswordSchema.safeParse({ body: { token: 't', password: 'Sunrise#2026' } }).success).toBe(true);
  });
});
