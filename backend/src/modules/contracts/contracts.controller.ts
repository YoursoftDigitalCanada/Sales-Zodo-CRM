import { Request, Response, NextFunction } from 'express';
import { contractsService } from './contracts.service';
import { documentAccessWhere } from '../../common/access/document-access';
import { contractTemplatesService } from './contract-templates.service';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { sendableContractDesignSchema, uploadedContractPdfSchema } from './contract-design.schema';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { contractImportService } from './contract-import.service';
import { prisma } from '../../config/database';
import { assertDocumentAccess } from '../../common/access/document-access';
import { buildClientAccessWhere, buildProjectAccessWhere, mergeWhereWithAccess } from '../../common/access/data-access';
import { NotFoundError } from '../../common/errors/HttpErrors';

export class ContractsController {
    private async assertSendableDesign(id: string, tenantId: string) {
        const contract = await contractsService.getById(id, tenantId);
        if (contract.status === 'DRAFT' && contract.design != null &&
            !uploadedContractPdfSchema.safeParse(contract.design).success &&
            !sendableContractDesignSchema.safeParse(contract.design).success) {
            throw new BadRequestError('Complete the contract document and resolve unsupported tokens before sending.');
        }
    }

    async listTemplates(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await contractTemplatesService.list(req.context.tenantId, req.query as any));
        } catch (err) { next(err); }
    }

    async getTemplate(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await contractTemplatesService.getById(req.params.id, req.context.tenantId));
        } catch (err) { next(err); }
    }

    async createTemplate(req: Request, res: Response, next: NextFunction) {
        try {
            const template = await contractTemplatesService.create(req.context.tenantId, req.body);
            res.status(201).json(template);
        } catch (err) { next(err); }
    }

    async updateTemplate(req: Request, res: Response, next: NextFunction) {
        try {
            res.json(await contractTemplatesService.update(req.params.id, req.context.tenantId, req.body));
        } catch (err) { next(err); }
    }

    async deleteTemplate(req: Request, res: Response, next: NextFunction) {
        try {
            await contractTemplatesService.delete(req.params.id, req.context.tenantId);
            res.status(204).send();
        } catch (err) { next(err); }
    }

    async create(req: Request, res: Response, next: NextFunction) {
        try {
            const tenantId = req.context.tenantId;
            const createdById = req.user!.employeeId!;
            const dto = await contractsService.create(tenantId, req.body, createdById);
            res.status(201).json(dto);
        } catch (err) { next(err); }
    }

    async importDraft(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            res.json(await contractImportService.importDraft(req.context.tenantId, req.file));
        } catch (error) { next(error); }
    }

    async uploadReadyPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            res.json(await contractsService.uploadReadyPdf(req.params.id, req.context.tenantId, req.file, req.user?.userId));
        } catch (error) { next(error); }
    }

    async prepareReadyPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            res.json(await contractsService.prepareReadyPdf(req.params.id, req.context.tenantId, req.body, req.user?.userId));
        } catch (error) { next(error); }
    }

    async getById(req: Request, res: Response, next: NextFunction) {
        try {
            const tenantId = req.context.tenantId;
            const dto = await contractsService.getById(req.params.id, tenantId);
            res.json(dto);
        } catch (err) { next(err); }
    }

    async getMany(req: Request, res: Response, next: NextFunction) {
        try {
            const tenantId = req.context.tenantId;
            const accessWhere = await documentAccessWhere(tenantId, 'contract', 'view', req.dataAccess!);
            const result = await contractsService.getMany(tenantId, req.query as any, accessWhere);
            res.json(result);
        } catch (err) { next(err); }
    }

    async update(req: Request, res: Response, next: NextFunction) {
        try {
            const tenantId = req.context.tenantId;
            const dto = await contractsService.update(req.params.id, tenantId, req.body);
            res.json(dto);
        } catch (err) { next(err); }
    }

    async delete(req: Request, res: Response, next: NextFunction) {
        try {
            const tenantId = req.context.tenantId;
            await contractsService.delete(req.params.id, tenantId);
            res.status(204).send();
        } catch (err) { next(err); }
    }

    async updateStatus(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            if (req.body.status === 'SENT') await this.assertSendableDesign(req.params.id, tenantId);
            const contract = await contractsService.updateStatus(req.params.id, tenantId, req.body.status, req.user?.userId);
            res.json(contract);
        } catch (e) { next(e); }
    }

    async send(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            await this.assertSendableDesign(req.params.id, tenantId);
            const body = sanitizeBody(req.body);
            const contract = await contractsService.send(req.params.id, tenantId, req.user?.userId, body?.recipientEmail, body?.requestId, body?.ownerEmail);
            res.json(contract);
        } catch (e) { next(e); }
    }

    async resendOwner(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            res.json(await contractsService.resendOwnerSigningLink(req.params.id, req.context.tenantId, sanitizeBody(req.body)?.requestId));
        } catch (error) { next(error); }
    }

    async sign(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const contract = await contractsService.sign(req.params.id, tenantId, req.user?.userId);
            res.json(contract);
        } catch (e) { next(e); }
    }

    async decline(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const reason = req.body?.reason;
            if (reason !== undefined && (typeof reason !== 'string' || reason.length > 1000)) {
                res.status(422).json({ message: 'Decline reason must be 1000 characters or fewer.' });
                return;
            }
            const contract = await contractsService.decline(req.params.id, tenantId, req.user?.userId, reason);
            res.json(contract);
        } catch (e) { next(e); }
    }

    async downloadPdf(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const { buffer, fileName } = await contractsService.generatePdf(req.params.id, tenantId);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
            res.send(buffer);
        } catch (e) { next(e); }
    }

    async saveDocument(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const document = await contractsService.saveContractPdfToDocuments(tenantId, req.params.id, req.user?.userId, req.body?.variant === 'signed' ? 'signed' : 'sent');
            res.json(document);
        } catch (e) { next(e); }
    }

    async createInvoice(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const access = req.dataAccess;
            if (!access) throw new NotFoundError('Contract not found');
            if (!access.hasFullAccess) {
                const contract = await prisma.contract.findFirst({ where: { id: req.params.id, tenantId }, select: { clientId: true, quoteId: true, projectId: true } });
                if (!contract?.clientId) throw new NotFoundError('Contract account not found');
                const client = await prisma.client.findFirst({ where: mergeWhereWithAccess({ id: contract.clientId, tenantId }, buildClientAccessWhere(access)), select: { id: true } });
                if (!client) throw new NotFoundError('Contract account not found');
                if (contract.projectId) {
                    const deal = await prisma.project.findFirst({ where: mergeWhereWithAccess({ id: contract.projectId, tenantId, deletedAt: null }, buildProjectAccessWhere(access)), select: { id: true } });
                    if (!deal) throw new NotFoundError('Contract deal not found');
                }
                if (contract.quoteId) await assertDocumentAccess(tenantId, 'proposal', contract.quoteId, 'view', access);
                const existing = await prisma.invoice.findMany({ where: { tenantId, contractId: req.params.id }, select: { id: true } });
                for (const invoice of existing) await assertDocumentAccess(tenantId, 'invoice', invoice.id, 'view', access);
            }
            const invoice = await contractsService.createInvoiceFromContract(req.params.id, tenantId, { actorEmployeeId: req.user?.employeeId });
            if (!access.hasFullAccess) await assertDocumentAccess(tenantId, 'invoice', invoice.id, 'view', access);
            res.status(201).json(invoice);
        } catch (e) { next(e); }
    }
}

export const contractsController = new ContractsController();
