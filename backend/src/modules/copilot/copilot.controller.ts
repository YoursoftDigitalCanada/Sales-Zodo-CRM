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
import { copilotProspectingDraftService, requireProspectingAccess } from './copilot-prospecting-draft.service';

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
            const prospectingResponse = await copilotProspectingDraftService.tryHandle(req, message);
            const leadActionResponse = prospectingResponse ? null : await copilotLeadCreateService.tryHandle(req, message, access);
            if (!leadActionResponse && !prospectingResponse) access.requireContext(context?.module, context?.page);

            // Do not hydrate unrelated CRM context while a form workflow is active.
            const resolvedContext = leadActionResponse || prospectingResponse ? undefined : await contextResolverService.resolve(
                tenantId, context?.module, context?.entityId, message, access, context?.page,
            );

            // Do not replay stored answers after their underlying data grants may have changed.
            const actionResponse = prospectingResponse || leadActionResponse || await copilotCRMActionService.tryHandle(tenantId, employeeId, message, access);

            // 3.5 Otherwise route to intelligence strategy + generate response
            const response = actionResponse || await copilotIntelligenceService.generateResponse(message, resolvedContext!);

            // 4. Persist messages to session (user message + assistant response)
            const now = Date.now();
            await copilotSessionService.appendMessage(tenantId, employeeId, {
                role: 'user',
                content: message,
                timestamp: now,
            });
            await copilotSessionService.appendMessage(tenantId, employeeId, {
                role: 'assistant',
                content: response.answer,
                timestamp: now,
            });

            logger.info('[Copilot] Processed request', {
                tenantId,
                module: context?.module || 'general',
                entityId: context?.entityId || null,
                page: context?.page || null,
                durationMs: Date.now() - startTime,
            });

            // 5. Return structured response
            const pendingLead = leadActionResponse || prospectingResponse
                ? (await copilotSessionService.getState(tenantId, employeeId)).pendingAction
                : undefined;
            const workflow = leadActionResponse || prospectingResponse ? {
                kind: prospectingResponse ? 'prospecting_draft' : 'lead_create',
                status: pendingLead?.kind === (prospectingResponse ? 'prospecting_draft' : 'lead_create') ? 'pending' : 'finished',
                nextField: pendingLead?.nextField || null,
            } : null;
            sendSuccess(res, {
                answer: response.answer,
                workflow,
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

    async getState(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const access = copilotPermissionGuard.forRequest(req);
            const state = await copilotSessionService.getState(access.tenantId, req.employee!.id);
            const pending = state.pendingAction;
            if (pending?.kind === 'lead_create') access.require('leads', 'create');
            if (pending?.kind === 'prospecting_draft') requireProspectingAccess(req);
            sendSuccess(res, {
                workflow: pending?.kind === 'lead_create' || pending?.kind === 'prospecting_draft' ? {
                    kind: pending.kind,
                    status: 'pending',
                    nextField: pending.nextField,
                } : null,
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
