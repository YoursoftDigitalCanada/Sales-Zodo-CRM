// src/modules/copilot/copilot.controller.ts
// ============================================================================
// COPILOT CONTROLLER — Context-Aware Hybrid AI Assistant
//
// Orchestrates the copilot pipeline:
//   1. Validate input (Zod)
//   1.5 Permission guard (module-level RBAC)
//   2. Resolve entity context (ContextResolverService)
//   2.5 Load session history (CopilotSessionService)
//   3. Route to intelligence strategy (CopilotIntelligenceService)
//   4. Persist messages + return structured response
//
// Security: All data is tenant-scoped via req.context.tenantId
// ============================================================================

import { Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { sendSuccess } from '../../common/utils/responseFormatter';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { contextResolverService } from './context-resolver.service';
import { copilotIntelligenceService } from './copilot-intelligence.service';
import { copilotPermissionGuard } from './copilot-permission.guard';
import { copilotSessionService } from './copilot-session.service';
import { logger } from '../../common/utils/logger';
import { copilotCRMActionService } from './copilot-crm-action.service';
import { copilotLeadCreateService } from './copilot-lead-create.service';
import { copilotRecordCreateService } from './copilot-record-create.service';
import { copilotTaskActionService } from './copilot-task-action.service';
import { copilotSalesWorkflowService } from './copilot-sales-workflow.service';
import { copilotDocumentPreviewService } from './copilot-document-preview.service';
import { copilotDocumentActionService } from './copilot-document-action.service';
import { copilotProposalDraftService } from './copilot-proposal-draft.service';
import { copilotMailService } from './copilot-mail.service';
import { copilotKnowledgeService } from './copilot-knowledge.service';
import { copilotPlanService } from './copilot-plan.service';
import { advancedCopilotEnabled } from './copilot-rollout';
import { prisma } from '../../config/database';

async function auditAdvanced(req: Request, action: 'CREATE' | 'UPDATE', kind: string, id: string, result: string): Promise<void> {
    try {
        await prisma.auditLog.create({ data: { tenantId: req.context.tenantId, userId: req.context.userId,
            action, module: 'copilot', entityType: kind, entityId: id,
            description: `Assistant ${kind} ${result}`, newValues: { result } } });
    } catch (error) {
        logger.error('[Copilot] Audit write failed', { kind, result, error: String(error) });
    }
}

// ── Request validation schema ───────────────────────────────────────────

const copilotAskSchema = z.object({
    message: z.string().min(1).max(2000).trim(),
    context: z.object({
        module: z.string().optional(),
        entityId: z.string().uuid().optional(),
        page: z.string().optional(),
    }).optional(),
});

// ── Controller ──────────────────────────────────────────────────────────

class CopilotController {
    async capabilities(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const access = copilotPermissionGuard.forRequest(req);
            const enabled = advancedCopilotEnabled(access.tenantId);
            let mail = false;
            try { access.requireMailSend(); mail = true; } catch { /* No mail grant. */ }
            sendSuccess(res, { advanced: enabled, mail: enabled && mail,
                followUpPlan: enabled && mail && access.can('leads') && access.can('tasks', 'create'),
                knowledge: enabled,
                knowledgeManage: enabled && Boolean(req.employee?.role?.isSystemRole && ['Owner', 'Admin'].includes(req.employee.role.name)) });
        } catch (error) { next(error); }
    }
    async previewPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await copilotPlanService.preview(req, copilotPermissionGuard.forRequest(req), req.body);
            await auditAdvanced(req, 'CREATE', 'FollowUpPlan', result.nonce, 'previewed');
            sendSuccess(res, result);
        }
        catch (error) { next(error); }
    }
    async confirmPlan(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const { nonce } = z.object({ nonce: z.string().uuid() }).strict().parse(req.body);
            const result = await copilotPlanService.confirm(req, copilotPermissionGuard.forRequest(req), nonce);
            await auditAdvanced(req, 'UPDATE', 'FollowUpPlan', nonce, result.status);
            sendSuccess(res, result);
        } catch (error) { next(error); }
    }
    async createKnowledge(req: Request, res: Response, next: NextFunction): Promise<void> {
        try { sendSuccess(res, await copilotKnowledgeService.create(req, copilotPermissionGuard.forRequest(req), req.body)); }
        catch (error) { next(error); }
    }
    async listKnowledge(req: Request, res: Response, next: NextFunction): Promise<void> {
        try { sendSuccess(res, await copilotKnowledgeService.list(req, copilotPermissionGuard.forRequest(req))); }
        catch (error) { next(error); }
    }
    async getKnowledge(req: Request, res: Response, next: NextFunction): Promise<void> {
        try { sendSuccess(res, await copilotKnowledgeService.get(copilotPermissionGuard.forRequest(req), req.employee!.id, z.string().uuid().parse(req.params.id))); }
        catch (error) { next(error); }
    }
    async reviewKnowledge(req: Request, res: Response, next: NextFunction): Promise<void> {
        try { sendSuccess(res, await copilotKnowledgeService.getForReview(req, copilotPermissionGuard.forRequest(req), z.string().uuid().parse(req.params.id))); }
        catch (error) { next(error); }
    }
    async approveKnowledge(req: Request, res: Response, next: NextFunction): Promise<void> {
        try { sendSuccess(res, await copilotKnowledgeService.approve(req, copilotPermissionGuard.forRequest(req), z.string().uuid().parse(req.params.id))); }
        catch (error) { next(error); }
    }
    async revokeKnowledge(req: Request, res: Response, next: NextFunction): Promise<void> {
        try { sendSuccess(res, await copilotKnowledgeService.revoke(req, copilotPermissionGuard.forRequest(req), z.string().uuid().parse(req.params.id))); }
        catch (error) { next(error); }
    }
    async previewMail(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await copilotMailService.preview(req, copilotPermissionGuard.forRequest(req), req.body);
            await auditAdvanced(req, 'CREATE', 'MailPreview', result.nonce, 'previewed');
            sendSuccess(res, result);
        }
        catch (error) { next(error); }
    }

    async confirmMail(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const { nonce } = z.object({ nonce: z.string().uuid() }).strict().parse(req.body);
            const result = await copilotMailService.confirm(req, copilotPermissionGuard.forRequest(req), nonce);
            await auditAdvanced(req, 'UPDATE', 'MailPreview', nonce, result.status);
            sendSuccess(res, result);
        } catch (error) { next(error); }
    }

    /**
     * POST /copilot/ask — Main copilot chat endpoint
     *
     * Accepts a user message + optional page context, resolves entity data,
     * loads session history for conversational continuity, routes to the
     * appropriate intelligence strategy, persists messages, and returns
     * a structured response.
     */
    async ask(req: Request, res: Response, next: NextFunction): Promise<void> {
        const startTime = Date.now();

        try {
            // 1. Validate input
            const parsed = copilotAskSchema.safeParse(req.body);
            if (!parsed.success) {
                throw new BadRequestError(
                    'Invalid copilot request: ' + parsed.error.issues.map(i => i.message).join(', '),
                    ErrorCodes.VALIDATION_FAILED
                );
            }

            const { message, context } = parsed.data;
            const tenantId = req.context.tenantId;
            const employeeId = req.employee!.id;

            const access = copilotPermissionGuard.forRequest(req);
            // Creation needs its own grant, not a read grant for the current page.
            const leadActionResponse = await copilotLeadCreateService.tryHandle(req, message, access);
            const recordCreateResponse = leadActionResponse ? null : await copilotRecordCreateService.tryHandle(req, message, access);
            const taskActionResponse = leadActionResponse || recordCreateResponse ? null : await copilotTaskActionService.tryHandle(req, message, access);
            const salesWorkflowResponse = leadActionResponse || recordCreateResponse || taskActionResponse ? null : await copilotSalesWorkflowService.tryHandle(req, message, access);
            const proposalResponse = leadActionResponse || recordCreateResponse || taskActionResponse || salesWorkflowResponse ? null : await copilotProposalDraftService.tryHandle(req, message, access);
            const documentActionResponse = leadActionResponse || recordCreateResponse || taskActionResponse || salesWorkflowResponse || proposalResponse ? null : await copilotDocumentActionService.tryHandle(req, message, access);
            const documentResponse = leadActionResponse || recordCreateResponse || taskActionResponse || salesWorkflowResponse || proposalResponse || documentActionResponse ? null : await copilotDocumentPreviewService.tryHandle(message, access);
            const knowledgeResponse = leadActionResponse || recordCreateResponse || taskActionResponse || salesWorkflowResponse || proposalResponse || documentActionResponse || documentResponse
                ? null : advancedCopilotEnabled(tenantId)
                    ? await copilotKnowledgeService.tryHandle(message, access, employeeId)
                    : /^(?:search (?:approved )?knowledge|search (?:the )?help center)\s+/i.test(message.trim())
                        ? { answer: 'Knowledge search is not enabled for this workspace.', suggestedActions: [], suggestedFollowUps: [] }
                        : null;
            const workflowResponse = leadActionResponse || recordCreateResponse || taskActionResponse || salesWorkflowResponse || proposalResponse || documentActionResponse || documentResponse || knowledgeResponse;
            if (!workflowResponse) access.requireContext(context?.module, context?.page);

            // Do not hydrate unrelated CRM context while a form workflow is active.
            const resolvedContext = workflowResponse ? undefined : await contextResolverService.resolve(
                tenantId, context?.module, context?.entityId, message, access, context?.page,
            );

            // Do not replay stored answers after their underlying data grants may have changed.
            const actionResponse = workflowResponse || await copilotCRMActionService.tryHandle(tenantId, employeeId, message, access);

            // 3.5 Otherwise route to intelligence strategy + generate response
            const response = actionResponse || await copilotIntelligenceService.generateResponse(message, resolvedContext!);

            // 4. Persist messages to session (user message + assistant response)
            const now = Date.now();
            await copilotSessionService.appendMessage(tenantId, employeeId, {
                role: 'user',
                content: message,
                timestamp: now,
            });
            if (!knowledgeResponse) {
                await copilotSessionService.appendMessage(tenantId, employeeId, {
                    role: 'assistant', content: response.answer, timestamp: now,
                });
            }

            logger.info('[Copilot] Processed request', {
                tenantId,
                module: context?.module || 'general',
                entityId: context?.entityId || null,
                page: context?.page || null,
                durationMs: Date.now() - startTime,
            });

            // 5. Return structured response
            sendSuccess(res, {
                answer: response.answer,
                context: {
                    module: resolvedContext?.module || 'leads',
                    entityId: resolvedContext?.entityId || null,
                    businessType: resolvedContext?.aiContext?.businessType || 'general',
                },
                suggestedActions: response.suggestedActions,
                suggestedFollowUps: response.suggestedFollowUps,
                generatedAt: new Date().toISOString(),
            });
        } catch (error) {
            next(error);
        }
    }

    /**
     * DELETE /copilot/history — Clear copilot session history
     *
     * Allows users to start a fresh conversation with the copilot.
     */
    async clearHistory(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            copilotPermissionGuard.forRequest(req);
            const employeeId = req.employee!.id;

            await copilotSessionService.clearHistory(tenantId, employeeId);

            logger.info('[Copilot] Session history cleared', { tenantId, employeeId });

            sendSuccess(res, { message: 'Copilot session history cleared' });
        } catch (error) {
            next(error);
        }
    }
}

export const copilotController = new CopilotController();
