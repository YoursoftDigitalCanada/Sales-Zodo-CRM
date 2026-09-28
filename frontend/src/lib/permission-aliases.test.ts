import { describe, expect, it } from 'vitest';
import { hasPermissionWithAliases } from './permission-aliases';

describe('permission aliases', () => {
  it.each([
    ['sales_assistant.view', 'analytics.view'],
    ['email_generator.view', 'emails.view'],
    ['lead_scoring.view', 'leads.view'],
    ['deal_insights.view', 'projects.view'],
  ])('keeps %s independent from legacy %s access', (required, legacy) => {
    expect(hasPermissionWithAliases([legacy], required)).toBe(false);
    expect(hasPermissionWithAliases([required], required)).toBe(true);
  });

  it('retains documented compatibility aliases outside the independent AI tools', () => {
    expect(hasPermissionWithAliases(['tasks.view'], 'calls.view')).toBe(true);
  });

  it('keeps Form Builder compatibility aliases aligned with lead access', () => {
    expect(hasPermissionWithAliases(['lead-sources.view'], 'forms.view')).toBe(true);
  });
});
