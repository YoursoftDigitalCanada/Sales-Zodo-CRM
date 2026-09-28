const mockPrisma = {
  quote: { findMany: jest.fn(), count: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockPrisma }));
jest.mock('../../src/modules/quotes/quote-schema-compat', () => ({
  buildQuoteSelect: jest.fn(async (relations) => relations),
  stripUnsupportedQuoteSignatureFields: jest.fn(async (data) => data),
}));

import { quotesRepository } from '../../src/modules/quotes/quotes.repository';

describe('Deal-linked proposal listing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.quote.findMany.mockResolvedValue([]);
    mockPrisma.quote.count.mockResolvedValue(0);
  });

  it('scopes deal and search filters to the tenant for both list and count', async () => {
    await quotesRepository.findMany('tenant-1', { dealId: 'deal-1', search: 'CRM', limit: 100 });

    const where = mockPrisma.quote.findMany.mock.calls[0][0].where;
    expect(where).toEqual(expect.objectContaining({
      tenantId: 'tenant-1',
      OR: [
        { proposals: { some: { tenantId: 'tenant-1', projectId: 'deal-1' } } },
        { projects: { some: { tenantId: 'tenant-1', id: 'deal-1' } } },
      ],
      AND: [{ OR: [
        { quoteNumber: { contains: 'CRM', mode: 'insensitive' } },
        { notes: { contains: 'CRM', mode: 'insensitive' } },
      ] }],
    }));
    expect(mockPrisma.quote.count).toHaveBeenCalledWith({ where });
  });
});
