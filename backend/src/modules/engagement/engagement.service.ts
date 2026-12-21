import { prisma } from '../../config/database';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { activityLogger } from '../../common/services/activity-logger.service';
import { eventBus } from '../../common/events/event-bus';
import { logger } from '../../common/utils/logger';

const db = prisma as any;

function norm(value: unknown, fallback: string) {
  return String(value || fallback).trim();
}

function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function validateSequenceSteps(value: unknown): Array<{ type: 'task' | 'call'; title: string; delayDays: number }> {
  if (!Array.isArray(value) || value.length === 0 || value.length > 25) {
    throw new BadRequestError('Add between 1 and 25 follow-up steps', ErrorCodes.VALIDATION_FAILED);
  }
  return value.map((raw, index) => {
    const type = String(raw?.type || '').toLowerCase();
    const title = String(raw?.title || '').trim();
    const delayDays = Number(raw?.delayDays ?? 0);
    if ((type !== 'task' && type !== 'call') || !title || title.length > 255 || !Number.isInteger(delayDays) || delayDays < 0 || delayDays > 365) {
      throw new BadRequestError(`Step ${index + 1} needs a task or call title and a delay of 0 to 365 days. Email and wait steps are not available in this workflow.`, ErrorCodes.VALIDATION_FAILED);
    }
    return { type, title, delayDays } as { type: 'task' | 'call'; title: string; delayDays: number };
  });
}

function validateSequenceStatus(value: unknown): 'DRAFT' | 'ACTIVE' | 'PAUSED' {
  const status = String(value || 'DRAFT').toUpperCase();
  if (status !== 'DRAFT' && status !== 'ACTIVE' && status !== 'PAUSED') {
    throw new BadRequestError('Sequence status must be Draft, Active, or Paused', ErrorCodes.VALIDATION_FAILED);
  }
  return status;
}

const ENGAGEMENT_TARGETS: Record<string, {
  canonicalType: 'Lead' | 'Contact' | 'Deal' | 'Organization';
  delegate: 'lead' | 'contact' | 'project' | 'client';
  entityType: 'Lead' | 'Contact' | 'Project' | 'Client';
  relationKey: 'leadId' | 'contactId' | 'projectId' | 'clientId';
}> = {
  lead: { canonicalType: 'Lead', delegate: 'lead', entityType: 'Lead', relationKey: 'leadId' },
  contact: { canonicalType: 'Contact', delegate: 'contact', entityType: 'Contact', relationKey: 'contactId' },
  deal: { canonicalType: 'Deal', delegate: 'project', entityType: 'Project', relationKey: 'projectId' },
  project: { canonicalType: 'Deal', delegate: 'project', entityType: 'Project', relationKey: 'projectId' },
  opportunity: { canonicalType: 'Deal', delegate: 'project', entityType: 'Project', relationKey: 'projectId' },
  account: { canonicalType: 'Organization', delegate: 'client', entityType: 'Client', relationKey: 'clientId' },
  organization: { canonicalType: 'Organization', delegate: 'client', entityType: 'Client', relationKey: 'clientId' },
  company: { canonicalType: 'Organization', delegate: 'client', entityType: 'Client', relationKey: 'clientId' },
  client: { canonicalType: 'Organization', delegate: 'client', entityType: 'Client', relationKey: 'clientId' },
};

function targetDefinition(targetType: unknown) {
  const normalized = String(targetType || '').trim().toLowerCase();
  const definition = ENGAGEMENT_TARGETS[normalized];
  if (!definition) {
    throw new BadRequestError(
      `Unsupported engagement target type: ${String(targetType || 'unknown')}`,
      ErrorCodes.VALIDATION_FAILED,
    );
  }
  return definition;
}

function entityFromTarget(targetType: string, targetId: string) {
  const definition = targetDefinition(targetType);
  return {
    targetType: definition.canonicalType,
    entityType: definition.entityType,
    entityId: targetId,
    [definition.relationKey]: targetId,
  };
}

const EMAIL_TEMPLATE_VARIABLES = ['contactName', 'companyName', 'repName', 'proposalLink', 'planName'];

const DEFAULT_SALES_EMAIL_TEMPLATES = [
  {
    templateName: 'Cold Outreach - Sales CRM Demo',
    category: 'Cold Outreach',
    subject: 'Quick idea for {{companyName}}',
    body: `Hi {{contactName}},

I noticed {{companyName}} may be managing sales leads, follow-ups, proposals, and customer communication across multiple tools.

Sales CRM helps sales organizations keep sales activity in one place: leads, deals, proposals, tasks, subscriptions, and team follow-up.

Would you be open to a 15-minute demo this week to see if it fits your process?

Best,
{{repName}}`,
  },
  {
    templateName: 'Cold Outreach - Lead Tracking Pain',
    category: 'Cold Outreach',
    subject: 'Are sales leads slipping through the cracks?',
    body: `Hi {{contactName}},

Many sales teams lose revenue because leads are not followed up fast enough or deal status is not visible to the owner.

Sales CRM gives {{companyName}} a simple sales pipeline, lead tracking, reminders, proposals, and reporting built around sales operations.

Would it make sense to compare your current process with Sales CRM?

Thanks,
{{repName}}`,
  },
  {
    templateName: 'Referral Introduction',
    category: 'Cold Outreach',
    subject: 'Intro to Sales CRM for {{companyName}}',
    body: `Hi {{contactName}},

I am reaching out because Sales CRM is built for sales organizations that want a cleaner way to track leads, follow-ups, proposals, and revenue.

If {{companyName}} is looking to improve sales visibility or reduce missed follow-ups, I can show you the system in a short walkthrough.

Would tomorrow or later this week work?

Best,
{{repName}}`,
  },
  {
    templateName: 'Demo Confirmation',
    category: 'Demo Follow-up',
    subject: 'Confirmed: Sales CRM demo for {{companyName}}',
    body: `Hi {{contactName}},

Thanks for booking a Sales CRM demo.

On the call, I will show how {{companyName}} can manage leads, contacts, deals, proposals, tasks, and sales reporting in one place.

Please bring any questions about your current sales process, team workflow, or follow-up tracking.

Talk soon,
{{repName}}`,
  },
  {
    templateName: 'Demo Follow-up - Next Steps',
    category: 'Demo Follow-up',
    subject: 'Next steps after the Sales CRM demo',
    body: `Hi {{contactName}},

Thanks for taking time to review Sales CRM for {{companyName}}.

Based on our conversation, the main fit areas are lead follow-up, pipeline visibility, proposal tracking, and keeping the sales team accountable.

The next step is to confirm users, plan, and rollout timing. Would you like me to send over a proposal?

Best,
{{repName}}`,
  },
  {
    templateName: 'No-show Demo Recovery',
    category: 'Demo Follow-up',
    subject: 'Should we reschedule the Sales CRM demo?',
    body: `Hi {{contactName}},

Looks like we missed each other for the Sales CRM demo.

No problem. If improving lead tracking and sales follow-up is still a priority for {{companyName}}, I can reschedule for another time this week.

What time works better?

Thanks,
{{repName}}`,
  },
  {
    templateName: 'Proposal Sent',
    category: 'Proposal Follow-up',
    subject: 'Proposal for {{companyName}}',
    body: `Hi {{contactName}},

I sent the Sales CRM proposal for {{companyName}} here:

{{proposalLink}}

It includes the recommended {{planName}} plan, implementation details, and next steps for getting your team started.

Please reply with any questions, or we can review it together on a quick call.

Best,
{{repName}}`,
  },
  {
    templateName: 'Proposal Follow-up - 2 Days',
    category: 'Proposal Follow-up',
    subject: 'Any questions on the Sales CRM proposal?',
    body: `Hi {{contactName}},

Just checking in on the Sales CRM proposal for {{companyName}}.

Do you have any questions about pricing, setup, users, or rollout timing?

If everything looks good, I can help you move to the next step and prepare onboarding.

Best,
{{repName}}`,
  },
  {
    templateName: 'Negotiation Follow-up',
    category: 'Proposal Follow-up',
    subject: 'Finalizing Sales CRM for {{companyName}}',
    body: `Hi {{contactName}},

I wanted to follow up on the remaining items for Sales CRM.

From my side, the key next steps are confirming the {{planName}} plan, user count, billing cycle, and onboarding date.

What would you like to adjust before we finalize?

Best,
{{repName}}`,
  },
  {
    templateName: 'Renewal Reminder - 30 Days',
    category: 'Renewal',
    subject: 'Upcoming Sales CRM renewal for {{companyName}}',
    body: `Hi {{contactName}},

Your Sales CRM renewal for {{companyName}} is coming up soon.

I wanted to check in early to confirm your team is set for the next billing period and see if you need any changes to users, plan, or support.

Would you like to review the account together?

Best,
{{repName}}`,
  },
  {
    templateName: 'Renewal Value Check-in',
    category: 'Renewal',
    subject: 'How is Sales CRM working for {{companyName}}?',
    body: `Hi {{contactName}},

Before the upcoming renewal, I wanted to check how Sales CRM is working for {{companyName}}.

Are leads, tasks, proposals, and reporting giving your team the visibility you expected?

If there is anything we can improve before renewal, I am happy to help.

Best,
{{repName}}`,
  },
  {
    templateName: 'Re-engagement - Still Interested',
    category: 'Re-engagement',
    subject: 'Still considering Sales CRM?',
    body: `Hi {{contactName}},

We spoke earlier about Sales CRM for {{companyName}}, and I wanted to see if improving your sales process is still on the table.

If timing was not right before, we can restart with a short demo or updated proposal.

Should I keep this open or close the loop for now?

Best,
{{repName}}`,
  },
];

export class EngagementService {
  private initialized = false;

  private async requireEmployee(tenantId: string, employeeId: string, label: string): Promise<void> {
    const employee = await db.employee.findFirst({
      where: { id: employeeId, tenantId },
      select: { id: true },
    });
    if (!employee) {
      throw new BadRequestError(`${label} does not belong to this tenant`, ErrorCodes.RESOURCE_NOT_FOUND);
    }
  }

  private async validateTargetOwnership(tenantId: string, targetType: unknown, targetId: unknown) {
    const id = String(targetId || '').trim();
    if (!id) throw new BadRequestError('Engagement target is required', ErrorCodes.VALIDATION_FAILED);

    const definition = targetDefinition(targetType);
    const entity = await db[definition.delegate].findFirst({
      where: { id, tenantId },
      select: { id: true },
    });
    if (!entity) {
      throw new BadRequestError(
        `Linked ${definition.canonicalType.toLowerCase()} does not belong to this tenant`,
        ErrorCodes.RESOURCE_NOT_FOUND,
      );
    }

    return entityFromTarget(definition.canonicalType, id);
  }

  private resolveAliasedId(data: Record<string, any>, primary: string, alias: string, label: string) {
    const primaryValue = data[primary] || null;
    const aliasValue = data[alias] || null;
    if (primaryValue && aliasValue && primaryValue !== aliasValue) {
      throw new BadRequestError(`Conflicting ${label} identifiers were provided`, ErrorCodes.VALIDATION_FAILED);
    }
    return primaryValue || aliasValue;
  }

  private async validateCallRelationships(
    tenantId: string,
    data: Record<string, any>,
    actorEmployeeId?: string,
  ) {
    const projectId = this.resolveAliasedId(data, 'projectId', 'dealId', 'deal');
    const clientId = this.resolveAliasedId(data, 'clientId', 'accountId', 'organization');
    const relations = {
      leadId: data.leadId || null,
      contactId: data.contactId || null,
      projectId,
      clientId,
    };

    const checks: Array<Promise<unknown>> = [];
    if (relations.leadId) checks.push(this.validateTargetOwnership(tenantId, 'Lead', relations.leadId));
    if (relations.contactId) checks.push(this.validateTargetOwnership(tenantId, 'Contact', relations.contactId));
    if (relations.projectId) checks.push(this.validateTargetOwnership(tenantId, 'Deal', relations.projectId));
    if (relations.clientId) checks.push(this.validateTargetOwnership(tenantId, 'Organization', relations.clientId));

    const callerId = data.callerId || actorEmployeeId || null;
    if (callerId) checks.push(this.requireEmployee(tenantId, callerId, 'Call owner'));
    await Promise.all(checks);

    return { ...relations, callerId };
  }

  private extractMeetingAttendees(data: Record<string, any>) {
    const employeeIds: string[] = [];
    const emails: string[] = Array.isArray(data.attendeeEmails)
      ? data.attendeeEmails.map((value: unknown) => String(value || '').trim()).filter(Boolean)
      : [];
    const values = [
      ...(Array.isArray(data.attendeeIds) ? data.attendeeIds : []),
      ...(Array.isArray(data.attendees) ? data.attendees : []),
    ];

    for (const value of values) {
      if (typeof value === 'string') {
        const normalized = value.trim();
        if (!normalized) continue;
        if (normalized.includes('@')) emails.push(normalized);
        else employeeIds.push(normalized);
        continue;
      }

      if (value && typeof value === 'object') {
        const employeeId = String(value.employeeId || value.id || '').trim();
        const email = String(value.email || '').trim();
        if (employeeId) employeeIds.push(employeeId);
        if (email) emails.push(email);
      }
    }

    return {
      employeeIds: [...new Set(employeeIds)],
      emails: [...new Set(emails.map((email) => email.toLowerCase()))],
    };
  }

  initializeAutomation() {
    if (this.initialized) return;
    this.initialized = true;

    eventBus.on('lead.created', async (event) => {
      await this.autoEnrollColdSequence(event.tenantId, 'Lead', event.leadId, event.ownerId);
    }, 'engagement.lead-cold-sequence');

    eventBus.on('lead.statusChanged', async (event) => {
      if (String(event.newStatus).toUpperCase() === 'QUALIFIED') {
        await this.autoEnrollProposalSequence(event.tenantId, 'Lead', event.leadId);
      }
    }, 'engagement.lead-qualified-sequence');

    eventBus.on('proposal.sent', async (event: any) => {
      const quote = event.quoteId
        ? await prisma.quote.findFirst({ where: { id: event.quoteId, tenantId: event.tenantId }, select: { status: true } })
        : null;
      if (!quote || !['SENT', 'VIEWED'].includes(quote.status)) return;
      if (event.leadId) {
        await this.autoEnrollProposalSequence(event.tenantId, 'Lead', event.leadId);
      }
    }, 'engagement.proposal-sent-sequence');

    eventBus.on('proposal.accepted', async (event) => {
      await this.stopSequencesForTarget(event.tenantId, 'Lead', event.leadId, 'proposal accepted');
    }, 'engagement.proposal-accepted-stop-sequence');

    eventBus.on('deal.won', async (event: any) => {
      if (event.projectId) await this.stopSequencesForTarget(event.tenantId, 'Deal', event.projectId, 'deal won');
    }, 'engagement.deal-won-stop-sequence');

    eventBus.on('payment.received', async (event: any) => {
      if (event.clientId) await this.logActivity(event.tenantId, 'Client', event.clientId, 'Payment received', event.paidByUserId, { invoiceId: event.invoiceId, amount: event.amount });
    }, 'engagement.payment-activity');
  }

  private async ensureDefaultEmailTemplates(tenantId: string) {
    const existing = await db.emailTemplate.findMany({
      where: { tenantId },
      select: { templateName: true, category: true },
    });
    const existingNames = new Set(existing.map((template: any) => String(template.templateName).toLowerCase()));
    const missing = DEFAULT_SALES_EMAIL_TEMPLATES.filter((template) => !existingNames.has(template.templateName.toLowerCase()));

    if (!missing.length) return;

    await db.emailTemplate.createMany({
      data: missing.map((template) => ({
        tenantId,
        templateName: template.templateName,
        subject: template.subject,
        body: template.body,
        category: template.category,
        variables: EMAIL_TEMPLATE_VARIABLES,
        isActive: true,
      })),
      skipDuplicates: true,
    });
  }

  async listTemplates(tenantId: string, query: Record<string, any> = {}) {
    await this.ensureDefaultEmailTemplates(tenantId);
    return db.emailTemplate.findMany({ where: { tenantId, ...(query.active === 'true' ? { isActive: true } : {}), ...(query.category ? { category: query.category } : {}) }, orderBy: { updatedAt: 'desc' } });
  }

  async createTemplate(tenantId: string, data: Record<string, any>, userId?: string) {
    const templateName = String(data.templateName || '').trim();
    const subject = String(data.subject || '').trim();
    const body = String(data.body || '').trim();
    if (!templateName || !subject || !body) throw new BadRequestError('Email template requires a name, subject, and body', ErrorCodes.VALIDATION_FAILED);
    if (templateName.length > 200 || subject.length > 300 || body.length > 100000) throw new BadRequestError('Email template content is too long', ErrorCodes.VALIDATION_FAILED);
    const template = await db.emailTemplate.create({
      data: {
        tenantId,
        templateName,
        subject,
        body,
        category: norm(data.category, 'Cold Outreach'),
        variables: EMAIL_TEMPLATE_VARIABLES,
        isActive: data.isActive !== false,
      },
    });
    await this.logActivity(tenantId, 'EmailTemplate', template.id, `Email template "${template.templateName}" created`, userId);
    return template;
  }

  async updateTemplate(id: string, tenantId: string, data: Record<string, any>, userId?: string) {
    const existing = await db.emailTemplate.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundError('Email template not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const templateName = data.templateName !== undefined ? String(data.templateName).trim() : undefined;
    const subject = data.subject !== undefined ? String(data.subject).trim() : undefined;
    const body = data.body !== undefined ? String(data.body).trim() : undefined;
    if (templateName === '' || subject === '' || body === '') throw new BadRequestError('Email template requires a name, subject, and body', ErrorCodes.VALIDATION_FAILED);
    if ((templateName?.length || 0) > 200 || (subject?.length || 0) > 300 || (body?.length || 0) > 100000) throw new BadRequestError('Email template content is too long', ErrorCodes.VALIDATION_FAILED);
    if (data.isActive !== undefined && typeof data.isActive !== 'boolean') throw new BadRequestError('Active status must be true or false', ErrorCodes.VALIDATION_FAILED);
    const template = await db.emailTemplate.update({
      where: { id },
      data: {
        ...(templateName !== undefined && { templateName }),
        ...(subject !== undefined && { subject }),
        ...(body !== undefined && { body }),
        ...(data.category !== undefined && { category: norm(data.category, 'Cold Outreach') }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
      },
    });
    await this.logActivity(tenantId, 'EmailTemplate', id, `Email template "${template.templateName}" updated`, userId);
    return template;
  }

  async listSequences(tenantId: string) {
    return db.salesSequence.findMany({
      where: { tenantId },
      include: { enrollments: { where: { tenantId } } },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async createSequence(tenantId: string, data: Record<string, any>, userId?: string) {
    const targetType = targetDefinition(norm(data.targetType, 'Lead')).canonicalType;
    const steps = validateSequenceSteps(data.steps);
    const status = validateSequenceStatus(data.status);
    if (data.ownerId) await this.requireEmployee(tenantId, data.ownerId, 'Sequence owner');
    const sequence = await db.salesSequence.create({
      data: {
        tenantId,
        sequenceName: norm(data.sequenceName, 'Untitled Sequence'),
        targetType,
        status,
        steps,
        ownerId: data.ownerId || null,
        startDate: data.startDate ? new Date(data.startDate) : null,
        stopCondition: norm(data.stopCondition, 'reply received'),
      },
    });
    await this.logActivity(tenantId, 'SalesSequence', sequence.id, `Sequence "${sequence.sequenceName}" created`, userId);
    return sequence;
  }

  async updateSequence(id: string, tenantId: string, data: Record<string, any>, userId?: string) {
    const existing = await db.salesSequence.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundError('Sequence not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const steps = data.steps !== undefined ? validateSequenceSteps(data.steps) : undefined;
    const status = data.status !== undefined ? validateSequenceStatus(data.status) : undefined;
    if (data.ownerId) await this.requireEmployee(tenantId, data.ownerId, 'Sequence owner');
    if (existing.status === 'ACTIVE' && (status === 'PAUSED' || status === 'DRAFT')) {
      await this.stopSequence(id, tenantId, { reason: `sequence ${status.toLowerCase()}` }, userId);
    }
    const updateData = {
      ...(data.sequenceName !== undefined ? { sequenceName: norm(data.sequenceName, existing.sequenceName) } : {}),
      ...(data.targetType !== undefined ? { targetType: targetDefinition(data.targetType).canonicalType } : {}),
      ...(status !== undefined ? { status } : {}),
      ...(steps !== undefined ? { steps } : {}),
      ...(data.ownerId !== undefined ? { ownerId: data.ownerId || null } : {}),
      ...(data.startDate !== undefined ? { startDate: data.startDate ? new Date(data.startDate) : null } : {}),
      ...(data.stopCondition !== undefined ? { stopCondition: norm(data.stopCondition, existing.stopCondition) } : {}),
    };
    await db.salesSequence.updateMany({ where: { id, tenantId }, data: updateData });
    const sequence = await db.salesSequence.findFirst({ where: { id, tenantId } });
    await this.logActivity(tenantId, 'SalesSequence', id, `Sequence "${sequence.sequenceName}" updated`, userId);
    return sequence;
  }

  async startSequence(id: string, tenantId: string, data: Record<string, any>, userId?: string) {
    const sequence = await db.salesSequence.findFirst({ where: { id, tenantId } });
    if (!sequence) throw new NotFoundError('Sequence not found', ErrorCodes.RESOURCE_NOT_FOUND);
    if (sequence.status !== 'ACTIVE') throw new BadRequestError('Activate the sequence before enrolling a record', ErrorCodes.VALIDATION_FAILED);
    const steps = validateSequenceSteps(sequence.steps);
    const targetType = norm(data.targetType, sequence.targetType);
    if (targetDefinition(targetType).canonicalType !== sequence.targetType) {
      throw new BadRequestError('This sequence is configured for a different CRM record type', ErrorCodes.VALIDATION_FAILED);
    }
    const targetId = data.targetId;
    if (!targetId) throw new BadRequestError('Sequence target is required', ErrorCodes.VALIDATION_FAILED);
    const target = await this.validateTargetOwnership(tenantId, targetType, targetId);
    if (sequence.ownerId) await this.requireEmployee(tenantId, sequence.ownerId, 'Sequence owner');
    const enrollment = await db.salesSequenceEnrollment.upsert({
      where: { tenantId_sequenceId_targetType_targetId: { tenantId, sequenceId: id, targetType: target.targetType, targetId } },
      update: { status: 'ACTIVE', stoppedAt: null, stopReason: null },
      create: { tenantId, sequenceId: id, targetType: target.targetType, targetId, status: 'ACTIVE' },
    });
    await db.salesSequence.updateMany({ where: { id, tenantId }, data: { status: 'ACTIVE', startDate: sequence.startDate || new Date() } });
    await this.createSequenceTasks(tenantId, sequence, enrollment, steps);
    await this.logActivity(tenantId, target.entityType, targetId, `Started sequence "${sequence.sequenceName}"`, userId, { sequenceId: id });
    return enrollment;
  }

  async stopSequence(id: string, tenantId: string, data: Record<string, any>, userId?: string) {
    const sequence = await db.salesSequence.findFirst({ where: { id, tenantId }, select: { id: true } });
    if (!sequence) throw new NotFoundError('Sequence not found', ErrorCodes.RESOURCE_NOT_FOUND);

    if ((data.targetType && !data.targetId) || (!data.targetType && data.targetId)) {
      throw new BadRequestError('Both targetType and targetId are required to stop a target enrollment', ErrorCodes.VALIDATION_FAILED);
    }
    const target = data.targetType && data.targetId
      ? await this.validateTargetOwnership(tenantId, data.targetType, data.targetId)
      : null;
    const affected = await db.salesSequenceEnrollment.findMany({
      where: { tenantId, sequenceId: id, status: 'ACTIVE', ...(target ? { targetType: target.targetType, targetId: data.targetId } : {}) },
      select: { id: true },
    });
    const updated = await db.salesSequenceEnrollment.updateMany({
      where: { tenantId, sequenceId: id, status: 'ACTIVE', ...(target ? { targetType: target.targetType, targetId: data.targetId } : {}) },
      data: { status: 'STOPPED', stoppedAt: new Date(), stopReason: data.reason || 'manual stop' },
    });
    for (const enrollment of affected) {
      await prisma.task.updateMany({
        where: { tenantId, referenceDoctype: 'SalesEngagement', referenceDocname: { startsWith: `sequence:${enrollment.id}:` }, status: { in: ['TODO', 'PENDING', 'IN_PROGRESS'] } },
        data: { status: 'CANCELLED' },
      });
    }
    await this.logActivity(tenantId, 'SalesSequence', id, 'Sequence stopped', userId, {
      targetType: target?.targetType,
      targetId: data.targetId,
      count: updated.count,
    });
    return updated;
  }

  async listCalls(tenantId: string, query: Record<string, any> = {}) {
    return db.salesCall.findMany({ where: { tenantId, ...(query.leadId ? { leadId: query.leadId } : {}), ...(query.clientId ? { clientId: query.clientId } : {}), ...(query.projectId ? { projectId: query.projectId } : {}) }, orderBy: { createdAt: 'desc' }, take: Number(query.limit || 300) });
  }

  async logCall(tenantId: string, data: Record<string, any>, userId?: string, actorEmployeeId?: string) {
    if (!data.outcome) throw new BadRequestError('Call outcome is required', ErrorCodes.VALIDATION_FAILED);
    const relations = await this.validateCallRelationships(tenantId, data, actorEmployeeId);
    const call = await db.salesCall.create({
      data: {
        tenantId,
        ...relations,
        direction: norm(data.direction, 'Outbound'),
        outcome: data.outcome,
        duration: data.duration ? Number(data.duration) : null,
        callNotes: data.callNotes || data.notes || null,
        nextAction: data.nextAction || null,
        followUpDate: data.followUpDate ? new Date(data.followUpDate) : null,
      },
    });
    // The call is saved at this point. Side effects (activity log, follow-up task, calendar
    // reminder) must not turn a saved call into an error: the user would retry and log the call
    // twice. Report a failed follow-up as a warning on the saved call instead.
    let followUpWarning: string | null = null;
    try {
      await this.logRelatedActivity(tenantId, call, `Call logged: ${call.outcome}`, userId, { callId: call.id });
    } catch (error) {
      logger.error('Call logged, but its activity entry failed', { tenantId, callId: call.id, error });
    }
    if (call.outcome === 'Callback Requested' && call.followUpDate) {
      try {
        await this.ensureFollowUpTask(tenantId, { leadId: call.leadId, clientId: call.clientId, projectId: call.projectId, ownerId: call.callerId, title: call.nextAction || 'Callback requested', key: `callback:${call.id}`, dueDate: call.followUpDate, priority: 'HIGH' });
        await this.scheduleReminder(tenantId, call, actorEmployeeId);
      } catch (error) {
        logger.error('Call logged, but its follow-up task or reminder failed', { tenantId, callId: call.id, error });
        followUpWarning = 'The call was saved, but its follow-up reminder could not be created. Add the callback to your calendar or tasks yourself.';
      }
    }
    return { ...call, followUpWarning };
  }

  async updateCall(id: string, tenantId: string, data: Record<string, any>, userId?: string) {
    const existing = await db.salesCall.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundError('Call not found', ErrorCodes.RESOURCE_NOT_FOUND);
    if (data.outcome === '') throw new BadRequestError('Call outcome is required', ErrorCodes.VALIDATION_FAILED);
    const relationKeys = ['leadId', 'contactId', 'projectId', 'dealId', 'clientId', 'accountId', 'callerId'];
    const hasRelationshipUpdate = relationKeys.some((key) => data[key] !== undefined);
    const relationships = hasRelationshipUpdate
      ? await this.validateCallRelationships(tenantId, {
          leadId: data.leadId !== undefined ? data.leadId : existing.leadId,
          contactId: data.contactId !== undefined ? data.contactId : existing.contactId,
          projectId: data.projectId !== undefined || data.dealId !== undefined
            ? this.resolveAliasedId(data, 'projectId', 'dealId', 'deal')
            : existing.projectId,
          clientId: data.clientId !== undefined || data.accountId !== undefined
            ? this.resolveAliasedId(data, 'clientId', 'accountId', 'organization')
            : existing.clientId,
          callerId: data.callerId !== undefined ? data.callerId : existing.callerId,
        })
      : {};
    const updateData = {
      ...(data.direction !== undefined ? { direction: norm(data.direction, existing.direction) } : {}),
      ...(data.outcome !== undefined ? { outcome: data.outcome } : {}),
      ...(data.duration !== undefined ? { duration: data.duration === null || data.duration === '' ? null : Number(data.duration) } : {}),
      ...(data.callNotes !== undefined || data.notes !== undefined ? { callNotes: data.callNotes ?? data.notes ?? null } : {}),
      ...(data.nextAction !== undefined ? { nextAction: data.nextAction || null } : {}),
      ...(data.followUpDate !== undefined ? { followUpDate: data.followUpDate ? new Date(data.followUpDate) : null } : {}),
      ...relationships,
    };
    await db.salesCall.updateMany({ where: { id, tenantId }, data: updateData });
    const call = await db.salesCall.findFirst({ where: { id, tenantId } });
    await this.logRelatedActivity(tenantId, call, `Call updated: ${call.outcome}`, userId, { callId: call.id }, 'UPDATE');
    return call;
  }

  async deleteCall(id: string, tenantId: string, userId?: string) {
    const existing = await db.salesCall.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundError('Call not found', ErrorCodes.RESOURCE_NOT_FOUND);

    await db.salesCall.deleteMany({ where: { id, tenantId } });
    await this.logRelatedActivity(
      tenantId,
      existing,
      `Call deleted: ${existing.outcome}`,
      userId,
      { callId: existing.id },
      'DELETE',
    );
  }

  async scheduleMeeting(tenantId: string, data: Record<string, any>, userId?: string, actorEmployeeId?: string) {
    if (!data.startTime && !data.dateTime) throw new BadRequestError('Meeting date/time is required', ErrorCodes.VALIDATION_FAILED);
    const attendees = this.extractMeetingAttendees(data);
    if (!attendees.employeeIds.length && !attendees.emails.length) {
      throw new BadRequestError('Meeting attendees are required', ErrorCodes.VALIDATION_FAILED);
    }

    const ownerId = data.ownerId || actorEmployeeId || null;
    const projectId = this.resolveAliasedId(data, 'projectId', 'dealId', 'deal');
    const clientId = this.resolveAliasedId(data, 'clientId', 'accountId', 'organization');
    const checks: Array<Promise<unknown>> = [];
    if (ownerId) checks.push(this.requireEmployee(tenantId, ownerId, 'Meeting owner'));
    if (data.leadId) checks.push(this.validateTargetOwnership(tenantId, 'Lead', data.leadId));
    if (data.contactId) checks.push(this.validateTargetOwnership(tenantId, 'Contact', data.contactId));
    if (projectId) checks.push(this.validateTargetOwnership(tenantId, 'Deal', projectId));
    if (clientId) checks.push(this.validateTargetOwnership(tenantId, 'Organization', clientId));
    if (attendees.employeeIds.length) {
      checks.push((async () => {
        const tenantEmployees = await db.employee.findMany({
          where: { tenantId, id: { in: attendees.employeeIds } },
          select: { id: true },
        });
        if (tenantEmployees.length !== attendees.employeeIds.length) {
          throw new BadRequestError('One or more meeting attendees do not belong to this tenant', ErrorCodes.RESOURCE_NOT_FOUND);
        }
      })());
    }
    await Promise.all(checks);

    const start = new Date(data.startTime || data.dateTime);
    const end = data.endTime ? new Date(data.endTime) : new Date(start.getTime() + 60 * 60 * 1000);
    const meeting = await prisma.calendarEvent.create({
      data: {
        tenantId,
        title: data.title || `${data.meetingType || 'Demo'} meeting`,
        description: data.description || data.meetingNotes || null,
        eventType: 'MEETING',
        status: 'SCHEDULED',
        startTime: start,
        endTime: end,
        timezone: data.timezone || 'UTC',
        category: data.meetingType || 'Demo',
        notes: data.meetingNotes || null,
        createdById: ownerId,
        clientId,
        leadId: data.leadId || null,
        referenceDoctype: 'SalesEngagement',
        referenceDocname: projectId || data.contactId || data.leadId || clientId || null,
        ...(attendees.employeeIds.length ? {
          attendees: {
            create: attendees.employeeIds.map((employeeId) => ({ tenantId, employeeId })),
          },
        } : {}),
      } as any,
    });
    await this.logActivity(tenantId, 'CalendarEvent', meeting.id, `Meeting scheduled: ${meeting.title}`, userId, {
      meetingType: data.meetingType,
      projectId,
      attendeeEmails: attendees.emails,
    });
    return meeting;
  }

  async completeMeeting(id: string, tenantId: string, data: Record<string, any>, userId?: string) {
    const existing = await prisma.calendarEvent.findFirst({ where: { id, tenantId, eventType: 'MEETING' }, select: { id: true } });
    if (!existing) throw new NotFoundError('Meeting not found', ErrorCodes.RESOURCE_NOT_FOUND);
    const meeting = await prisma.calendarEvent.update({
      where: { id_tenantId: { id, tenantId } },
      data: { status: data.status || 'COMPLETED', notes: [data.meetingNotes, data.outcome, data.nextAction].filter(Boolean).join('\n\n') },
    });
    if (data.nextAction) {
      await this.ensureFollowUpTask(tenantId, { leadId: (meeting as any).leadId, clientId: (meeting as any).clientId, ownerId: (meeting as any).createdById, title: data.nextAction, key: `meeting-next:${meeting.id}`, priority: 'HIGH' });
    }
    await this.logActivity(tenantId, 'CalendarEvent', meeting.id, `Meeting completed: ${meeting.title}`, userId, { outcome: data.outcome, nextAction: data.nextAction });
    return meeting;
  }

  async logNote(tenantId: string, data: Record<string, any>, userId?: string) {
    const targetType = norm(data.targetType, data.projectId || data.dealId ? 'Deal' : data.leadId ? 'Lead' : data.clientId ? 'Account' : 'Contact');
    const targetId = data.targetId || data.projectId || data.dealId || data.leadId || data.clientId || data.contactId;
    if (!targetId || !data.note) throw new BadRequestError('Note target and content are required', ErrorCodes.VALIDATION_FAILED);
    const target = await this.validateTargetOwnership(tenantId, targetType, targetId);
    if (target.projectId) {
      await prisma.projectNote.create({ data: { tenantId, projectId: target.projectId, content: data.note, title: data.title || 'Sales note', createdById: userId || null } as any }).catch(() => null);
    }
    await this.logActivity(tenantId, target.entityType, target.entityId, data.title || 'Sales note added', userId, { note: data.note });
    return { success: true, targetType, targetId };
  }

  async stopSequencesForTarget(tenantId: string, targetType: string, targetId: string, reason: string) {
    const target = await this.validateTargetOwnership(tenantId, targetType, targetId);
    const affected = await db.salesSequenceEnrollment.findMany({
      where: { tenantId, targetType: target.targetType, targetId, status: 'ACTIVE' },
      select: { id: true },
    });
    const result = await db.salesSequenceEnrollment.updateMany({
      where: { tenantId, targetType: target.targetType, targetId, status: 'ACTIVE' },
      data: { status: 'STOPPED', stoppedAt: new Date(), stopReason: reason },
    });
    for (const enrollment of affected) {
      await prisma.task.updateMany({
        where: { tenantId, referenceDoctype: 'SalesEngagement', referenceDocname: { startsWith: `sequence:${enrollment.id}:` }, status: { in: ['TODO', 'PENDING', 'IN_PROGRESS'] } },
        data: { status: 'CANCELLED' },
      });
    }
    return result;
  }

  private async autoEnrollColdSequence(tenantId: string, targetType: string, targetId: string, ownerId?: string) {
    const sequence = await db.salesSequence.findFirst({ where: { tenantId, targetType, status: 'ACTIVE', sequenceName: { contains: 'Cold', mode: 'insensitive' } } });
    if (sequence) await this.startSequence(sequence.id, tenantId, { targetType, targetId }, ownerId);
  }

  private async autoEnrollProposalSequence(tenantId: string, targetType: string, targetId: string) {
    const sequence = await db.salesSequence.findFirst({ where: { tenantId, targetType, status: 'ACTIVE', sequenceName: { contains: 'Proposal', mode: 'insensitive' } } });
    if (sequence) await this.startSequence(sequence.id, tenantId, { targetType, targetId });
  }

  private async createSequenceTasks(tenantId: string, sequence: any, enrollment: any, steps: ReturnType<typeof validateSequenceSteps>) {
    const target = entityFromTarget(enrollment.targetType, enrollment.targetId);
    let elapsedDays = 0;
    for (const [index, step] of steps.entries()) {
      elapsedDays += step.delayDays;
      await this.ensureFollowUpTask(tenantId, {
        ...target,
        ownerId: sequence.ownerId,
        title: step.type === 'call' ? `Call: ${step.title}` : step.title,
        key: `sequence:${enrollment.id}:${index}`,
        dueDate: addDays(enrollment.startedAt || new Date(), elapsedDays),
        priority: 'MEDIUM',
      });
    }
  }

  private async ensureFollowUpTask(tenantId: string, input: Record<string, any>) {
    const referenceDocname = input.key;
    const existing = await prisma.task.findFirst({ where: { tenantId, referenceDoctype: 'SalesEngagement', referenceDocname } });
    if (existing) {
      if (existing.status === 'CANCELLED') {
        await prisma.task.updateMany({ where: { id: existing.id, tenantId, status: 'CANCELLED' }, data: { status: 'TODO', dueDate: input.dueDate || addDays(new Date(), input.days ?? 1) } });
      }
      return existing;
    }
    return prisma.task.create({
      data: {
        tenantId,
        title: input.title,
        description: input.description || null,
        status: 'TODO',
        priority: input.priority || 'MEDIUM',
        dueDate: input.dueDate || addDays(new Date(), input.days ?? 1),
        assignedToId: input.ownerId || null,
        leadId: input.leadId || null,
        clientId: input.clientId || null,
        projectId: input.projectId || null,
        referenceDoctype: 'SalesEngagement',
        referenceDocname,
      } as any,
    });
  }

  // createdById points at Employee, not User: passing the login user id here made every
  // callback reminder fail with "Related record not found".
  private async scheduleReminder(tenantId: string, call: any, actorEmployeeId?: string) {
    const existing = await prisma.calendarEvent.findFirst({ where: { tenantId, referenceDoctype: 'SalesEngagement', referenceDocname: `callback:${call.id}` } });
    if (existing) return existing;
    return prisma.calendarEvent.create({
      data: { tenantId, title: call.nextAction || 'Callback reminder', eventType: 'REMINDER', status: 'SCHEDULED', startTime: call.followUpDate, endTime: addDays(call.followUpDate, 0), timezone: 'UTC', createdById: actorEmployeeId || call.callerId || null, clientId: call.clientId || null, leadId: call.leadId || null, referenceDoctype: 'SalesEngagement', referenceDocname: `callback:${call.id}` } as any,
    });
  }

  private async logRelatedActivity(
    tenantId: string,
    call: any,
    description: string,
    userId?: string,
    metadata?: Record<string, any>,
    action: 'CREATE' | 'UPDATE' | 'DELETE' = 'CREATE',
  ) {
    const targets = [
      call.leadId ? ['Lead', call.leadId] : null,
      call.contactId ? ['Contact', call.contactId] : null,
      call.clientId ? ['Client', call.clientId] : null,
      call.projectId ? ['Project', call.projectId] : null,
    ].filter(Boolean) as string[][];
    for (const [entityType, entityId] of targets.length ? targets : [['SalesCall', call.id]]) {
      await this.logActivity(tenantId, entityType, entityId, description, userId, metadata, action);
    }
  }

  private async logActivity(
    tenantId: string,
    entityType: string,
    entityId: string,
    description: string,
    userId?: string,
    metadata?: Record<string, any>,
    action: 'CREATE' | 'UPDATE' | 'DELETE' = 'CREATE',
  ) {
    await activityLogger.log({ tenantId, entityType, entityId, action, module: 'sales-engagement', description, userId, metadata });
  }
}

export const engagementService = new EngagementService();
