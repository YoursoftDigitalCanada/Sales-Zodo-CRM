const mockDb = {
  automationIdempotencyKey: {
    create: jest.fn(),
    findFirst: jest.fn(),
    update: jest.fn(),
    updateMany: jest.fn(),
  },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

describe('AutomationIdempotencyService leases', () => {
  let automationIdempotencyService: typeof import('../../src/modules/automation/automation-idempotency.service').automationIdempotencyService;
  let AutomationSideEffectUncertainError: typeof import('../../src/modules/automation/automation-idempotency.service').AutomationSideEffectUncertainError;

  beforeAll(() => {
    process.env.AUTOMATION_IDEMPOTENCY_LEASE_MS = '60000';
    jest.resetModules();
    ({ automationIdempotencyService, AutomationSideEffectUncertainError } = require('../../src/modules/automation/automation-idempotency.service'));
  });

  afterAll(() => {
    delete process.env.AUTOMATION_IDEMPOTENCY_LEASE_MS;
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.automationIdempotencyKey.create.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));
    mockDb.automationIdempotencyKey.updateMany.mockResolvedValue({ count: 1 });
    mockDb.automationIdempotencyKey.update.mockImplementation(({ data }) => Promise.resolve(data));
  });

  it('rejects missing tenant, key, or action metadata without running an unguarded effect', async () => {
    const effect = jest.fn();
    await expect(automationIdempotencyService.runOnce('', 'key-1', { actionType: 'email' }, effect))
      .rejects.toThrow('Tenant, idempotency key, and action type are required');
    await expect(automationIdempotencyService.runOnce('tenant-1', '', { actionType: 'email' }, effect))
      .rejects.toThrow('Tenant, idempotency key, and action type are required');
    await expect(automationIdempotencyService.runOnce('tenant-1', 'key-1', { actionType: '' }, effect))
      .rejects.toThrow('Tenant, idempotency key, and action type are required');
    expect(effect).not.toHaveBeenCalled();
    expect(mockDb.automationIdempotencyKey.create).not.toHaveBeenCalled();
  });

  it.each(['STARTED', 'PROCESSING'])('atomically recovers a stale %s claim', async (status) => {
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({
      id: 'key-1',
      tenantId: 'tenant-1',
      key: 'tenant-1:event:Lead:lead-1:task',
      status,
      updatedAt: new Date(Date.now() - 120000),
      retryCount: 0,
    });
    const effect = jest.fn().mockResolvedValue({ id: 'task-1' });

    const result = await automationIdempotencyService.runOnce(
      'tenant-1',
      'tenant-1:event:Lead:lead-1:task',
      { eventName: 'event', entityType: 'Lead', entityId: 'lead-1', actionType: 'task' },
      effect,
    );

    expect(result).toEqual({ executed: true, result: { id: 'task-1' } });
    expect(effect).toHaveBeenCalledTimes(1);
    expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId: 'tenant-1',
        key: 'tenant-1:event:Lead:lead-1:task',
        status: { in: ['STARTED', 'PROCESSING'] },
        updatedAt: { lte: expect.any(Date) },
      }),
      data: expect.objectContaining({
        status: 'STARTED',
        result: expect.objectContaining({ recoveredFrom: status, claimToken: expect.any(String) }),
      }),
    }));
    const recoveredToken = mockDb.automationIdempotencyKey.updateMany.mock.calls[0][0].data.result.claimToken;
    expect(mockDb.automationIdempotencyKey.update).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        tenantId_key: { tenantId: 'tenant-1', key: 'tenant-1:event:Lead:lead-1:task' },
        result: { path: ['claimToken'], equals: recoveredToken },
      }),
      data: expect.objectContaining({ status: 'COMPLETED' }),
    }));
  });

  it('does not steal an active claim', async () => {
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({
      tenantId: 'tenant-1',
      key: 'key-1',
      status: 'STARTED',
      updatedAt: new Date(),
    });
    const effect = jest.fn();

    await expect(automationIdempotencyService.runOnce(
      'tenant-1',
      'key-1',
      { actionType: 'task' },
      effect,
    )).resolves.toEqual({ executed: false, skippedReason: 'in_progress' });

    expect(mockDb.automationIdempotencyKey.updateMany).not.toHaveBeenCalled();
    expect(effect).not.toHaveBeenCalled();
  });

  it('renews the lease while a long-running side effect is still active', async () => {
    jest.useFakeTimers();
    try {
      mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({
        tenantId: 'tenant-1',
        key: 'key-long-running',
        status: 'STARTED',
        updatedAt: new Date(Date.now() - 120000),
      });
      const effect = jest.fn(() => new Promise((resolve) => {
        setTimeout(() => resolve({ id: 'task-1' }), 70000);
      }));

      const execution = automationIdempotencyService.runOnce(
        'tenant-1',
        'key-long-running',
        { actionType: 'task' },
        effect,
      );
      await jest.advanceTimersByTimeAsync(20000);

      expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({
          tenantId: 'tenant-1',
          key: 'key-long-running',
          result: { path: ['claimToken'], equals: expect.any(String) },
        }),
        data: { status: 'PROCESSING' },
      }));

      await jest.advanceTimersByTimeAsync(50000);
      await expect(execution).resolves.toEqual({ executed: true, result: { id: 'task-1' } });
    } finally {
      jest.useRealTimers();
    }
  });

  it('keeps completed claims blocking and failed retries bounded', async () => {
    const effect = jest.fn();
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValueOnce({ status: 'COMPLETED' });

    await expect(automationIdempotencyService.runOnce('tenant-1', 'completed-key', { actionType: 'task' }, effect))
      .resolves.toEqual({ executed: false, skippedReason: 'duplicate' });

    mockDb.automationIdempotencyKey.findFirst.mockResolvedValueOnce({ status: 'FAILED', retryCount: 3 });
    await expect(automationIdempotencyService.runOnce('tenant-1', 'failed-key', { actionType: 'task' }, effect))
      .resolves.toEqual({ executed: false, skippedReason: 'max_retries' });
    expect(effect).not.toHaveBeenCalled();
  });

  it('does not report success or replay when completion acknowledgement fails', async () => {
    mockDb.automationIdempotencyKey.create.mockResolvedValueOnce({ id: 'key-uncertain' });
    mockDb.automationIdempotencyKey.update
      .mockResolvedValueOnce({ status: 'PROCESSING' })
      .mockRejectedValueOnce(new Error('database unavailable'));
    const effect = jest.fn().mockResolvedValue({ id: 'mail-accepted' });

    await expect(automationIdempotencyService.runOnce('tenant-1', 'key-uncertain', { actionType: 'email' }, effect))
      .rejects.toThrow('needs review before retrying');
    expect(effect).toHaveBeenCalledTimes(1);
    expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', key: 'key-uncertain' }),
      data: expect.objectContaining({ status: 'NEEDS_REVIEW' }),
    }));

    mockDb.automationIdempotencyKey.findFirst.mockResolvedValueOnce({ status: 'NEEDS_REVIEW' });
    await expect(automationIdempotencyService.runOnce('tenant-1', 'key-uncertain', { actionType: 'email' }, effect))
      .rejects.toThrow('needs review before retrying');
    expect(effect).toHaveBeenCalledTimes(1);
  });

  it('requires review when SMTP accepted an email but persisting its receipt failed', async () => {
    mockDb.automationIdempotencyKey.create.mockResolvedValueOnce({ id: 'key-mail-uncertain' });
    const effect = jest.fn().mockRejectedValue(new AutomationSideEffectUncertainError('SMTP accepted; delivery receipt was not recorded'));

    await expect(automationIdempotencyService.runOnce('tenant-1', 'key-mail-uncertain', { actionType: 'email' }, effect))
      .rejects.toThrow('needs review before retrying');
    expect(effect).toHaveBeenCalledTimes(1);
    expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', key: 'key-mail-uncertain' }),
      data: { status: 'NEEDS_REVIEW', error: 'SMTP accepted; delivery receipt was not recorded' },
    }));
    expect(mockDb.automationIdempotencyKey.update).not.toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'FAILED' }),
    }));
  });

  it('requires review rather than stealing a stale claim after an effect began', async () => {
    mockDb.automationIdempotencyKey.findFirst.mockResolvedValue({
      status: 'PROCESSING', updatedAt: new Date(Date.now() - 120000), result: { effectStarted: true },
    });
    const effect = jest.fn();

    await expect(automationIdempotencyService.runOnce('tenant-1', 'uncertain-key', { actionType: 'email' }, effect))
      .rejects.toThrow('needs review before retrying');
    expect(effect).not.toHaveBeenCalled();
    expect(mockDb.automationIdempotencyKey.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ status: 'NEEDS_REVIEW' }),
    }));
  });

  it('does not invoke an effect if its invocation marker cannot be persisted', async () => {
    mockDb.automationIdempotencyKey.create.mockResolvedValueOnce({ id: 'key-1' });
    mockDb.automationIdempotencyKey.update.mockRejectedValueOnce(new Error('database unavailable'));
    const effect = jest.fn();
    await expect(automationIdempotencyService.runOnce('tenant-1', 'key-1', { actionType: 'email' }, effect))
      .rejects.toThrow('database unavailable');
    expect(effect).not.toHaveBeenCalled();
  });
});
