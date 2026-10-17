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
import { createContractSchema, updateContractSchema } from '../../src/modules/contracts/contracts.validators';

describe('Contract relationship persistence', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockContract.count.mockResolvedValue(0);
    mockContract.findFirst.mockResolvedValue({ id: 'contract-1', tenantId: 'tenant-1', status: 'DRAFT', updatedAt: new Date('2026-10-18T00:00:00.000Z') });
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

  it('requires a company for sales agreements but accepts an individual contractor', async () => {
    const base = { title: 'Independent contractor agreement', value: 1500, startDate: '2026-10-18', endDate: '2026-11-18' };
    expect(createContractSchema.safeParse(base).success).toBe(false);
    expect(createContractSchema.safeParse({ ...base, kind: 'CONTRACTOR', contactId: '7258d396-afdb-4abd-9ecb-84951d49304c' }).success).toBe(true);
    expect(createContractSchema.safeParse({ ...base, kind: 'CONTRACTOR', contactId: '7258d396-afdb-4abd-9ecb-84951d49304c', clientId: '86df7113-e190-4837-af82-6e2a0f98d0b4' }).success).toBe(false);
  });

  it('persists contractor agreements without a customer company', async () => {
    await contractsRepository.create('tenant-1', {
      kind: 'CONTRACTOR', title: 'Independent contractor agreement', contactId: 'contact-1',
      value: 1500, startDate: '2026-10-18', endDate: '2026-11-18',
    });

    expect(mockContract.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', kind: 'CONTRACTOR', clientId: null, contactId: 'contact-1' }),
    }));
  });

  it('updates and clears links only within the selected tenant', async () => {
    await contractsRepository.update('contract-1', 'tenant-1', { projectId: 'deal-2', quoteId: null });

    expect(mockContract.findFirst).toHaveBeenCalledWith({ where: { id: 'contract-1', tenantId: 'tenant-1' } });
    expect(mockContract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'contract-1', tenantId: 'tenant-1', status: 'DRAFT', signingStatus: null }),
      data: expect.objectContaining({ projectId: 'deal-2', quoteId: null }),
    }));
  });

  it('keeps edited scope text in the validated tenant-scoped update', async () => {
    const changes = updateContractSchema.parse({ description: 'Software implementation and support' });
    await contractsRepository.update('contract-1', 'tenant-1', changes);

    expect(mockContract.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: 'contract-1', tenantId: 'tenant-1', status: 'DRAFT', signingStatus: null }),
      data: expect.objectContaining({ description: 'Software implementation and support' }),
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
