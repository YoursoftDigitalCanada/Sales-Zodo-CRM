import { toGroupResponseDto } from '../../src/modules/groups/groups.dto';

describe('group response', () => {
  it('includes the member list so the page can export and email members', () => {
    const now = new Date();
    const dto = toGroupResponseDto({
      id: 'g1',
      tenantId: 't1',
      name: 'VIPs',
      description: null,
      color: null,
      autoUpdateEnabled: false,
      autoUpdateRules: null,
      createdAt: now,
      updatedAt: now,
      _count: { members: 1 },
      members: [{ id: 'm1', clientId: 'c1', addedManually: true, client: { id: 'c1', clientName: 'Acme' } }],
    } as never);

    expect(dto.membersCount).toBe(1);
    expect(dto.members).toEqual([{ clientId: 'c1', clientName: 'Acme', addedManually: true }]);
  });
});
