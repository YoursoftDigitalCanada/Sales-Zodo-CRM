const mockFoldersRepository = {
  findById: jest.fn(),
  update: jest.fn(),
  findParentId: jest.fn(),
};

jest.mock('../../src/modules/folders/folders.repository', () => ({
  foldersRepository: mockFoldersRepository,
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

import { foldersService } from '../../src/modules/folders/folders.service';

const folderRow = (id: string, parentId: string | null = null) => ({
  id,
  name: `Folder ${id}`,
  parentId,
  isStarred: false,
  isShared: false,
  tenantId: 'tenant-a',
  createdAt: new Date('2026-01-01'),
  updatedAt: new Date('2026-01-01'),
  deletedAt: null,
  _count: { files: 0, children: 0 },
});

describe('FoldersService move', () => {
  // Tree: root-a > child-b > grandchild-c ; other-d at the top level
  const parents: Record<string, string | null> = {
    'root-a': null,
    'child-b': 'root-a',
    'grandchild-c': 'child-b',
    'other-d': null,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockFoldersRepository.findById.mockImplementation(async (id: string) => folderRow(id, parents[id] ?? null));
    mockFoldersRepository.findParentId.mockImplementation(async (id: string) => parents[id] ?? null);
    mockFoldersRepository.update.mockImplementation(async (id: string, _tenantId: string, data: { parentId?: string | null }) =>
      folderRow(id, data.parentId ?? null));
  });

  it('moves a folder into an unrelated folder', async () => {
    const result = await foldersService.update('child-b', 'tenant-a', { parentId: 'other-d' });
    expect(mockFoldersRepository.update).toHaveBeenCalledWith('child-b', 'tenant-a', { parentId: 'other-d' });
    expect(result.id).toBe('child-b');
  });

  it('refuses to move a folder into itself', async () => {
    await expect(foldersService.update('root-a', 'tenant-a', { parentId: 'root-a' })).rejects.toThrow(/cannot be moved into itself/);
    expect(mockFoldersRepository.update).not.toHaveBeenCalled();
  });

  it('refuses to move a folder into one of its own sub-folders', async () => {
    await expect(foldersService.update('root-a', 'tenant-a', { parentId: 'grandchild-c' })).rejects.toThrow(/sub-folders/);
    expect(mockFoldersRepository.update).not.toHaveBeenCalled();
  });

  it('allows moving a folder back to the top level', async () => {
    await foldersService.update('grandchild-c', 'tenant-a', { parentId: null });
    expect(mockFoldersRepository.findParentId).not.toHaveBeenCalled();
    expect(mockFoldersRepository.update).toHaveBeenCalledWith('grandchild-c', 'tenant-a', { parentId: null });
  });
});
