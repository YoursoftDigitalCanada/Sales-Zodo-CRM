const mockImportDraft = jest.fn();
jest.mock('../../src/modules/contracts/contract-import.service', () => ({ contractImportService: { importDraft: mockImportDraft } }));
jest.mock('../../src/modules/contracts/contracts.service', () => ({ contractsService: {} }));
jest.mock('../../src/modules/contracts/contract-templates.service', () => ({ contractTemplatesService: {} }));

import { contractsController } from '../../src/modules/contracts/contracts.controller';

describe('contract import controller', () => {
  it('forwards only authenticated tenant context and uploaded file, never body tenantId', async () => {
    const uploaded = { originalname: 'contract.txt', buffer: Buffer.from('contract'), mimetype: 'text/plain' };
    const result = { data: { design: { version: 1 }, fields: {}, warnings: [], reviewRequired: true, sourceFileName: 'contract.txt' } };
    mockImportDraft.mockResolvedValue(result);
    const req = { context: { tenantId: 'tenant-a' }, body: { tenantId: 'tenant-b' }, file: uploaded } as any;
    const res = { json: jest.fn() } as any;
    const next = jest.fn();
    await contractsController.importDraft(req, res, next);
    expect(mockImportDraft).toHaveBeenCalledWith('tenant-a', uploaded);
    expect(res.json).toHaveBeenCalledWith(result);
    expect(next).not.toHaveBeenCalled();
  });
});
