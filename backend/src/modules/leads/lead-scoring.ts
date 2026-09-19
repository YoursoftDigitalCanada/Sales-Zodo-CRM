import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

type ScoreInput = {
  leadSourceId?: string | null;
  leadSource?: { name: string } | null;
  companySize?: string | null;
  industry?: string | null;
  budgetRange?: string | null;
  potentialValue?: unknown;
  buyingIntent?: string | null;
  purchaseTimeline?: string | null;
  workTimeline?: string | null;
  productInterest?: string | null;
  useCase?: string | null;
  email?: string | null;
  phone?: string | null;
};

type Engagement = { tasks: number; emails: number; calls: number; meetings: number };

// Shared by automatic scoring and the preview/apply workflow. Scores are 0-100.
export function calculateLeadScore(lead: ScoreInput, engagement: Engagement) {
  const reasons: string[] = [];
  let score = 20;
  if (lead.leadSourceId) { score += 8; reasons.push(`Known source: ${lead.leadSource?.name || 'tracked lead source'}.`); }
  if (lead.companySize && !/^1\s*[-\u2013]\s*(?:5|10)$/i.test(lead.companySize.trim())) { score += 10; reasons.push(`Company size is recorded (${lead.companySize}).`); }
  if (lead.industry) { score += 6; reasons.push('Industry is captured for segmentation.'); }
  if (lead.budgetRange?.trim() || Number(lead.potentialValue) > 0) { score += 14; reasons.push('Budget or positive potential value is known.'); }
  if (String(lead.buyingIntent || '').toLowerCase() === 'high') { score += 18; reasons.push('Buying intent is high.'); }
  if (/immediate|1.?3|asap/i.test(String(lead.purchaseTimeline || lead.workTimeline || ''))) { score += 14; reasons.push('Timeline is urgent enough for sales follow-up.'); }
  if (lead.productInterest || lead.useCase) { score += 10; reasons.push('Product interest or use case is documented.'); }
  const activityCount = engagement.tasks + engagement.emails + engagement.calls + engagement.meetings;
  if (activityCount > 0) { score += Math.min(12, activityCount * 3); reasons.push('There is recorded activity with this lead.'); }
  if (!lead.email || !lead.phone) { score -= 8; reasons.push('Missing email or phone lowers reachability.'); }
  score = Math.max(0, Math.min(100, score));
  const temperature = score >= 75 ? 'HOT' : score >= 45 ? 'WARM' : 'COLD';
  const recommendedNextAction = score >= 75 ? 'Call today and book the next sales conversation.' : score >= 45 ? 'Send a personalized follow-up and qualify budget/timeline.' : 'Run a light nurture sequence and gather missing qualification data.';
  return { score, temperature, reasons, recommendedNextAction, engagement, scoringMethod: 'rules' as const, scoreMax: 100 };
}

export async function getLeadScore(tenantId: string, leadId: string) {
  const lead = await prisma.lead.findFirst({
    where: { id: leadId, tenantId },
    include: { leadSource: true },
  });
  if (!lead) throw new NotFoundError('Lead not found', ErrorCodes.RESOURCE_NOT_FOUND);

  const [tasks, emails, calls, meetings] = await Promise.all([
    prisma.task.count({ where: { tenantId, leadId, status: { in: ['COMPLETED', 'DONE'] } } }),
    prisma.email.count({ where: { tenantId, leadId, status: { in: ['SENT', 'RECEIVED'] } } }),
    prisma.salesCall.count({ where: { tenantId, leadId } }),
    prisma.calendarEvent.count({ where: { tenantId, leadId, status: 'COMPLETED', eventType: 'MEETING' } }),
  ]);
  return { leadId: lead.id, ...calculateLeadScore(lead, { tasks, emails, calls, meetings }) };
}
