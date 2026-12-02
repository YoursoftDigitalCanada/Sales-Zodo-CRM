const evalMock = jest.fn();
const zremMock = jest.fn();
jest.mock('../../src/config/redis', () => ({ getRedisClient: () => ({ eval: evalMock, zrem: zremMock }) }));
jest.mock('../../src/common/utils/logger', () => ({ logger: { info: jest.fn(), warn: jest.fn() } }));
import { RedisDiscoveryPermitStore } from '../../src/modules/copilot/discovery-policy';

describe('Redis discovery quota and concurrency reservation', () => {
  const store = new RedisDiscoveryPermitStore();
  beforeEach(() => { evalMock.mockReset(); zremMock.mockReset(); zremMock.mockResolvedValue(1); });
  it.each(['ok', 'quota', 'busy'] as const)('maps Redis %s outcome', async outcome => {
    evalMock.mockResolvedValue(outcome);
    await expect(store.reserve('tenant-a', 'user-a', 'maps', 'token-a', 60000)).resolves.toBe(outcome);
    expect(evalMock).toHaveBeenCalledWith(expect.stringContaining("redis.call('ZCARD'"), 3,
      'discovery:quota:user:tenant-a:user-a:1', 'discovery:quota:tenant:tenant-a:1',
      'discovery:active:tenant-a:maps', 60000, 75000, 'token-a');
  });
  it('releases only the matching source lease', async () => {
    await store.release('tenant-a', 'maps', 'token-a');
    expect(zremMock).toHaveBeenCalledWith('discovery:active:tenant-a:maps', 'token-a');
  });
  it('fails closed on an unexpected store response', async () => {
    evalMock.mockResolvedValue(null);
    await expect(store.reserve('tenant-a', 'user-a', 'maps', 'token-a', 60000)).rejects.toThrow('store failed');
  });
});
