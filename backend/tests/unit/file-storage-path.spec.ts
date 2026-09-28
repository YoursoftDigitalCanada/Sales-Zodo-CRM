import path from 'path';

const mockUploadRoot = path.resolve(process.cwd(), 'custom-file-uploads');

jest.mock('../../src/config', () => ({
  config: {
    upload: { uploadPath: mockUploadRoot },
  },
}));

jest.mock('fs', () => ({
  existsSync: jest.fn(() => false),
  realpathSync: jest.fn((filePath: string) => filePath),
}));

import { resolveTenantUploadPath } from '../../src/modules/files/file-storage-path';

describe('file storage path containment', () => {
  it('uses the configured absolute upload root', () => {
    const storedPath = path.join(mockUploadRoot, 'tenant-a', 'invoice.pdf');

    expect(resolveTenantUploadPath(storedPath, 'tenant-a')).toBe(storedPath);
  });

  it('rejects the old hardcoded uploads directory when a custom root is configured', () => {
    const oldDefaultPath = path.resolve(process.cwd(), 'uploads', 'tenant-a', 'invoice.pdf');

    expect(() => resolveTenantUploadPath(oldDefaultPath, 'tenant-a')).toThrow(
      'File path is outside the tenant upload directory',
    );
  });
});
