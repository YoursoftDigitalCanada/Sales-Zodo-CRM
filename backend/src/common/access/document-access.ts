import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { NotFoundError } from '../errors/HttpErrors';
import { DataAccessContext } from './data-access';

export type DocumentKind = 'proposal' | 'legacy-proposal' | 'contract' | 'invoice' | 'payment' | 'subscription';
export type DocumentOperation = 'view' | 'edit' | 'delete';

const MODEL: Record<DocumentKind, 'quote' | 'proposal' | 'contract' | 'invoice' | 'invoicePayment' | 'customerSubscription'> = {
    proposal: 'quote', 'legacy-proposal': 'proposal', contract: 'contract', invoice: 'invoice', payment: 'invoicePayment', subscription: 'customerSubscription',
};

export async function documentAccessWhere(
    tenantId: string,
    kind: DocumentKind,
    operation: DocumentOperation,
    access: DataAccessContext,
): Promise<Record<string, unknown>> {
    if (access.hasFullAccess) return { tenantId };
    if (!access.employeeId) return { tenantId, id: '__no_access__' };

    const grants = await prisma.documentAccessGrant.findMany({
        where: {
            tenantId, kind, employeeId: access.employeeId,
            ...(operation === 'view' ? { canView: true } : operation === 'edit' ? { canEdit: true } : { canDelete: true }),
        },
        select: { documentId: true },
    });
    const permitted: Record<string, unknown>[] = [{ id: { in: grants.map((grant) => grant.documentId) } }];
    if (kind === 'subscription') {
        permitted.push({ ownerId: access.employeeId });
        permitted.push({ createdById: access.employeeId });
    } else if (kind === 'payment') {
        const invoiceWhere = await documentAccessWhere(tenantId, 'invoice', operation, access);
        return { tenantId, OR: [
            { AND: [{ id: { in: grants.map((grant) => grant.documentId) } }, { OR: [{ invoiceId: null }, { invoice: { is: invoiceWhere } }] }] },
            { invoice: { is: invoiceWhere } },
        ] };
    } else {
        permitted.push({ createdById: access.employeeId });
    }
    return { tenantId, OR: permitted };
}

export async function assertDocumentAccess(
    tenantId: string,
    kind: DocumentKind,
    id: string,
    operation: DocumentOperation,
    access: DataAccessContext,
): Promise<void> {
    const where = { AND: [{ id, tenantId }, await documentAccessWhere(tenantId, kind, operation, access)] };
    const model = MODEL[kind];
    const count = await (prisma[model] as unknown as { count(args: { where: unknown }): Promise<number> }).count({ where });
    if (count !== 1) throw new NotFoundError(`${kind} not found`);
}

export function mergeDocumentWhere<T extends Record<string, unknown>>(base: T, accessWhere: Record<string, unknown>): T {
    return { AND: [base, accessWhere] } as unknown as T;
}

export async function setDocumentGrant(
    tenantId: string,
    kind: DocumentKind,
    documentId: string,
    employeeId: string,
    permissions: Pick<Prisma.DocumentAccessGrantCreateInput, 'canView' | 'canEdit' | 'canDelete'>,
): Promise<void> {
    const model = MODEL[kind];
    const [documentCount, employeeCount] = await Promise.all([
        (prisma[model] as unknown as { count(args: { where: unknown }): Promise<number> }).count({ where: { id: documentId, tenantId } }),
        prisma.employee.count({ where: { id: employeeId, tenantId } }),
    ]);
    if (documentCount !== 1 || employeeCount !== 1) throw new NotFoundError('Document or employee not found');
    const normalized = {
        canView: Boolean(permissions.canView || permissions.canEdit || permissions.canDelete),
        canEdit: Boolean(permissions.canEdit),
        canDelete: Boolean(permissions.canDelete),
    };
    await prisma.documentAccessGrant.upsert({
        where: { tenantId_employeeId_kind_documentId: { tenantId, employeeId, kind, documentId } },
        create: { tenantId, employeeId, kind, documentId, ...normalized },
        update: normalized,
    });
}
