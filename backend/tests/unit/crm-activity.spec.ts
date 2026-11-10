import { classifyCrmActivity } from '../../src/common/middleware/crm-activity.middleware';

describe('CRM activity classification', () => {
  it('tracks successful business mutations without request data', () => {
    expect(classifyCrmActivity('POST', '/api/v1/leads')).toEqual({ action: 'CREATE', module: 'leads', description: 'Created lead' });
    expect(classifyCrmActivity('PATCH', '/projects/123/mark-won')).toEqual({ action: 'UPDATE', module: 'projects', description: 'Updated deal: mark won' });
  });

  it('excludes read-only actions and modules with dedicated audit logging', () => {
    expect(classifyCrmActivity('GET', '/leads')).toBeNull();
    expect(classifyCrmActivity('POST', '/leads/import/preview')).toBeNull();
    expect(classifyCrmActivity('PATCH', '/users/123/status')).toBeNull();
  });
});
