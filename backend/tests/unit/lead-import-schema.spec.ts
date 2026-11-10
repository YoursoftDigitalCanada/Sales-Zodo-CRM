import { CreateLeadSchema, ImportLeadSchema } from '@contracts/lead';

describe('lead import validation', () => {
  it('accepts a company-only prospect without fabricated person or email', () => {
    expect(ImportLeadSchema.safeParse({
      firstName: 'Example Roofing', lastName: '', companyName: 'Example Roofing', email: '', phone: '',
    }).success).toBe(true);
  });

  it('still requires full personal identity for ordinary lead creation', () => {
    expect(CreateLeadSchema.safeParse({
      firstName: 'Example Roofing', lastName: '', companyName: 'Example Roofing', email: '', phone: '',
    }).success).toBe(false);
  });

  it('rejects incomplete named contacts rather than converting them into company leads', () => {
    expect(ImportLeadSchema.safeParse({
      firstName: 'Sam', lastName: '', companyName: 'Example Roofing', email: '', phone: '',
    }).success).toBe(false);
  });
});
