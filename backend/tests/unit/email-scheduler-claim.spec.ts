const mockEmail = {
  findMany: jest.fn(),
  updateMany: jest.fn(),
  findFirst: jest.fn(),
  findUniqueOrThrow: jest.fn(),
};

jest.mock('../../src/config/database', () => ({
  prisma: { email: mockEmail },
}));

import { emailsRepository } from '../../src/modules/emails/emails.repository';

describe('scheduled email claiming', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns only drafts atomically claimed by this worker', async () => {
    mockEmail.findMany.mockResolvedValue([{ id: 'email-1' }, { id: 'email-2' }]);
    mockEmail.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mockEmail.findFirst.mockResolvedValue({ id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' });

    const claimed = await emailsRepository.claimScheduledDraftsDue('worker-a', 25, 60_000);

    expect(claimed).toEqual([{ id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' }]);
    expect(mockEmail.updateMany).toHaveBeenCalledTimes(2);
    expect(mockEmail.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'email-1' }),
      data: expect.objectContaining({
        status: 'PROCESSING',
        claimedBy: 'worker-a',
        sendAttempts: { increment: 1 },
      }),
    }));
  });

  it('marks a scheduled email sent only while its worker still owns the claim', async () => {
    mockEmail.updateMany.mockResolvedValue({ count: 1 });
    mockEmail.findUniqueOrThrow.mockResolvedValue({ id: 'email-1', status: 'SENT' });

    await emailsRepository.markDraftSent('email-1', 'worker-a', {
      fromName: 'Sender',
      fromAddress: 'sender@example.com',
      sentAt: new Date('2026-09-28T00:00:00.000Z'),
      messageId: 'message-1',
    });

    expect(mockEmail.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' },
      data: expect.objectContaining({ status: 'SENT', claimedBy: null, processingStartedAt: null }),
    }));
  });

  it('records delivery failure without leaving a stuck processing claim', async () => {
    mockEmail.updateMany.mockResolvedValue({ count: 1 });

    await emailsRepository.markDraftFailed('email-1', 'worker-a', 'smtp rejected');

    expect(mockEmail.updateMany).toHaveBeenCalledWith({
      where: { id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' },
      data: {
        status: 'FAILED',
        lastError: 'smtp rejected',
        claimedAt: null,
        claimedBy: null,
        processingStartedAt: null,
      },
    });
  });
});
