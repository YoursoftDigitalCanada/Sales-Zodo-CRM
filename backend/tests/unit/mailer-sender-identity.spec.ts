const mockSendMail = jest.fn();
const mockCreateTransport = jest.fn(() => ({ sendMail: mockSendMail, verify: jest.fn() }));

jest.mock('nodemailer', () => ({ createTransport: mockCreateTransport }));
jest.mock('../../src/config', () => ({
  config: {
    email: {
      host: 'smtp.hostinger.com', port: 465, user: 'no-reply@zodo.ca',
      pass: 'test-password', from: 'security@zodo.ca',
    },
  },
}));

import { mailerService } from '../../src/common/services/mailer.service';

describe('Mailer sender identity', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSendMail.mockResolvedValue({ messageId: 'test-message' });
  });

  it('uses the authenticated Hostinger mailbox as From for system mail', async () => {
    const result = await mailerService.sendGlobalMailDetailed({
      to: 'recipient@example.com', subject: 'Password reset', html: '<p>Reset</p>',
      fromEmail: 'security@zodo.ca',
    });

    expect(result.sent).toBe(true);
    expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: '"ZODO CRM" <no-reply@zodo.ca>',
      to: 'recipient@example.com',
    }));
  });

  it('uses a tenant alias as Reply-To, never as an unauthenticated From address', async () => {
    await mailerService.sendMailWithConfigDetailed({
      host: 'smtp.hostinger.com', port: 465, user: 'owner@example.com',
      pass: 'test-password', senderName: 'Acme', senderEmail: 'contact@example.com',
    }, {
      to: 'recipient@example.com', subject: 'Proposal', html: '<p>Proposal</p>',
    });

    expect(mockSendMail).toHaveBeenCalledWith(expect.objectContaining({
      from: '"Acme" <owner@example.com>',
      replyTo: 'contact@example.com',
    }));
  });
});
