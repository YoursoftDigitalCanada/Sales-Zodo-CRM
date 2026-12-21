import { Request, Response, NextFunction } from 'express';
import { clientsService } from './clients.service';
import {
    sendSuccess,
    sendCreated,
    sendNoContent,
} from '../../common/utils/responseFormatter';
import { CreateClientDto, UpdateClientDto } from './clients.dto';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { CLIENT_LOGO_FOLDER } from './clients-logo-upload.middleware';

export class ClientsController {
    /**
     * POST /clients
     * Create a new client
     */
    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const data = sanitizeBody<CreateClientDto>(req.body);

            const client = await clientsService.create(tenantId, data as CreateClientDto, req.user?.userId);

            sendCreated(res, client, 'Organization created successfully');
        } catch (error) {
            next(error);
        }
    }

    /**
     * GET /clients
     * Get clients with filters and pagination
     */
    async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const query = req.query as any;

            const result = await clientsService.getMany(tenantId, query, req.dataAccess);

            sendSuccess(res, result.data, undefined, 200, result.meta);
        } catch (error) {
            next(error);
        }
    }

    /**
     * GET /clients/:id
     * Get client by ID
     */
    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const { id } = req.params;

            const client = await clientsService.getById(id, tenantId);

            sendSuccess(res, client);
        } catch (error) {
            next(error);
        }
    }

    /**
     * PUT /clients/:id
     * Update client
     */
    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const { id } = req.params;
            const data = sanitizeBody<UpdateClientDto>(req.body);

            const client = await clientsService.update(id, tenantId, data as UpdateClientDto);

            sendSuccess(res, client, 'Organization updated successfully');
        } catch (error) {
            next(error);
        }
    }

    /**
     * POST /clients/:id/logo
     * Store an uploaded logo file and point the organization's clientLogo at it.
     */
    async uploadLogo(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const file = (req as Request & { file?: Express.Multer.File }).file;
            if (!file) {
                throw new BadRequestError('Logo file is required');
            }
            const tenantId = req.context.tenantId;
            const publicPath = `/uploads/${tenantId}/${CLIENT_LOGO_FOLDER}/${file.filename}`;
            const client = await clientsService.update(req.params.id, tenantId, { clientLogo: publicPath } as UpdateClientDto);
            sendSuccess(res, client, 'Logo uploaded');
        } catch (error) {
            next(error);
        }
    }

    /**
     * DELETE /clients/:id
     * Delete client
     */
    async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const tenantId = req.context.tenantId;
            const { id } = req.params;

            await clientsService.delete(id, tenantId);

            sendNoContent(res);
        } catch (error) {
            next(error);
        }
    }
}

export const clientsController = new ClientsController();
