jest.mock('zod', () => require('../../node_modules/zod'), { virtual: true });

import { importLeadsSchema } from '../../src/modules/leads/leads.validators';

const validLead = {
  firstName: 'Jane',
  lastName: 'Doe',
  email: 'jane@example.com',
  phone: '+1 416-555-0100',
  companyName: 'Example Co',
  status: 'NEW',
  temperature: 'WARM',
};

describe('lead import validation', () => {
  it('accepts a batch that follows the same contract as individual lead creation', () => {
    const parsed = importLeadsSchema.safeParse({ body: { leads: [validLead] } });
    expect(parsed.success).toBe(true);
  });

  it('rejects empty imports and records missing required contact data', () => {
    expect(importLeadsSchema.safeParse({ body: { leads: [] } }).success).toBe(false);
    expect(importLeadsSchema.safeParse({
      body: { leads: [{ firstName: 'Jane', lastName: 'Doe', companyName: 'Example Co' }] },
    }).success).toBe(false);
  });

  it('caps a single request at 1000 records', () => {
    const parsed = importLeadsSchema.safeParse({ body: { leads: Array.from({ length: 1001 }, () => validLead) } });
    expect(parsed.success).toBe(false);
  });
});
