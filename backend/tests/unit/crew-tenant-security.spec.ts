const projectFindFirst = jest.fn();
const projectUpdate = jest.fn();
const projectFindMany = jest.fn();
const jobPhotoFindMany = jest.fn();
const timeEntryFindFirst = jest.fn();
const locationPingCreate = jest.fn();
const equipmentFindFirst = jest.fn();
const equipmentUpdate = jest.fn();
const checklistTemplateFindFirst = jest.fn();
const checklistSubmissionCreate = jest.fn();

jest.mock('../../src/config/database', () => ({
  prisma: {
    project: { findFirst: projectFindFirst, findMany: projectFindMany, update: projectUpdate },
    jobPhoto: { findMany: jobPhotoFindMany },
    timeEntry: { findFirst: timeEntryFindFirst },
    locationPing: { create: locationPingCreate },
    equipment: { findFirst: equipmentFindFirst, update: equipmentUpdate },
    checklistTemplate: { findFirst: checklistTemplateFindFirst },
    checklistSubmission: { create: checklistSubmissionCreate },
  },
}));

import { crewService } from '../../src/modules/crew/crew.service';

describe('CrewService tenant and membership authorization', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    projectFindFirst.mockResolvedValue(null);
    timeEntryFindFirst.mockResolvedValue(null);
    equipmentFindFirst.mockResolvedValue(null);
    checklistTemplateFindFirst.mockResolvedValue(null);
  });

  it('lists only tenant projects the employee is a member of as loggable (NEW-019)', async () => {
    projectFindMany.mockResolvedValue([{ id: 'p1', name: 'Roof' }]);
    await expect(crewService.getLoggableProjects('emp-1', 'tenant-1')).resolves.toEqual([{ id: 'p1', name: 'Roof' }]);
    expect(projectFindMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { tenantId: 'tenant-1', members: { some: { employeeId: 'emp-1' } } },
    }));
  });

  it('requires membership in a project owned by the current tenant before updates', async () => {
    await expect(crewService.updateJobStatus(
      'project-1',
      'employee-1',
      'tenant-1',
      { status: 'ACTIVE' },
    )).rejects.toThrow('Job not found or access denied');

    expect(projectFindFirst).toHaveBeenCalledWith({
      where: {
        id: 'project-1',
        tenantId: 'tenant-1',
        members: { some: { employeeId: 'employee-1' } },
      },
      select: { id: true },
    });
    expect(projectUpdate).not.toHaveBeenCalled();
  });

  it('does not expose project photos to another tenant member who is not on the job', async () => {
    await expect(crewService.getJobPhotos(
      'project-1',
      'employee-1',
      'tenant-1',
    )).rejects.toThrow('Job not found or access denied');

    expect(jobPhotoFindMany).not.toHaveBeenCalled();
  });

  it('scopes location pings to the employee and tenant time entry', async () => {
    await expect(crewService.sendLocationPing(
      'employee-1',
      'tenant-1',
      { timeEntryId: 'entry-other-tenant', lat: 1, lng: 2 },
    )).rejects.toThrow('Time entry not found or access denied');

    expect(timeEntryFindFirst).toHaveBeenCalledWith({
      where: { id: 'entry-other-tenant', employeeId: 'employee-1', tenantId: 'tenant-1' },
      select: { id: true },
    });
    expect(locationPingCreate).not.toHaveBeenCalled();
  });

  it('includes tenant ownership when mutating assigned equipment', async () => {
    await expect(crewService.reportEquipmentIssue(
      'equipment-1',
      'employee-1',
      'tenant-1',
      { notes: 'Damaged' },
    )).rejects.toThrow('Equipment not found or not assigned to you');

    expect(equipmentFindFirst).toHaveBeenCalledWith({
      where: { id: 'equipment-1', assignedToId: 'employee-1', tenantId: 'tenant-1' },
    });
    expect(equipmentUpdate).not.toHaveBeenCalled();
  });

  it('requires both the project and checklist template to belong to the tenant', async () => {
    projectFindFirst.mockResolvedValue({ id: 'project-1' });

    await expect(crewService.submitChecklist(
      'template-other-tenant',
      'employee-1',
      'tenant-1',
      { projectId: 'project-1', responses: {} },
    )).rejects.toThrow('Checklist not found or access denied');

    expect(checklistTemplateFindFirst).toHaveBeenCalledWith({
      where: { id: 'template-other-tenant', tenantId: 'tenant-1', isActive: true },
      select: { id: true },
    });
    expect(checklistSubmissionCreate).not.toHaveBeenCalled();
  });
});
