import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getProjectManagers, getSalesReps } from './projects-service';

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock('@/lib/axios', () => ({ default: { get } }));

describe('Deal owner options', () => {
  beforeEach(() => get.mockReset());

  it('uses tenant employee IDs from the user list, not global user IDs', async () => {
    get.mockResolvedValue({ data: { data: [
      { id: 'user-1', employeeId: 'employee-1', firstName: 'QA', lastName: 'Owner', email: 'qa@example.invalid' },
      { id: 'user-2', employeeId: null, firstName: 'Pending', lastName: 'Invite' },
      { id: 'user-3', employeeId: 'employee-3', firstName: 'Suspended', lastName: 'Owner', membershipStatus: 'suspended' },
    ] } });

    expect(await getSalesReps()).toEqual([{
      id: 'employee-1', name: 'QA Owner', email: 'qa@example.invalid', role: '',
    }]);
  });

  it('uses employee IDs in the fallback list as well', async () => {
    get.mockRejectedValueOnce(new Error('users unavailable')).mockResolvedValueOnce({ data: { data: [
      { id: 'employee-2', userId: 'user-2', user: { id: 'user-2', firstName: 'Sales', lastName: 'Rep' }, position: 'Sales Representative' },
      { id: 'employee-4', isActive: false, user: { firstName: 'Inactive', lastName: 'Rep' }, position: 'Sales Representative' },
    ] } });

    expect(await getSalesReps()).toEqual([{
      id: 'employee-2', name: 'Sales Rep', email: null, role: 'Sales Representative',
    }]);
  });

  it('uses employee IDs for project manager options', async () => {
    get.mockResolvedValue({ data: { data: [
      { id: 'user-3', employeeId: 'employee-3', firstName: 'Project', lastName: 'Manager' },
    ] } });

    expect((await getProjectManagers())[0].id).toBe('employee-3');
  });
});
