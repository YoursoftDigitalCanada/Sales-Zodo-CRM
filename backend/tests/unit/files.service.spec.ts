import path from 'path';

const mockFilesRepository = {
  findByShareLink: jest.fn(),
  findById: jest.fn(),
  findByIdIncludingDeleted: jest.fn(),
  permanentDelete: jest.fn(),
  softDelete: jest.fn(),
  bulkSoftDelete: jest.fn(),
  create: jest.fn(),
};

jest.mock('../../src/modules/files/files.repository', () => ({
  filesRepository: mockFilesRepository,
}));

const mockDb = {
  folder: { findFirst: jest.fn() },
  project: { findFirst: jest.fn() },
  client: { findFirst: jest.fn() },
  lead: { findFirst: jest.fn() },
  quote: { findFirst: jest.fn() },
  contract: { findFirst: jest.fn() },
};

jest.mock('../../src/config/database', () => ({
  prisma: mockDb,
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));

const mockExistsSync = jest.fn(() => true);
const mockRealpathSync = jest.fn((filePath: string) => filePath);
const mockReadFileSync = jest.fn(() => Buffer.from('file-bytes'));
const mockUnlinkSync = jest.fn();

jest.mock('fs', () => ({
  existsSync: mockExistsSync,
  realpathSync: mockRealpathSync,
  readFileSync: mockReadFileSync,
  unlinkSync: mockUnlinkSync,
}));

import { filesService } from '../../src/modules/files/files.service';

describe('FilesService shared downloads', () => {
  const tenantFilePath = path.resolve(process.cwd(), 'uploads', 'tenant-a', 'file.pdf');

  beforeEach(() => {
    jest.clearAllMocks();
    mockExistsSync.mockReturnValue(true);
    mockRealpathSync.mockImplementation((filePath: string) => filePath);
    mockDb.folder.findFirst.mockResolvedValue({ id: 'folder-1' });
    mockDb.project.findFirst.mockResolvedValue({ id: 'deal-1' });
    mockDb.client.findFirst.mockResolvedValue({ id: 'company-1' });
    mockDb.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    mockDb.quote.findFirst.mockResolvedValue({ id: 'quote-1' });
    mockDb.contract.findFirst.mockResolvedValue(null);
  });

  it('only looks up actively shared, non-deleted files by share link', async () => {
    mockFilesRepository.findByShareLink.mockResolvedValue({
      id: 'file-1',
      tenantId: 'tenant-a',
      isShared: true,
      path: tenantFilePath,
      originalName: 'Invoice.pdf',
      mimeType: 'application/pdf',
    });

    const result = await filesService.downloadByShareLink('token-1');

    expect(mockFilesRepository.findByShareLink).toHaveBeenCalledWith('token-1');
    expect(result).toEqual({ filePath: tenantFilePath, fileName: 'Invoice.pdf', mimeType: 'application/pdf' });
  });

  it('blocks disabled share links even if a stale token is present', async () => {
    mockFilesRepository.findByShareLink.mockResolvedValue({
      id: 'file-1',
      tenantId: 'tenant-a',
      isShared: false,
      shareLink: 'token-1',
      path: tenantFilePath,
      originalName: 'Invoice.pdf',
      mimeType: 'application/pdf',
    });

    await expect(filesService.downloadByShareLink('token-1')).rejects.toThrow('Share link is disabled');
  });

  it('blocks expired share links', async () => {
    mockFilesRepository.findByShareLink.mockResolvedValue({
      id: 'file-1',
      tenantId: 'tenant-a',
      isShared: true,
      shareExpiresAt: new Date('2020-01-01T00:00:00.000Z'),
      path: tenantFilePath,
      originalName: 'Invoice.pdf',
      mimeType: 'application/pdf',
    });

    await expect(filesService.downloadByShareLink('token-1')).rejects.toThrow('Share link has expired');
  });

  it('rejects upload folders that do not belong to the tenant', async () => {
    mockDb.folder.findFirst.mockResolvedValue(null);

    await expect(filesService.upload('tenant-a', {
      path: tenantFilePath,
      originalname: 'Proposal.pdf',
      mimetype: 'application/pdf',
      size: 10,
    } as any, { folderId: 'folder-other', uploadedById: 'user-1' })).rejects.toThrow('Folder does not belong to this tenant');

    expect(mockFilesRepository.create).not.toHaveBeenCalled();
    expect(mockUnlinkSync).toHaveBeenCalledWith(tenantFilePath);
  });

  it('rejects active content even when upload bypasses Multer and removes staged bytes', async () => {
    await expect(filesService.upload('tenant-a', {
      path: tenantFilePath,
      originalname: 'invoice.pdf',
      mimetype: 'text/html',
      size: 10,
    } as any)).rejects.toThrow('Active or executable file types are not allowed');

    expect(mockFilesRepository.create).not.toHaveBeenCalled();
    expect(mockUnlinkSync).toHaveBeenCalledWith(tenantFilePath);
  });

  it('refuses inline preview of a legacy active file in the requesting tenant', async () => {
    mockFilesRepository.findById.mockResolvedValue({
      id: 'legacy-file', tenantId: 'tenant-a', name: 'page.html',
      originalName: 'page.html', mimeType: 'text/html', path: tenantFilePath,
    });

    await expect(filesService.preview('legacy-file', 'tenant-a')).rejects.toThrow('cannot be previewed safely');
    expect(mockFilesRepository.findById).toHaveBeenCalledWith('legacy-file', 'tenant-a');
  });

  it('does not let legacy active MIME hide behind a passive extension', async () => {
    mockFilesRepository.findById.mockResolvedValue({
      id: 'legacy-file', tenantId: 'tenant-a', name: 'report.pdf',
      originalName: 'report.pdf', mimeType: 'text/html', path: tenantFilePath,
    });

    await expect(filesService.preview('legacy-file', 'tenant-a')).rejects.toThrow('cannot be previewed safely');
    await expect(filesService.download('legacy-file', 'tenant-a')).resolves.toEqual({
      filePath: tenantFilePath, fileName: 'report.pdf', mimeType: 'application/octet-stream',
    });
  });

  it('serves legacy active shared files only as opaque attachments', async () => {
    mockFilesRepository.findByShareLink.mockResolvedValue({
      id: 'legacy-file', tenantId: 'tenant-a', isShared: true,
      originalName: 'page.html', mimeType: 'text/html', path: tenantFilePath,
    });

    await expect(filesService.downloadByShareLink('token-1')).resolves.toEqual({
      filePath: tenantFilePath, fileName: 'page.html', mimeType: 'application/octet-stream',
    });
  });

  it('does not preview a file missing from the requesting tenant', async () => {
    mockFilesRepository.findById.mockResolvedValue(null);

    await expect(filesService.preview('other-tenant-file', 'tenant-a')).rejects.toThrow('File not found');
    expect(mockFilesRepository.findById).toHaveBeenCalledWith('other-tenant-file', 'tenant-a');
  });

  it('validates upload links and stores the uploader on the file', async () => {
    mockFilesRepository.create.mockResolvedValue({
      id: 'file-1',
      tenantId: 'tenant-a',
      name: 'Proposal.pdf',
      originalName: 'Proposal.pdf',
      mimeType: 'application/pdf',
      size: BigInt(10),
      path: tenantFilePath,
      extension: '.pdf',
      checksum: 'checksum',
      folderId: 'folder-1',
      isStarred: false,
      isShared: false,
      shareLink: null,
      shareExpiresAt: null,
      tags: [],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      deletedAt: null,
      uploadedById: 'user-1',
    });

    const result = await filesService.upload('tenant-a', {
      path: tenantFilePath,
      originalname: 'Proposal.pdf',
      mimetype: 'application/pdf',
      size: 10,
    } as any, { folderId: 'folder-1', uploadedById: 'user-1' });

    expect(mockDb.folder.findFirst).toHaveBeenCalledWith({ where: { id: 'folder-1', tenantId: 'tenant-a', deletedAt: null }, select: { id: true } });
    expect(mockFilesRepository.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({
      folderId: 'folder-1',
      uploadedById: 'user-1',
    }));
    expect(result.uploadedById).toBe('user-1');
  });

  it('links an upload to the client / lead / job it was uploaded from', async () => {
    mockDb.client.findFirst.mockResolvedValue({ id: 'client-1' });
    mockDb.lead.findFirst.mockResolvedValue({ id: 'lead-1' });
    mockFilesRepository.create.mockResolvedValue({
      id: 'file-2',
      tenantId: 'tenant-a',
      name: 'Site.jpg',
      originalName: 'Site.jpg',
      mimeType: 'image/jpeg',
      size: BigInt(10),
      path: tenantFilePath,
      extension: '.jpg',
      checksum: 'checksum',
      folderId: null,
      isStarred: false,
      isShared: false,
      shareLink: null,
      shareExpiresAt: null,
      tags: [],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      deletedAt: null,
      uploadedById: 'user-1',
    });

    await filesService.upload('tenant-a', {
      path: tenantFilePath,
      originalname: 'Site.jpg',
      mimetype: 'image/jpeg',
      size: 10,
    } as any, { clientId: 'client-1', leadId: 'lead-1', projectId: 'deal-1', uploadedById: 'user-1' });

    expect(mockDb.client.findFirst).toHaveBeenCalledWith({ where: { id: 'client-1', tenantId: 'tenant-a' }, select: { id: true } });
    expect(mockDb.lead.findFirst).toHaveBeenCalledWith({ where: { id: 'lead-1', tenantId: 'tenant-a' }, select: { id: true } });
    expect(mockDb.project.findFirst).toHaveBeenCalledWith({ where: { id: 'deal-1', tenantId: 'tenant-a' }, select: { id: true } });
    expect(mockFilesRepository.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({
      folderId: null,
      clientId: 'client-1',
      leadId: 'lead-1',
      projectId: 'deal-1',
    }));
  });

  it('rejects linking an upload to a client from another tenant', async () => {
    mockDb.client.findFirst.mockResolvedValue(null);

    await expect(filesService.upload('tenant-a', {
      path: tenantFilePath,
      originalname: 'Site.jpg',
      mimetype: 'image/jpeg',
      size: 10,
    } as any, { clientId: 'client-other', uploadedById: 'user-1' })).rejects.toThrow('Company does not belong to this tenant');
    expect(mockFilesRepository.create).not.toHaveBeenCalled();
  });

  it('rejects shared downloads whose stored path escapes the tenant upload root', async () => {
    mockFilesRepository.findByShareLink.mockResolvedValue({
      id: 'file-outside',
      tenantId: 'tenant-a',
      isShared: true,
      path: path.resolve(process.cwd(), 'private', 'secret.txt'),
      originalName: 'secret.txt',
      mimeType: 'text/plain',
    });

    await expect(filesService.downloadByShareLink('token-outside')).rejects.toThrow(
      'File path is outside the tenant upload directory',
    );
  });

  it('does not unlink or delete metadata for an out-of-root stored path', async () => {
    mockFilesRepository.findByIdIncludingDeleted.mockResolvedValue({
      id: 'file-outside',
      tenantId: 'tenant-a',
      name: 'secret.txt',
      path: path.resolve(process.cwd(), 'private', 'secret.txt'),
    });

    await expect(filesService.permanentDelete('file-outside', 'tenant-a')).rejects.toThrow(
      'File path is outside the tenant upload directory',
    );

    expect(mockUnlinkSync).not.toHaveBeenCalled();
    expect(mockFilesRepository.permanentDelete).not.toHaveBeenCalled();
  });

  it('rejects a stored path whose symlink resolves outside the tenant upload root', async () => {
    const escapedPath = path.resolve(process.cwd(), 'private', 'secret.txt');
    mockRealpathSync.mockImplementation((filePath: string) => (
      filePath === tenantFilePath ? escapedPath : filePath
    ));
    mockFilesRepository.findById.mockResolvedValue({
      id: 'file-symlink',
      tenantId: 'tenant-a',
      name: 'file.pdf',
      originalName: 'file.pdf',
      mimeType: 'application/pdf',
      path: tenantFilePath,
    });

    await expect(filesService.download('file-symlink', 'tenant-a')).rejects.toThrow(
      'File path is outside the tenant upload directory',
    );
  });

  it('registers a trusted generated document already written inside the tenant root', async () => {
    mockFilesRepository.create.mockImplementation(async (_tenantId: string, data: any) => ({
      id: 'generated-file',
      tenantId: 'tenant-a',
      ...data,
      size: BigInt(data.size),
      folderId: null,
      isStarred: false,
      isShared: false,
      shareLink: null,
      shareExpiresAt: null,
      tags: [],
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      deletedAt: null,
    }));

    const result = await filesService.create('tenant-a', {
      name: 'Invoice.pdf',
      originalName: 'Invoice.pdf',
      mimeType: 'application/pdf',
      size: 10,
      path: tenantFilePath,
      extension: '.pdf',
      checksum: 'checksum',
    });

    expect(mockFilesRepository.create).toHaveBeenCalledWith('tenant-a', expect.objectContaining({
      path: tenantFilePath,
      mimeType: 'application/pdf',
    }));
    expect(result).not.toHaveProperty('path');
  });

  it('deletes trusted virtual directory metadata without touching the filesystem', async () => {
    mockFilesRepository.findByIdIncludingDeleted.mockResolvedValue({
      id: 'virtual-folder',
      tenantId: 'tenant-a',
      name: 'Project documents',
      mimeType: 'application/x-directory',
      path: '/projects/project-1/documents',
    });
    mockFilesRepository.permanentDelete.mockResolvedValue({ id: 'virtual-folder' });

    await filesService.permanentDelete('virtual-folder', 'tenant-a');

    expect(mockUnlinkSync).not.toHaveBeenCalled();
    expect(mockFilesRepository.permanentDelete).toHaveBeenCalledWith('virtual-folder', 'tenant-a');
  });

  it('prevents deleting a file referenced by a sent or signed contract', async () => {
    mockFilesRepository.findById.mockResolvedValue({ id: 'sent-pdf', name: 'Contract.pdf' });
    mockFilesRepository.findByIdIncludingDeleted.mockResolvedValue({ id: 'sent-pdf', name: 'Contract.pdf', path: tenantFilePath });
    mockDb.contract.findFirst.mockResolvedValue({ id: 'contract-1' });

    await expect(filesService.delete('sent-pdf', 'tenant-a')).rejects.toThrow('cannot be deleted');
    await expect(filesService.permanentDelete('sent-pdf', 'tenant-a')).rejects.toThrow('cannot be deleted');
    await expect(filesService.bulkDelete('tenant-a', ['other-file', 'sent-pdf'])).rejects.toThrow('cannot be deleted');

    expect(mockDb.contract.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-a' }),
    }));
    expect(mockFilesRepository.softDelete).not.toHaveBeenCalled();
    expect(mockFilesRepository.permanentDelete).not.toHaveBeenCalled();
    expect(mockFilesRepository.bulkSoftDelete).not.toHaveBeenCalled();
    expect(mockUnlinkSync).not.toHaveBeenCalled();
  });

  it('keeps file bytes when a concurrent evidence attachment blocks database deletion', async () => {
    mockFilesRepository.findByIdIncludingDeleted.mockResolvedValue({
      id: 'sent-pdf', tenantId: 'tenant-a', name: 'Contract.pdf',
      mimeType: 'application/pdf', path: tenantFilePath,
    });
    mockDb.contract.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'contract-1' });
    mockFilesRepository.permanentDelete.mockRejectedValue(new Error('Sent or signed contract evidence cannot be deleted'));

    await expect(filesService.permanentDelete('sent-pdf', 'tenant-a'))
      .rejects.toThrow('cannot be deleted');

    expect(mockUnlinkSync).not.toHaveBeenCalled();
  });
});
