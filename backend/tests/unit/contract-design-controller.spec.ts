const mockService = { getById: jest.fn(), send: jest.fn(), updateStatus: jest.fn() };

jest.mock('../../src/modules/contracts/contracts.service', () => ({ contractsService: mockService }));
jest.mock('../../src/modules/contracts/contract-templates.service', () => ({ contractTemplatesService: {} }));

import { contractsController } from '../../src/modules/contracts/contracts.controller';
import { sendContractSchema, updateContractStatusSchema } from '../../src/modules/contracts/contracts.validators';

const theme = { accentColor: '#3388AA', fontFamily: 'times', pageSize: 'A4', showLogo: false };

describe('contract send design validation', () => {
  const request = (status?: string) => ({
    context: { tenantId: 'tenant-1' }, params: { id: 'contract-1' },
    body: status ? { status } : {}, user: { userId: 'user-1' },
  }) as any;
  const response = () => ({ json: jest.fn() }) as any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockService.send.mockResolvedValue({ id: 'contract-1' });
    mockService.updateStatus.mockResolvedValue({ id: 'contract-1' });
  });

  it('blocks empty designed contracts on send and SENT status action', async () => {
    mockService.getById.mockResolvedValue({ status: 'DRAFT', design: { version: 1, theme, sections: [] } });
    const sendNext = jest.fn();
    await contractsController.send(request(), response(), sendNext);
    expect(sendNext.mock.calls[0]?.[0]).toMatchObject({ statusCode: 400 });
    expect(mockService.send).not.toHaveBeenCalled();

    const statusNext = jest.fn();
    await contractsController.updateStatus(request('SENT'), response(), statusNext);
    expect(statusNext.mock.calls[0]?.[0]).toMatchObject({ statusCode: 400 });
    expect(mockService.updateStatus).not.toHaveBeenCalled();
  });

  it('allows complete supported designs and legacy contracts without design', async () => {
    mockService.getById.mockResolvedValueOnce({ status: 'DRAFT', design: {
      version: 1, theme, sections: [{ id: 'scope', type: 'CLAUSE', body: 'For {{counterparty.name}}' }],
    } }).mockResolvedValueOnce({ status: 'DRAFT', design: null });
    const next = jest.fn();
    await contractsController.send(request(), response(), next);
    await contractsController.send(request(), response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(mockService.send).toHaveBeenCalledTimes(2);
  });

  it('allows a server-attached ready PDF to use the normal send action', async () => {
    mockService.getById.mockResolvedValue({ status: 'DRAFT', design: {
      version: 2, sourceFileId: '4e4b9172-65b6-47c8-958b-fd10833c1771', fileName: 'agreement.pdf', checksum: 'a'.repeat(64),
    } });
    const next = jest.fn();
    await contractsController.send(request(), response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(mockService.send).toHaveBeenCalledTimes(1);
  });

  it('allows imported contracts with an empty generated block and completed terms', async () => {
    mockService.getById.mockResolvedValue({ status: 'DRAFT', design: {
      version: 1, theme, sections: [
        { id: 'import-page-1-block-1', type: 'PARAGRAPH' },
        { id: 'import-page-1-block-2', type: 'HEADING', title: 'Agreement' },
        { id: 'import-page-1-block-3', type: 'PARAGRAPH', body: 'Agreed terms.' },
      ],
    } });
    const next = jest.fn();

    await contractsController.send(request(), response(), next);

    expect(next).not.toHaveBeenCalled();
    expect(mockService.send).toHaveBeenCalledWith('contract-1', 'tenant-1', 'user-1', undefined, undefined, undefined);
  });

  it('requires both signer addresses on the send API and keeps SENT off the status-only API', () => {
    expect(sendContractSchema.safeParse({ recipientEmail: 'contractor@example.com' }).success).toBe(false);
    expect(sendContractSchema.safeParse({ recipientEmail: 'contractor@example.com', ownerEmail: 'owner@example.com' }).success).toBe(true);
    expect(updateContractStatusSchema.safeParse({ status: 'SENT' }).success).toBe(false);
  });

  it('leaves a frozen sent contract resend unaffected by later design data', async () => {
    mockService.getById.mockResolvedValue({ status: 'SENT', design: { version: 1, theme, sections: [] } });
    const next = jest.fn();
    await contractsController.send(request(), response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(mockService.send).toHaveBeenCalledTimes(1);
  });
});
