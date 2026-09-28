jest.mock('../../src/config/database', () => ({
  prisma: {
    service: {
      count: jest.fn(),
      aggregate: jest.fn(),
    },
  },
}));

import { prisma } from '../../src/config/database';
import { servicesRepository } from '../../src/modules/services/services.repository';

describe('service catalog summary', () => {
  beforeEach(() => jest.clearAllMocks());

  it('counts only the requested tenant and averages its prices', async () => {
    const count = prisma.service.count as jest.Mock;
    const aggregate = prisma.service.aggregate as jest.Mock;
    count.mockResolvedValueOnce(7).mockResolvedValueOnce(5);
    aggregate.mockResolvedValue({ _avg: { basePrice: '125.50' } });

    await expect(servicesRepository.getSummary('tenant-a')).resolves.toEqual({
      total: 7,
      active: 5,
      inactive: 2,
      avgPrice: 125.5,
    });
    expect(count).toHaveBeenNthCalledWith(1, { where: { tenantId: 'tenant-a' } });
    expect(count).toHaveBeenNthCalledWith(2, { where: { tenantId: 'tenant-a', isActive: true } });
    expect(aggregate).toHaveBeenCalledWith({ where: { tenantId: 'tenant-a' }, _avg: { basePrice: true } });
  });

  it('returns zero average for an empty tenant', async () => {
    const count = prisma.service.count as jest.Mock;
    const aggregate = prisma.service.aggregate as jest.Mock;
    count.mockResolvedValue(0);
    aggregate.mockResolvedValue({ _avg: { basePrice: null } });

    await expect(servicesRepository.getSummary('empty-tenant')).resolves.toEqual({
      total: 0,
      active: 0,
      inactive: 0,
      avgPrice: 0,
    });
  });
});
