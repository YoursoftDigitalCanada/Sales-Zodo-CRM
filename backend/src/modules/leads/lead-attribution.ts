export type LeadOwnerType = 'COMPANY' | 'EMPLOYEE' | 'UNCLASSIFIED';

type Attribution = { leadOwnerType: LeadOwnerType; leadOwnerEmployeeId: string | null };

export function resolveLeadAttribution(
  input: { leadOwnerType?: LeadOwnerType; leadOwnerEmployeeId?: string | null },
  existing?: Attribution,
): Attribution {
  const leadOwnerType = input.leadOwnerType ?? existing?.leadOwnerType ?? 'COMPANY';
  if (input.leadOwnerEmployeeId && leadOwnerType !== 'EMPLOYEE') {
    throw new Error('Employee sourcing credit requires an employee-owned lead');
  }
  if (leadOwnerType === 'UNCLASSIFIED' && input.leadOwnerType === 'UNCLASSIFIED') {
    throw new Error('Unclassified is only for existing leads');
  }
  const leadOwnerEmployeeId = leadOwnerType === 'EMPLOYEE'
    ? input.leadOwnerEmployeeId ?? existing?.leadOwnerEmployeeId ?? null
    : null;
  if (leadOwnerType === 'EMPLOYEE' && !leadOwnerEmployeeId) {
    throw new Error('Select the employee who sourced this lead');
  }
  return { leadOwnerType, leadOwnerEmployeeId };
}
