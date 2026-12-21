const mockTenantMailerService = { sendSignupEmail: jest.fn() };

jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: mockTenantMailerService,
}));
jest.mock('../../src/config', () => ({
  config: { app: { isDevelopment: true }, email: { host: 'smtp.hostinger.com', user: 'no-reply@zodo.ca' } },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), error: jest.fn() },
}));

import { SIGNUP_OTP_RESEND_COOLDOWN_MS, signupOtpService } from '../../src/modules/auth/signup-otp.service';

describe('Signup OTP delivery', () => {
  let now = Date.parse('2026-12-21T10:00:00Z');

  beforeEach(() => {
    mockTenantMailerService.sendSignupEmail.mockReset();
    jest.spyOn(Date, 'now').mockImplementation(() => now);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('keeps an earlier delivered code valid when a resend fails', async () => {
    mockTenantMailerService.sendSignupEmail
      .mockResolvedValueOnce({ sent: true, senderEmail: 'no-reply@zodo.ca' })
      .mockResolvedValueOnce({ sent: false, senderEmail: 'no-reply@zodo.ca', error: 'SMTP unavailable' });

    const first = await signupOtpService.sendOtp({ email: 'otp-resend@example.com' });
    now += SIGNUP_OTP_RESEND_COOLDOWN_MS;
    await expect(signupOtpService.sendOtp({ email: 'otp-resend@example.com' }))
      .rejects.toThrow('SMTP unavailable');
    await expect(signupOtpService.verifyOtp({ email: 'otp-resend@example.com', otp: first.debugCode! }))
      .resolves.toEqual(expect.objectContaining({ verified: true }));
    signupOtpService.consumeVerification('otp-resend@example.com');
  });

  it('refuses a resend inside the cooldown without sending another email', async () => {
    mockTenantMailerService.sendSignupEmail.mockResolvedValue({ sent: true, senderEmail: 'no-reply@zodo.ca' });

    await signupOtpService.sendOtp({ email: 'otp-cooldown@example.com' });
    now += 5_000;
    await expect(signupOtpService.sendOtp({ email: 'otp-cooldown@example.com' }))
      .rejects.toThrow('Please wait 25 seconds before requesting another code.');
    expect(mockTenantMailerService.sendSignupEmail).toHaveBeenCalledTimes(1);

    now += SIGNUP_OTP_RESEND_COOLDOWN_MS;
    await expect(signupOtpService.sendOtp({ email: 'otp-cooldown@example.com' })).resolves.toEqual(
      expect.objectContaining({ expiresIn: 300 })
    );
    expect(mockTenantMailerService.sendSignupEmail).toHaveBeenCalledTimes(2);
    signupOtpService.consumeVerification('otp-cooldown@example.com');
  });

  it('sends a code straight away for a different email', async () => {
    mockTenantMailerService.sendSignupEmail.mockResolvedValue({ sent: true, senderEmail: 'no-reply@zodo.ca' });

    await signupOtpService.sendOtp({ email: 'first-address@example.com' });
    await expect(signupOtpService.sendOtp({ email: 'second-address@example.com' })).resolves.toEqual(
      expect.objectContaining({ destination: expect.stringMatching(/^se\*+@example\.com$/) })
    );
    signupOtpService.consumeVerification('first-address@example.com');
    signupOtpService.consumeVerification('second-address@example.com');
  });
});
