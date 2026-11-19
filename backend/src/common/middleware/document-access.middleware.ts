import { Request, Response, NextFunction } from 'express';
import { assertDocumentAccess, DocumentKind, DocumentOperation } from '../access/document-access';
import { buildClientAccessWhere, buildContactAccessWhere, buildLeadAccessWhere, buildProjectAccessWhere, mergeWhereWithAccess } from '../access/data-access';
import { prisma } from '../../config/database';
import { ForbiddenError } from '../errors/HttpErrors';
import { NotFoundError } from '../errors/HttpErrors';

export function requireDocumentAccess(kind: DocumentKind, operation: DocumentOperation = 'view') {
    return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
        try {
            if (!req.dataAccess) throw new ForbiddenError('Document access context is unavailable');
            await assertDocumentAccess(req.context.tenantId, kind, req.params.id, operation, req.dataAccess);
            next();
        } catch (error) { next(error); }
    };
}

export function requireFullDocumentAccess(req: Request, _res: Response, next: NextFunction): void {
    if (req.dataAccess?.hasFullAccess) return next();
    next(new ForbiddenError('Only company owners and administrators can import finance documents'));
}

export async function requireAccessibleDocumentLinks(req: Request, _res: Response, next: NextFunction): Promise<void> {
    try {
        const access = req.dataAccess;
        if (!access) throw new ForbiddenError('Document access context is unavailable');
        if (access.hasFullAccess) return next();
        const tenantId = req.context.tenantId;
        const body = req.body || {};
        if (body.ownerId && body.ownerId !== access.employeeId) throw new ForbiddenError('Cannot assign a finance record to another employee');
        const checks: Array<Promise<unknown>> = [];
        const clientId = body.clientId || body.accountId;
        if (clientId) checks.push(prisma.client.findFirst({ where: mergeWhereWithAccess({ tenantId, id: clientId }, buildClientAccessWhere(access)), select: { id: true } }));
        if (body.contactId) checks.push(prisma.contact.findFirst({ where: mergeWhereWithAccess({ tenantId, id: body.contactId }, buildContactAccessWhere(access)), select: { id: true } }));
        if (body.leadId) checks.push(prisma.lead.findFirst({ where: mergeWhereWithAccess({ tenantId, id: body.leadId }, buildLeadAccessWhere(access)), select: { id: true } }));
        const projectId = body.projectId || body.dealId;
        if (projectId) checks.push(prisma.project.findFirst({ where: mergeWhereWithAccess({ tenantId, id: projectId, deletedAt: null }, buildProjectAccessWhere(access)), select: { id: true } }));
        if (body.quoteId || body.proposalId) checks.push(assertDocumentAccess(tenantId, 'proposal', body.quoteId || body.proposalId, 'view', access).then(() => true));
        if (body.contractId) checks.push(assertDocumentAccess(tenantId, 'contract', body.contractId, 'view', access).then(() => true));
        const results = await Promise.all(checks);
        if (results.some((record) => !record)) throw new NotFoundError('Linked record not found or inaccessible');
        next();
    } catch (error) { next(error); }
}
