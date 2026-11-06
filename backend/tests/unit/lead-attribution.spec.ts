import { resolveLeadAttribution } from '../../src/modules/leads/lead-attribution';

describe('lead sourcing attribution', () => {
  it('defaults new leads to company ownership without assuming their assignee sourced them', () => {
    expect(resolveLeadAttribution({})).toEqual({ leadOwnerType: 'COMPANY', leadOwnerEmployeeId: null });
  });

  it('requires an employee when an employee owns the lead', () => {
    expect(() => resolveLeadAttribution({ leadOwnerType: 'EMPLOYEE' })).toThrow('Select the employee who sourced this lead');
  });

  it('preserves an existing owner unless attribution is explicitly changed', () => {
    expect(resolveLeadAttribution({}, { leadOwnerType: 'EMPLOYEE', leadOwnerEmployeeId: 'rep-1' }))
      .toEqual({ leadOwnerType: 'EMPLOYEE', leadOwnerEmployeeId: 'rep-1' });
  });

  it('clears the employee when ownership moves to the company', () => {
    expect(resolveLeadAttribution({ leadOwnerType: 'COMPANY' }, { leadOwnerType: 'EMPLOYEE', leadOwnerEmployeeId: 'rep-1' }))
      .toEqual({ leadOwnerType: 'COMPANY', leadOwnerEmployeeId: null });
  });

  it('does not permit retroactively classifying an existing lead as unclassified', () => {
    expect(() => resolveLeadAttribution({ leadOwnerType: 'UNCLASSIFIED' }, { leadOwnerType: 'COMPANY', leadOwnerEmployeeId: null }))
      .toThrow('Unclassified is only for existing leads');
  });
});
