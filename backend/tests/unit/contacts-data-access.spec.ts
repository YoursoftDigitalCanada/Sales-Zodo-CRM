const contactFindFirst = jest.fn();
const contactFindMany = jest.fn();
const contactCount = jest.fn();
const contactCreate = jest.fn();
const contactUpdate = jest.fn();
const contactDelete = jest.fn();
const clientFindFirst = jest.fn();
const projectFindFirst = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    contact: {
      findFirst: contactFindFirst,
      findMany: contactFindMany,
      count: contactCount,
      create: contactCreate,
      update: contactUpdate,
      delete: contactDelete,
    },
    client: { findFirst: clientFindFirst },
    project: { findFirst: projectFindFirst },
    employee: { findFirst: jest.fn() },
    contactDeal: { upsert: jest.fn() },
  },
}));

jest.mock('../../src/modules/settings/settings.manager', () => ({
  settingsManager: { assertUsageWithinPlan: jest.fn() },
}));

jest.mock('../../src/common/events/event-bus', () => ({
  eventBus: { emit: jest.fn() },
}));

jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));

import { DataAccessContext } from '../../src/common/access/data-access';
import { contactsRepository } from '../../src/modules/contacts/contacts.repository';
import { contactsService } from '../../src/modules/contacts/contacts.service';

const restrictedAccess: DataAccessContext = {
  hasFullAccess: false,
  canAccessAllLeads: false,
  allowedClientIds: ['client-allowed'],
  allowedProjectIds: ['deal-allowed'],
  employeeId: 'employee-1',
  roleName: 'Sales Rep',
};

describe('contacts data-access scoping', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    contactFindFirst.mockResolvedValue(null);
    contactFindMany.mockResolvedValue([]);
    contactCount.mockResolvedValue(0);
    clientFindFirst.mockResolvedValue(null);
    projectFindFirst.mockResolvedValue(null);
  });

  it('applies the same tenant and row-access clause to list results and totals', async () => {
    await contactsRepository.findMany('tenant-1', { page: 1, limit: 20 }, restrictedAccess);

    const expectedWhere = {
      AND: [
        { tenantId: 'tenant-1' },
        {
          OR: expect.arrayContaining([
            { companyId: { in: ['client-allowed'] } },
            { deals: { some: { dealId: { in: ['deal-allowed'] } } } },
            { assignedToId: 'employee-1' },
            { company: { assignedOwnerId: 'employee-1' } },
          ]),
        },
      ],
    };

    expect(contactFindMany).toHaveBeenCalledWith(expect.objectContaining({ where: expectedWhere }));
    expect(contactCount).toHaveBeenCalledWith({ where: expectedWhere });
  });

  it('scopes contact detail lookup by tenant and permitted relationships', async () => {
    await contactsRepository.findById('contact-1', 'tenant-1', restrictedAccess);

    expect(contactFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        AND: [
          { id: 'contact-1', tenantId: 'tenant-1' },
          expect.objectContaining({ OR: expect.any(Array) }),
        ],
      },
    }));
  });

  it('does not update or delete a contact outside the caller data scope', async () => {
    await expect(contactsRepository.update(
      'contact-other',
      'tenant-1',
      { jobTitle: 'CFO' },
      restrictedAccess,
    )).rejects.toThrow('Contact not found or access denied');

    await expect(contactsRepository.delete(
      'contact-other',
      'tenant-1',
      restrictedAccess,
    )).rejects.toThrow('Contact not found or access denied');

    expect(contactUpdate).not.toHaveBeenCalled();
    expect(contactDelete).not.toHaveBeenCalled();
  });

  it('rejects contact creation against an inaccessible organization', async () => {
    await expect(contactsService.create('tenant-1', {
      firstName: 'Ava',
      lastName: 'Chen',
      email: 'ava@example.test',
      companyId: 'client-other',
    } as any, restrictedAccess)).rejects.toThrow('Linked organization does not belong to this tenant');

    expect(clientFindFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { id: 'client-other', tenantId: 'tenant-1' },
          expect.objectContaining({ OR: expect.any(Array) }),
        ],
      },
      select: { id: true },
    });
    expect(contactCreate).not.toHaveBeenCalled();
  });

  it('rejects contact creation against an inaccessible deal', async () => {
    await expect(contactsService.create('tenant-1', {
      firstName: 'Ava',
      lastName: 'Chen',
      email: 'ava@example.test',
      dealId: 'deal-other',
    } as any, restrictedAccess)).rejects.toThrow('Linked deal does not belong to this tenant');

    expect(projectFindFirst).toHaveBeenCalledWith({
      where: {
        AND: [
          { id: 'deal-other', tenantId: 'tenant-1', deletedAt: null },
          expect.objectContaining({ OR: expect.any(Array) }),
        ],
      },
      select: { id: true, clientId: true },
    });
    expect(contactCreate).not.toHaveBeenCalled();
  });
});
