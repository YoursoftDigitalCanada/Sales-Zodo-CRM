const mockEmployeeFindFirst = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    employee: { findFirst: mockEmployeeFindFirst },
  },
}));
jest.mock('../../src/modules/lead-sources/lead-sources.repository', () => ({
  leadSourcesRepository: {},
}));
jest.mock('../../src/modules/lead-sources/lead-source-sync.service', () => ({
  leadSourceSyncService: {},
}));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { LeadSourcesService } from '../../src/modules/lead-sources/lead-sources.service';

describe('LeadSourcesService security validation', () => {
  const service = new LeadSourcesService() as any;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('accepts only an employee owned by the current tenant', async () => {
    mockEmployeeFindFirst.mockResolvedValue({ id: 'employee-1' });

    await expect(service.validateAssignmentTargets(
      'tenant-1',
      '6dd9f7c2-51f0-4db1-af47-217b1bf81eb6',
      undefined,
    )).resolves.toBeUndefined();
    expect(mockEmployeeFindFirst).toHaveBeenCalledWith({
      where: {
        id: '6dd9f7c2-51f0-4db1-af47-217b1bf81eb6',
        tenantId: 'tenant-1',
      },
      select: { id: true },
    });
  });

  it('rejects a missing or cross-tenant employee', async () => {
    mockEmployeeFindFirst.mockResolvedValue(null);

    await expect(service.validateAssignmentTargets(
      'tenant-1',
      '6dd9f7c2-51f0-4db1-af47-217b1bf81eb6',
      undefined,
    )).rejects.toThrow('Assigned employee was not found in this organization.');
  });

  it('fails closed for an unverifiable team identifier', async () => {
    await expect(service.validateAssignmentTargets(
      'tenant-1',
      undefined,
      '6dd9f7c2-51f0-4db1-af47-217b1bf81eb6',
    )).rejects.toThrow('Team assignment is not supported for lead sources.');
  });

  it('rejects private API endpoints before persistence', async () => {
    await expect(service.validateEndpoint('https://169.254.169.254/latest/meta-data')).rejects.toThrow(
      'public HTTPS address',
    );
  });
});
