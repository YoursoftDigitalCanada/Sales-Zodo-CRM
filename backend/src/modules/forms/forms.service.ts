import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { slugify } from '../../common/utils/slugify';
import { leadsService } from '../leads/leads.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import { logger } from '../../common/utils/logger';
import { tenantMailerService } from '../../common/services/tenant-mailer.service';
import { config } from '../../config';
import { CreateFormDto, FORM_CRM_MAPPINGS, FormBuilderFieldDto, FormQueryDto, SubmissionQueryDto, toFormResponse, toSubmissionResponse, UpdateFormDto } from './forms.dto';
import { formsRepository } from './forms.repository';
import {
  getTenantLeadCaptureState,
  tenantCanCaptureLeads,
} from '../lead-sources/tenant-lead-capture-access';

const HONEYPOT_VERDICT = 'HONEYPOT';
const RATE_LIMIT_VERDICT = 'RATE_LIMITED';
const CAPTCHA_VERDICT = 'CAPTCHA_FAILED';
const OK_VERDICT = 'OK';
const PUBLIC_ORIGIN = process.env.FRONTEND_URL || process.env.APP_URL || 'https://sales.zodo.ca';
const API_ORIGIN = process.env.API_BASE_URL || 'https://salesapi.zodo.ca';

type TrackingInput = Record<string, unknown>;
type LeadIdentityMapping = 'fullName' | 'firstName' | 'lastName' | 'email' | 'phone' | 'companyName';
const LEAD_IDENTITY_LABELS: Record<LeadIdentityMapping, string> = {
  fullName: 'full name',
  firstName: 'first name',
  lastName: 'last name',
  email: 'email',
  phone: 'phone',
  companyName: 'company',
};

export class FormsService {
  async create(tenantId: string, data: CreateFormDto, employeeId?: string) {
    await this.validateLeadSource(tenantId, data.leadSourceId);
    const slug = await this.uniqueSlug(tenantId, data.name);
    const form = await formsRepository.create(tenantId, {
      ...data,
      slug,
      publicId: this.createPublicId(data.name),
      createdById: employeeId || null,
      fields: this.normalizeFields(data.fields || this.defaultFields()),
    });
    await this.log(tenantId, employeeId, 'CREATE', form.id, `Created form "${form.name}"`);
    return toFormResponse(form);
  }

  async getMany(tenantId: string, query: FormQueryDto) {
    const result = await formsRepository.findMany(tenantId, query);
    return {
      data: result.data.map(toFormResponse),
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: Math.ceil(result.total / result.limit),
      },
    };
  }

  async getById(tenantId: string, id: string) {
    const form = await formsRepository.findById(id, tenantId);
    if (!form) throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return toFormResponse(form);
  }

  async update(tenantId: string, id: string, data: UpdateFormDto, employeeId?: string) {
    const existing = await formsRepository.findById(id, tenantId);
    if (!existing) throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    await this.validateLeadSource(tenantId, data.leadSourceId);

    const updateData: Record<string, unknown> = {};
    for (const key of [
      'name', 'description', 'leadSourceId', 'thankYouMessage', 'redirectUrl', 'settings',
      'spamProtection', 'notificationEmails', 'assignmentRules', 'duplicateHandling',
      'submissionLimit',
    ]) {
      if ((data as any)[key] !== undefined) updateData[key] = (data as any)[key];
    }
    if (data.fields !== undefined) updateData.fields = this.normalizeFields(data.fields);
    // A live form must stay able to create leads: check its new fields the way publish does.
    if (existing.status === 'PUBLISHED' && data.fields !== undefined) {
      this.validatePublishableFields(updateData.fields as FormBuilderFieldDto[]);
    }
    if (data.name && data.name !== existing.name) updateData.slug = await this.uniqueSlug(tenantId, data.name, id);

    const form = await formsRepository.update(id, tenantId, updateData as any);
    await this.log(tenantId, employeeId, 'UPDATE', form.id, `Updated form "${form.name}"`);
    return toFormResponse(form);
  }

  async duplicate(tenantId: string, id: string, employeeId?: string) {
    const existing = await formsRepository.findById(id, tenantId);
    if (!existing) throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return this.create(tenantId, {
      name: `${existing.name} Copy`,
      description: existing.description,
      leadSourceId: existing.leadSourceId,
      thankYouMessage: existing.thankYouMessage,
      redirectUrl: existing.redirectUrl,
      fields: existing.fields as any,
      settings: existing.settings as any,
      spamProtection: existing.spamProtection as any,
      notificationEmails: existing.notificationEmails as any,
      assignmentRules: existing.assignmentRules as any,
      duplicateHandling: existing.duplicateHandling,
      submissionLimit: existing.submissionLimit,
    }, employeeId);
  }

  async publish(tenantId: string, id: string, employeeId?: string) {
    const existing = await formsRepository.findById(id, tenantId);
    if (!existing) throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    if (!Array.isArray(existing.fields) || !existing.fields.length) {
      throw new BadRequestError('Add at least one form field before publishing.', ErrorCodes.VALIDATION_FAILED);
    }
    this.validatePublishableFields(this.normalizeFields(existing.fields as any));
    const form = await formsRepository.update(id, tenantId, { status: 'PUBLISHED' } as any);
    await this.log(tenantId, employeeId, 'UPDATE', form.id, `Published form "${form.name}"`);
    return toFormResponse(form);
  }

  async archive(tenantId: string, id: string, employeeId?: string) {
    const form = await formsRepository.update(id, tenantId, { status: 'ARCHIVED', archivedAt: new Date() } as any);
    await this.log(tenantId, employeeId, 'UPDATE', form.id, `Archived form "${form.name}"`);
    return toFormResponse(form);
  }

  async delete(tenantId: string, id: string, employeeId?: string) {
    const existing = await formsRepository.findById(id, tenantId);
    if (!existing) throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    await formsRepository.softDelete(id, tenantId);
    await this.log(tenantId, employeeId, 'DELETE', id, `Deleted form "${existing.name}"`);
  }

  async publicForm(publicId: string) {
    const form = await this.getPublicFormRecord(publicId);
    return this.toPublicForm(form);
  }

  async recordView(publicId: string) {
    const form = await this.getPublicFormRecord(publicId);
    const updated = await prisma.formBuilderForm.update({
      where: { id_tenantId: { id: form.id, tenantId: form.tenantId } },
      data: { viewCount: { increment: 1 } },
    });
    return { viewCount: updated.viewCount };
  }

  async submitPublic(
    publicId: string,
    input: { data: Record<string, unknown>; tracking?: TrackingInput; honeypot?: string; captchaToken?: string },
    meta: { ip?: string; userAgent?: string; referrerUrl?: string; landingPageUrl?: string }
  ) {
    const form = await this.getPublicFormRecord(publicId);
    const fields = this.normalizeFields((form.fields || []) as any);
    const submittedData = this.sanitizeSubmittedData(input.data || {}, fields);
    const tracking = this.normalizeTracking(input.tracking || {}, meta);
    const ipAddressHash = meta.ip ? this.hashIp(meta.ip) : null;

    if (input.honeypot) {
      return this.createSpamSubmission(form, submittedData, tracking, meta, ipAddressHash, HONEYPOT_VERDICT);
    }
    const captcha = await this.verifyCaptcha(form.spamProtection, input.captchaToken, meta.ip);
    if (!captcha.accepted) {
      return this.createSpamSubmission(
        form,
        submittedData,
        tracking,
        meta,
        ipAddressHash,
        CAPTCHA_VERDICT,
        captcha.spamScore
      );
    }
    if (await this.isRateLimited(form.id, ipAddressHash)) {
      await this.createSpamSubmission(
        form,
        submittedData,
        tracking,
        meta,
        ipAddressHash,
        RATE_LIMIT_VERDICT
      );
      throw new ForbiddenError('Too many submissions. Please try again later.', ErrorCodes.AUTH_OTP_RATE_LIMITED);
    }
    this.validateSubmissionFields(fields, submittedData);

    const { mappedLeadData, unmappedData } = this.mapSubmission(fields, submittedData);
    const submission = await prisma.formBuilderSubmission.create({
      data: {
        tenantId: form.tenantId,
        formId: form.id,
        submittedData: submittedData as Prisma.InputJsonValue,
        mappedLeadData: mappedLeadData as Prisma.InputJsonValue,
        unmappedData: unmappedData as Prisma.InputJsonValue,
        tracking: tracking as Prisma.InputJsonValue,
        spamScore: new Prisma.Decimal(0),
        spamVerdict: OK_VERDICT,
        ipAddressHash,
        userAgent: meta.userAgent || null,
        referrerUrl: meta.referrerUrl || this.asString(tracking.referrerUrl) || null,
        landingPageUrl: meta.landingPageUrl || this.asString(tracking.landingPageUrl) || null,
      },
    });

    let leadResult: { status: 'LEAD_CREATED' | 'DUPLICATE'; leadId: string };
    try {
      leadResult = await this.createLeadFromSubmission(form, submission.id, mappedLeadData, unmappedData, tracking);
    } catch (error) {
      try {
        await prisma.formBuilderSubmission.update({
          where: { id: submission.id },
          data: { status: 'FAILED' },
        });
      } catch (recoveryError) {
        logger.error('[Forms] Failed to mark submission as failed', {
          formId: form.id,
          submissionId: submission.id,
          error: recoveryError instanceof Error ? recoveryError.message : String(recoveryError),
        });
      }
      try {
        await this.updateCounters(form.id, form.tenantId);
      } catch (recoveryError) {
        logger.error('[Forms] Failed to refresh counters after submission failure', {
          formId: form.id,
          submissionId: submission.id,
          error: recoveryError instanceof Error ? recoveryError.message : String(recoveryError),
        });
      }
      throw error;
    }
    const updatedSubmission = await prisma.formBuilderSubmission.update({
      where: { id: submission.id },
      data: {
        leadId: leadResult.leadId,
        status: leadResult.status,
      },
      include: { lead: { select: { id: true, firstName: true, lastName: true, email: true, phone: true, companyName: true } } },
    });

    await this.updateCounters(form.id, form.tenantId);
    this.sendNotifications(form, updatedSubmission).catch((error) => {
      logger.warn('[Forms] Notification delivery failed', { formId: form.id, error: error?.message });
    });

    return {
      success: true,
      status: 'RECEIVED' as const,
      thankYouMessage: form.thankYouMessage,
      redirectUrl: form.redirectUrl,
    };
  }

  async listSubmissions(tenantId: string, formId: string, query: SubmissionQueryDto) {
    await this.assertForm(tenantId, formId);
    const result = await formsRepository.listSubmissions(formId, tenantId, query);
    return {
      data: result.data.map(toSubmissionResponse),
      pagination: {
        page: result.page,
        limit: result.limit,
        total: result.total,
        totalPages: Math.ceil(result.total / result.limit),
      },
    };
  }

  async getSubmission(tenantId: string, formId: string, submissionId: string) {
    const submission = await formsRepository.findSubmission(formId, submissionId, tenantId);
    if (!submission) throw new NotFoundError('Submission not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return toSubmissionResponse(submission);
  }

  async deleteSubmission(tenantId: string, formId: string, submissionId: string) {
    await this.assertForm(tenantId, formId);
    const submission = await formsRepository.findSubmission(formId, submissionId, tenantId);
    if (!submission) throw new NotFoundError('Submission not found', ErrorCodes.RESOURCE_NOT_FOUND);
    await prisma.formBuilderSubmission.update({
      where: { id: submissionId },
      data: { status: 'DELETED', deletedAt: new Date() },
    });
    await this.updateCounters(formId, tenantId);
  }

  async analytics(tenantId: string, formId: string) {
    const form = await this.assertForm(tenantId, formId);
    const [byStatus, recent] = await Promise.all([
      prisma.formBuilderSubmission.groupBy({
        by: ['status'],
        where: { tenantId, formId, deletedAt: null },
        _count: true,
      }),
      prisma.formBuilderSubmission.findMany({
        where: { tenantId, formId, deletedAt: null },
        orderBy: { submittedAt: 'desc' },
        take: 10,
        include: { lead: { select: { id: true, firstName: true, lastName: true, email: true } } },
      }),
    ]);
    return {
      form: toFormResponse(form),
      byStatus: byStatus.map((item) => ({ status: item.status, count: item._count })),
      recent: recent.map(toSubmissionResponse),
    };
  }

  async summary(tenantId: string) {
    const [forms, submissions, topForms] = await Promise.all([
      prisma.formBuilderForm.count({ where: { tenantId, deletedAt: null } }),
      prisma.formBuilderSubmission.count({ where: { tenantId, deletedAt: null } }),
      prisma.formBuilderForm.findMany({
        where: { tenantId, deletedAt: null },
        orderBy: [{ submissionCount: 'desc' }, { viewCount: 'desc' }],
        take: 5,
      }),
    ]);
    return {
      forms,
      submissions,
      topForms: topForms.map(toFormResponse),
    };
  }

  async exportCsv(tenantId: string, formId: string) {
    await this.assertForm(tenantId, formId);
    const submissions = await prisma.formBuilderSubmission.findMany({
      where: { tenantId, formId, deletedAt: null },
      include: { lead: { select: { id: true, firstName: true, lastName: true, email: true, phone: true } } },
      orderBy: { submittedAt: 'desc' },
    });
    const headers = ['Submission ID', 'Submitted At', 'Status', 'Lead ID', 'Lead Name', 'Email', 'Phone', 'Submitted Data'];
    const rows = submissions.map((submission) => [
      submission.id,
      submission.submittedAt.toISOString(),
      submission.status,
      submission.leadId || '',
      submission.lead ? `${submission.lead.firstName} ${submission.lead.lastName}`.trim() : '',
      submission.lead?.email || '',
      submission.lead?.phone || '',
      JSON.stringify(submission.submittedData || {}),
    ]);
    return [headers, ...rows].map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(',')).join('\n');
  }

  embedJs(publicId: string) {
    const formUrl = `${PUBLIC_ORIGIN.replace(/\/$/, '')}/forms/${encodeURIComponent(publicId)}`;
    return `(function(){var s=document.currentScript;var c=document.createElement('iframe');c.src=${JSON.stringify(formUrl)};c.style.width='100%';c.style.border='0';c.style.minHeight='620px';c.loading='lazy';c.title='Lead capture form';(s&&s.parentNode?s.parentNode:document.body).insertBefore(c,s? s.nextSibling:null);})();`;
  }

  private async validateLeadSource(tenantId: string, leadSourceId?: string | null) {
    if (!leadSourceId) return;
    const exists = await prisma.leadSource.findFirst({ where: { id: leadSourceId, tenantId }, select: { id: true } });
    if (!exists) throw new BadRequestError('Lead source not found', ErrorCodes.RESOURCE_NOT_FOUND);
  }

  private async assertForm(tenantId: string, formId: string) {
    const form = await formsRepository.findById(formId, tenantId);
    if (!form) throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    return form;
  }

  private async getPublicFormRecord(publicId: string) {
    const form = await formsRepository.findByPublicId(publicId);
    if (!form || form.deletedAt || form.status !== 'PUBLISHED') {
      throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    const tenant = await getTenantLeadCaptureState(form.tenantId);
    if (!tenantCanCaptureLeads(tenant)) {
      // Keep public form existence and tenant state private.
      throw new NotFoundError('Form not found', ErrorCodes.RESOURCE_NOT_FOUND);
    }
    if (form.submissionLimit !== null && form.submissionCount >= form.submissionLimit) {
      throw new ForbiddenError('This form is no longer accepting submissions.', ErrorCodes.TENANT_ACCESS_DENIED);
    }
    return form;
  }

  private toPublicForm(form: any) {
    const settings = form.settings && typeof form.settings === 'object' && !Array.isArray(form.settings)
      ? form.settings as Record<string, unknown>
      : {};
    const submitButtonText = this.asString(settings.submitButtonText).slice(0, 80);
    const theme = this.asString(settings.theme).toUpperCase();

    return {
      publicId: form.publicId,
      name: form.name,
      description: form.description,
      thankYouMessage: form.thankYouMessage,
      redirectUrl: form.redirectUrl,
      fields: this.normalizeFields((form.fields || []) as FormBuilderFieldDto[])
        .filter((field) => field.type !== 'hidden')
        .map((field) => ({
          id: field.id,
          type: field.type,
          label: field.label,
          internalName: field.internalName,
          placeholder: field.placeholder,
          helpText: field.helpText,
          required: field.required,
          validationRules: field.validationRules,
          width: field.width,
          options: field.options,
        })),
      settings: {
        ...(submitButtonText ? { submitButtonText } : {}),
        ...(['LIGHT', 'DARK', 'AUTO'].includes(theme) ? { theme } : {}),
      },
    };
  }

  private normalizeFields(fields: FormBuilderFieldDto[]) {
    return fields
      .map((field, index) => ({
        id: field.id || crypto.randomUUID(),
        type: field.type,
        label: field.label,
        internalName: field.internalName,
        placeholder: field.placeholder || null,
        helpText: field.helpText || null,
        required: Boolean(field.required),
        defaultValue: field.defaultValue,
        validationRules: field.validationRules || {},
        width: field.width || 'FULL',
        options: Array.isArray(field.options) ? field.options : [],
        crmMapping: field.crmMapping && FORM_CRM_MAPPINGS.includes(field.crmMapping as any) ? field.crmMapping : null,
        customFieldId: field.customFieldId || null,
        order: field.order ?? index,
      }))
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0));
  }

  private defaultFields(): FormBuilderFieldDto[] {
    return [
      { id: 'full-name', type: 'text', label: 'Full Name', internalName: 'full_name', required: true, crmMapping: 'fullName', width: 'FULL', order: 0 },
      { id: 'email', type: 'email', label: 'Email', internalName: 'email', required: true, crmMapping: 'email', width: 'HALF', order: 1 },
      { id: 'phone', type: 'phone', label: 'Phone', internalName: 'phone', required: true, crmMapping: 'phone', width: 'HALF', order: 2 },
      { id: 'company', type: 'text', label: 'Company', internalName: 'company', required: true, crmMapping: 'companyName', width: 'FULL', order: 3 },
      { id: 'message', type: 'textarea', label: 'Message', internalName: 'message', required: false, crmMapping: 'notes', width: 'FULL', order: 4 },
    ];
  }

  private sanitizeSubmittedData(input: Record<string, unknown>, fields: FormBuilderFieldDto[]) {
    const output: Record<string, unknown> = {};
    for (const field of fields) {
      if (['section_heading', 'divider'].includes(field.type)) continue;
      const value = field.type === 'hidden'
        ? field.defaultValue
        : input[field.internalName] ?? input[field.id];
      if (value === undefined) continue;

      if (typeof value === 'string') output[field.internalName] = value.slice(0, 5000);
      else if (Array.isArray(value)) {
        output[field.internalName] = value
          .slice(0, 100)
          .map((item) => String(item ?? '').slice(0, 500));
      } else if (typeof value === 'number' || typeof value === 'boolean' || value === null) {
        output[field.internalName] = value;
      } else {
        output[field.internalName] = String(value ?? '').slice(0, 5000);
      }
    }
    return output;
  }

  private validateRequiredFields(fields: FormBuilderFieldDto[], data: Record<string, unknown>) {
    // File upload can't be filled in on the public form (no public file storage), so it is never
    // counted as missing; otherwise a required upload field would block every submission.
    const missing = fields
      .filter((field) => field.required && !['section_heading', 'divider', 'file_upload'].includes(field.type))
      .filter((field) => {
        const value = data[field.internalName] ?? data[field.id];
        return value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);
      })
      .map((field) => field.label);
    if (missing.length) {
      throw new BadRequestError(`Missing required fields: ${missing.join(', ')}`, ErrorCodes.VALIDATION_FAILED);
    }
  }

  private validatePublishableFields(fields: FormBuilderFieldDto[]) {
    const interactiveFields = fields.filter((field) => !['section_heading', 'divider'].includes(field.type));
    if (interactiveFields.some((field) => field.type === 'file_upload')) {
      throw new BadRequestError(
        'File upload fields cannot be published until secure public file storage is configured.',
        ErrorCodes.VALIDATION_FAILED
      );
    }

    const mappedFields = (mapping: string) => interactiveFields.filter((field) => (
      field.crmMapping === mapping
      && (field.required || (field.type === 'hidden' && this.hasValue(field.defaultValue)))
    ));
    const mappedWithValue = (mapping: string) => mappedFields(mapping).length > 0;
    const hasName = mappedWithValue('fullName')
      || (mappedWithValue('firstName') && mappedWithValue('lastName'));
    const missingMappings = [
      ...(!hasName ? ['full name (or first and last name)'] : []),
      ...(!mappedWithValue('email') ? ['email'] : []),
      ...(!mappedWithValue('phone') ? ['phone'] : []),
      ...(!mappedWithValue('companyName') ? ['company'] : []),
    ];
    if (missingMappings.length) {
      throw new BadRequestError(
        `Before publishing, add required CRM mappings for: ${missingMappings.join(', ')}.`,
        ErrorCodes.VALIDATION_FAILED
      );
    }

    // A mapping can exist and still never build a lead (NEW-040): e.g. Full Name on a dropdown whose
    // choices are single words, or a multi-select. Check each mapped field the way
    // createLeadFromSubmission will read it, so the form fails here instead of on every submission.
    const firstUsable = (mapping: LeadIdentityMapping) => {
      const candidates = mappedFields(mapping);
      const problems = candidates.map((field) => this.leadMappingProblem(field, mapping));
      return { usable: problems.some((problem) => problem === null), problem: problems.find(Boolean) || null };
    };
    const fullName = firstUsable('fullName');
    const firstName = firstUsable('firstName');
    const lastName = firstUsable('lastName');
    const unusable: string[] = [];
    if (!fullName.usable && !(firstName.usable && lastName.usable)) {
      const nameProblem = fullName.problem || firstName.problem || lastName.problem;
      if (nameProblem) unusable.push(nameProblem);
    }
    for (const mapping of ['email', 'phone', 'companyName'] as const) {
      const result = firstUsable(mapping);
      if (!result.usable && result.problem) unusable.push(result.problem);
    }
    if (unusable.length) {
      throw new BadRequestError(
        `Form mapping can't create a lead: ${unusable.join(' ')} Map a text field (or an email or phone field) instead.`,
        ErrorCodes.VALIDATION_FAILED
      );
    }

    for (const field of interactiveFields) {
      if (!['dropdown', 'radio', 'checkbox_group', 'multi_select'].includes(field.type)) continue;
      const values = (field.options || []).map((option) => this.asString(option.value).toLowerCase()).filter(Boolean);
      if (!values.length || new Set(values).size !== values.length) {
        throw new BadRequestError(
          `Field "${field.label}" must have unique, non-empty choices before publishing.`,
          ErrorCodes.VALIDATION_FAILED
        );
      }
    }
  }

  /**
   * Why a field mapped to a lead identity column can't supply it, or null when it can.
   * Uses the same reading as createLeadFromSubmission (asString + extractNames).
   */
  private leadMappingProblem(field: FormBuilderFieldDto, mapping: LeadIdentityMapping): string | null {
    const label = field.label?.trim() || field.internalName;
    const what = LEAD_IDENTITY_LABELS[mapping];
    const valueWorks = (raw: unknown) => {
      const value = this.asString(raw);
      if (!value) return false;
      if (mapping === 'fullName') {
        const names = this.extractNames({ fullName: value });
        return Boolean(names.firstName && names.lastName);
      }
      if (mapping === 'email') return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
      if (mapping === 'phone') {
        const digits = value.replace(/\D/g, '');
        return digits.length >= 7 && digits.length <= 15;
      }
      return true;
    };

    if (field.type === 'hidden') {
      return valueWorks(field.defaultValue)
        ? null
        : `"${label}" is mapped to ${what}, but its hidden value can't be used as ${what}.`;
    }
    if (['dropdown', 'radio'].includes(field.type)) {
      const options = field.options || [];
      return options.length && options.every((option) => valueWorks(option.value))
        ? null
        : `"${label}" is mapped to ${what}, but it is a ${field.type} and its choices aren't each a valid ${what}${mapping === 'fullName' ? ' (first and last name)' : ''}.`;
    }
    const allowed: readonly string[] = mapping === 'email'
      ? ['email', 'text']
      : mapping === 'phone'
        ? ['phone', 'text']
        : ['text', 'textarea'];
    return allowed.includes(field.type)
      ? null
      : `"${label}" is mapped to ${what}, but a ${field.type.replace(/_/g, ' ')} field can't provide ${what}.`;
  }

  private validateSubmissionFields(fields: FormBuilderFieldDto[], data: Record<string, unknown>) {
    this.validateRequiredFields(fields, data);

    for (const field of fields) {
      if (['section_heading', 'divider'].includes(field.type)) continue;
      const value = data[field.internalName];
      if (!this.hasValue(value)) continue;

      const fail = (message: string): never => {
        throw new BadRequestError(`${field.label}: ${message}`, ErrorCodes.VALIDATION_FAILED);
      };
      const rules = field.validationRules && typeof field.validationRules === 'object'
        ? field.validationRules
        : {};

      if (['dropdown', 'radio'].includes(field.type)) {
        const allowed = new Set((field.options || []).map((option) => option.value));
        if (typeof value !== 'string' || !allowed.has(value)) fail('select a valid option');
        continue;
      }

      if (['checkbox_group', 'multi_select'].includes(field.type)) {
        const allowed = new Set((field.options || []).map((option) => option.value));
        if (!Array.isArray(value) || value.some((item) => typeof item !== 'string' || !allowed.has(item))) {
          fail('contains an invalid option');
        }
        continue;
      }

      if (field.type === 'number') {
        const parsed = typeof value === 'number' ? value : Number(value);
        if (!Number.isFinite(parsed)) fail('enter a valid number');
        if (typeof rules.min === 'number' && parsed < rules.min) fail(`must be at least ${rules.min}`);
        if (typeof rules.max === 'number' && parsed > rules.max) fail(`must be at most ${rules.max}`);
        data[field.internalName] = parsed;
        continue;
      }

      const stringValue = this.asString(value);
      if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(stringValue)) {
        fail('enter a valid email address');
      }
      if (field.type === 'phone') {
        const digits = stringValue.replace(/\D/g, '');
        if (digits.length < 7 || digits.length > 15 || !/^[+()\-\s.\d]+$/.test(stringValue)) {
          fail('enter a valid phone number');
        }
      }
      if (field.type === 'url') {
        try {
          const parsed = new URL(stringValue);
          if (!['http:', 'https:'].includes(parsed.protocol)) fail('enter a valid HTTP or HTTPS URL');
        } catch {
          fail('enter a valid HTTP or HTTPS URL');
        }
      }
      if (field.type === 'date') {
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(stringValue);
        const date = match ? new Date(`${stringValue}T00:00:00.000Z`) : null;
        if (
          !match
          || !date
          || !Number.isFinite(date.getTime())
          || date.getUTCFullYear() !== Number(match[1])
          || date.getUTCMonth() + 1 !== Number(match[2])
          || date.getUTCDate() !== Number(match[3])
        ) {
          fail('enter a valid date');
        }
      }
      if (field.type === 'time' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(stringValue)) {
        fail('enter a valid time');
      }

      if (typeof rules.minLength === 'number' && stringValue.length < rules.minLength) {
        fail(`must be at least ${rules.minLength} characters`);
      }
      const maxLength = typeof rules.maxLength === 'number'
        ? Math.min(Math.max(Math.floor(rules.maxLength), 1), 5000)
        : 5000;
      if (stringValue.length > maxLength) fail(`must be at most ${maxLength} characters`);
    }
  }

  private hasValue(value: unknown) {
    return value !== undefined
      && value !== null
      && value !== ''
      && (!Array.isArray(value) || value.length > 0);
  }

  private mapSubmission(fields: FormBuilderFieldDto[], data: Record<string, unknown>) {
    const mappedLeadData: Record<string, unknown> = {};
    const unmappedData: Record<string, unknown> = {};
    for (const field of fields) {
      if (['section_heading', 'divider'].includes(field.type)) continue;
      const value = data[field.internalName] ?? data[field.id] ?? field.defaultValue;
      if (value === undefined || value === null || value === '') continue;
      if (field.crmMapping) mappedLeadData[field.crmMapping] = value;
      else unmappedData[field.internalName] = value;
    }
    return { mappedLeadData, unmappedData };
  }

  private async createLeadFromSubmission(form: any, submissionId: string, mapped: Record<string, unknown>, unmapped: Record<string, unknown>, tracking: Record<string, unknown>) {
    const duplicate = await this.findDuplicateLead(form.tenantId, mapped);
    if (duplicate) {
      if (form.duplicateHandling === 'IGNORE') return { status: 'DUPLICATE' as const, leadId: duplicate.id };
      if (form.duplicateHandling === 'UPDATE_EXISTING') {
        const notes = [duplicate.notes, this.buildSubmissionNote(submissionId, mapped, unmapped)].filter(Boolean).join('\n\n');
        await prisma.lead.update({
          where: { id_tenantId: { id: duplicate.id, tenantId: form.tenantId } },
          data: { notes },
        });
        return { status: 'DUPLICATE' as const, leadId: duplicate.id };
      }
      if (form.duplicateHandling === 'FLAG_DUPLICATE') {
        mapped.notes = [mapped.notes, `Potential duplicate of lead ${duplicate.leadNumber || duplicate.id}`].filter(Boolean).join('\n');
      }
    }

    const names = this.extractNames(mapped);
    const email = this.asString(mapped.email);
    const phone = this.asString(mapped.phone);
    const companyName = this.asString(mapped.companyName);
    if (!names.firstName || !names.lastName || !email || !phone || !companyName) {
      throw new BadRequestError(
        'Form mapping must provide first name, last name, email, phone, and company before a lead can be created.',
        ErrorCodes.VALIDATION_FAILED
      );
    }
    const createPayload: any = {
      firstName: names.firstName,
      lastName: names.lastName,
      email,
      phone,
      companyName,
      website: this.asString(mapped.website) || undefined,
      location: this.asString(mapped.address) || undefined,
      notes: this.buildSubmissionNote(submissionId, mapped, unmapped),
      potentialValue: this.toNumber(mapped.potentialValue) ?? undefined,
      leadSourceId: form.leadSourceId || undefined,
      leadSourceUTM: this.asString(tracking.utm_source) || form.name,
      leadCampaignUTM: this.asString(tracking.utm_campaign) || undefined,
      leadMediumUTM: this.asString(tracking.utm_medium) || undefined,
      landingPageURL: this.asString(tracking.landingPageUrl) || undefined,
    };
    const lead = await leadsService.create(form.tenantId, createPayload, undefined, undefined, { skipDuplicateCheck: true });
    if (duplicate && form.duplicateHandling === 'FLAG_DUPLICATE') {
      await prisma.lead.update({
        where: { id_tenantId: { id: lead.id, tenantId: form.tenantId } },
        data: {
          duplicateOfLeadId: duplicate.id,
          closureReason: `Potential duplicate of lead ${duplicate.leadNumber || duplicate.id}`,
        },
      });
      return { status: 'DUPLICATE' as const, leadId: lead.id };
    }
    return { status: 'LEAD_CREATED' as const, leadId: lead.id };
  }

  private async findDuplicateLead(tenantId: string, mapped: Record<string, unknown>) {
    const email = this.asString(mapped.email).toLowerCase();
    const phone = this.normalizePhone(mapped.phone);
    if (!email && !phone) return null;
    const candidates = await prisma.lead.findMany({
      where: {
        tenantId,
        status: { not: 'DUPLICATE' },
        OR: [
          ...(email ? [{ email: { equals: email, mode: 'insensitive' as const } }] : []),
          ...(phone ? [{ phone: { not: null } }] : []),
        ],
      },
      select: { id: true, leadNumber: true, notes: true, email: true, phone: true },
      take: 50,
    });
    return candidates.find((candidate: any) => (
      (email && this.asString(candidate.email).toLowerCase() === email)
      || (phone && this.normalizePhone(candidate.phone) === phone)
    )) || null;
  }

  private extractNames(mapped: Record<string, unknown>) {
    const fullName = this.asString(mapped.fullName);
    let firstName = this.asString(mapped.firstName);
    let lastName = this.asString(mapped.lastName);
    if ((!firstName || !lastName) && fullName) {
      const [first, ...rest] = fullName.split(/\s+/).filter(Boolean);
      firstName ||= first;
      lastName ||= rest.join(' ');
    }
    return { firstName, lastName };
  }

  private buildSubmissionNote(submissionId: string, mapped: Record<string, unknown>, unmapped: Record<string, unknown>) {
    return [
      this.asString(mapped.notes),
      `Form submission ID: ${submissionId}`,
      Object.keys(unmapped).length ? `Additional form data: ${JSON.stringify(unmapped)}` : null,
    ].filter(Boolean).join('\n');
  }

  private async createSpamSubmission(
    form: any,
    data: Record<string, unknown>,
    tracking: Record<string, unknown>,
    meta: any,
    ipAddressHash: string | null,
    verdict: string,
    spamScore: number = 100
  ) {
    const submission = await prisma.formBuilderSubmission.create({
      data: {
        tenantId: form.tenantId,
        formId: form.id,
        status: 'FAILED',
        submittedData: data as Prisma.InputJsonValue,
        tracking: tracking as Prisma.InputJsonValue,
        spamScore: new Prisma.Decimal(Math.max(0, Math.min(100, spamScore)).toFixed(2)),
        spamVerdict: verdict,
        ipAddressHash,
        userAgent: meta.userAgent || null,
        referrerUrl: meta.referrerUrl || null,
        landingPageUrl: meta.landingPageUrl || null,
      },
    });
    await this.updateCounters(form.id, form.tenantId);
    return { success: false, status: submission.status, message: 'Submission rejected.' };
  }

  private async isRateLimited(formId: string, ipAddressHash: string | null) {
    if (!ipAddressHash) return false;
    const recent = await prisma.formBuilderSubmission.count({
      where: {
        formId,
        ipAddressHash,
        createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
      },
    });
    return recent >= 5;
  }

  private async verifyCaptcha(
    value: unknown,
    token: string | undefined,
    remoteIp?: string
  ): Promise<{ accepted: boolean; spamScore: number }> {
    const settings = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    const configuredProvider = this.asString(settings.provider || settings.captchaProvider).toLowerCase();
    const provider = configuredProvider
      || (settings.turnstileEnabled === true ? 'turnstile' : '')
      || (settings.recaptchaEnabled === true ? 'recaptcha' : '');
    const enabled = settings.enabled === true
      || settings.captchaEnabled === true
      || settings.turnstileEnabled === true
      || settings.recaptchaEnabled === true;

    if (!enabled || !provider) {
      return { accepted: true, spamScore: 0 };
    }

    const isTurnstile = provider === 'turnstile' || provider === 'cloudflare_turnstile';
    const isRecaptcha = provider === 'recaptcha' || provider === 'google_recaptcha';
    const secret = isTurnstile
      ? config.spamProtection.turnstileSecretKey
      : isRecaptcha
        ? config.spamProtection.recaptchaSecretKey
        : undefined;

    // A form cannot accidentally enable a provider whose server-side secret is
    // not configured. This keeps existing forms operational until deployment
    // configuration is complete.
    if (!secret) {
      return { accepted: true, spamScore: 0 };
    }
    if (!token) {
      return { accepted: false, spamScore: 100 };
    }

    const endpoint = isTurnstile
      ? 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
      : 'https://www.google.com/recaptcha/api/siteverify';
    const body = new URLSearchParams({ secret, response: token });
    if (remoteIp) body.set('remoteip', remoteIp);

    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) {
        return { accepted: false, spamScore: 100 };
      }
      const result = await response.json() as { success?: boolean; score?: number };
      const providerScore = typeof result.score === 'number' ? result.score : result.success ? 1 : 0;
      const minimumScore = typeof settings.minimumScore === 'number'
        ? Math.max(0, Math.min(1, settings.minimumScore))
        : 0.5;
      return {
        accepted: result.success === true && (isTurnstile || providerScore >= minimumScore),
        spamScore: (1 - providerScore) * 100,
      };
    } catch (error) {
      logger.warn('[Forms] Captcha verification failed', {
        provider,
        error: error instanceof Error ? error.message : String(error),
      });
      return { accepted: false, spamScore: 100 };
    }
  }

  private normalizeTracking(input: TrackingInput, meta: any) {
    return {
      utm_source: this.asString(input.utm_source),
      utm_medium: this.asString(input.utm_medium),
      utm_campaign: this.asString(input.utm_campaign),
      utm_term: this.asString(input.utm_term),
      utm_content: this.asString(input.utm_content),
      referrerUrl: meta.referrerUrl || this.asString(input.referrerUrl),
      landingPageUrl: meta.landingPageUrl || this.asString(input.landingPageUrl),
      submittedAt: new Date().toISOString(),
    };
  }

  private hashIp(ip: string) {
    return crypto.createHmac('sha256', config.settings.encryptionKey).update(ip).digest('hex');
  }

  private async updateCounters(formId: string, tenantId: string) {
    const [total, form] = await Promise.all([
      prisma.formBuilderSubmission.count({
        where: {
          formId,
          tenantId,
          deletedAt: null,
          status: { in: ['RECEIVED', 'LEAD_CREATED', 'DUPLICATE'] },
        },
      }),
      prisma.formBuilderForm.findFirst({ where: { id: formId, tenantId }, select: { viewCount: true } }),
    ]);
    const conversionRate = form?.viewCount ? (total / form.viewCount) * 100 : 0;
    await prisma.formBuilderForm.update({
      where: { id_tenantId: { id: formId, tenantId } },
      data: {
        submissionCount: total,
        conversionRate: new Prisma.Decimal(conversionRate.toFixed(4)),
      },
    });
  }

  private async uniqueSlug(tenantId: string, name: string, excludeId?: string) {
    const base = slugify(name) || 'form';
    let slug = base;
    let suffix = 1;
    while (await prisma.formBuilderForm.findFirst({ where: { tenantId, slug, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } })) {
      suffix += 1;
      slug = `${base}-${suffix}`;
    }
    return slug;
  }

  private createPublicId(name: string) {
    return `${slugify(name) || 'form'}-${crypto.randomBytes(6).toString('hex')}`;
  }

  private async sendNotifications(form: any, submission: any) {
    const emails: string[] = Array.isArray(form.notificationEmails)
      ? Array.from(new Set<string>((form.notificationEmails as unknown[]).filter(
          (email: unknown): email is string => typeof email === 'string'
        )))
      : [];
    if (!emails.length) return;

    const leadName = submission.lead
      ? `${submission.lead.firstName || ''} ${submission.lead.lastName || ''}`.trim()
      : 'New lead';
    const subject = `New form submission: ${form.name}`;
    const html = `
      <div style="font-family:Arial,sans-serif;max-width:640px;margin:0 auto;color:#0f172a">
        <h2>${this.escapeHtml(subject)}</h2>
        <p>A new submission was received and processed by your Sales CRM.</p>
        <table style="width:100%;border-collapse:collapse">
          <tr><td style="padding:8px 0;color:#64748b">Lead</td><td style="padding:8px 0">${this.escapeHtml(leadName)}</td></tr>
          <tr><td style="padding:8px 0;color:#64748b">Email</td><td style="padding:8px 0">${this.escapeHtml(submission.lead?.email || 'Not provided')}</td></tr>
          <tr><td style="padding:8px 0;color:#64748b">Phone</td><td style="padding:8px 0">${this.escapeHtml(submission.lead?.phone || 'Not provided')}</td></tr>
          <tr><td style="padding:8px 0;color:#64748b">Status</td><td style="padding:8px 0">${this.escapeHtml(submission.status)}</td></tr>
          <tr><td style="padding:8px 0;color:#64748b">Submission ID</td><td style="padding:8px 0">${this.escapeHtml(submission.id)}</td></tr>
        </table>
      </div>`;

    const deliveries = await Promise.allSettled(emails.map((email) => tenantMailerService.sendTenantEmail({
      tenantId: form.tenantId,
      useSystemSender: true,
      to: email,
      subject,
      html,
      text: `${subject}\nLead: ${leadName}\nStatus: ${submission.status}\nSubmission ID: ${submission.id}`,
      relatedEntityType: 'FormBuilderSubmission',
      relatedEntityId: submission.id,
    })));

    const failed = deliveries.filter((result) => (
      result.status === 'rejected' || (result.status === 'fulfilled' && !result.value.sent)
    )).length;
    if (failed > 0) {
      logger.warn('[Forms] Submission notification delivery incomplete', {
        formId: form.id,
        submissionId: submission.id,
        failed,
        recipients: emails.length,
      });
    }
  }

  private escapeHtml(value: unknown): string {
    return String(value ?? '').replace(/[&<>'"]/g, (character) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;',
    })[character] || character);
  }

  private async log(tenantId: string, employeeId: string | undefined, action: string, entityId: string, description: string) {
    try {
      await activityLogger.log({
        tenantId,
        userId: employeeId,
        action,
        module: 'forms',
        entityType: 'FormBuilderForm',
        entityId,
        description,
      } as any);
    } catch (error) {
      logger.warn('[Forms] Activity log write failed', {
        tenantId,
        action,
        entityId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private asString(value: unknown): string {
    return typeof value === 'string' ? value.trim() : value === null || value === undefined ? '' : String(value).trim();
  }

  private toNumber(value: unknown): number | undefined {
    if (value === null || value === undefined || value === '') return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }

  private normalizePhone(value: unknown): string {
    const digits = this.asString(value).replace(/\D/g, '');
    return digits.length >= 10 ? digits.slice(-10) : digits;
  }
}

export const formsService = new FormsService();
