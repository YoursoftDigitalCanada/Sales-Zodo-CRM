const mockProject = {
  findFirst: jest.fn(),
  update: jest.fn(),
  create: jest.fn(),
};

jest.mock('../../src/config/database', () => ({ prisma: { project: mockProject } }));

import { projectsRepository } from '../../src/modules/projects/projects.repository';

describe('Deal source writes for durable events', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockProject.findFirst.mockResolvedValue({ id: 'deal-1', tenantId: 'tenant-1' });
    mockProject.update.mockResolvedValue({ id: 'deal-1', tenantId: 'tenant-1' });
    mockProject.create.mockResolvedValue({ id: 'deal-1', tenantId: 'tenant-1' });
  });

  it('compares tenant and source version in the same update operation', async () => {
    const previousVersion = new Date('2026-09-28T12:00:00.000Z');

    await projectsRepository.update('deal-1', 'tenant-1', { dealStatus: 'Negotiation' }, undefined, previousVersion);

    expect(mockProject.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null },
    }));
    expect(mockProject.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null, updatedAt: previousVersion },
      data: expect.objectContaining({ dealStatus: 'Negotiation' }),
    }));
  });

  it('does not write a deal belonging to another tenant', async () => {
    mockProject.findFirst.mockResolvedValue(null);

    await expect(projectsRepository.update('deal-other', 'tenant-1', { dealStatus: 'Won' }))
      .rejects.toThrow('PROJECT_NOT_FOUND');
    expect(mockProject.update).not.toHaveBeenCalled();
  });

  it('loads linked CRM tasks and sensitive relations only for the current tenant', async () => {
    await projectsRepository.findById('deal-1', 'tenant-1');

    expect(mockProject.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'deal-1', tenantId: 'tenant-1', deletedAt: null },
      include: expect.objectContaining({
        tasks: expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
        emails: expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
        invoices: expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
        payments: expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
        customerSubscriptions: expect.objectContaining({ where: { tenantId: 'tenant-1' } }),
      }),
    }));
  });

  it('uses the supplied transaction client for Deal creation', async () => {
    const transactionClient = { project: { create: jest.fn().mockResolvedValue({ id: 'deal-1' }) } };

    await projectsRepository.create('tenant-1', {
      name: 'New Deal', projectNumber: 'PRJ-2026-0010',
    } as any, 'user-1', transactionClient as any);

    expect(transactionClient.project.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ tenantId: 'tenant-1', projectNumber: 'PRJ-2026-0010' }),
    }));
    expect(mockProject.create).not.toHaveBeenCalled();
  });
});
