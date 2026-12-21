const mockTenantMailerService = { sendSignupEmail: jest.fn() };
const mockFindUserByEmail = jest.fn();
const mockTransaction = jest.fn();

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: mockTenantMailerService,
}));
jest.mock('../../src/modules/auth/auth.repository', () => ({
  authRepository: { findUserByEmail: (...args: unknown[]) => mockFindUserByEmail(...args) },
}));
jest.mock('../../src/config/database', () => ({
  prisma: { $transaction: (...args: unknown[]) => mockTransaction(...args) },
}));
jest.mock('../../src/common/utils/password', () => ({
  hashPassword: jest.fn(async () => 'hashed'),
  comparePassword: jest.fn(),
}));

import { ErrorCodes } from '../../src/common/errors/errorCodes';
import { authService } from '../../src/modules/auth/auth.service';
import { signupOtpService } from '../../src/modules/auth/signup-otp.service';

const registerInput = (email: string) => ({
  email,
  password: 'Sunrise#2026',
  firstName: 'Alex',
  lastName: 'Morgan',
  tenantName: 'Acme',
});

async function sendCode(email: string): Promise<string> {
  const sent = await signupOtpService.sendOtp({ email });
  if (!sent.debugCode) throw new Error('expected a debug code outside production');
  return sent.debugCode;
}

describe('POST /auth/register requires the verified signup code (same as /auth/signup)', () => {
  beforeEach(() => {
    mockTenantMailerService.sendSignupEmail.mockReset().mockResolvedValue({ sent: true, senderEmail: 'no-reply@zodo.ca' });
    mockFindUserByEmail.mockReset().mockResolvedValue(null);
    mockTransaction.mockReset();
  });

  it('refuses to create anything when no code was verified', async () => {
    await expect(authService.register(registerInput('no-code@example.com'))).rejects.toMatchObject({
      code: ErrorCodes.AUTH_OTP_REQUIRED,
    });
    expect(mockTransaction).not.toHaveBeenCalled();
  });

  it('refuses when only a wrong code was entered', async () => {
    const email = 'wrong-code@example.com';
    const code = await sendCode(email);
    const wrong = code === '000000' ? '111111' : '000000';
    await expect(signupOtpService.verifyOtp({ email, otp: wrong })).rejects.toBeDefined();

    await expect(authService.register(registerInput(email))).rejects.toMatchObject({
      code: ErrorCodes.AUTH_OTP_REQUIRED,
    });
    expect(mockTransaction).not.toHaveBeenCalled();
    signupOtpService.consumeVerification(email);
  });

  it('goes on to create the account once the code is verified', async () => {
    const email = 'valid-code@example.com';
    const code = await sendCode(email);
    await signupOtpService.verifyOtp({ email, otp: code });

    // Stop right after the transaction starts: reaching it proves the OTP check passed.
    mockTransaction.mockRejectedValueOnce(new Error('transaction reached'));
    await expect(authService.register(registerInput(email))).rejects.toThrow('transaction reached');
    expect(mockTransaction).toHaveBeenCalledTimes(1);
  });

  it('consumes the verification once an account is created', async () => {
    const email = 'consumed@example.com';
    const code = await sendCode(email);
    await signupOtpService.verifyOtp({ email, otp: code });

    const consume = jest.spyOn(signupOtpService, 'consumeVerification');
    mockTransaction.mockResolvedValueOnce({
      user: { id: 'u1', email },
      employee: { id: 'e1', role: { name: 'Owner', permissions: [] }, tenant: {} },
      tenant: { id: 't1' },
    });
    // Token generation and the response need more of the app; the consume happens before them.
    jest.spyOn(authService as any, 'generateTokens').mockRejectedValueOnce(new Error('after consume'));
    await expect(authService.register(registerInput(email))).rejects.toThrow('after consume');
    expect(consume).toHaveBeenCalledWith(email);
    await expect(authService.register(registerInput(email))).rejects.toMatchObject({ code: ErrorCodes.AUTH_OTP_REQUIRED });
    consume.mockRestore();
  });
});
