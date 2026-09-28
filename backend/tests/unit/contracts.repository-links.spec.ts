const mockContract = {
  count: jest.fn(),
  create: jest.fn(),
  findFirst: jest.fn(),
  update: jest.fn(),
  updateMany: jest.fn(),
};

jest.mock('../../src/config/database', () => ({
  prisma: { contract: mockContract },
}));

import { contractsRepository } from '../../src/modules/contracts/contracts.repository';

describe('Contract relationship persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockContract.count.mockResolvedValue(0);
    mockContract.findFirst.mockResolvedValue({ id: 'contract-1', tenantId: 'tenant-1' });
    mockContract.create.mockResolvedValue({ id: 'contract-1' });
    mockContract.update.mockResolvedValue({ id: 'contract-1' });
    mockContract.updateMany.mockResolvedValue({ count: 1 });
  });

  it('persists the exact selected Deal and Proposal on create', async () => {
    await contractsRepository.create('tenant-1', {
      title: 'Sales agreement',
      clientId: 'client-1',
      contactId: 'contact-1',
      projectId: 'deal-1',
      quoteId: 'quote-1',
      value: 2500,
      startDate: '2026-05-01',
      endDate: '2026-06-01',
    });

    expect(mockContract.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        tenantId: 'tenant-1',
        clientId: 'client-1',
        contactId: 'contact-1',
        projectId: 'deal-1',
        quoteId: 'quote-1',
      }),
    }));
  });

  it('updates and clears links only within the selected tenant', async () => {
    await contractsRepository.update('contract-1', 'tenant-1', { projectId: 'deal-2', quoteId: null });

    expect(mockContract.findFirst).toHaveBeenCalledWith({ where: { id: 'contract-1', tenantId: 'tenant-1' } });
    expect(mockContract.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id_tenantId: { id: 'contract-1', tenantId: 'tenant-1' } },
      data: expect.objectContaining({ projectId: 'deal-2', quoteId: null }),
    }));
  });

  it('compares tenant and prior status before accepting a transition', async () => {
    mockContract.findFirst.mockResolvedValue({ id: 'contract-1', tenantId: 'tenant-1', status: 'ACTIVE' });
    await contractsRepository.updateIfStatus('contract-1', 'tenant-1', 'SENT', { status: 'ACTIVE' });

    expect(mockContract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'contract-1', tenantId: 'tenant-1', status: 'SENT' },
      data: expect.objectContaining({ status: 'ACTIVE', signedAt: expect.any(Date) }),
    }));
    expect(mockContract.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'contract-1', tenantId: 'tenant-1' },
    }));
  });

  it('returns no transition when another caller already changed status', async () => {
    mockContract.updateMany.mockResolvedValue({ count: 0 });
    const result = await contractsRepository.updateIfStatus('contract-1', 'tenant-1', 'DRAFT', { status: 'SENT' });

    expect(result).toBeNull();
    expect(mockContract.findFirst).not.toHaveBeenCalled();
  });
});
