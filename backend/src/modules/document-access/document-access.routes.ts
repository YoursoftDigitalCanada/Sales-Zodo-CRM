import { Router } from 'express';
import { z } from 'zod';
import { loadEmployee } from '../../common/middleware/auth.middleware';
import { loadDataAccess } from '../../common/middleware/data-access.middleware';
import { ForbiddenError } from '../../common/errors/HttpErrors';
import { prisma } from '../../config/database';
import { DocumentKind, setDocumentGrant } from '../../common/access/document-access';

const router = Router();
const paramsSchema = z.object({ kind: z.enum(['proposal', 'legacy-proposal', 'contract', 'invoice', 'payment', 'subscription']), id: z.string().uuid(), employeeId: z.string().uuid() });
const bodySchema = z.object({ canView: z.boolean(), canEdit: z.boolean(), canDelete: z.boolean() }).strict();
router.use(loadEmployee, loadDataAccess);
router.use((req, _res, next) => req.dataAccess?.hasFullAccess ? next() : next(new ForbiddenError('Only company owners and administrators can manage document grants')));

router.get('/:kind/:id', async (req, res, next) => {
    try {
        const { kind, id } = paramsSchema.omit({ employeeId: true }).parse(req.params);
        const grants = await prisma.documentAccessGrant.findMany({ where: { tenantId: req.context.tenantId, kind, documentId: id }, select: { employeeId: true, canView: true, canEdit: true, canDelete: true } });
        res.json({ data: grants });
    } catch (error) { next(error); }
});
router.put('/:kind/:id/:employeeId', async (req, res, next) => {
    try {
        const { kind, id, employeeId } = paramsSchema.parse(req.params);
        const permissions = bodySchema.parse(req.body);
        await setDocumentGrant(req.context.tenantId, kind as DocumentKind, id, employeeId, permissions);
        res.status(204).send();
    } catch (error) { next(error); }
});
router.delete('/:kind/:id/:employeeId', async (req, res, next) => {
    try {
        const { kind, id, employeeId } = paramsSchema.parse(req.params);
        await prisma.documentAccessGrant.deleteMany({ where: { tenantId: req.context.tenantId, kind, documentId: id, employeeId } });
        res.status(204).send();
    } catch (error) { next(error); }
});

export default router;
