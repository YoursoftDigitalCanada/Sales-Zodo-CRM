import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { quotesService } from '../quotes/quotes.service';
import { createQuoteSchema } from '../quotes/quotes.validators';
import { isLegacyRoofingAutomationEnabled } from '../automation/legacy-automation.guard';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { authorizeCopilotAction } from './copilot-action-registry';
import { copilotSessionService } from './copilot-session.service';

type Draft = {
    kind: 'proposal_draft';
    nonce: string;
    createdAt: number;
    index: number;
    values: Record<string, string>;
    labels: Record<string, string>;
};

const FIELDS = ['deal', 'title', 'item', 'amount', 'currency', 'validUntil'] as const;
const QUESTIONS: Record<typeof FIELDS[number], string> = {
    deal: 'Which deal is this proposal for? Enter the deal ID.',
    title: 'What is the proposal title?',
    item: 'What product or service is being offered?',
    amount: 'What is the price for that item?',
    currency: 'What three-letter currency should the proposal use, such as CAD?',
    validUntil: 'When should the proposal expire? Enter YYYY-MM-DD.',
};
const UUID = z.string().uuid();

function reply(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotProposalDraftService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const draft = state.pendingAction as unknown as Draft | undefined;
        if (draft?.kind === 'proposal_draft') {
            access.requireDocumentModule('quotes', 'create');
            if (Date.now() - draft.createdAt > 15 * 60 * 1000) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That proposal draft expired. Nothing was saved.');
            }
            if (/^(no|cancel|stop)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Proposal preparation cancelled. Nothing was saved.');
            }
            if (draft.index >= FIELDS.length) {
                if (!/^(yes|confirm|create|prepare)$/i.test(message.trim())) return reply(`${this.preview(draft)}\n\nReply **yes** to create a draft or **cancel** to stop.`);
                return this.confirm(req, access, draft);
            }
            return this.collect(req, access, draft, message.trim());
        }
        if (!/^(?:please\s+)?(?:prepare|draft|create)\s+(?:a\s+)?proposal$/i.test(message.trim())) return null;
        access.requireDocumentModule('quotes', 'create');
        if (await isLegacyRoofingAutomationEnabled(tenantId)) return reply('Proposal drafting is unavailable for this tenant. Use the proposal form.');
        const next: Draft = { kind: 'proposal_draft', nonce: randomUUID(), createdAt: Date.now(), index: 0, values: {}, labels: {} };
        await copilotSessionService.setState(tenantId, employeeId, { pendingAction: next as unknown as Record<string, unknown> });
        return reply(QUESTIONS.deal);
    }

    private async findDeal(access: CopilotAccess, id: string) {
        access.require('projects', 'view');
        return prisma.project.findFirst({
            where: mergeWhereWithAccess({ tenantId: access.tenantId, id, deletedAt: null }, access.projectWhere()),
            select: { id: true, name: true, clientId: true, contactId: true, dealStatus: true },
        });
    }

    private async collect(req: Request, access: CopilotAccess, draft: Draft, answer: string): Promise<CopilotResponse> {
        const field = FIELDS[draft.index];
        if (!answer) return reply(QUESTIONS[field]);
        if (field === 'deal') {
            if (!UUID.safeParse(answer).success) return reply('Enter a deal UUID.');
            const deal = await this.findDeal(access, answer);
            if (!deal?.clientId || !deal.contactId || ['Won', 'Lost'].includes(deal.dealStatus || '')) return reply('Choose an accessible open deal with an account and primary contact.');
            draft.values.dealId = deal.id;
            draft.values.clientId = deal.clientId;
            draft.values.contactId = deal.contactId;
            draft.labels.deal = deal.name;
        } else if (field === 'title' || field === 'item') {
            if (answer.length > 500) return reply('Keep this text under 501 characters.');
            draft.values[field] = answer;
        } else if (field === 'amount') {
            const amount = Number(answer.replace(/[$,\s]/g, ''));
            if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return reply('Enter a positive price, up to 1 billion.');
            draft.values.amount = String(amount);
        } else if (field === 'currency') {
            if (!/^[A-Za-z]{3}$/.test(answer)) return reply('Enter a three-letter currency code such as CAD.');
            draft.values.currency = answer.toUpperCase();
        } else {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(answer) || !Number.isFinite(Date.parse(`${answer}T00:00:00Z`)) || new Date(`${answer}T00:00:00Z`).toISOString().slice(0, 10) !== answer) return reply('Enter a valid date as YYYY-MM-DD.');
            if (Date.parse(`${answer}T23:59:59Z`) <= Date.now()) return reply('The proposal expiry must be in the future.');
            draft.values.validUntil = `${answer}T23:59:59.000Z`;
        }
        draft.index++;
        await copilotSessionService.setState(access.tenantId, req.employee!.id, { pendingAction: draft as unknown as Record<string, unknown> });
        return draft.index < FIELDS.length
            ? reply(QUESTIONS[FIELDS[draft.index]])
            : reply(`${this.preview(draft)}\n\nReply **yes** to create a draft or **cancel** to stop.`);
    }

    private async confirm(req: Request, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
        const tenantId = access.tenantId;
        const employeeId = req.employee!.id;
        access.requireDocumentModule('quotes', 'create');
        if (await isLegacyRoofingAutomationEnabled(tenantId)) return reply('Proposal drafting is unavailable for this tenant. Nothing was saved.');
        const deal = await this.findDeal(access, draft.values.dealId);
        if (!deal || deal.clientId !== draft.values.clientId || deal.contactId !== draft.values.contactId || ['Won', 'Lost'].includes(deal.dealStatus || '')) return reply('The deal or its linked account/contact changed. Cancel and start again.');
        access.require('clients', 'view');
        access.require('contacts', 'view');
        const account = await prisma.client.findFirst({ where: mergeWhereWithAccess({ tenantId, id: deal.clientId }, access.clientWhere()), select: { id: true } });
        const contact = await prisma.contact.findFirst({ where: mergeWhereWithAccess({ tenantId, id: deal.contactId!, companyId: deal.clientId }, access.contactWhere()), select: { id: true } });
        if (!account || !contact) return reply('The linked account or contact is no longer accessible. Cancel and start again.');
        if (Date.parse(draft.values.validUntil) <= Date.now()) return reply('The proposal expiry has passed. Cancel and start again.');
        const input = authorizeCopilotAction(access, 'proposal.draft', {
            dealId: deal.id, clientId: deal.clientId, contactId: deal.contactId,
            title: draft.values.title, validUntil: draft.values.validUntil, currency: draft.values.currency,
            items: [{ description: draft.values.item, quantity: 1, unitPrice: Number(draft.values.amount), total: Number(draft.values.amount) }],
        });
        const data = createQuoteSchema.parse(input);
        if (!await copilotSessionService.consumePendingAction(tenantId, employeeId, draft.kind, draft.nonce)) return reply('This proposal was already processed or expired. Search proposals before retrying.');
        const proposal = await quotesService.create(tenantId, data, employeeId);
        return reply(`Created draft proposal **${proposal.quoteNumber}** for **${draft.labels.deal}**. It has not been sent. [Open proposals](/proposals)`);
    }

    private preview(draft: Draft): string {
        return `Review draft proposal:\n- Deal: ${draft.labels.deal}\n- Title: ${draft.values.title}\n- Item: ${draft.values.item}\n- Price: ${draft.values.currency} ${draft.values.amount}\n- Valid until: ${draft.values.validUntil.slice(0, 10)}\n\nCreating this draft does not email anyone.`;
    }
}

export const copilotProposalDraftService = new CopilotProposalDraftService();
