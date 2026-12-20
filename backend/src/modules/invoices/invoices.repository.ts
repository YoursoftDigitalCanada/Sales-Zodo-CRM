import { Prisma } from '@prisma/client';
import type { CreateInvoiceDto, UpdateInvoiceDto, InvoiceQueryDto, RecordInvoicePaymentDto } from '@contracts/invoice';
import { prisma } from '../../config/database';
import { BadRequestError, ConflictError, NotFoundError } from '../../common/errors/HttpErrors';
import { ledgerMoney } from '../accounting-engine/ledger/ledger-money';
import { parsePaymentIdempotencyKey, paymentRequestFingerprint } from './payment-idempotency';
import { recurrenceCreateData, recurrenceUpdateData } from './invoice-recurrence';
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

function itemAmount(item: { quantity?: number; unitPrice?: number; rate?: number; amount?: number; lineTotal?: number }) {
    const amount = item.amount ?? item.lineTotal ?? new Prisma.Decimal(String(item.quantity ?? 0))
        .times(new Prisma.Decimal(String(item.unitPrice ?? item.rate ?? 0)));
    return new Prisma.Decimal(String(amount))
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

function calculateTotals(
    items: Array<{ quantity?: number; unitPrice?: number; rate?: number; amount?: number; lineTotal?: number }>,
    taxRate?: number | null,
    discountAmount?: number | null,
) {
    const lineAmounts = items.map(itemAmount);
    const subtotal = lineAmounts.reduce((sum, amount) => sum.plus(amount), new Prisma.Decimal(0));
    const requestedDiscount = ledgerMoney(discountAmount ?? 0);
    if (requestedDiscount.lessThan(0)) throw new BadRequestError('Discount cannot be negative');
    const discount = Prisma.Decimal.min(requestedDiscount, subtotal);
    const taxableAmount = subtotal.minus(discount);
    const rate = new Prisma.Decimal(String(taxRate ?? 0)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const taxAmount = taxableAmount.times(rate).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const total = taxableAmount.plus(taxAmount);
    return {
        subtotal: subtotal.toFixed(2), taxAmount: taxAmount.toFixed(2),
        discountAmount: discount.toFixed(2), total: total.toFixed(2), amountDue: total.toFixed(2),
        lineAmounts: lineAmounts.map((amount) => amount.toFixed(2)),
    };
}

function invoiceDates(issueValue: Date | string | undefined, dueValue: Date | string | undefined) {
    const issueDate = issueValue ? new Date(issueValue) : new Date();
    const dueDate = dueValue ? new Date(dueValue) : new Date(NaN);
    if (Number.isNaN(issueDate.getTime()) || Number.isNaN(dueDate.getTime())
        || dueDate.toISOString().slice(0, 10) < issueDate.toISOString().slice(0, 10)) {
        throw new BadRequestError('Invoice due date must be on or after the issue date');
    }
    return { issueDate, dueDate };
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
    if (status === 'SUCCESSFUL') return ledgerMoney(payment.amount);
    if (status === 'PARTIALLY_REFUNDED') {
        return Prisma.Decimal.max(ledgerMoney(payment.amount).minus(ledgerMoney(payment.refundAmount ?? 0)), 0);
    }
    return new Prisma.Decimal(0);
}

function isTransactionWriteConflict(error: unknown) {
    return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2034');
}

export class InvoicesRepository {
    private async findPaymentReplay(database: Prisma.TransactionClient, id: string, tenantId: string, key: string, fingerprint: string) {
        const prior = await database.invoicePayment.findFirst({ where: { tenantId, idempotencyKey: key } });
        if (!prior) return null;
        if (prior.invoiceId !== id || prior.requestFingerprint !== fingerprint) {
            throw new ConflictError('Idempotency-Key was already used for a different payment request');
        }
        const invoice = await database.invoice.findFirst({ where: { id, tenantId }, include: invoiceInclude });
        if (!invoice) throw new NotFoundError('Invoice not found');
        return Object.assign(invoice, { recordedPayment: prior, paymentWasCreated: false });
    }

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
        const dates = invoiceDates(data.issueDate ?? data.invoiceDate, data.dueDate);
        const { subtotal, taxAmount, discountAmount, total, amountDue, lineAmounts } = calculateTotals(
            data.items as any,
            data.taxRate as any,
            data.discountAmount as any,
        );

        const recurrence = recurrenceCreateData(data as any, dates.issueDate);

        const create = (client: Pick<Prisma.TransactionClient, 'invoice'>) => client.invoice.create({
            data: {
                tenantId,
                invoiceNumber: data.invoiceNumber,
                ...recurrence,
                clientId: data.clientId || undefined,
                contactId: (data as any).contactId || undefined,
                contractId: (data as any).contractId || undefined,
                automationKey,
                issueDate: dates.issueDate,
                dueDate: dates.dueDate,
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
                discountAmount,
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
                            amount: lineAmounts[index],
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

            const changingDates = data.issueDate !== undefined || (data as any).invoiceDate !== undefined || data.dueDate !== undefined;
            const dates = changingDates
                ? invoiceDates(data.issueDate ?? (data as any).invoiceDate ?? existing.issueDate, data.dueDate ?? existing.dueDate)
                : null;

            const changingAmounts = Boolean(data.items || data.taxRate !== undefined || data.discountAmount !== undefined);
            const changingFinancialLinks = ['clientId', 'currency', 'projectId', 'quoteId', 'contractId']
                .some((field) => (data as any)[field] !== undefined && (data as any)[field] !== (existing as any)[field]);
            if (changingAmounts || changingFinancialLinks || (data.status !== undefined && data.status !== existing.status)) {
                const paymentCount = await tx.invoicePayment.count({ where: { invoiceId: id, tenantId } });
                if (paymentCount > 0 || Number(existing.amountPaid || 0) > 0) {
                    throw new BadRequestError('Invoices with payments cannot change amounts or status');
                }
            }

            const recurrence = recurrenceUpdateData(data as any, existing as any, dates?.issueDate ?? existing.issueDate);

            let totals = {};
            let lineAmounts: string[] = [];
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
                lineAmounts = calculated.lineAmounts;
                totals = {
                    subtotal: calculated.subtotal,
                    taxAmount: calculated.taxAmount,
                    discountAmount: calculated.discountAmount,
                    total: calculated.total,
                    amountDue: calculated.amountDue,
                };
                if (data.items) {
                    await tx.invoiceItem.deleteMany({ where: { invoiceId: id, tenantId } });
                }
            }

            const updated = await tx.invoice.update({
                where: { id_tenantId: { id, tenantId } },
                data: {
                    ...(data.invoiceNumber !== undefined && { invoiceNumber: data.invoiceNumber }),
                    ...((data.issueDate !== undefined || (data as any).invoiceDate !== undefined) && { issueDate: dates!.issueDate }),
                    ...(data.dueDate !== undefined && { dueDate: dates!.dueDate }),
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
                    ...recurrence,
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
                                    amount: lineAmounts[index],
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
        onRecorded?: (tx: Prisma.TransactionClient, payment: Record<string, any>, invoice: Record<string, any>, previous: Record<string, any>) => Promise<void>,
        idempotencyKey?: string,
    ) {
        const paymentAmount = ledgerMoney(data.amount, true);
        const key = parsePaymentIdempotencyKey(idempotencyKey);
        const reference = data.reference?.trim() || null;
        const fingerprint = key ? paymentRequestFingerprint(id, data) : undefined;

        try {
            return await this.runSerializable(async (tx) => {
                if (key && fingerprint) {
                    const replay = await this.findPaymentReplay(tx, id, tenantId, key, fingerprint);
                    if (replay) return replay;
                }
                const invoice = await tx.invoice.findFirst({ where: { id, tenantId } });
                if (!invoice) throw new NotFoundError('Invoice not found');
                if (invoice.status === 'CANCELLED') {
                    throw new BadRequestError('Cancelled invoices cannot accept payments');
                }

                const existingPayments = await tx.invoicePayment.findMany({
                    where: { invoiceId: id, tenantId },
                    select: { amount: true, refundAmount: true, status: true },
                });
                const currentAmountPaid = existingPayments.reduce(
                    (sum, payment) => sum.plus(effectivePaymentAmount(payment)),
                    new Prisma.Decimal(0),
                );
                const invoiceTotal = ledgerMoney(invoice.total);
                const currentBalance = Prisma.Decimal.max(invoiceTotal.minus(currentAmountPaid), 0);
                if (paymentAmount.greaterThan(currentBalance)) {
                    throw new BadRequestError('Payment cannot exceed invoice balance');
                }

                const payment = await tx.invoicePayment.create({
                    data: {
                        invoiceId: id,
                        clientId: invoice.clientId,
                        projectId: invoice.projectId,
                        tenantId,
                        idempotencyKey: key || null,
                        requestFingerprint: fingerprint || null,
                        amount: paymentAmount.toFixed(2),
                        paymentMethod: data.paymentMethod,
                        paymentDate: data.paymentDate ? new Date(data.paymentDate) : new Date(),
                        reference,
                        notes: data.notes ?? null,
                    },
                });

                const nextAmountPaid = currentAmountPaid.plus(paymentAmount);
                const nextAmountDue = Prisma.Decimal.max(invoiceTotal.minus(nextAmountPaid), 0);

                const updatedInvoice = await tx.invoice.update({
                    where: { id_tenantId: { id, tenantId } },
                    data: {
                        amountPaid: nextAmountPaid.toFixed(2),
                        amountDue: nextAmountDue.toFixed(2),
                        paidAt: nextAmountDue.isZero() ? (invoice.paidAt || new Date()) : null,
                        status: nextAmountDue.isZero() ? 'PAID' : 'PARTIALLY_PAID',
                    },
                    include: invoiceInclude,
                });

                if (onRecorded) await onRecorded(tx, payment, updatedInvoice, invoice);

                return Object.assign(updatedInvoice, { recordedPayment: payment, paymentWasCreated: true });
            });
        } catch (error) {
            if (!key || !fingerprint || !error || typeof error !== 'object' || (error as { code?: string }).code !== 'P2002') {
                throw error;
            }
            const replay = await this.findPaymentReplay(prisma, id, tenantId, key, fingerprint);
            if (replay) return replay;
            throw error;
        }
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
