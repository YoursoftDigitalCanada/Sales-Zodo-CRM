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
import { copilotIntelligenceService, CopilotResponse } from './copilot-intelligence.service';
import { copilotPermissionGuard } from './copilot-permission.guard';
import { copilotSessionService } from './copilot-session.service';
import { logger } from '../../common/utils/logger';
import { copilotCRMActionService } from './copilot-crm-action.service';
import { copilotLeadCreateService } from './copilot-lead-create.service';
import { copilotTaskCreateService, isTaskCreateIntent } from './copilot-task-create.service';
import { copilotTaskReassignService, isTaskReassignIntent } from './copilot-task-reassign.service';
import { copilotTaskStatusService, isTaskStatusIntent } from './copilot-task-status.service';
import { copilotTaskDueDateService, isTaskDueDateIntent } from './copilot-task-due-date.service';
import { copilotTaskSearchService } from './copilot-task-search.service';
import { handleDiscoveryIntent } from './copilot-discovery.service';
import { copilotDiscoveryChatService } from './copilot-discovery-chat.service';
import { parseDiscoveryIntent } from './discovery-candidates';
import { isLeadCreateIntent, isLeadReadIntent, runLeadCreatePilot, runReadOnlyLeadPilot, runTaskCreatePilot, runTaskReassignPilot, runTaskStatusPilot, runTaskDueDatePilot, sdkPilotEnabled } from './copilot-sdk-pilot.service';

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
            let discoveryIntent;
            try { discoveryIntent = parseDiscoveryIntent(message); }
            catch (error) { throw new BadRequestError(error instanceof Error ? error.message : String(error), ErrorCodes.VALIDATION_FAILED); }
            const discoveryState = discoveryIntent.kind === 'none' ? null : await copilotSessionService.getState(tenantId, employeeId);
            const discoveryResponse = await copilotDiscoveryChatService.tryHandle(req, message, access)
                || (discoveryState?.pendingAction || discoveryIntent.kind === 'none' ? null : handleDiscoveryIntent(message, access));
            if (discoveryResponse) {
                const now = Date.now();
                await copilotSessionService.appendMessage(tenantId, employeeId, { role: 'user', content: message, timestamp: now });
                await copilotSessionService.appendMessage(tenantId, employeeId, { role: 'assistant', content: discoveryResponse.answer, timestamp: now });
                sendSuccess(res, { ...discoveryResponse, context: { module: 'leads', entityId: null, businessType: 'general' }, generatedAt: new Date().toISOString() });
                return;
            }

            // Creation needs its own grant, not a read grant for the current page.
            let leadActionResponse: CopilotResponse | null = null;
            if (sdkPilotEnabled(tenantId) && isLeadCreateIntent(message)) {
                const state = await copilotSessionService.getState(tenantId, employeeId);
                if (!state.pendingAction) {
                    leadActionResponse = await runLeadCreatePilot(req, message, access);
                }
            }
            leadActionResponse ||= await copilotLeadCreateService.tryHandle(req, message, access);
            let taskActionResponse: CopilotResponse | null = null;
            if (!leadActionResponse && sdkPilotEnabled(tenantId) && isTaskCreateIntent(message)) {
                const state = await copilotSessionService.getState(tenantId, employeeId);
                if (!state.pendingAction) taskActionResponse = await runTaskCreatePilot(req, message, access);
            }
            if (!leadActionResponse && sdkPilotEnabled(tenantId)) taskActionResponse ||= await copilotTaskCreateService.tryHandle(req, message, access);
            let taskReassignResponse: CopilotResponse | null = null;
            if (!leadActionResponse && !taskActionResponse && sdkPilotEnabled(tenantId) && isTaskReassignIntent(message)) {
                const state = await copilotSessionService.getState(tenantId, employeeId);
                if (!state.pendingAction) taskReassignResponse = await runTaskReassignPilot(req, message, access);
            }
            if (!leadActionResponse && !taskActionResponse && sdkPilotEnabled(tenantId)) {
                taskReassignResponse ||= await copilotTaskReassignService.tryHandle(req, message, access);
            }
            let taskStatusResponse: CopilotResponse | null = null;
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && sdkPilotEnabled(tenantId) && isTaskStatusIntent(message)) {
                const state = await copilotSessionService.getState(tenantId, employeeId);
                if (!state.pendingAction) taskStatusResponse = await runTaskStatusPilot(req, message, access);
            }
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && sdkPilotEnabled(tenantId)) {
                taskStatusResponse ||= await copilotTaskStatusService.tryHandle(req, message, access);
            }
            let taskDueDateResponse: CopilotResponse | null = null;
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && !taskStatusResponse && sdkPilotEnabled(tenantId) && isTaskDueDateIntent(message)) {
                const state = await copilotSessionService.getState(tenantId, employeeId);
                if (!state.pendingAction) taskDueDateResponse = await runTaskDueDatePilot(req, message, access);
            }
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && !taskStatusResponse && sdkPilotEnabled(tenantId)) {
                taskDueDateResponse ||= await copilotTaskDueDateService.tryHandle(req, message, access);
            }
            let taskReadResponse: CopilotResponse | null = null;
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && !taskStatusResponse && !taskDueDateResponse && sdkPilotEnabled(tenantId)) {
                taskReadResponse = await copilotTaskSearchService.tryHandle(req, message, access)
                    || await copilotTaskSearchService.tryHandleReference(req, message, access);
            }
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && !taskStatusResponse && !taskDueDateResponse && !taskReadResponse) access.requireContext(context?.module, context?.page);

            let sdkResponse: { answer: string; suggestedActions: string[]; suggestedFollowUps: string[] } | null = null;
            if (!leadActionResponse && !taskActionResponse && !taskReassignResponse && !taskStatusResponse && !taskDueDateResponse && !taskReadResponse && sdkPilotEnabled(tenantId) && isLeadReadIntent(message)) {
                try {
                    sdkResponse = { answer: await runReadOnlyLeadPilot(tenantId, message, access), suggestedActions: [], suggestedFollowUps: [] };
                } catch (error) {
                    logger.warn('[Copilot] SDK read pilot failed; using existing read path', { tenantId, error });
                }
            }

            // Do not hydrate unrelated CRM context while a form workflow is active.
            const resolvedContext = leadActionResponse || taskActionResponse || taskReassignResponse || taskStatusResponse || taskDueDateResponse || taskReadResponse || sdkResponse ? undefined : await contextResolverService.resolve(
                tenantId, context?.module, context?.entityId, message, access, context?.page,
            );

            // Do not replay stored answers after their underlying data grants may have changed.
            const actionResponse = leadActionResponse || taskActionResponse || taskReassignResponse || taskStatusResponse || taskDueDateResponse || taskReadResponse || sdkResponse || await copilotCRMActionService.tryHandle(tenantId, employeeId, message, access);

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
