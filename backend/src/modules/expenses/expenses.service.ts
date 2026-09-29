import { expensesRepository } from './expenses.repository';
import { CreateExpenseDto, UpdateExpenseDto, ExpenseQueryDto, toExpenseResponseDto } from './expenses.dto';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';
import { domainEventOutbox } from '../../common/events/domain-event-outbox.service';
import { activityLogger } from '../../common/services/activity-logger.service';
import { bookkeepingService } from '../accounting-engine';
import { prisma } from '../../config/database';
import { Prisma } from '@prisma/client';

export class ExpensesService {
    private async runFinancialMutation<T>(tenantId: string, work: (client: any) => Promise<T>): Promise<T> {
        await bookkeepingService.setupIfEmpty(tenantId);
        const transaction = (prisma as any).$transaction;
        if (typeof transaction !== 'function') return work(prisma as any);

        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
                return await transaction.call(prisma, work, {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                });
            } catch (error) {
                const retryable = Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2034');
                if (!retryable || attempt === maxAttempts) throw error;
            }
        }
        throw new Error('Unable to complete expense transaction');
    }

    async create(tenantId: string, data: CreateExpenseDto, submittedById?: string) {
        const expense = await this.runFinancialMutation(tenantId, async (client) => {
            const created = await expensesRepository.create(tenantId, data, submittedById || '', client);
            await bookkeepingService.syncExpense(tenantId, created.id, client);
            await domainEventOutbox.enqueue(client, 'expense.created', {
                tenantId,
                expenseId: created.id,
                amount: created.amount,
                category: created.category,
                submittedById,
            }, { entityType: 'Expense', entityId: created.id, dedupeKey: `expense.created:${created.id}` });
            return created;
        });
        const dto = toExpenseResponseDto(expense);

        activityLogger.log({
            tenantId, entityType: 'Expense', entityId: dto.id,
            action: 'CREATE', module: 'expenses',
            description: `Created expense "${dto.id}"`,
            userId: submittedById,
            metadata: { amount: (expense as any).amount, category: (expense as any).category },
        });

        return dto;
    }

    async getById(id: string, tenantId: string) {
        const expense = await expensesRepository.findById(id, tenantId);
        if (!expense) throw new NotFoundError('Expense not found', ErrorCodes.RESOURCE_NOT_FOUND);
        return toExpenseResponseDto(expense);
    }

    async getMany(tenantId: string, query: ExpenseQueryDto) {
        const { data, total } = await expensesRepository.findMany(tenantId, query);
        const page = query.page || 1, limit = query.limit || 20;
        return {
            data: data.map(toExpenseResponseDto),
            meta: { page, limit, total, totalPages: Math.ceil(total / limit), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
        };
    }

    async update(id: string, tenantId: string, data: UpdateExpenseDto) {
        const expense = await this.runFinancialMutation(tenantId, async (client) => {
            const existing = await expensesRepository.findById(id, tenantId, client);
            if (!existing) throw new NotFoundError('Expense not found', ErrorCodes.RESOURCE_NOT_FOUND);
            if (data.status && !['DRAFT', 'PENDING_APPROVAL'].includes(existing.status)) {
                throw new BadRequestError('Posted expenses cannot return to draft or pending approval', ErrorCodes.INVALID_INPUT);
            }
            const updated = await expensesRepository.update(id, tenantId, data, client);
            await bookkeepingService.syncExpense(tenantId, id, client);
            await domainEventOutbox.enqueue(client, 'expense.updated', {
                tenantId,
                expenseId: id,
                amount: updated.amount,
                category: updated.category,
            }, { entityType: 'Expense', entityId: id, dedupeKey: `expense.updated:${id}:${updated.updatedAt.toISOString()}` });
            return updated;
        });
        const dto = toExpenseResponseDto(expense);

        activityLogger.log({
            tenantId, entityType: 'Expense', entityId: dto.id,
            action: 'UPDATE', module: 'expenses',
            description: `Updated expense "${dto.id}"`,
            metadata: { updatedFields: Object.keys(data) },
        });

        return dto;
    }

    async delete(id: string, tenantId: string) {
        await this.runFinancialMutation(tenantId, async (client) => {
            const existing = await expensesRepository.findById(id, tenantId, client);
            if (!existing) throw new NotFoundError('Expense not found', ErrorCodes.RESOURCE_NOT_FOUND);
            await expensesRepository.delete(id, tenantId, client);
            await bookkeepingService.syncExpense(tenantId, id, client);
            await domainEventOutbox.enqueue(client, 'expense.deleted', {
                tenantId,
                expenseId: id,
            }, { entityType: 'Expense', entityId: id, dedupeKey: `expense.deleted:${id}` });
        });

        activityLogger.log({
            tenantId, entityType: 'Expense', entityId: id,
            action: 'DELETE', module: 'expenses',
            description: `Deleted expense "${id}"`,
        });

    }

    async approve(id: string, tenantId: string, approvedById: string) {
        const result = await this.runFinancialMutation(tenantId, async (client) => {
            const existing = await expensesRepository.findById(id, tenantId, client);
            if (!existing) throw new NotFoundError('Expense not found', ErrorCodes.RESOURCE_NOT_FOUND);
            if (existing.status === 'APPROVED') return { expense: existing, changed: false };
            if (!['DRAFT', 'PENDING_APPROVAL'].includes(existing.status)) {
                throw new BadRequestError('Only draft or pending expenses can be approved', ErrorCodes.INVALID_INPUT);
            }
            const approved = await expensesRepository.approve(id, tenantId, approvedById, client);
            await bookkeepingService.syncExpense(tenantId, id, client);
            await domainEventOutbox.enqueue(client, 'expense.approved', {
                tenantId,
                expenseId: id,
                amount: approved.amount,
                approvedById,
            }, { entityType: 'Expense', entityId: id, dedupeKey: `expense.approved:${id}` });
            return { expense: approved, changed: true };
        });
        const dto = toExpenseResponseDto(result.expense);

        if (!result.changed) return dto;

        activityLogger.log({
            tenantId, entityType: 'Expense', entityId: dto.id,
            action: 'STATUS_CHANGE', module: 'expenses',
            description: `Expense "${dto.id}" approved`,
            userId: approvedById,
            metadata: { newStatus: 'APPROVED' },
        });

        return dto;
    }
}

export const expensesService = new ExpensesService();
