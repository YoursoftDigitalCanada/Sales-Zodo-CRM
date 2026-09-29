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

import { signupOtpService } from '../../src/modules/auth/signup-otp.service';

describe('Signup OTP delivery', () => {
  it('keeps an earlier delivered code valid when a resend fails', async () => {
    mockTenantMailerService.sendSignupEmail
      .mockResolvedValueOnce({ sent: true, senderEmail: 'no-reply@zodo.ca' })
      .mockResolvedValueOnce({ sent: false, senderEmail: 'no-reply@zodo.ca', error: 'SMTP unavailable' });

    const first = await signupOtpService.sendOtp({ email: 'otp-resend@example.com' });
    await expect(signupOtpService.sendOtp({ email: 'otp-resend@example.com' }))
      .rejects.toThrow('SMTP unavailable');
    await expect(signupOtpService.verifyOtp({ email: 'otp-resend@example.com', otp: first.debugCode! }))
      .resolves.toEqual(expect.objectContaining({ verified: true }));
    signupOtpService.consumeVerification('otp-resend@example.com');
  });
});
