jest.mock('../../src/config/redis', () => ({ getRedisClient: jest.fn(() => null) }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { debug: jest.fn(), error: jest.fn() } }));

import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { getRedisClient } from '../../src/config/redis';

describe('Copilot pending action consumption', () => {
  afterEach(async () => {
    await copilotSessionService.clearHistory('tenant-a', 'employee-a');
    jest.clearAllMocks();
  });

  it('consumes a confirmation only once for the matching tenant, employee and nonce', async () => {
    const action = { kind: 'lead_create', nonce: 'nonce-a', values: { firstName: 'Jane' } };
    await copilotSessionService.setState('tenant-a', 'employee-a', { pendingAction: action });

    expect(await copilotSessionService.consumePendingAction('tenant-b', 'employee-a', 'lead_create', 'nonce-a')).toBeNull();
    expect(await copilotSessionService.consumePendingAction('tenant-a', 'employee-b', 'lead_create', 'nonce-a')).toBeNull();
    expect(await copilotSessionService.consumePendingAction('tenant-a', 'employee-a', 'lead_create', 'wrong')).toBeNull();
    expect(await copilotSessionService.consumePendingAction('tenant-a', 'employee-a', 'lead_create', 'nonce-a')).toEqual(action);
    expect(await copilotSessionService.consumePendingAction('tenant-a', 'employee-a', 'lead_create', 'nonce-a')).toBeNull();
  });

  it('uses an atomic Redis script when Redis is configured', async () => {
    const action = { kind: 'lead_create', nonce: 'nonce-b' };
    const evalMock = jest.fn().mockResolvedValue(JSON.stringify(action));
    (getRedisClient as jest.Mock).mockReturnValue({ eval: evalMock, del: jest.fn() });

    expect(await copilotSessionService.consumePendingAction('tenant-a', 'employee-a', 'lead_create', 'nonce-b')).toEqual(action);
    expect(evalMock).toHaveBeenCalledWith(expect.stringContaining("redis.call('DEL', KEYS[1])"),
      1, 'copilot:session-state:tenant-a:employee-a', 'lead_create', 'nonce-b');
  });
});
