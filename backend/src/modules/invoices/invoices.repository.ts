import { Prisma } from '@prisma/client';
import type { CreateInvoiceDto, UpdateInvoiceDto, InvoiceQueryDto, RecordInvoicePaymentDto } from '@contracts/invoice';
import { prisma } from '../../config/database';
import { BadRequestError, NotFoundError } from '../../common/errors/HttpErrors';
const invoiceInclude = {
    client: {
        select: {
            id: true,
            clientName: true,
            companyName: true,
            primaryEmail: true,
            primaryPhone: true,
            streetAddress: true,
            city: true,
            province: true,
            postalCode: true,
            country: true,
        },
    },
    contact: {
        select: {
            id: true,
            contactName: true,
            email: true,
            officePhone: true,
            mobilePhone: true,
        },
    },
    quote: { select: { id: true, quoteNumber: true } },
    project: { select: { id: true, name: true, projectNumber: true } },
    contract: { select: { id: true, contractNumber: true, title: true } },
    items: true,
    payments: {
        orderBy: { paymentDate: 'desc' as const },
    },
};

function calculateTotals(
    items: Array<{ quantity?: number; unitPrice?: number; rate?: number; amount?: number; lineTotal?: number }>,
    taxRate?: number | null,
    discountAmount?: number | null,
) {
    const subtotal = items.reduce((sum, item) => {
        const amt = Number(item.amount || item.lineTotal || ((item.quantity || 0) * (item.unitPrice ?? item.rate ?? 0)));
        return sum + amt;
    }, 0);
    const safeTaxRate = taxRate ? Number(taxRate) : 0;
    const safeDiscount = discountAmount ? Math.max(Number(discountAmount), 0) : 0;
    const discount = Math.min(safeDiscount, subtotal);
    const taxableAmount = Math.max(subtotal - discount, 0);
    const taxAmount = safeTaxRate ? (taxableAmount * safeTaxRate) / 100 : 0;
    const total = Math.max(taxableAmount + taxAmount, 0);
    return { subtotal, taxAmount, total, amountDue: total };
}

function invoiceSnapshotData(data: Record<string, any>) {
    return {
        ...(data.paymentTerms !== undefined && { paymentTerms: data.paymentTerms }),
        ...(data.taxProvince !== undefined && { taxProvince: data.taxProvince }),
        ...(data.taxRates !== undefined && { taxRates: data.taxRates as Prisma.InputJsonValue }),
        ...(data.businessName !== undefined && { businessName: data.businessName }),
        ...(data.businessEmail !== undefined && { businessEmail: data.businessEmail }),
        ...(data.businessPhone !== undefined && { businessPhone: data.businessPhone }),
        ...(data.businessAddress !== undefined && { businessAddress: data.businessAddress as Prisma.InputJsonValue }),
        ...(data.businessGstHstNumber !== undefined && { businessGstHstNumber: data.businessGstHstNumber }),
        ...(data.clientBusinessName !== undefined && { clientBusinessName: data.clientBusinessName }),
        ...(data.clientEmail !== undefined && { clientEmail: data.clientEmail }),
        ...(data.clientPhone !== undefined && { clientPhone: data.clientPhone }),
        ...(data.clientAddress !== undefined && { clientAddress: data.clientAddress as Prisma.InputJsonValue }),
        ...(data.clientGstHstNumber !== undefined && { clientGstHstNumber: data.clientGstHstNumber }),
    };
}

function effectivePaymentAmount(payment: { amount: unknown; refundAmount?: unknown; status?: unknown }) {
    const status = String(payment.status || 'SUCCESSFUL').toUpperCase();
    if (status === 'SUCCESSFUL') return Number(payment.amount || 0);
    if (status === 'PARTIALLY_REFUNDED') {
        return Math.max(Number(payment.amount || 0) - Number(payment.refundAmount || 0), 0);
    }
    return 0;
}

function isTransactionWriteConflict(error: unknown) {
    return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2034');
}

export class InvoicesRepository {
    private async runSerializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
        const maxAttempts = 3;
        for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
            try {
                return await prisma.$transaction(work, {
                    isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
                });
            } catch (error) {
                if (!isTransactionWriteConflict(error) || attempt === maxAttempts) throw error;
            }
        }
        throw new Error('Unable to complete invoice transaction');
    }

    async create(
        tenantId: string,
        data: CreateInvoiceDto,
        onCreated?: (tx: Prisma.TransactionClient, invoice: any) => Promise<void>,
        automationKey?: string,
    ) {
        const { subtotal, taxAmount, total, amountDue } = calculateTotals(
            data.items as any,
            data.taxRate as any,
            data.discountAmount as any,
        );

        const create = (client: Pick<Prisma.TransactionClient, 'invoice'>) => client.invoice.create({
            data: {
                tenantId,
                invoiceNumber: data.invoiceNumber,
                clientId: data.clientId || undefined,
                contactId: (data as any).contactId || undefined,
                contractId: (data as any).contractId || undefined,
                automationKey,
                issueDate: data.issueDate ? new Date(data.issueDate) : data.invoiceDate ? new Date(data.invoiceDate as any) : new Date(),
                dueDate: new Date(data.dueDate),
                currency: data.currency || 'USD',
                status: 'DRAFT',
                ...invoiceSnapshotData(data as any),
                taxRate: data.taxRate,
                notes: data.notes,
                terms: data.terms,
                quoteId: (data as any).quoteId || undefined,
                projectId: (data as any).projectId || undefined,
                subtotal,
                taxAmount,
                discountAmount: data.discountAmount ?? 0,
                total,
                amountPaid: 0,
                amountDue,
                items: {
                    create: data.items.map((item: any, index: number) => {
                        const itemName = item.itemName || item.name || item.description || `Item ${index + 1}`;
                        const details = item.details ?? (item.itemName || item.name ? item.description : null);
                        return {
                            tenantId,
                            itemName,
                            details: details || null,
                            description: itemName,
                            quantity: item.quantity || 0,
                            unitPrice: item.unitPrice ?? item.rate ?? 0,
                            amount: item.amount || item.lineTotal || ((item.quantity || 0) * (item.unitPrice ?? item.rate ?? 0)),
                            taxRate: item.taxRate,
                            sortOrder: item.sortOrder || index,
                        };
                    }),
                },
            } as any,
            include: invoiceInclude,
        });
        if (!onCreated) return create(prisma);
        return this.runSerializable(async (tx) => {
            const invoice = await create(tx);
            await onCreated(tx, invoice);
            return invoice;
        });
    }

    async findById(id: string, tenantId: string) {
        return prisma.invoice.findFirst({ where: { id, tenantId }, include: invoiceInclude });
    }

    async findMany(tenantId: string, query: InvoiceQueryDto) {
        const { page = 1, limit = 20, search, status, clientId, startDate, endDate, sortBy = 'issueDate', sortOrder = 'desc' } = query;
        const where: Prisma.InvoiceWhereInput = {
            tenantId,
            ...(status && { status }),
            ...(clientId && { clientId }),
            ...((query as any).contactId && { contactId: (query as any).contactId }),
            ...((query as any).quoteId && { quoteId: (query as any).quoteId }),
            ...((query as any).projectId && { projectId: (query as any).projectId }),
            ...((query as any).contractId && { contractId: (query as any).contractId }),
            ...((startDate || endDate) && {
                issueDate: {
                    ...(startDate && { gte: new Date(startDate) }),
                    ...(endDate && { lte: new Date(endDate) }),
                },
            }),
            ...(search && {
                OR: [
                    { invoiceNumber: { contains: search, mode: 'insensitive' as const } },
                ],
            }),
        };
        const [data, total] = await Promise.all([
            prisma.invoice.findMany({ where, include: invoiceInclude, orderBy: { [sortBy]: sortOrder }, skip: (page - 1) * limit, take: limit }),
            prisma.invoice.count({ where }),
        ]);
        return { data, total };
    }

    async update(
        id: string,
        tenantId: string,
        data: UpdateInvoiceDto,
        onUpdated?: (tx: Prisma.TransactionClient, updated: any, previous: any) => Promise<void>,
    ) {
        return this.runSerializable(async (tx) => {
            const existing = await tx.invoice.findFirst({ where: { id, tenantId } });
            if (!existing) throw new NotFoundError('Invoice not found');
            if (data.status && ['PAID', 'PARTIALLY_PAID', 'REFUNDED'].includes(data.status)) {
                throw new BadRequestError('Payment status is managed through invoice payments');
            }
            if (data.status === 'DRAFT' && (existing.status !== 'DRAFT' || existing.sentAt || existing.viewedAt)) {
                throw new BadRequestError('Issued invoices cannot return to draft');
            }

            const changingAmounts = Boolean(data.items || data.taxRate !== undefined || data.discountAmount !== undefined);
            if (changingAmounts || (data.status !== undefined && data.status !== existing.status)) {
                const paymentCount = await tx.invoicePayment.count({ where: { invoiceId: id, tenantId } });
                if (paymentCount > 0 || Number(existing.amountPaid || 0) > 0) {
                    throw new BadRequestError('Invoices with payments cannot change amounts or status');
                }
            }

            let totals = {};
            if (changingAmounts) {
                const itemsForTotals = data.items
                    ? (data.items as any)
                    : await tx.invoiceItem.findMany({
                        where: { invoiceId: id, tenantId },
                        select: { quantity: true, unitPrice: true, amount: true },
                    });

                const calculated = calculateTotals(
                    itemsForTotals as any,
                    data.taxRate !== undefined ? (data.taxRate as any) : existing.taxRate,
                    data.discountAmount !== undefined ? (data.discountAmount as any) : existing.discountAmount,
                );
                totals = calculated;
                if (data.items) {
                    await tx.invoiceItem.deleteMany({ where: { invoiceId: id, tenantId } });
                }
            }

            const updated = await tx.invoice.update({
                where: { id_tenantId: { id, tenantId } },
                data: {
                    ...(data.invoiceNumber !== undefined && { invoiceNumber: data.invoiceNumber }),
                    ...((data.issueDate !== undefined || (data as any).invoiceDate !== undefined) && {
                        issueDate: new Date((data.issueDate ?? (data as any).invoiceDate) as any),
                    }),
                    ...(data.dueDate !== undefined && { dueDate: new Date(data.dueDate) }),
                    ...((data as any).sentAt !== undefined && { sentAt: new Date((data as any).sentAt) }),
                    ...((data as any).viewedAt !== undefined && { viewedAt: new Date((data as any).viewedAt) }),
                    ...(data.currency !== undefined && { currency: data.currency }),
                    ...(data.status !== undefined && { status: data.status }),
                    ...invoiceSnapshotData(data as any),
                    ...(data.taxRate !== undefined && { taxRate: data.taxRate }),
                    ...(data.clientId !== undefined && { clientId: data.clientId }),
                    ...((data as any).contactId !== undefined && { contactId: (data as any).contactId }),
                    ...((data as any).contractId !== undefined && { contractId: (data as any).contractId }),
                    ...((data as any).quoteId !== undefined && { quoteId: (data as any).quoteId }),
                    ...((data as any).projectId !== undefined && { projectId: (data as any).projectId }),
                    ...(data.notes !== undefined && { notes: data.notes }),
                    ...(data.terms !== undefined && { terms: data.terms }),
                    ...(data.discountAmount !== undefined && { discountAmount: data.discountAmount }),
                    ...totals,
                    ...(data.items && {
                        items: {
                            create: data.items.map((item: any, index: number) => {
                                const itemName = item.itemName || item.name || item.description || `Item ${index + 1}`;
                                const details = item.details ?? (item.itemName || item.name ? item.description : null);
                                return {
                                    tenantId,
                                    itemName,
                                    details: details || null,
                                    description: itemName,
                                    quantity: item.quantity || 0,
                                    unitPrice: item.unitPrice ?? item.rate ?? 0,
                                    amount: item.amount || item.lineTotal || ((item.quantity || 0) * (item.unitPrice ?? item.rate ?? 0)),
                                    taxRate: item.taxRate,
                                    sortOrder: item.sortOrder || index,
                                };
                            }),
                        },
                    }),
                } as any,
                include: invoiceInclude,
            });
            if (onUpdated) await onUpdated(tx, updated, existing);
            return updated;
        });
    }

    async markAsPaid(id: string, tenantId: string) {
        // Verify tenant ownership
        const invoice = await prisma.invoice.findFirst({ where: { id, tenantId } });
        if (!invoice) throw new Error('Invoice not found or access denied');

        return prisma.invoice.update({
            where: { id_tenantId: { id, tenantId } },
            data: { status: 'PAID', paidAt: new Date(), amountPaid: invoice.total || 0, amountDue: 0 },
            include: invoiceInclude,
        });
    }

    async recordPayment(
        id: string,
        tenantId: string,
        data: RecordInvoicePaymentDto,
        onRecorded?: (tx: Prisma.TransactionClient, payment: Record<string, any>, invoice: Record<string, any>) => Promise<void>,
    ) {
        const paymentAmount = Number(data.amount || 0);
        if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
            throw new Error('Payment amount must be greater than zero');
        }

        return this.runSerializable(async (tx) => {
            const invoice = await tx.invoice.findFirst({ where: { id, tenantId } });
            if (!invoice) throw new Error('Invoice not found or access denied');
            if (invoice.status === 'CANCELLED') {
                throw new BadRequestError('Cancelled invoices cannot accept payments');
            }

            const existingPayments = await tx.invoicePayment.findMany({
                where: { invoiceId: id, tenantId },
                select: { amount: true, refundAmount: true, status: true },
            });
            const currentAmountPaid = existingPayments.reduce(
                (sum, payment) => sum + effectivePaymentAmount(payment),
                0,
            );
            const invoiceTotal = Number(invoice.total || 0);
            const currentBalance = Math.max(invoiceTotal - currentAmountPaid, 0);
            if (paymentAmount > currentBalance) {
                throw new Error('Payment cannot exceed invoice balance');
            }

            const payment = await tx.invoicePayment.create({
                data: {
                    invoiceId: id,
                    clientId: invoice.clientId,
                    projectId: invoice.projectId,
                    tenantId,
                    amount: paymentAmount,
                    paymentMethod: data.paymentMethod,
                    paymentDate: data.paymentDate ? new Date(data.paymentDate) : new Date(),
                    reference: data.reference ?? null,
                    notes: data.notes ?? null,
                },
            });

            const nextAmountPaid = currentAmountPaid + paymentAmount;
            const nextAmountDue = Math.max(invoiceTotal - nextAmountPaid, 0);

            const updatedInvoice = await tx.invoice.update({
                where: { id_tenantId: { id, tenantId } },
                data: {
                    amountPaid: nextAmountPaid,
                    amountDue: nextAmountDue,
                    paidAt: nextAmountDue === 0 ? (invoice.paidAt || new Date()) : null,
                    status: nextAmountDue === 0 ? 'PAID' : 'PARTIALLY_PAID',
                },
                include: invoiceInclude,
            });

            if (onRecorded) await onRecorded(tx, payment, updatedInvoice);

            return Object.assign(updatedInvoice, { recordedPayment: payment });
        });
    }

    async delete(id: string, tenantId: string) {
        return this.runSerializable(async (tx) => {
            const existing = await tx.invoice.findFirst({ where: { id, tenantId } });
            if (!existing) throw new NotFoundError('Invoice not found');
            if (existing.status !== 'DRAFT' || existing.sentAt || existing.viewedAt || existing.paidAt) {
                throw new BadRequestError('Only draft invoices without payments can be deleted');
            }
            const paymentCount = await tx.invoicePayment.count({ where: { invoiceId: id, tenantId } });
            if (paymentCount > 0) {
                throw new BadRequestError('Only draft invoices without payments can be deleted');
            }

            await tx.invoiceItem.deleteMany({ where: { invoiceId: id, tenantId } });
            const deleted = await tx.invoice.deleteMany({
                where: {
                    id,
                    tenantId,
                    status: 'DRAFT',
                    sentAt: null,
                    viewedAt: null,
                    paidAt: null,
                    payments: { none: {} },
                },
            });
            if (deleted.count !== 1) {
                throw new BadRequestError('Only draft invoices without payments can be deleted');
            }
            return existing;
        });
    }
}

export const invoicesRepository = new InvoicesRepository();
