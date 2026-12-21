import { postalCodeIssue, updateClientSchema } from '../../src/modules/clients/clients.validators';

describe('organization postal code by country', () => {
  it('uses the Canadian format for Canada or no country', () => {
    expect(postalCodeIssue('K1A 0B1', 'Canada')).toBeNull();
    expect(postalCodeIssue('K1A 0B1', null)).toBeNull();
    expect(postalCodeIssue('90210', 'Canada')).not.toBeNull();
    expect(postalCodeIssue('90210', undefined)).not.toBeNull();
  });

  it('accepts US ZIP codes for the United States', () => {
    expect(postalCodeIssue('90210', 'United States')).toBeNull();
    expect(postalCodeIssue('90210-1234', 'USA')).toBeNull();
    expect(postalCodeIssue('K1A 0B1', 'United States')).not.toBeNull();
  });

  it('only checks length elsewhere, and skips empty values', () => {
    expect(postalCodeIssue('SW1A 1AA', 'United Kingdom')).toBeNull();
    expect(postalCodeIssue('', 'Canada')).toBeNull();
  });

  it('applies the rule in the update schema', () => {
    expect(updateClientSchema.safeParse({ body: { postalCode: '90210', country: 'United States' } }).success).toBe(true);
    expect(updateClientSchema.safeParse({ body: { postalCode: '90210', country: 'Canada' } }).success).toBe(false);
  });
});
