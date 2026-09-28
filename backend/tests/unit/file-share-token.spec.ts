const mockFileFindFirst = jest.fn();
const mockFileUpdate = jest.fn();
const mockFileUpdateMany = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    file: {
      findFirst: mockFileFindFirst,
      update: mockFileUpdate,
      updateMany: mockFileUpdateMany,
    },
  },
}));

import { filesRepository } from '../../src/modules/files/files.repository';
import {
  DEFAULT_FILE_SHARE_HOURS,
  hashFileShareToken,
} from '../../src/modules/files/file-share-token';

describe('file share token security', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('stores a token digest, returns the raw token once, and applies a default expiry', async () => {
    mockFileFindFirst.mockResolvedValue({ id: 'file-1' });
    mockFileUpdate.mockImplementation(async ({ data }: any) => ({
      id: 'file-1',
      tenantId: 'tenant-1',
      ...data,
    }));

    const before = Date.now();
    const result = await filesRepository.createShareLink('file-1', 'tenant-1');

    expect(result.shareToken).toEqual(expect.any(String));
    expect(result.shareLink).toBeNull();
    const persisted = mockFileUpdate.mock.calls[0][0].data;
    expect(persisted.shareLink).toBe(hashFileShareToken(result.shareToken));
    expect(persisted.shareLink).not.toBe(result.shareToken);
    expect(persisted.shareExpiresAt.getTime()).toBeGreaterThanOrEqual(
      before + DEFAULT_FILE_SHARE_HOURS * 60 * 60 * 1000,
    );
  });

  it('uses a digest lookup and upgrades a legacy plaintext token', async () => {
    mockFileFindFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'legacy-file', shareLink: 'legacy-token', isShared: true });
    mockFileUpdateMany.mockResolvedValue({ count: 1 });

    const result = await filesRepository.findByShareLink('legacy-token');

    expect(mockFileFindFirst.mock.calls[0][0].where.shareLink).toBe(hashFileShareToken('legacy-token'));
    expect(mockFileUpdateMany).toHaveBeenCalledWith({
      where: { id: 'legacy-file', shareLink: 'legacy-token' },
      data: { shareLink: hashFileShareToken('legacy-token') },
    });
    expect(result?.shareLink).toBe(hashFileShareToken('legacy-token'));
  });
});
