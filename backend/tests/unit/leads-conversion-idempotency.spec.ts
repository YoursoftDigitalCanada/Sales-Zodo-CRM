const mockFindLeadById = jest.fn();
const mockPrismaLeadFindFirst = jest.fn();
const mockPrismaTransaction = jest.fn();

jest.mock('../../src/modules/leads/leads.repository', () => ({
  leadsRepository: {
    findById: mockFindLeadById,
  },
}));
jest.mock('../../src/config/database', () => ({
  prisma: {
    lead: { findFirst: mockPrismaLeadFindFirst },
    $transaction: mockPrismaTransaction,
  },
}));
jest.mock('../../src/common/events/event-bus', () => ({ eventBus: { emit: jest.fn() } }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));
jest.mock('../../src/common/services/client-lifecycle.service', () => ({
  clientLifecycleService: { markAsCustomer: jest.fn() },
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/modules/leads/duplicate-detection.service', () => ({
  duplicateDetectionService: { findDuplicates: jest.fn() },
}));
jest.mock('../../src/modules/leads/lead-source-detector', () => ({ detectLeadSource: jest.fn() }));
jest.mock('../../src/modules/leads/lead-contact-matching', () => ({ findLeadContact: jest.fn() }));

import { LeadsService } from '../../src/modules/leads/leads.service';

describe('LeadsService conversion idempotency', () => {
  const service = new LeadsService();

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects a cross-tenant duplicate target before changing status', async () => {
    mockPrismaLeadFindFirst.mockResolvedValue(null);

    await expect(service.updateStatusWithReason('lead-1', 'tenant-1', {
      status: 'DUPLICATE',
      closureReason: 'Duplicate submission',
      duplicateOfLeadId: '6dd9f7c2-51f0-4db1-af47-217b1bf81eb6',
    })).rejects.toThrow('Duplicate lead target was not found in this organization');

    expect(mockPrismaLeadFindFirst).toHaveBeenCalledWith({
      where: { id: '6dd9f7c2-51f0-4db1-af47-217b1bf81eb6', tenantId: 'tenant-1' },
      select: { id: true },
    });
    expect(mockFindLeadById).not.toHaveBeenCalled();
  });

  it('returns existing conversion links without creating records again', async () => {
    mockFindLeadById.mockResolvedValue({
      id: 'lead-1',
      converted: true,
      convertedToClientId: 'client-1',
      convertedToContactId: 'contact-1',
      convertedToDealId: 'deal-1',
    });

    await expect(service.convertToClient('lead-1', 'tenant-1', {} as any)).resolves.toEqual({
      clientId: 'client-1',
      contactId: 'contact-1',
      dealId: 'deal-1',
    });
    expect(mockPrismaTransaction).not.toHaveBeenCalled();
  });

  it('does not create duplicate CRM records when another request wins the conversion claim', async () => {
    mockFindLeadById.mockResolvedValue({
      id: 'lead-1',
      firstName: 'QA-20260928-agent2-Jane',
      lastName: 'Customer',
      converted: false,
      companyName: 'QA-20260928-agent2-Company',
    });
    const tx = {
      lead: {
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findFirst: jest.fn().mockResolvedValue({
          converted: true,
          convertedToClientId: 'client-1',
          convertedToContactId: 'contact-1',
          convertedToDealId: 'deal-1',
        }),
      },
      client: { create: jest.fn() },
      contact: { create: jest.fn() },
      project: { create: jest.fn() },
    };
    mockPrismaTransaction.mockImplementation(async (callback) => callback(tx));

    await expect(service.convertToClient('lead-1', 'tenant-1', {} as any)).resolves.toEqual({
      clientId: 'client-1',
      contactId: 'contact-1',
      dealId: 'deal-1',
    });
    expect(tx.client.create).not.toHaveBeenCalled();
    expect(tx.contact.create).not.toHaveBeenCalled();
    expect(tx.project.create).not.toHaveBeenCalled();
  });

  it('retries a qualification conflict and reuses the deal created by the winning request', async () => {
    const serializationConflict = Object.assign(new Error('serialization conflict'), { code: 'P2034' });
    const tx = {
      project: {
        findFirst: jest.fn().mockResolvedValue({ id: 'deal-1', name: 'Existing deal' }),
        create: jest.fn(),
      },
    };
    mockPrismaTransaction
      .mockRejectedValueOnce(serializationConflict)
      .mockImplementationOnce(async (callback) => callback(tx));

    await expect((service as any).ensureQualifiedLeadDeal('tenant-1', {
      id: 'lead-1',
      firstName: 'QA-20260928-agent2-Jane',
      lastName: 'Customer',
      companyName: 'QA-20260928-agent2-Company',
      convertedToClientId: 'client-1',
      convertedToContactId: 'contact-1',
      convertedToDealId: 'deal-1',
    })).resolves.toBe('deal-1');

    expect(mockPrismaTransaction).toHaveBeenCalledTimes(2);
    expect(mockPrismaTransaction).toHaveBeenLastCalledWith(
      expect.any(Function),
      expect.objectContaining({ isolationLevel: 'Serializable' }),
    );
    expect(tx.project.create).not.toHaveBeenCalled();
  });
});
