import { createUserSchema, inviteUserSchema, updateUserSchema } from '../../src/modules/users/users.validators';

describe('users validators: single-word names', () => {
  it('accepts an update with an empty last name', () => {
    const result = updateUserSchema.safeParse({ body: { firstName: 'Madonna', lastName: '' } });
    expect(result.success).toBe(true);
  });

  it('still requires a first name when one is sent', () => {
    const result = updateUserSchema.safeParse({ body: { firstName: '' } });
    expect(result.success).toBe(false);
  });

  it('accepts create and invite without a last name', () => {
    const created = createUserSchema.safeParse({ body: { email: 'madonna@example.com', firstName: 'Madonna' } });
    expect(created.success).toBe(true);
    if (created.success) expect(created.data.body.lastName).toBe('');

    const invited = inviteUserSchema.safeParse({
      body: { email: 'jo@example.com', firstName: 'jo', lastName: '', roleId: '11111111-1111-4111-8111-111111111111' },
    });
    expect(invited.success).toBe(true);
  });
});
