import { leadsRepository } from '../../src/modules/leads/leads.repository';
import { prisma } from '../../src/config/database';

jest.mock('../../src/config/database', () => ({
  prisma: { lead: { findMany: jest.fn(), count: jest.fn() } },
}));

describe('lead attribution filters', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (prisma.lead.findMany as jest.Mock).mockResolvedValue([]);
    (prisma.lead.count as jest.Mock).mockResolvedValue(0);
  });

  it('combines company ownership with source, assignee, and creator within the tenant', async () => {
    await leadsRepository.findMany('tenant-1', {
      leadOwnerType: 'COMPANY', leadSourceId: 'source-1', assignedToId: 'rep-1', createdById: 'creator-1',
    });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', leadOwnerType: 'COMPANY',
        leadSourceId: 'source-1', assignedToId: 'rep-1', createdById: 'creator-1' }),
    }));
  });

  it('filters employee-sourced leads independently of the current assignee', async () => {
    await leadsRepository.findMany('tenant-1', { leadOwnerType: 'EMPLOYEE', leadOwnerEmployeeId: 'sourcer-1',
      assignedToId: 'unassigned' });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', leadOwnerType: 'EMPLOYEE',
        leadOwnerEmployeeId: 'sourcer-1', assignedToId: null }),
    }));
  });

  it('finds integration-created leads without a human creator', async () => {
    await leadsRepository.findMany('tenant-1', { createdById: 'system' });
    expect(prisma.lead.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ tenantId: 'tenant-1', createdById: null }),
    }));
  });
});
