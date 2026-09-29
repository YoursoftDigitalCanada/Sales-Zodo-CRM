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
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    mockEmail.findFirst.mockResolvedValue({ id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' });

    const claimed = await emailsRepository.claimScheduledDraftsDue('worker-a', 25, 60_000);

    expect(claimed).toEqual([{ id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' }]);
    expect(mockEmail.updateMany).toHaveBeenCalledTimes(3);
    expect(mockEmail.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'email-1' }),
      data: expect.objectContaining({
        status: 'PROCESSING',
        claimedBy: 'worker-a',
        sendAttempts: { increment: 1 },
      }),
    }));
  });

  it('quarantines stale processing mail instead of claiming it for a second SMTP send', async () => {
    mockEmail.updateMany.mockResolvedValue({ count: 1 });
    mockEmail.findMany.mockResolvedValue([]);

    await expect(emailsRepository.claimScheduledDraftsDue('worker-b', 25, 60_000)).resolves.toEqual([]);

    expect(mockEmail.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'PROCESSING', processingStartedAt: { lte: expect.any(Date) } }),
      data: expect.objectContaining({ status: 'FAILED', lastError: expect.stringContaining('outcome is uncertain') }),
    }));
    expect(mockEmail.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ status: 'DRAFT' }),
    }));
    expect(mockEmail.findMany.mock.calls[0][0].where.OR).toBeUndefined();
  });

  it('renews only the current scheduled-mail claim', async () => {
    mockEmail.updateMany.mockResolvedValue({ count: 1 });

    await emailsRepository.renewScheduledDraftClaim('email-1', 'worker-a');

    expect(mockEmail.updateMany).toHaveBeenCalledWith({
      where: { id: 'email-1', status: 'PROCESSING', claimedBy: 'worker-a' },
      data: { processingStartedAt: expect.any(Date) },
    });
  });

  it('marks a scheduled email sent only while its worker still owns the claim', async () => {
    mockEmail.updateMany.mockResolvedValue({ count: 1 });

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
    expect(mockEmail.findUniqueOrThrow).not.toHaveBeenCalled();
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
