jest.mock('../../src/config/database', () => ({ prisma: {
  client: { findFirst: jest.fn() }, contact: { findFirst: jest.fn() }, lead: { findFirst: jest.fn() }, project: { findFirst: jest.fn() },
} }));
jest.mock('../../src/common/access/document-access', () => ({ assertDocumentAccess: jest.fn() }));

import { prisma } from '../../src/config/database';
import { assertDocumentAccess } from '../../src/common/access/document-access';
import { requireAccessibleDocumentLinks } from '../../src/common/middleware/document-access.middleware';

const id = '11111111-1111-4111-8111-111111111111';
const access = { hasFullAccess: false, canAccessAllLeads: false, allowedClientIds: [], allowedProjectIds: [], employeeId: 'employee-a' };

async function check(body: Record<string, unknown>) {
  const next = jest.fn();
  await requireAccessibleDocumentLinks({ context: { tenantId: 'tenant-a' }, dataAccess: access, body } as any, {} as any, next);
  return next.mock.calls[0]?.[0];
}

beforeEach(() => {
  jest.clearAllMocks();
  (prisma.client.findFirst as jest.Mock).mockResolvedValue({ id });
  (prisma.contact.findFirst as jest.Mock).mockResolvedValue({ id });
  (prisma.lead.findFirst as jest.Mock).mockResolvedValue({ id });
  (prisma.project.findFirst as jest.Mock).mockResolvedValue({ id });
  (assertDocumentAccess as jest.Mock).mockResolvedValue(undefined);
});

it('scopes an invoice-linked account, deal, contact and quote to the staff member and tenant', async () => {
  expect(await check({ clientId: id, projectId: id, contactId: id, quoteId: id })).toBeUndefined();
  expect(prisma.client.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.any(Array) }) }));
  expect(prisma.project.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ AND: expect.any(Array) }) }));
  expect(assertDocumentAccess).toHaveBeenCalledWith('tenant-a', 'proposal', id, 'view', access);
});

it('rejects a hidden linked account before creating the document', async () => {
  (prisma.client.findFirst as jest.Mock).mockResolvedValue(null);
  await expect(check({ clientId: id })).resolves.toMatchObject({ statusCode: 404 });
});

it('does not let staff assign a subscription to another employee', async () => {
  await expect(check({ ownerId: id })).resolves.toMatchObject({ statusCode: 403 });
});
