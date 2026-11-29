import { z } from 'zod';
import { quotesService } from '../quotes/quotes.service';
import { contractsService } from '../contracts/contracts.service';
import { invoicesService } from '../invoices/invoices.service';
import { billingService } from '../billing/billing.service';
import { assertDocumentAccess } from '../../common/access/document-access';
import { CopilotAccess, CopilotResource } from './copilot-permission.guard';
import { CopilotResponse } from './copilot-intelligence.service';

type DocumentKind = 'proposal' | 'contract' | 'invoice' | 'payment';
const UUID = z.string().uuid();
const RESOURCE: Record<DocumentKind, CopilotResource> = {
    proposal: 'quotes', contract: 'contracts', invoice: 'invoices', payment: 'payments',
};

function response(answer: string): CopilotResponse {
    return { answer, suggestedActions: [], suggestedFollowUps: [] };
}

class CopilotDocumentPreviewService {
    async tryHandle(message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
        const intent = message.trim().match(/^(?:please\s+)?(?:show|view|open|summarize)\s+(?:the\s+)?(proposal|contract|invoice|payment)\s+([\w-]+)$/i);
        if (!intent) return null;
        const kind = intent[1].toLowerCase() as DocumentKind;
        access.requireDocumentModule(RESOURCE[kind] as 'quotes' | 'contracts' | 'invoices' | 'payments', 'view');
        if (!UUID.safeParse(intent[2]).success) return response(`Enter the ${kind} ID as a UUID.`);
        const id = intent[2];
        const tenantId = access.tenantId;
        await assertDocumentAccess(tenantId, kind, id, 'view', access.dataAccess);

        if (kind === 'proposal') {
            const proposal = await quotesService.getById(id, tenantId);
            return response(`**Proposal ${proposal.quoteNumber}**\n- Title: ${proposal.title}\n- Status: ${proposal.status}\n- Account: ${proposal.client?.clientName || 'None'}\n- Total: ${proposal.currency} ${proposal.total}\n- Valid until: ${proposal.validUntil.toISOString().slice(0, 10)}\n\n[Open proposals](/proposals)`);
        }
        if (kind === 'contract') {
            const contract = await contractsService.getById(id, tenantId);
            return response(`**Contract ${contract.contractNumber}**\n- Title: ${contract.title}\n- Status: ${contract.status}\n- Account: ${contract.client?.clientName || 'None'}\n- Value: ${contract.showValue ? `${contract.currency} ${contract.value}` : 'Hidden'}\n- Signing status: ${contract.signingStatus || 'Not sent'}\n\n[Open contract](/contracts/${contract.id})`);
        }
        if (kind === 'invoice') {
            const invoice = await invoicesService.getById(id, tenantId);
            return response(`**Invoice ${invoice.invoiceNumber}**\n- Status: ${invoice.status}\n- Account: ${invoice.client?.clientName || 'None'}\n- Total: ${invoice.currency} ${invoice.total}\n- Amount due: ${invoice.currency} ${invoice.amountDue}\n- Due: ${invoice.dueDate.toISOString().slice(0, 10)}\n\n[Open invoices](/invoice/list)`);
        }
        const payment = await billingService.getPayment(id, tenantId);
        return response(`**Payment ${payment.paymentNumber || payment.id}**\n- Status: ${payment.status}\n- Account: ${payment.client?.clientName || 'None'}\n- Amount: ${payment.amount.toString()}\n- Invoice: ${payment.invoice?.invoiceNumber || 'Not linked'}\n- Date: ${payment.paymentDate.toISOString().slice(0, 10)}\n\n[Open payments](/payments)`);
    }
}

export const copilotDocumentPreviewService = new CopilotDocumentPreviewService();
