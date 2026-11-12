const mockDb = {
  userAccess: { findMany: jest.fn() },
  project: { findMany: jest.fn() },
};

jest.mock('../../src/config/database', () => ({ prisma: mockDb }));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { debug: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { buildLeadAccessWhere, DataAccessContext } from '../../src/common/access/data-access';
import { loadDataAccess } from '../../src/common/middleware/data-access.middleware';

const employeeAccess: DataAccessContext = {
  hasFullAccess: false,
  canAccessAllLeads: false,
  allowedClientIds: ['shared-account'],
  allowedProjectIds: ['shared-deal'],
  employeeId: 'rep-1',
  roleName: 'Sales Rep',
};

describe('lead visibility', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockDb.userAccess.findMany.mockResolvedValue([]);
    mockDb.project.findMany.mockResolvedValue([]);
  });

  it('does not turn assignment permission into tenant-wide lead access', async () => {
    const req = {
      employee: { role: { name: 'Sales Rep', isSystemRole: true } },
      user: { employeeId: 'rep-1', tenantId: 'tenant-1' },
      permissions: ['leads.view', 'leads.assign'],
    } as any;
    const next = jest.fn();

    await loadDataAccess(req, {} as any, next);

    expect(next).toHaveBeenCalledWith();
    expect(req.dataAccess.canAccessAllLeads).toBe(false);
    expect(req.dataAccess.hasFullAccess).toBe(false);
  });

  it('shows an employee only their assigned leads, even with shared records', () => {
    expect(buildLeadAccessWhere(employeeAccess)).toEqual({ assignedToId: 'rep-1' });
  });

  it('denies lead access when an employee has no linked employee ID', () => {
    expect(buildLeadAccessWhere({ ...employeeAccess, employeeId: undefined })).toEqual({ id: '__no_access__' });
  });

  it('keeps full lead access for Owner and Admin system roles', async () => {
    for (const name of ['Owner', 'Admin']) {
      const req = {
        employee: { role: { name, isSystemRole: true } },
        user: { employeeId: 'admin-1', tenantId: 'tenant-1' },
        permissions: ['leads.view'],
      } as any;
      const next = jest.fn();

      await loadDataAccess(req, {} as any, next);

      expect(next).toHaveBeenCalledWith();
      expect(req.dataAccess.hasFullAccess).toBe(true);
      expect(buildLeadAccessWhere(req.dataAccess)).toEqual({});
    }
  });
});
