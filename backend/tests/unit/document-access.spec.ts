jest.mock('../../src/config/database', () => ({ prisma: {
  documentAccessGrant: { findMany: jest.fn(), upsert: jest.fn() },
  quote: { count: jest.fn() }, proposal: { count: jest.fn() }, contract: { count: jest.fn() },
  invoice: { count: jest.fn() }, invoicePayment: { count: jest.fn() }, customerSubscription: { count: jest.fn() },
  employee: { count: jest.fn() },
} }));

import { prisma } from '../../src/config/database';
import { assertDocumentAccess, documentAccessWhere, setDocumentGrant } from '../../src/common/access/document-access';
import { DataAccessContext } from '../../src/common/access/data-access';

const tenant = '11111111-1111-4111-8111-111111111111';
const employee = '22222222-2222-4222-8222-222222222222';
const document = '33333333-3333-4333-8333-333333333333';
const restricted: DataAccessContext = { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: employee };

beforeEach(() => {
  jest.clearAllMocks();
  (prisma.documentAccessGrant.findMany as jest.Mock).mockResolvedValue([]);
});

it('filters staff lists by creator or explicit same-tenant document grant', async () => {
  (prisma.documentAccessGrant.findMany as jest.Mock).mockResolvedValue([{ documentId: document }]);
  const where = await documentAccessWhere(tenant, 'invoice', 'view', restricted);
  expect(where).toEqual({ tenantId: tenant, OR: [{ id: { in: [document] } }, { createdById: employee }] });
  expect(prisma.documentAccessGrant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { tenantId: tenant, kind: 'invoice', employeeId: employee, canView: true } }));
});

it('requires edit grants for mutation and never treats view as edit', async () => {
  await documentAccessWhere(tenant, 'contract', 'edit', restricted);
  expect(prisma.documentAccessGrant.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ canEdit: true }) }));
  (prisma.contract.count as jest.Mock).mockResolvedValue(0);
  await expect(assertDocumentAccess(tenant, 'contract', document, 'edit', restricted)).rejects.toMatchObject({ statusCode: 404 });
  expect(prisma.contract.count).toHaveBeenCalledWith({ where: { AND: [{ id: document, tenantId: tenant }, expect.objectContaining({ tenantId: tenant })] } });
});

it('allows a full-access role only inside its tenant', async () => {
  (prisma.invoice.count as jest.Mock).mockResolvedValue(1);
  await expect(assertDocumentAccess(tenant, 'invoice', document, 'view', { ...restricted, hasFullAccess: true })).resolves.toBeUndefined();
  expect(prisma.invoice.count).toHaveBeenCalledWith({ where: { AND: [{ id: document, tenantId: tenant }, { tenantId: tenant }] } });
  expect(prisma.documentAccessGrant.findMany).not.toHaveBeenCalled();
});

it('keeps payments linked to accessible invoices in the same tenant', async () => {
  const where = await documentAccessWhere(tenant, 'payment', 'view', restricted);
  const invoiceScope = { tenantId: tenant, OR: [{ id: { in: [] } }, { createdById: employee }] };
  expect(where).toEqual({ tenantId: tenant, OR: [
    { AND: [{ id: { in: [] } }, { OR: [{ invoiceId: null }, { invoice: { is: invoiceScope } }] }] },
    { invoice: { is: invoiceScope } },
  ] });
});

it('validates document and employee tenant before granting and makes edit imply view', async () => {
  (prisma.quote.count as jest.Mock).mockResolvedValue(1);
  (prisma.employee.count as jest.Mock).mockResolvedValue(1);
  await setDocumentGrant(tenant, 'proposal', document, employee, { canView: false, canEdit: true, canDelete: false });
  expect(prisma.documentAccessGrant.upsert).toHaveBeenCalledWith(expect.objectContaining({
    where: { tenantId_employeeId_kind_documentId: { tenantId: tenant, employeeId: employee, kind: 'proposal', documentId: document } },
    create: expect.objectContaining({ canView: true, canEdit: true, canDelete: false }),
  }));
  (prisma.employee.count as jest.Mock).mockResolvedValue(0);
  await expect(setDocumentGrant(tenant, 'proposal', document, employee, { canView: true, canEdit: false, canDelete: false })).rejects.toMatchObject({ statusCode: 404 });
});
