import { config } from '../../config';
import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { logger } from '../../common/utils/logger';
import type { CreateLeadDto, UpdateLeadDto } from '@contracts/lead';
import { leadsService } from '../leads/leads.service';
import type { DemoLeadSyncInput } from './demo-leads.validators';

const interestLabels: Record<string, string> = {
  roofing: 'Roofing CRM',
  sales: 'Sales CRM',
  recruiter: 'Recruiter CRM',
  'not-sure': 'Help me choose',
};

const roleLabels: Record<string, string> = {
  'owner-founder': 'Owner / Founder',
  sales: 'Sales',
  operations: 'Operations',
  'office-admin': 'Office / Administration',
  other: 'Other',
};

const sourceLabels: Record<string, string> = {
  google: 'Google',
  social: 'Social media',
  referral: 'Referral',
  event: 'Industry event',
  partner: 'Partner',
  other: 'Other',
};

const markerStart = (requestId: string): string => `[ZODO_DEMO_REQUEST:${requestId}:START]`;
const markerEnd = (requestId: string): string => `[ZODO_DEMO_REQUEST:${requestId}:END]`;

function formatMeetingTime(input: DemoLeadSyncInput): string {
  if (!input.scheduledStart) return 'Not scheduled yet';

  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: input.timezone,
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(input.scheduledStart));
  } catch {
    return input.scheduledStart;
  }
}

function buildNotesBlock(input: DemoLeadSyncInput): string {
  return [
    markerStart(input.requestId),
    'Source: ZODO website demo request',
    `CRM requested: ${interestLabels[input.crmInterest] || input.crmInterest}`,
    `Role: ${roleLabels[input.role] || input.role}`,
    `Team size: ${input.teamSize}`,
    `How they heard about ZODO: ${sourceLabels[input.source || ''] || input.source || 'Not provided'}`,
    `Meeting: ${formatMeetingTime(input)}`,
    `Meeting location: ${input.meetingLocation || 'Online video call - meeting link follows by email'}`,
    `SMS updates: ${input.smsConsent ? 'Opted in' : 'Not requested'}`,
    `WhatsApp updates: ${input.whatsappConsent ? 'Opted in' : 'Not requested'}`,
    `Marketing updates: ${input.marketingConsent ? 'Opted in' : 'Not requested'}`,
    input.notes ? `Requested topics: ${input.notes}` : 'Requested topics: Not provided',
    markerEnd(input.requestId),
  ].join('\n');
}

function mergeNotes(existingNotes: string | null | undefined, input: DemoLeadSyncInput): string {
  const block = buildNotesBlock(input);
  if (!existingNotes?.trim()) return block;

  const startMarker = markerStart(input.requestId);
  const endMarker = markerEnd(input.requestId);
  const start = existingNotes.indexOf(startMarker);
  const end = existingNotes.indexOf(endMarker, start + startMarker.length);
  if (start >= 0 && end >= start) {
    return `${existingNotes.slice(0, start)}${block}${existingNotes.slice(end + endMarker.length)}`.trim();
  }

  return `${existingNotes.trim()}\n\n${block}`;
}

function leadData(input: DemoLeadSyncInput, assignedToId: string, notes: string): CreateLeadDto {
  const interest = interestLabels[input.crmInterest] || input.crmInterest;
  return {
    firstName: input.firstName,
    lastName: input.lastName,
    email: input.email,
    phone: input.phone || '',
    mobileNo: input.phone || undefined,
    organization: input.companyName,
    companyName: input.companyName,
    jobTitle: roleLabels[input.role] || input.role,
    companySize: input.teamSize,
    useCase: input.notes || `Interested in a ${interest} demo.`,
    productInterest: interest,
    leadType: 'Inbound',
    buyingIntent: input.scheduledStart ? 'High' : 'Medium',
    purchaseTimeline: input.scheduledStart ? 'Demo scheduled' : 'Evaluating',
    status: 'NEW',
    temperature: input.scheduledStart ? 'HOT' : 'WARM',
    assignedToId,
    notes,
    preferredContactMethod: input.smsConsent ? 'Text' : input.phone ? 'Phone Call' : 'Email',
    leadSourceUTM: input.utmSource || 'zodo',
    leadMediumUTM: input.utmMedium || 'website',
    leadCampaignUTM: input.utmCampaign || 'book-demo',
    landingPageURL: input.sourcePage || 'https://www.zodo.ca/book-demo/',
    confirmedName: true,
    confirmedEmail: true,
    confirmedPhone: Boolean(input.phone),
    nextStep: input.scheduledStart ? 'Attend scheduled product demo' : 'Schedule product demo',
    followUpDateTime: input.scheduledStart || undefined,
  };
}

/**
 * The form's SMS / WhatsApp boxes are recorded consent on the lead (with the date and the source). It only ever
 * turns consent ON: a box left empty never revokes consent the lead gave elsewhere, and an existing record keeps its date.
 */
async function recordMessagingConsent(tenantId: string, leadId: string, input: DemoLeadSyncInput): Promise<void> {
  const source = 'web form (demo request)';
  const now = new Date();
  if (input.smsConsent) {
    await prisma.lead.updateMany({ where: { id: leadId, tenantId, smsConsent: false }, data: { smsConsent: true, smsConsentAt: now, smsConsentSource: source } });
  }
  if (input.whatsappConsent) {
    await prisma.lead.updateMany({ where: { id: leadId, tenantId, whatsappConsent: false }, data: { whatsappConsent: true, whatsappConsentAt: now, whatsappConsentSource: source } });
  }
}

export class DemoLeadsIntegrationService {
  async sync(input: DemoLeadSyncInput): Promise<{ leadId: string; tenantId: string; created: boolean }> {
    const ownerEmail = config.demoLeadIntegration.ownerEmail.trim().toLowerCase();
    const owner = await prisma.user.findUnique({
      where: { email: ownerEmail },
      select: { id: true, tenantId: true, status: true },
    });
    if (!owner?.tenantId || owner.status !== 'ACTIVE') {
      throw new NotFoundError('Configured demo lead owner is unavailable.', 'DEMO_LEAD_OWNER_NOT_FOUND');
    }

    const employee = await prisma.employee.findFirst({
      where: { userId: owner.id, tenantId: owner.tenantId, isActive: true },
      select: { id: true },
      orderBy: { createdAt: 'asc' },
    });
    if (!employee) {
      throw new NotFoundError('Configured demo lead owner has no active employee profile.', 'DEMO_LEAD_EMPLOYEE_NOT_FOUND');
    }

    const existing = await prisma.lead.findFirst({
      where: {
        tenantId: owner.tenantId,
        notes: { contains: markerStart(input.requestId) },
      },
      select: { id: true, notes: true },
    });
    const data = leadData(input, employee.id, mergeNotes(existing?.notes, input));

    if (existing) {
      const {
        status: _status,
        temperature: _temperature,
        assignedToId: _assignedToId,
        ...updateData
      } = data;
      const lead = await leadsService.update(existing.id, owner.tenantId, updateData as UpdateLeadDto);
      await recordMessagingConsent(owner.tenantId, lead.id, input);
      logger.info('[DemoLeadIntegration] Updated Sales CRM lead', {
        requestId: input.requestId,
        leadId: lead.id,
        tenantId: owner.tenantId,
      });
      return { leadId: lead.id, tenantId: owner.tenantId, created: false };
    }

    const lead = await leadsService.create(
      owner.tenantId,
      data,
      employee.id,
      {
        utmSource: input.utmSource || 'zodo',
        utmMedium: input.utmMedium || 'website',
        utmCampaign: input.utmCampaign || 'book-demo',
        landingPageUrl: input.sourcePage,
        formOrigin: 'zodo-book-demo',
      },
      { skipDuplicateCheck: true },
    );
    await recordMessagingConsent(owner.tenantId, lead.id, input);
    logger.info('[DemoLeadIntegration] Created Sales CRM lead', {
      requestId: input.requestId,
      leadId: lead.id,
      tenantId: owner.tenantId,
    });
    return { leadId: lead.id, tenantId: owner.tenantId, created: true };
  }
}

export const demoLeadsIntegrationService = new DemoLeadsIntegrationService();
