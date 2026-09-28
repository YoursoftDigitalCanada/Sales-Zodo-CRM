import {
  createFormSchema,
  formQuerySchema,
  publicSubmissionSchema,
  submissionQuerySchema,
  updateFormSchema,
} from '../../src/modules/forms/forms.validators';

describe('forms.validators', () => {
  it('accepts a Sales CRM form with mapped lead fields', () => {
    const result = createFormSchema.parse({
      body: {
        name: 'Website Contact Form',
        thankYouMessage: 'Thanks. Our team will follow up shortly.',
        duplicateHandling: 'FLAG_DUPLICATE',
        notificationEmails: ['sales@example.com'],
        fields: [
          {
            id: 'full_name',
            type: 'text',
            label: 'Full Name',
            internalName: 'full_name',
            required: true,
            crmMapping: 'fullName',
            width: 'FULL',
            order: 0,
          },
          {
            id: 'email',
            type: 'email',
            label: 'Email',
            internalName: 'email',
            required: true,
            crmMapping: 'email',
            width: 'HALF',
            order: 1,
          },
          {
            id: 'source_interest',
            type: 'dropdown',
            label: 'Interest',
            internalName: 'source_interest',
            options: [
              { label: 'Demo', value: 'demo' },
              { label: 'Pricing', value: 'pricing' },
            ],
            order: 2,
          },
        ],
      },
    });

    expect(result.body.fields?.[0]).toMatchObject({
      type: 'text',
      crmMapping: 'fullName',
    });
  });

  it('rejects non-Sales CRM field types', () => {
    expect(() => createFormSchema.parse({
      body: {
        name: 'Bad Form',
        fields: [
          {
            id: 'industry_specific',
            type: 'inspection',
            label: 'Inspection',
            internalName: 'inspection',
          },
        ],
      },
    })).toThrow();
  });

  it('accepts public submissions with tracking and honeypot fields', () => {
    const result = publicSubmissionSchema.parse({
      body: {
        data: {
          full_name: 'Jane Customer',
          email: 'jane@example.com',
        },
        tracking: {
          utm_source: 'google',
          landingPageUrl: 'https://example.com/contact',
        },
        honeypot: '',
      },
    });

    expect(result.body.data).toMatchObject({
      full_name: 'Jane Customer',
      email: 'jane@example.com',
    });
    expect(result.body.tracking).toMatchObject({
      utm_source: 'google',
    });
  });

  it.each(['PUBLISHED', 'ARCHIVED', 'DRAFT'])('rejects status %s through the generic PATCH schema', (status) => {
    expect(() => updateFormSchema.parse({
      body: { name: 'Updated name', status },
    })).toThrow('Use the publish or archive endpoint to change form status');
  });

  it('rejects duplicate internal names and CRM mappings', () => {
    expect(() => createFormSchema.parse({
      body: {
        name: 'Ambiguous form',
        fields: [
          { id: 'email-1', type: 'email', label: 'Work email', internalName: 'email', crmMapping: 'email' },
          { id: 'email-2', type: 'email', label: 'Other email', internalName: 'EMAIL', crmMapping: 'email' },
        ],
      },
    })).toThrow();
  });

  it('requires unique options for choice fields', () => {
    expect(() => createFormSchema.parse({
      body: {
        name: 'Choice form',
        fields: [{
          id: 'interest',
          type: 'dropdown',
          label: 'Interest',
          internalName: 'interest',
          options: [
            { label: 'Demo', value: 'demo' },
            { label: 'Another demo', value: 'DEMO' },
          ],
        }],
      },
    })).toThrow('Choice option values must be unique');
  });

  it('coerces and bounds protected list pagination', () => {
    expect(formQuerySchema.parse({ query: { page: '2', limit: '50' } }).query).toMatchObject({
      page: 2,
      limit: 50,
    });
    expect(submissionQuerySchema.parse({ query: {} }).query).toMatchObject({ page: 1, limit: 25 });
    expect(() => formQuerySchema.parse({ query: { page: '0' } })).toThrow();
    expect(() => submissionQuerySchema.parse({ query: { limit: '201' } })).toThrow();
  });

  it('limits public submission and tracking key counts', () => {
    const tooManyFields = Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`field_${index}`, index]));
    const tooManyTrackingKeys = Object.fromEntries(Array.from({ length: 21 }, (_, index) => [`track_${index}`, index]));

    expect(() => publicSubmissionSchema.parse({ body: { data: tooManyFields } })).toThrow('Submission has too many fields');
    expect(() => publicSubmissionSchema.parse({ body: { data: {}, tracking: tooManyTrackingKeys } })).toThrow('Tracking data has too many fields');
  });
});
