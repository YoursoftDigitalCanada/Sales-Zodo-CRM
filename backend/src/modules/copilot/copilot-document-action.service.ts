import { randomUUID } from 'crypto';
import { Request } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { assertDocumentAccess } from '../../common/access/document-access';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { quotesService } from '../quotes/quotes.service';
import { contractsService } from '../contracts/contracts.service';
import { invoicesService } from '../invoices/invoices.service';
import { billingService } from '../billing/billing.service';
import { AutomationSideEffectUncertainError, automationIdempotencyService } from '../automation/automation-idempotency.service';
import { CopilotAccess } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';
import { copilotSessionService } from './copilot-session.service';

type Action = 'send_proposal' | 'send_contract' | 'send_invoice' | 'invoice_from_contract' | 'record_payment' | 'create_subscription';
type Draft = {
    kind: 'document_action';
    action: Action;
    nonce: string;
    createdAt: number;
    id: string;
    amount?: number;
    paymentMethod?: string;
    planId?: string;
    cycle?: 'MONTHLY' | 'ANNUAL';
};

const UUID = z.string().uuid();
const PAYMENT_METHOD = z.enum(['CASH', 'CREDIT_CARD', 'DEBIT_CARD', 'BANK_TRANSFER', 'E_TRANSFER', 'CHECK', 'PAYPAL', 'STRIPE', 'OTHER']);
const UUID_PART = '([0-9a-f-]{36})';

function reply(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotDocumentActionService {
    async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const employeeId = req.employee!.id;
        const tenantId = access.tenantId;
        const state = await copilotSessionService.getState(tenantId, employeeId);
        const pending = state.pendingAction as Draft | undefined;
        if (pending?.kind === 'document_action') {
            if (/^(no|cancel|stop)$/i.test(message.trim())) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('Cancelled. Nothing was changed.');
            }
            if (Date.now() - pending.createdAt > 15 * 60 * 1000) {
                await copilotSessionService.clearState(tenantId, employeeId);
                return reply('That action expired. Nothing was changed.');
            }
            const preview = await this.preview(pending, access);
            if (!/^(yes|confirm)$/i.test(message.trim())) return reply(`${preview}\n\nReply **yes** to confirm or **cancel** to stop.`);
            const consumed = await copilotSessionService.consumePendingAction(tenantId, employeeId, pending.kind, pending.nonce);
            if (!consumed) return reply('This action was already processed or expired. Check the record before trying again.');
            return this.execute(pending, req, access);
        }

        const trimmed = message.trim();
        if (/^(?:please\s+)?sign\s+(?:a\s+)?contract\b/i.test(trimmed)) {
            return reply("Signatures must be completed by the named signer through the secure signing page. I cannot sign on anyone's behalf.");
        }
        const patterns: Array<{ action: Action; regex: RegExp }> = [
            { action: 'send_proposal', regex: new RegExp(`^(?:please\\s+)?send\\s+proposal\\s+${UUID_PART}$`, 'i') },
            { action: 'send_contract', regex: new RegExp(`^(?:please\\s+)?send\\s+contract\\s+${UUID_PART}$`, 'i') },
            { action: 'send_invoice', regex: new RegExp(`^(?:please\\s+)?send\\s+invoice\\s+${UUID_PART}$`, 'i') },
            { action: 'invoice_from_contract', regex: new RegExp(`^(?:please\\s+)?create\\s+invoice\\s+from\\s+contract\\s+${UUID_PART}$`, 'i') },
            { action: 'record_payment', regex: new RegExp(`^(?:please\\s+)?record\\s+payment\\s+for\\s+invoice\\s+${UUID_PART}\\s+amount\\s+([0-9]+(?:\\.[0-9]{1,2})?)\\s+via\\s+([a-z_]+)$`, 'i') },
            { action: 'create_subscription', regex: new RegExp(`^(?:please\\s+)?create\\s+subscription\\s+for\\s+deal\\s+${UUID_PART}\\s+with\\s+plan\\s+${UUID_PART}\\s+(monthly|annual)$`, 'i') },
        ];
        for (const { action, regex } of patterns) {
            const match = trimmed.match(regex);
            if (!match) continue;
            if (!UUID.safeParse(match[1]).success) return reply('Enter a valid record UUID.');
            const draft: Draft = { kind: 'document_action', action, nonce: randomUUID(), createdAt: Date.now(), id: match[1] };
            if (action === 'record_payment') {
                draft.amount = Number(match[2]);
                draft.paymentMethod = match[3].toUpperCase();
                if (!Number.isFinite(draft.amount) || draft.amount <= 0 || !PAYMENT_METHOD.safeParse(draft.paymentMethod).success) {
                    return reply('Enter a positive amount and payment method such as BANK_TRANSFER.');
                }
            }
            if (action === 'create_subscription') {
                if (!UUID.safeParse(match[2]).success) return reply('Enter a valid pricing-plan UUID.');
                draft.planId = match[2];
                draft.cycle = match[3].toUpperCase() as 'MONTHLY' | 'ANNUAL';
            }
            const preview = await this.preview(draft, access);
            await copilotSessionService.setState(tenantId, employeeId, { pendingAction: draft as unknown as Record<string, unknown> });
            return reply(`${preview}\n\nReply **yes** to confirm or **cancel** to stop.`);
        }
        return null;
    }

    private async preview(draft: Draft, access: CopilotAccess): Promise<string> {
        const tenantId = access.tenantId;
        if (draft.action === 'send_proposal') {
            access.requireDocumentModule('quotes', 'update');
            await assertDocumentAccess(tenantId, 'proposal', draft.id, 'edit', access.dataAccess);
            const quote = await prisma.quote.findFirst({ where: { id: draft.id, tenantId }, select: { quoteNumber: true, status: true, total: true, currency: true, client: { select: { primaryEmail: true } }, lead: { select: { email: true } } } });
            if (!quote || quote.status !== 'DRAFT') throw new BadRequestError('Only an unsent draft proposal can be sent.');
            return `Send proposal **${quote.quoteNumber}** (${quote.currency} ${quote.total}) to **${quote.client?.primaryEmail || quote.lead?.email || 'the linked recipient'}**? This emails the recipient.`;
        }
        if (draft.action === 'send_contract' || draft.action === 'invoice_from_contract') {
            access.requireDocumentModule('contracts', 'update');
            await assertDocumentAccess(tenantId, 'contract', draft.id, 'edit', access.dataAccess);
            const contract = await prisma.contract.findFirst({ where: { id: draft.id, tenantId }, select: { contractNumber: true, status: true, kind: true, clientId: true, quoteId: true, value: true, currency: true, signingRecipientEmail: true, ownerSignerEmail: true, client: { select: { primaryEmail: true } }, contact: { select: { email: true } } } });
            if (!contract) throw new NotFoundError('Contract is no longer available.');
            if (draft.action === 'send_contract') {
                if (contract.status !== 'DRAFT') throw new BadRequestError('Only a draft contract can be sent through the assistant.');
                return `Send contract **${contract.contractNumber}** to **${contract.signingRecipientEmail || contract.contact?.email || contract.client?.primaryEmail || 'the linked recipient'}** for signing? The company signer will be **${contract.ownerSignerEmail || 'the configured owner'}**.`;
            }
            access.requireDocumentModule('invoices', 'create');
            if (contract.status !== 'ACTIVE' || contract.kind !== 'SALES' || !contract.clientId) throw new BadRequestError('Only a signed sales contract linked to an account can create an invoice.');
            await this.requireAccount(tenantId, contract.clientId, access);
            if (contract.quoteId) await assertDocumentAccess(tenantId, 'proposal', contract.quoteId, 'view', access.dataAccess);
            const existingInvoice = await prisma.invoice.findFirst({ where: { tenantId, contractId: draft.id }, select: { id: true } });
            if (existingInvoice) await assertDocumentAccess(tenantId, 'invoice', existingInvoice.id, 'view', access.dataAccess);
            return `Create a draft invoice from signed contract **${contract.contractNumber}** for **${contract.currency} ${contract.value}**? This uses the contract billing lifecycle and does not send an email.`;
        }
        if (draft.action === 'send_invoice' || draft.action === 'record_payment') {
            access.requireDocumentModule('invoices', 'update');
            await assertDocumentAccess(tenantId, 'invoice', draft.id, 'edit', access.dataAccess);
            const invoice = await prisma.invoice.findFirst({ where: { id: draft.id, tenantId }, select: { invoiceNumber: true, status: true, amountDue: true, total: true, currency: true, client: { select: { primaryEmail: true } }, contact: { select: { email: true } } } });
            if (!invoice) throw new NotFoundError('Invoice is no longer available.');
            if (draft.action === 'send_invoice') {
                if (invoice.status !== 'DRAFT') throw new BadRequestError('Only a draft invoice can be sent through the assistant.');
                return `Send invoice **${invoice.invoiceNumber}** for **${invoice.currency} ${invoice.total}** to **${invoice.contact?.email || invoice.client.primaryEmail || 'the linked recipient'}**? This emails the recipient.`;
            }
            access.requireDocumentModule('payments', 'create');
            if (!['SENT', 'VIEWED', 'OVERDUE', 'PARTIALLY_PAID'].includes(invoice.status) || Number(invoice.amountDue) < (draft.amount || 0)) throw new BadRequestError('Invoice is not payable for that amount.');
            return `Record **${invoice.currency} ${draft.amount}** via **${draft.paymentMethod}** against invoice **${invoice.invoiceNumber}**? This updates the balance and may activate a subscription.`;
        }
        access.requireDocumentModule('subscriptions', 'create');
        access.require('projects', 'view');
        const deal = await prisma.project.findFirst({ where: mergeWhereWithAccess({ tenantId, id: draft.id, deletedAt: null }, access.projectWhere()), select: { id: true, name: true, clientId: true, contactId: true, dealStatus: true } });
        if (!deal || deal.dealStatus !== 'Won' || !deal.clientId) throw new BadRequestError('Choose an accessible won deal linked to an account.');
        await this.requireAccount(tenantId, deal.clientId, access);
        if (deal.contactId) {
            access.require('contacts', 'view');
            const contact = await prisma.contact.findFirst({ where: mergeWhereWithAccess({ tenantId, id: deal.contactId, companyId: deal.clientId }, access.contactWhere()), select: { id: true } });
            if (!contact) throw new NotFoundError('Linked contact is no longer accessible');
        }
        const plan = await prisma.pricingPlan.findFirst({ where: { id: draft.planId, tenantId, isActive: true }, select: { planName: true, monthlyPrice: true, annualPrice: true, setupFee: true } });
        if (!plan) throw new NotFoundError('Pricing plan is unavailable.');
        const existing = await prisma.customerSubscription.findFirst({ where: { tenantId, clientId: deal.clientId, projectId: deal.id }, select: { id: true } });
        if (existing) throw new BadRequestError('This deal already has a subscription. Review it before creating another.');
        const amount = draft.cycle === 'ANNUAL' ? plan.annualPrice : plan.monthlyPrice;
        return `Create a **${draft.cycle?.toLowerCase()}** subscription for won deal **${deal.name}** on **${plan.planName}** at **${amount}** per cycle plus **${plan.setupFee}** setup? This creates a billing record but does not charge a card.`;
    }

    private async requireAccount(tenantId: string, clientId: string, access: CopilotAccess) {
        access.require('clients', 'view');
        const account = await prisma.client.findFirst({ where: mergeWhereWithAccess({ tenantId, id: clientId }, access.clientWhere()), select: { id: true } });
        if (!account) throw new NotFoundError('Linked account is no longer accessible');
    }

    private async execute(draft: Draft, req: Request, access: CopilotAccess): Promise<CopilotResponse> {
        const tenantId = access.tenantId;
        if (draft.action === 'send_proposal') {
            const result = await quotesService.sendQuote(draft.id, tenantId, req.employee!.id);
            return reply(`Proposal **${result.quoteNumber}** was sent. [Open proposals](/proposals)`);
        }
        if (draft.action === 'send_contract') {
            const result = await contractsService.send(draft.id, tenantId, req.user?.userId, undefined, draft.nonce);
            return reply(`Contract **${result.contractNumber}** was sent for signing. [Open contract](/contracts/${draft.id})`);
        }
        if (draft.action === 'send_invoice') {
            const key = automationIdempotencyService.buildKey(tenantId, 'invoice.sent', 'Invoice', draft.id, 'assistant:first-delivery');
            const outcome = await automationIdempotencyService.runOnce(tenantId, key,
                { eventName: 'invoice.sent', entityType: 'Invoice', entityId: draft.id, actionType: 'assistant:first-delivery' },
                async () => {
                    try {
                        return await invoicesService.sendInvoice(draft.id, tenantId, undefined, undefined, req.user?.userId);
                    } catch (error) {
                        throw new AutomationSideEffectUncertainError(`Invoice email outcome is uncertain. Review delivery before retrying. ${String((error as Error).message || '')}`);
                    }
                });
            if (!outcome.executed || !outcome.result) return reply('Invoice send was already processed or is being reviewed. Check the invoice and email activity before trying again.');
            const result = outcome.result;
            return reply(`Invoice **${result.invoiceNumber}** was sent. [Open invoices](/invoice/list)`);
        }
        if (draft.action === 'invoice_from_contract') {
            const result = await contractsService.createInvoiceFromContract(draft.id, tenantId, { actorEmployeeId: req.employee!.id });
            await assertDocumentAccess(tenantId, 'invoice', result.id, 'view', access.dataAccess);
            return reply(`Draft invoice **${result.invoiceNumber}** is ready. It has not been emailed. [Open invoices](/invoice/list)`);
        }
        if (draft.action === 'record_payment') {
            const result = await billingService.recordPayment(tenantId, { invoiceId: draft.id, amount: draft.amount, paymentMethod: draft.paymentMethod }, req.user?.userId, draft.nonce);
            return reply(`Payment **${result.payment?.paymentNumber || result.payment?.id}** was recorded. [Open payments](/payments)`);
        }
        const deal = await prisma.project.findFirst({ where: mergeWhereWithAccess({ tenantId, id: draft.id, deletedAt: null }, access.projectWhere()), select: { clientId: true, contactId: true, salesRepId: true } });
        if (!deal?.clientId) return reply('The deal changed. No subscription was created.');
        const result = await billingService.createSubscription(tenantId, {
            clientId: deal.clientId, projectId: draft.id, contactId: deal.contactId,
            pricingPlanId: draft.planId, billingCycle: draft.cycle,
            ownerId: deal.salesRepId || req.employee!.id, createdById: req.employee!.id,
        }, req.user?.userId);
        await assertDocumentAccess(tenantId, 'subscription', result.id, 'view', access.dataAccess);
        return reply(`Subscription **${result.subscriptionNumber || result.id}** was created. No card was charged. [Open subscriptions](/subscriptions)`);
    }
}

export const copilotDocumentActionService = new CopilotDocumentActionService();
