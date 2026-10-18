import { createContractSchema } from '../../src/modules/contracts/contracts.validators';

const contract = {
  title: 'Consulting agreement',
  kind: 'SALES' as const,
  clientId: '11111111-1111-4111-8111-111111111111',
  startDate: '2026-10-19',
  endDate: '2027-10-19',
};

describe('Contract value validation', () => {
  it('allows a contract with no structured value when the value is hidden', () => {
    expect(createContractSchema.safeParse({ ...contract, showValue: false }).success).toBe(true);
  });

  it('requires an amount when the structured value is enabled', () => {
    const result = createContractSchema.safeParse({ ...contract, showValue: true });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: ['value'], message: 'Enter a contract value or turn off Include contract value.' }),
    ]));
  });

  it('rejects a negative amount even when the value is hidden', () => {
    expect(createContractSchema.safeParse({ ...contract, showValue: false, value: -1 }).success).toBe(false);
  });
});
