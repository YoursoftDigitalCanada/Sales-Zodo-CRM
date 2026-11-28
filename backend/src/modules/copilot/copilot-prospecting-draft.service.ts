import { randomUUID } from 'crypto';
import { Request } from 'express';
import { AuditAction, Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { hasPermissionWithAliases } from '../../common/constants/permission-aliases';
import { PERMISSIONS } from '../../common/constants/permissions';
import { copilotSessionService } from './copilot-session.service';
import type { CopilotResponse } from './copilot-intelligence.service';
import { auditService } from '../audit/audit.service';

type Step = 'name' | 'region' | 'count' | 'credits' | 'confirm';
type Draft = { kind: 'prospecting_draft'; nonce: string; createdAt: number; nextField: Step; values: { name?: string; region?: string; count?: number; credits?: number } };
const intent = /\b(?:create|start|set up|plan)\b.*\b(?:prospect(?:ing)?|outreach)\s+campaign\b/i;
const importIntent = /\b(?:import|upload)\b.*\b(?:prospects?|csv)\b/i;
const discoveryIntent = /\b(?:find|discover|search)\b.*\b(?:prospects?|leads?|people)\b/i;
const yes = /^(yes|confirm|save|save draft)$/i;
const cancel = /^(no|cancel|stop)$/i;
const questions: Record<Exclude<Step, 'confirm'>, string> = {
  name: 'What should this prospecting campaign be called?',
  region: 'Which region should we target?',
  count: 'What is the maximum number of candidates? Enter 1–200.',
  credits: 'What is the maximum provider credit budget? Enter 0–10000.',
};
function answer(text: string): CopilotResponse { return { answer: text, suggestedActions: [], suggestedFollowUps: [] }; }
export function requireProspectingAccess(req: Request) {
  const admin = Boolean(req.employee?.role?.isSystemRole && ['Owner', 'Admin'].includes(req.employee.role.name));
  const permissions = req.permissions || [];
  const enabled = (req.tenant?.settings as { enabledModules?: unknown } | undefined)?.enabledModules;
  if (!Array.isArray(enabled) || !enabled.includes('automation') || !enabled.includes('ai-assistant') || (!admin && !hasPermissionWithAliases(permissions, PERMISSIONS.AUTOMATION_CREATE))) {
    throw new ForbiddenError('Prospecting campaign creation requires automation.create, automation and AI assistant access', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
  }
}
class CopilotProspectingDraftService {
  async tryHandle(req: Request, message: string): Promise<CopilotResponse | null> {
    const tenantId = req.context.tenantId;
    const employeeId = req.employee!.id;
    const state = await copilotSessionService.getState(tenantId, employeeId);
    const pending = state.pendingAction as Draft | undefined;
    if ((importIntent.test(message) || discoveryIntent.test(message)) && pending?.kind !== 'prospecting_draft') {
      if (state.pendingAction) return answer('Finish or cancel your current draft first.');
      const admin = Boolean(req.employee?.role?.isSystemRole && ['Owner', 'Admin'].includes(req.employee.role.name));
      const modules = (req.tenant?.settings as { enabledModules?: unknown } | undefined)?.enabledModules;
      if (!Array.isArray(modules) || !modules.includes('automation') || !modules.includes('ai-assistant') ||
        (!admin && (!hasPermissionWithAliases(req.permissions || [], PERMISSIONS.AUTOMATION_RUN) || !hasPermissionWithAliases(req.permissions || [], PERMISSIONS.LEADS_IMPORT)))) {
        throw new ForbiddenError('Prospect import requires automation.run and leads.import', ErrorCodes.AUTHZ_INSUFFICIENT_PERMISSIONS);
      }
      return answer(discoveryIntent.test(message)
        ? 'Open [Prospecting](/ai/prospecting), choose a campaign, and preview People Search results. Confirm there to add them to the review queue. Search results need verified contact details before they can become CRM leads.'
        : 'Open [Prospecting](/ai/prospecting), choose a campaign, upload a CSV, and preview it. I will not import candidates until you confirm there.');
    }
    if (pending?.kind !== 'prospecting_draft' && !intent.test(message)) return null;
    requireProspectingAccess(req);
    if (!pending || pending.kind !== 'prospecting_draft') {
      if (state.pendingAction) return answer('Finish or cancel your current draft first.');
      const draft: Draft = { kind: 'prospecting_draft', nonce: randomUUID(), createdAt: Date.now(), nextField: 'name', values: {} };
      await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
      return answer(questions.name);
    }
    if (Date.now() - pending.createdAt > 15 * 60_000) {
      await copilotSessionService.clearState(tenantId, employeeId);
      return answer('That prospecting draft expired. Say **create prospecting campaign** to start again.');
    }
    if (cancel.test(message.trim())) {
      await copilotSessionService.clearState(tenantId, employeeId);
      return answer('Campaign draft cancelled. Nothing was saved or spent.');
    }
    if (pending.nextField === 'confirm') {
      if (!yes.test(message.trim())) return answer(this.preview(pending));
      return this.confirm(req, pending);
    }
    const value = message.trim();
    const draft: Draft = { ...pending, values: { ...pending.values } };
    if (pending.nextField === 'name') {
      if (value.length < 3 || value.length > 160) return answer('Use a campaign name between 3 and 160 characters.');
      draft.values.name = value; draft.nextField = 'region';
    } else if (pending.nextField === 'region') {
      if (value.length < 2 || value.length > 100) return answer('Use a region between 2 and 100 characters.');
      draft.values.region = value; draft.nextField = 'count';
    } else if (pending.nextField === 'count') {
      const count = Number(value);
      if (!Number.isInteger(count) || count < 1 || count > 200) return answer(questions.count);
      draft.values.count = count; draft.nextField = 'credits';
    } else {
      const credits = Number(value);
      if (!Number.isFinite(credits) || credits < 0 || credits > 10000 || Math.abs(credits * 10 - Math.round(credits * 10)) > 1e-8) return answer(questions.credits);
      draft.values.credits = credits; draft.nextField = 'confirm';
    }
    await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
    return answer(draft.nextField === 'confirm' ? this.preview(draft) : questions[draft.nextField]);
  }
  private preview(draft: Draft) {
    return `Review campaign draft: **${draft.values.name}** · Region: ${draft.values.region} · Up to ${draft.values.count} candidates · Up to ${draft.values.credits} provider credits. No discovery or sending will run. Reply **yes** to save the draft or **cancel**.`;
  }
  private async confirm(req: Request, draft: Draft): Promise<CopilotResponse> {
    const tenantId = req.context.tenantId;
    const employeeId = req.employee!.id;
    const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, 'prospecting_draft', draft.nonce);
    if (!consumed) return answer('This draft was already saved or expired.');
    const tenant = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const settings = tenant.settings && typeof tenant.settings === 'object' && !Array.isArray(tenant.settings) ? tenant.settings as Record<string, unknown> : {};
    const context = settings.businessAiContext && typeof settings.businessAiContext === 'object' && !Array.isArray(settings.businessAiContext) ? settings.businessAiContext as Record<string, unknown> : {};
    if (!context.services || !context.idealCustomer || !context.serviceArea) return answer('Complete your business context before saving a campaign. No draft was saved.');
    const values = draft.values;
    let campaign;
    try {
      campaign = await prisma.prospectingCampaign.upsert({
        where: { tenantId_idempotencyKey: { tenantId, idempotencyKey: draft.nonce } },
        create: {
          tenantId, name: values.name!, ownerEmployeeId: employeeId,
          criteria: { regions: [values.region!], industries: [], jobTitles: [], companySizes: [], exclusions: [], language: 'English' },
          contextSnapshot: context as Prisma.InputJsonObject, maxCandidates: values.count!, maxPaidLookups: 0, maxCredits: values.credits!, idempotencyKey: draft.nonce,
        },
        update: {},
      });
    } catch (error) {
      await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
      throw error;
    }
    await auditService.logWithContext(req, AuditAction.CREATE, 'prospecting', 'Created prospecting campaign draft from AI chat', { entityType: 'ProspectingCampaign', entityId: campaign.id });
    return answer(`Saved campaign draft **${campaign.name}**. Open [Prospecting](/ai/prospecting) to review it. No credits were spent and no messages were sent.`);
  }
}
export const copilotProspectingDraftService = new CopilotProspectingDraftService();
