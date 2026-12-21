import { createDepartmentSchema, updateDepartmentSchema } from '../../src/modules/employees/employees.validators';

describe('department validators', () => {
  it('accepts a department with no budget and a short description', () => {
    const result = createDepartmentSchema.safeParse({
      body: { name: 'Sales', code: 'SAL', description: 'Sales', color: '#14B8A6' },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.body.budget).toBe(0);
      expect(result.data.body.description).toBe('Sales');
    }
  });

  it('accepts a department with no description at all', () => {
    const result = createDepartmentSchema.safeParse({ body: { name: 'Ops', code: 'OPS', color: '#14B8A6' } });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.body.description).toBe('');
  });

  it('still rejects a negative budget', () => {
    const result = createDepartmentSchema.safeParse({ body: { name: 'Ops', code: 'OPS', color: '#14B8A6', budget: -1 } });
    expect(result.success).toBe(false);
  });

  it('does not fill defaults into a partial update', () => {
    const result = updateDepartmentSchema.safeParse({ body: { name: 'Field Ops' } });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.body.budget).toBeUndefined();
      expect(result.data.body.description).toBeUndefined();
    }
  });
});
