jest.mock('../../src/config/database', () => ({ prisma: {
  quote: { findFirst: jest.fn() }, contract: { findFirst: jest.fn() }, invoice: { findFirst: jest.fn() },
  project: { findFirst: jest.fn() }, client: { findFirst: jest.fn() },
  pricingPlan: { findFirst: jest.fn() }, customerSubscription: { findFirst: jest.fn() },
} }));
jest.mock('../../src/common/access/document-access', () => ({ assertDocumentAccess: jest.fn() }));
jest.mock('../../src/modules/quotes/quotes.service', () => ({ quotesService: { sendQuote: jest.fn() } }));
jest.mock('../../src/modules/contracts/contracts.service', () => ({ contractsService: { send: jest.fn(), createInvoiceFromContract: jest.fn() } }));
jest.mock('../../src/modules/invoices/invoices.service', () => ({ invoicesService: { sendInvoice: jest.fn() } }));
jest.mock('../../src/modules/billing/billing.service', () => ({ billingService: { recordPayment: jest.fn(), createSubscription: jest.fn() } }));
jest.mock('../../src/modules/automation/automation-idempotency.service', () => ({
  AutomationSideEffectUncertainError: class AutomationSideEffectUncertainError extends Error {},
  automationIdempotencyService: { buildKey: jest.fn().mockReturnValue('invoice-send-key'), runOnce: jest.fn() },
}));
jest.mock('../../src/modules/copilot/copilot-session.service', () => ({ copilotSessionService: {
  getState: jest.fn(), setState: jest.fn(), clearState: jest.fn(), consumePendingAction: jest.fn(),
} }));

import { copilotDocumentActionService } from '../../src/modules/copilot/copilot-document-action.service';
import { copilotSessionService } from '../../src/modules/copilot/copilot-session.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { prisma } from '../../src/config/database';
import { assertDocumentAccess } from '../../src/common/access/document-access';
import { quotesService } from '../../src/modules/quotes/quotes.service';
import { contractsService } from '../../src/modules/contracts/contracts.service';
import { billingService } from '../../src/modules/billing/billing.service';
import { invoicesService } from '../../src/modules/invoices/invoices.service';
import { automationIdempotencyService } from '../../src/modules/automation/automation-idempotency.service';

const id = '11111111-1111-4111-8111-111111111111';
const planId = '22222222-2222-4222-8222-222222222222';
const req = { employee: { id: 'employee-a' }, user: { userId: 'user-a' } } as any;
let state: any;

function access(grants: string[]) {
  return new CopilotAccess({ ...req,
    context: { tenantId: 'tenant-a' }, tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'finance', 'invoices', 'payments', 'subscriptions', 'projects', 'clients'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...grants],
    dataAccess: { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a' },
  } as any);
}

async function say(message: string, grants: string[]) {
  return copilotDocumentActionService.tryHandle(req, message, access(grants));
}

beforeEach(() => {
  jest.clearAllMocks();
  state = {};
  (copilotSessionService.getState as jest.Mock).mockImplementation(async () => state);
  (copilotSessionService.setState as jest.Mock).mockImplementation(async (_tenant, _employee, next) => { state = next; });
  (copilotSessionService.clearState as jest.Mock).mockImplementation(async () => { state = {}; });
  (copilotSessionService.consumePendingAction as jest.Mock).mockImplementation(async (_tenant, _employee, kind, nonce) => {
    if (state.pendingAction?.kind !== kind || state.pendingAction?.nonce !== nonce) return null;
    const pending = state.pendingAction;
    state = {};
    return pending;
  });
  (assertDocumentAccess as jest.Mock).mockResolvedValue(undefined);
  (prisma.quote.findFirst as jest.Mock).mockResolvedValue({ quoteNumber: 'QT-1', status: 'DRAFT', total: 1200, currency: 'CAD', client: { primaryEmail: 'buyer@example.com' } });
  (prisma.invoice.findFirst as jest.Mock).mockResolvedValue({ invoiceNumber: 'INV-1', status: 'SENT', amountDue: 100, total: 100, currency: 'CAD', client: { primaryEmail: 'buyer@example.com' } });
});

it('sends an accessible proposal only after confirmation and consumes the nonce once', async () => {
  const grants = [PERMISSIONS.QUOTES_UPDATE];
  expect((await say(`send proposal ${id}`, grants))?.answer).toContain('Reply **yes**');
  expect(quotesService.sendQuote).not.toHaveBeenCalled();
  (quotesService.sendQuote as jest.Mock).mockResolvedValue({ quoteNumber: 'QT-1' });
  expect((await say('yes', grants))?.answer).toContain('was sent');
  expect(quotesService.sendQuote).toHaveBeenCalledTimes(1);
  expect(quotesService.sendQuote).toHaveBeenCalledWith(id, 'tenant-a', 'employee-a');
  expect(await say('yes', grants)).toBeNull();
});

it('rechecks grants and draft status before side effects', async () => {
  const grants = [PERMISSIONS.QUOTES_UPDATE];
  await say(`send proposal ${id}`, grants);
  await expect(say('yes', [])).rejects.toMatchObject({ statusCode: 403 });
  expect(quotesService.sendQuote).not.toHaveBeenCalled();
  (prisma.quote.findFirst as jest.Mock).mockResolvedValue({ quoteNumber: 'QT-1', status: 'SENT', total: 1200, currency: 'CAD' });
  await expect(say('yes', grants)).rejects.toMatchObject({ statusCode: 400 });
  expect(quotesService.sendQuote).not.toHaveBeenCalled();
});

it('records a payment through the idempotent billing service after a balance check', async () => {
  const grants = [PERMISSIONS.INVOICES_UPDATE, PERMISSIONS.PAYMENTS_CREATE];
  expect((await say(`record payment for invoice ${id} amount 50 via BANK_TRANSFER`, grants))?.answer).toContain('may activate a subscription');
  (billingService.recordPayment as jest.Mock).mockResolvedValue({ payment: { paymentNumber: 'PAY-1' } });
  expect((await say('yes', grants))?.answer).toContain('PAY-1');
  expect(billingService.recordPayment).toHaveBeenCalledWith('tenant-a', { invoiceId: id, amount: 50, paymentMethod: 'BANK_TRANSFER' }, 'user-a', expect.any(String));
  expect((billingService.recordPayment as jest.Mock).mock.calls[0][3]).toMatch(/^[0-9a-f-]{36}$/);
});

it('sends an invoice through a persistent idempotency lease after confirmation', async () => {
  (prisma.invoice.findFirst as jest.Mock).mockResolvedValue({ invoiceNumber: 'INV-1', status: 'DRAFT', amountDue: 100, total: 100, currency: 'CAD', client: { primaryEmail: 'buyer@example.com' } });
  const grants = [PERMISSIONS.INVOICES_UPDATE];
  expect((await say(`send invoice ${id}`, grants))?.answer).toContain('Reply **yes**');
  (invoicesService.sendInvoice as jest.Mock).mockResolvedValue({ invoiceNumber: 'INV-1' });
  (automationIdempotencyService.runOnce as jest.Mock).mockImplementation(async (_tenant, _key, _meta, fn) => ({ executed: true, result: await fn() }));
  expect((await say('yes', grants))?.answer).toContain('INV-1');
  expect(automationIdempotencyService.runOnce).toHaveBeenCalledWith('tenant-a', 'invoice-send-key', expect.objectContaining({ entityId: id }), expect.any(Function));
  expect(invoicesService.sendInvoice).toHaveBeenCalledTimes(1);
});

it('creates invoices only from an accessible signed sales contract', async () => {
  (prisma.contract.findFirst as jest.Mock).mockResolvedValue({ contractNumber: 'CT-1', status: 'ACTIVE', kind: 'SALES', clientId: id, value: 100, currency: 'CAD' });
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ id });
  (prisma.invoice.findFirst as jest.Mock).mockResolvedValue(null);
  const grants = [PERMISSIONS.CONTRACTS_UPDATE, PERMISSIONS.INVOICES_CREATE, PERMISSIONS.CLIENTS_VIEW];
  expect((await say(`create invoice from contract ${id}`, grants))?.answer).toContain('does not send an email');
  (contractsService.createInvoiceFromContract as jest.Mock).mockResolvedValue({ id, invoiceNumber: 'INV-2' });
  expect((await say('yes', grants))?.answer).toContain('INV-2');
  expect(contractsService.createInvoiceFromContract).toHaveBeenCalledWith(id, 'tenant-a', { actorEmployeeId: 'employee-a' });
  expect(assertDocumentAccess).toHaveBeenCalledWith('tenant-a', 'invoice', id, 'view', expect.any(Object));
});

it('sends a draft contract through its signing lifecycle with a stable request ID', async () => {
  (prisma.contract.findFirst as jest.Mock).mockResolvedValue({ contractNumber: 'CT-1', status: 'DRAFT', kind: 'SALES', clientId: id, value: 100, currency: 'CAD', signingRecipientEmail: 'buyer@example.com', ownerSignerEmail: 'owner@example.com' });
  const grants = [PERMISSIONS.CONTRACTS_UPDATE];
  expect((await say(`send contract ${id}`, grants))?.answer).toContain('owner@example.com');
  (contractsService.send as jest.Mock).mockResolvedValue({ contractNumber: 'CT-1' });
  expect((await say('yes', grants))?.answer).toContain('was sent');
  expect(contractsService.send).toHaveBeenCalledWith(id, 'tenant-a', 'user-a', undefined, expect.any(String));
});

it('uses an active plan and won deal for subscription creation', async () => {
  (prisma.project.findFirst as jest.Mock).mockResolvedValue({ id, name: 'Acme CRM', clientId: id, contactId: null, salesRepId: 'employee-a', dealStatus: 'Won' });
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ id });
  (prisma.pricingPlan.findFirst as jest.Mock).mockResolvedValue({ planName: 'Team', monthlyPrice: 50, annualPrice: 500, setupFee: 0 });
  (prisma.customerSubscription.findFirst as jest.Mock).mockResolvedValue(null);
  const grants = [PERMISSIONS.SUBSCRIPTIONS_CREATE, PERMISSIONS.PROJECTS_VIEW, PERMISSIONS.CLIENTS_VIEW];
  expect((await say(`create subscription for deal ${id} with plan ${planId} monthly`, grants))?.answer).toContain('does not charge a card');
  (billingService.createSubscription as jest.Mock).mockResolvedValue({ id, subscriptionNumber: 'SUB-1' });
  expect((await say('yes', grants))?.answer).toContain('SUB-1');
  expect(billingService.createSubscription).toHaveBeenCalledWith('tenant-a', expect.objectContaining({ projectId: id, clientId: id, pricingPlanId: planId, billingCycle: 'MONTHLY', createdById: 'employee-a' }), 'user-a');
  expect(assertDocumentAccess).toHaveBeenCalledWith('tenant-a', 'subscription', id, 'view', expect.any(Object));
});

it('does not allow payment recording when the payments module is disabled', async () => {
  const denied = new CopilotAccess({ ...req,
    context: { tenantId: 'tenant-a' }, tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'finance', 'invoices'] } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, PERMISSIONS.INVOICES_UPDATE, PERMISSIONS.PAYMENTS_CREATE],
    dataAccess: { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a' },
  } as any);
  await expect(copilotDocumentActionService.tryHandle(req, `record payment for invoice ${id} amount 10 via CASH`, denied)).rejects.toMatchObject({ statusCode: 403 });
  expect(billingService.recordPayment).not.toHaveBeenCalled();
});

it('never signs on behalf of a recipient', async () => {
  expect((await say(`sign contract ${id}`, []))?.answer).toContain('cannot sign');
  expect(contractsService.send).not.toHaveBeenCalled();
});
