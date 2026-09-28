const mockUpload = jest.fn();
const mockCreate = jest.fn();
const mockSendCreated = jest.fn();

jest.mock('../../src/modules/files/files.service', () => ({
  filesService: {
    upload: mockUpload,
    create: mockCreate,
  },
}));

jest.mock('../../src/common/utils/responseFormatter', () => ({
  sendSuccess: jest.fn(),
  sendCreated: mockSendCreated,
  sendNoContent: jest.fn(),
}));

import { FilesController } from '../../src/modules/files/files.controller';

describe('FilesController upload security', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects metadata-only HTTP file creation', async () => {
    const controller = new FilesController();
    const next = jest.fn();
    const req = {
      body: {
        name: 'passwd',
        path: '/etc/passwd',
        mimeType: 'text/plain',
        size: 100,
      },
      context: { tenantId: 'tenant-a' },
    } as any;

    await controller.upload(req, {} as any, next);

    expect(next).toHaveBeenCalledWith(expect.objectContaining({
      message: 'A file upload is required',
      statusCode: 400,
    }));
    expect(mockUpload).not.toHaveBeenCalled();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockSendCreated).not.toHaveBeenCalled();
  });
});
