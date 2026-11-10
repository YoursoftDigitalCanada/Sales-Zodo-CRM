import {
  resolveLeadColumnMapping,
  sanitizeExtractedLeadRows,
} from '../../src/modules/leads/lead-import-ai.service';

describe('lead import AI boundary', () => {
  it('keeps exact aliases and rejects duplicate or unknown AI field suggestions', () => {
    const headers = ['Full Name', 'Work Email', 'Business', 'Other Email', 'Mystery'];
    const mapping = resolveLeadColumnMapping(headers, {
      'Full Name': 'fullName',
      'Work Email': 'email',
      Business: 'companyName',
      'Other Email': 'email',
      Mystery: 'tenantId',
    });

    expect(mapping).toEqual({
      'Full Name': 'fullName',
      'Work Email': 'email',
      Business: 'companyName',
      'Other Email': null,
      Mystery: null,
    });
  });

  it('drops unsupported PDF fields and never turns missing values into invented data', () => {
    const rows = sanitizeExtractedLeadRows([
      { fullName: 'Ava Patel', companyName: 'Roof Inc', email: null, role: 'CEO', tenantId: 'other-tenant' },
      { fullName: '', companyName: '' },
    ]);

    expect(rows).toEqual([{ fullName: 'Ava Patel', companyName: 'Roof Inc' }]);
  });

  it('maps business prospect columns without treating search links as company websites', () => {
    const mapping = resolveLeadColumnMapping([
      'Public contact', 'Company name', 'Phone number(s)', 'Address',
      'Business category/categories', 'Web search', 'Website check',
    ], { 'Web search': 'website', 'Website check': 'notes' });
    expect(mapping).toEqual({
      'Public contact': 'fullName',
      'Company name': 'companyName',
      'Phone number(s)': 'phone',
      Address: 'location',
      'Business category/categories': 'industry',
      'Web search': null,
      'Website check': null,
    });
  });
});
