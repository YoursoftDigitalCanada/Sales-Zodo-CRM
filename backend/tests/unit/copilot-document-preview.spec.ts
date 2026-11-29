jest.mock('../../src/modules/quotes/quotes.service', () => ({ quotesService: { getById: jest.fn() } }));
jest.mock('../../src/modules/contracts/contracts.service', () => ({ contractsService: { getById: jest.fn() } }));
jest.mock('../../src/modules/invoices/invoices.service', () => ({ invoicesService: { getById: jest.fn() } }));
jest.mock('../../src/modules/billing/billing.service', () => ({ billingService: { getPayment: jest.fn() } }));
jest.mock('../../src/common/access/document-access', () => ({ assertDocumentAccess: jest.fn() }));

import { copilotDocumentPreviewService } from '../../src/modules/copilot/copilot-document-preview.service';
import { CopilotAccess } from '../../src/modules/copilot/copilot-permission.guard';
import { PERMISSIONS } from '../../src/common/constants/permissions';
import { quotesService } from '../../src/modules/quotes/quotes.service';
import { contractsService } from '../../src/modules/contracts/contracts.service';
import { invoicesService } from '../../src/modules/invoices/invoices.service';
import { billingService } from '../../src/modules/billing/billing.service';
import { assertDocumentAccess } from '../../src/common/access/document-access';

const id = '11111111-1111-4111-8111-111111111111';

function access(full: boolean, grants: string[] = []) {
  return new CopilotAccess({
    context: { tenantId: 'tenant-a' },
    tenant: { id: 'tenant-a', settings: { enabledModules: ['ai-assistant', 'finance', 'invoices', 'payments'] } },
    employee: { id: 'employee-a', role: { name: 'Sales', isSystemRole: false } },
    permissions: [PERMISSIONS.SALES_ASSISTANT_VIEW, ...grants],
    dataAccess: { hasFullAccess: full, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a' },
  } as any);
}

beforeEach(() => { jest.clearAllMocks(); (assertDocumentAccess as jest.Mock).mockResolvedValue(undefined); });

it('denies restricted users without document grants even with module permissions', async () => {
  (assertDocumentAccess as jest.Mock).mockRejectedValue({ statusCode: 404 });
  const grants = [PERMISSIONS.QUOTES_VIEW, PERMISSIONS.CONTRACTS_VIEW, PERMISSIONS.INVOICES_VIEW, PERMISSIONS.PAYMENTS_VIEW];
  for (const kind of ['proposal', 'contract', 'invoice', 'payment']) {
    await expect(copilotDocumentPreviewService.tryHandle(`Show ${kind} ${id}`, access(false, grants))).rejects.toMatchObject({ statusCode: 404 });
  }
  expect(quotesService.getById).not.toHaveBeenCalled();
  expect(contractsService.getById).not.toHaveBeenCalled();
  expect(invoicesService.getById).not.toHaveBeenCalled();
  expect(billingService.getPayment).not.toHaveBeenCalled();
});

it('requires the specific document module grant before reading', async () => {
  await expect(copilotDocumentPreviewService.tryHandle(`Show invoice ${id}`, access(true, [PERMISSIONS.QUOTES_VIEW]))).rejects.toMatchObject({ statusCode: 403 });
  expect(invoicesService.getById).not.toHaveBeenCalled();
});

it('uses tenant-scoped services and returns only a concise proposal preview', async () => {
  (quotesService.getById as jest.Mock).mockResolvedValue({
    id, quoteNumber: 'P-001', title: 'CRM annual plan', status: 'DRAFT', client: { clientName: 'Acme' },
    currency: 'CAD', total: 1200, validUntil: new Date('2099-12-01T00:00:00Z'), publicToken: 'must-not-leak',
  });
  const result = await copilotDocumentPreviewService.tryHandle(`Show proposal ${id}`, access(true, [PERMISSIONS.QUOTES_VIEW]));
  expect(result?.answer).toContain('Proposal P-001');
  expect(result?.answer).not.toContain('must-not-leak');
  expect(quotesService.getById).toHaveBeenCalledWith(id, 'tenant-a');
  expect(assertDocumentAccess).toHaveBeenCalledWith('tenant-a', 'proposal', id, 'view', expect.any(Object));
});

it('allows a restricted user with a record grant to preview only that record', async () => {
  (invoicesService.getById as jest.Mock).mockResolvedValue({ invoiceNumber: 'INV-1', status: 'SENT', client: { clientName: 'Acme' }, currency: 'CAD', total: 100, amountDue: 100, dueDate: new Date('2099-12-01') });
  const result = await copilotDocumentPreviewService.tryHandle(`Show invoice ${id}`, access(false, [PERMISSIONS.INVOICES_VIEW]));
  expect(result?.answer).toContain('INV-1');
  expect(assertDocumentAccess).toHaveBeenCalledWith('tenant-a', 'invoice', id, 'view', expect.any(Object));
});

it('respects a hidden contract value', async () => {
  (contractsService.getById as jest.Mock).mockResolvedValue({
    id, contractNumber: 'CT-01', title: 'Service agreement', status: 'SENT',
    client: { clientName: 'Acme' }, showValue: false, currency: 'CAD', value: 99999,
    signingStatus: 'PENDING',
  });
  const result = await copilotDocumentPreviewService.tryHandle(`Show contract ${id}`, access(true, [PERMISSIONS.CONTRACTS_VIEW]));
  expect(result?.answer).toContain('Hidden');
  expect(result?.answer).not.toContain('99999');
});
