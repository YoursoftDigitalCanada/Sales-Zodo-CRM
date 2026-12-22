const mockSendTenantEmail = jest.fn();
const mockFindPublicForm = jest.fn();
const mockTenantFindUnique = jest.fn();
const mockSubmissionCreate = jest.fn();
const mockSubmissionUpdate = jest.fn();
const mockConfig = {
  settings: { encryptionKey: 'test-encryption-key-that-is-long-enough' },
  spamProtection: {
    recaptchaSecretKey: undefined as string | undefined,
    turnstileSecretKey: undefined as string | undefined,
  },
};

jest.mock('../../src/config', () => ({ config: mockConfig }));
jest.mock('../../src/config/database', () => ({
  prisma: {
    tenant: { findUnique: mockTenantFindUnique },
    formBuilderSubmission: { create: mockSubmissionCreate, update: mockSubmissionUpdate },
  },
}));
jest.mock('../../src/modules/forms/forms.repository', () => ({
  formsRepository: { findByPublicId: mockFindPublicForm },
}));
jest.mock('../../src/modules/leads/leads.service', () => ({ leadsService: {} }));
jest.mock('../../src/common/services/activity-logger.service', () => ({
  activityLogger: { log: jest.fn() },
}));
jest.mock('../../src/common/services/tenant-mailer.service', () => ({
  tenantMailerService: { sendTenantEmail: mockSendTenantEmail },
}));
jest.mock('../../src/common/utils/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import crypto from 'crypto';
import { FormsService } from '../../src/modules/forms/forms.service';

describe('FormsService security helpers', () => {
  const service = new FormsService() as any;

  beforeEach(() => {
    jest.clearAllMocks();
    mockConfig.spamProtection.recaptchaSecretKey = undefined;
    mockConfig.spamProtection.turnstileSecretKey = undefined;
    mockFindPublicForm.mockReset();
    mockTenantFindUnique.mockReset();
  });

  afterEach(() => jest.restoreAllMocks());

  it.each(['LEAD_CREATED', 'DUPLICATE'])(
    'returns the same public receipt for a %s submission without IDs',
    async (leadStatus) => {
      mockFindPublicForm.mockResolvedValue({
        id: 'form-1', tenantId: 'tenant-1', publicId: 'public-form',
        status: 'PUBLISHED', deletedAt: null, submissionLimit: null,
        submissionCount: 0, fields: [], spamProtection: { enabled: false },
        thankYouMessage: 'Thank you', redirectUrl: null,
      });
      mockTenantFindUnique.mockResolvedValue({ status: 'ACTIVE', settings: { enabledModules: ['leads'] } });
      mockSubmissionCreate.mockResolvedValue({ id: 'submission-secret' });
      mockSubmissionUpdate.mockResolvedValue({
        id: 'submission-secret', status: leadStatus, leadId: 'lead-secret',
      });
      jest.spyOn(service, 'isRateLimited').mockResolvedValue(false);
      jest.spyOn(service, 'createLeadFromSubmission').mockResolvedValue({ status: leadStatus, leadId: 'lead-secret' });
      jest.spyOn(service, 'updateCounters').mockResolvedValue(undefined);
      jest.spyOn(service, 'sendNotifications').mockResolvedValue(undefined);

      const receipt = await service.submitPublic('public-form', { data: {} }, {});

      expect(receipt).toEqual({
        success: true, status: 'RECEIVED', thankYouMessage: 'Thank you', redirectUrl: null,
      });
      expect(mockSubmissionCreate).toHaveBeenCalledWith(expect.objectContaining({
        data: expect.objectContaining({ tenantId: 'tenant-1', formId: 'form-1' }),
      }));
      expect(mockSubmissionUpdate).toHaveBeenCalledWith(expect.objectContaining({
        data: { leadId: 'lead-secret', status: leadStatus },
      }));
    },
  );

  it('does not count a required file upload field as missing', () => {
    const fields = [
      { id: 'f1', type: 'text', label: 'Name', internalName: 'name', required: true },
      { id: 'f2', type: 'file_upload', label: 'Resume', internalName: 'resume', required: true },
    ];
    expect(() => service.validateRequiredFields(fields, { name: 'Jane' })).not.toThrow();
    expect(() => service.validateRequiredFields(fields, {})).toThrow('Missing required fields: Name');
  });

  it('hashes visitor IPs with the configured server secret', () => {
    const result = service.hashIp('203.0.113.10');
    const expected = crypto
      .createHmac('sha256', mockConfig.settings.encryptionKey)
      .update('203.0.113.10')
      .digest('hex');

    expect(result).toBe(expected);
    expect(result).not.toContain('203.0.113.10');
  });

  it('keeps captcha disabled when the provider secret is not configured', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch');

    await expect(service.verifyCaptcha(
      { enabled: true, provider: 'recaptcha' },
      undefined,
      '203.0.113.10'
    )).resolves.toEqual({ accepted: true, spamScore: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('rejects a captcha-protected submission without a token once configured', async () => {
    mockConfig.spamProtection.turnstileSecretKey = 'turnstile-test-secret';

    await expect(service.verifyCaptcha(
      { enabled: true, provider: 'turnstile' },
      undefined,
      '203.0.113.10'
    )).resolves.toEqual({ accepted: false, spamScore: 100 });
  });

  it('delivers tenant-scoped notifications once per configured recipient and escapes content', async () => {
    mockSendTenantEmail.mockResolvedValue({ sent: true, senderEmail: 'sales@example.com', senderName: 'Sales' });

    await service.sendNotifications(
      {
        id: 'form-1',
        tenantId: 'tenant-1',
        name: '<script>alert(1)</script>',
        notificationEmails: ['owner@example.com', 'owner@example.com', 'sales@example.com'],
      },
      {
        id: 'submission-1',
        status: 'LEAD_CREATED',
        lead: { firstName: 'Jane', lastName: '<Admin>', email: 'jane@example.com', phone: '555-0100' },
      }
    );

    expect(mockSendTenantEmail).toHaveBeenCalledTimes(2);
    expect(mockSendTenantEmail).toHaveBeenCalledWith(expect.objectContaining({
      tenantId: 'tenant-1',
      useSystemSender: true,
      relatedEntityType: 'FormBuilderSubmission',
      relatedEntityId: 'submission-1',
      html: expect.stringContaining('&lt;script&gt;alert(1)&lt;/script&gt;'),
    }));
    expect(mockSendTenantEmail.mock.calls[0][0].html).not.toContain('<script>alert(1)</script>');
  });

  it.each(['SUSPENDED', 'CANCELLED'])('does not expose a public form for a %s tenant', async (status) => {
    mockFindPublicForm.mockResolvedValue({
      id: 'form-1',
      tenantId: 'tenant-1',
      publicId: 'public-form',
      status: 'PUBLISHED',
      deletedAt: null,
      submissionLimit: null,
      submissionCount: 0,
      fields: [],
    });
    mockTenantFindUnique.mockResolvedValue({
      status,
      settings: { enabledModules: ['leads'] },
    });

    await expect(service.publicForm('public-form')).rejects.toThrow('Form not found');
  });

  it('does not expose a public form when the Leads module is disabled', async () => {
    mockFindPublicForm.mockResolvedValue({
      id: 'form-1',
      tenantId: 'tenant-1',
      publicId: 'public-form',
      status: 'PUBLISHED',
      deletedAt: null,
      submissionLimit: null,
      submissionCount: 0,
      fields: [],
    });
    mockTenantFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      settings: { enabledModules: ['forms'] },
    });

    await expect(service.publicForm('public-form')).rejects.toThrow('Form not found');
  });

  it('returns only render-safe public form fields and presentation settings', async () => {
    mockFindPublicForm.mockResolvedValue({
      id: 'form-1',
      tenantId: 'tenant-1',
      publicId: 'public-form',
      status: 'PUBLISHED',
      deletedAt: null,
      submissionLimit: null,
      submissionCount: 0,
      name: 'QA-20260928-agent2-Contact',
      description: 'Contact our sales team',
      thankYouMessage: 'Thank you',
      redirectUrl: null,
      settings: {
        submitButtonText: 'Request a demo',
        theme: 'light',
        internalWebhookSecret: 'do-not-expose',
      },
      fields: [
        {
          id: 'email',
          type: 'email',
          label: 'Email',
          internalName: 'email',
          crmMapping: 'email',
          customFieldId: 'private-custom-field-id',
          required: true,
          order: 1,
        },
        {
          id: 'campaign',
          type: 'hidden',
          label: 'Campaign',
          internalName: 'campaign',
          defaultValue: 'private-campaign-default',
          order: 0,
        },
      ],
    });
    mockTenantFindUnique.mockResolvedValue({
      status: 'ACTIVE',
      settings: { enabledModules: ['leads'] },
    });

    const result = await service.publicForm('public-form');

    expect(result.settings).toEqual({ submitButtonText: 'Request a demo', theme: 'LIGHT' });
    expect(result.fields).toHaveLength(1);
    expect(result.fields[0]).toMatchObject({ id: 'email', type: 'email', internalName: 'email' });
    expect(result.fields[0]).not.toHaveProperty('crmMapping');
    expect(result.fields[0]).not.toHaveProperty('customFieldId');
    expect(JSON.stringify(result)).not.toContain('do-not-expose');
    expect(JSON.stringify(result)).not.toContain('private-campaign-default');
  });

  it('keeps only configured public fields and does not trust hidden-field overrides', () => {
    const result = service.sanitizeSubmittedData(
      {
        full_name: 'QA-20260928-agent2-Jane Customer',
        campaign: 'attacker-value',
        tenantId: 'another-tenant',
      },
      [
        { id: 'name', type: 'text', label: 'Name', internalName: 'full_name' },
        { id: 'campaign', type: 'hidden', label: 'Campaign', internalName: 'campaign', defaultValue: 'trusted-campaign' },
      ],
    );

    expect(result).toEqual({
      full_name: 'QA-20260928-agent2-Jane Customer',
      campaign: 'trusted-campaign',
    });
    expect(result).not.toHaveProperty('tenantId');
  });

  it('rejects invalid typed and choice-field values', () => {
    const fields = [
      { id: 'email', type: 'email', label: 'Email', internalName: 'email', required: true },
      {
        id: 'interest',
        type: 'dropdown',
        label: 'Interest',
        internalName: 'interest',
        options: [{ label: 'Demo', value: 'demo' }],
      },
    ];

    expect(() => service.validateSubmissionFields(fields, {
      email: 'not-an-email',
      interest: 'not-configured',
    })).toThrow('enter a valid email address');
    expect(() => service.validateSubmissionFields(fields, {
      email: 'qa-agent2@example.com',
      interest: 'not-configured',
    })).toThrow('select a valid option');
  });

  it('rejects calendar-normalized invalid dates', () => {
    expect(() => service.validateSubmissionFields([
      { id: 'start', type: 'date', label: 'Start date', internalName: 'start' },
    ], { start: '2026-02-31' })).toThrow('enter a valid date');
  });

  it('requires safe lead mappings and blocks unsupported public file fields before publish', () => {
    expect(() => service.validatePublishableFields([
      { id: 'name', type: 'text', label: 'Name', internalName: 'name', required: true, crmMapping: 'fullName' },
      { id: 'email', type: 'email', label: 'Email', internalName: 'email', required: true, crmMapping: 'email' },
    ])).toThrow('phone, company');

    expect(() => service.validatePublishableFields([
      { id: 'name', type: 'text', label: 'Name', internalName: 'name', required: true, crmMapping: 'fullName' },
      { id: 'email', type: 'email', label: 'Email', internalName: 'email', required: true, crmMapping: 'email' },
      { id: 'phone', type: 'phone', label: 'Phone', internalName: 'phone', required: true, crmMapping: 'phone' },
      { id: 'company', type: 'text', label: 'Company', internalName: 'company', required: true, crmMapping: 'companyName' },
      { id: 'attachment', type: 'file_upload', label: 'Attachment', internalName: 'attachment' },
    ])).toThrow('secure public file storage');
  });

  it('blocks publishing a mapping that can never build a lead (NEW-040)', () => {
    const base = [
      { id: 'email', type: 'email', label: 'Email', internalName: 'email', required: true, crmMapping: 'email' },
      { id: 'phone', type: 'phone', label: 'Phone', internalName: 'phone', required: true, crmMapping: 'phone' },
      { id: 'company', type: 'text', label: 'Company', internalName: 'company', required: true, crmMapping: 'companyName' },
    ];
    const dropdownName = {
      id: 'name', type: 'dropdown', label: 'Full Name', internalName: 'name', required: true, crmMapping: 'fullName',
      options: [{ label: 'Owner', value: 'owner' }, { label: 'Manager', value: 'manager' }],
    };
    expect(() => service.validatePublishableFields([dropdownName, ...base]))
      .toThrow(/"Full Name" is mapped to full name, but it is a dropdown/);

    // Choices that are full names do work, as does a plain text field.
    expect(() => service.validatePublishableFields([
      { ...dropdownName, options: [{ label: 'Sam Lee', value: 'Sam Lee' }, { label: 'Ana Ruiz', value: 'Ana Ruiz' }] },
      ...base,
    ])).not.toThrow();
    expect(() => service.validatePublishableFields([
      { id: 'name', type: 'text', label: 'Full Name', internalName: 'name', required: true, crmMapping: 'fullName' },
      ...base,
    ])).not.toThrow();

    expect(() => service.validatePublishableFields([
      { id: 'name', type: 'text', label: 'Full Name', internalName: 'name', required: true, crmMapping: 'fullName' },
      base[0],
      { id: 'phone', type: 'multi_select', label: 'Phone', internalName: 'phone', required: true, crmMapping: 'phone', options: [{ label: 'A', value: 'a' }] },
      base[2],
    ])).toThrow(/"Phone" is mapped to phone, but a multi select field can't provide phone/);

    expect(() => service.validatePublishableFields([
      { id: 'name', type: 'hidden', label: 'Name', internalName: 'name', crmMapping: 'fullName', defaultValue: 'Website' },
      ...base,
    ])).toThrow(/hidden value can't be used as full name/);
  });
});
