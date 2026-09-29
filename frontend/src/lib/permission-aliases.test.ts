import { describe, expect, it } from 'vitest';
import { hasPermissionWithAliases } from './permission-aliases';

describe('independent permission grants', () => {
  it.each([
    ['sales_assistant.view', 'analytics.view'],
    ['email_generator.view', 'emails.view'],
    ['lead_scoring.view', 'leads.view'],
    ['deal_insights.view', 'projects.view'],
  ])('keeps %s independent from legacy %s access', (required, legacy) => {
    expect(hasPermissionWithAliases([legacy], required)).toBe(false);
    expect(hasPermissionWithAliases([required], required)).toBe(true);
  });

  it.each([
    ['calls.view', 'tasks.view'],
    ['meetings.view', 'calendar.view'],
    ['payments.view', 'invoices.view'],
    ['reports.view', 'analytics.view'],
    ['forms.view', 'leads.view'],
    ['forms.submissions.view', 'lead-sources.view'],
    ['website_analytics.delete', 'analytics.export'],
    ['email_templates.view', 'emails.view'],
  ])('does not allow %s through %s', (required, legacy) => {
    expect(hasPermissionWithAliases([legacy], required)).toBe(false);
    expect(hasPermissionWithAliases([required], required)).toBe(true);
  });
});
