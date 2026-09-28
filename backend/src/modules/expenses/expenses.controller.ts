import { Request, Response, NextFunction } from 'express';
import { expensesService } from './expenses.service';
import { sendSuccess, sendCreated, sendNoContent } from '../../common/utils/responseFormatter';
import { sanitizeBody } from '../../common/utils/sanitize-body';
import { UnauthorizedError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

export class ExpensesController {
    private employeeId(req: Request): string {
        const employeeId = req.context.employeeId || req.employee?.id || req.user?.employeeId;
        if (!employeeId) {
            throw new UnauthorizedError('Employee context not found', ErrorCodes.EMPLOYEE_NOT_FOUND);
        }
        return employeeId;
    }

    async create(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const expense = await expensesService.create(req.context.tenantId, sanitizeBody(req.body), this.employeeId(req));
            sendCreated(res, expense, 'Expense created');
        } catch (e) { next(e); }
    }

    async getMany(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const result = await expensesService.getMany(req.context.tenantId, req.query as any);
            sendSuccess(res, result.data, undefined, 200, result.meta);
        } catch (e) { next(e); }
    }

    async getById(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const expense = await expensesService.getById(req.params.id, req.context.tenantId);
            sendSuccess(res, expense);
        } catch (e) { next(e); }
    }

    async update(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const expense = await expensesService.update(req.params.id, req.context.tenantId, sanitizeBody(req.body));
            sendSuccess(res, expense, 'Expense updated');
        } catch (e) { next(e); }
    }

    async approve(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            const expense = await expensesService.approve(req.params.id, req.context.tenantId, this.employeeId(req));
            sendSuccess(res, expense, 'Expense approved');
        } catch (e) { next(e); }
    }

    async delete(req: Request, res: Response, next: NextFunction): Promise<void> {
        try {
            await expensesService.delete(req.params.id, req.context.tenantId);
            sendNoContent(res);
        } catch (e) { next(e); }
    }
}

export const expensesController = new ExpensesController();
