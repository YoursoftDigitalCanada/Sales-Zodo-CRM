import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { invoicesService } from './invoices.service';
import { initialNextRecurringAt, isRecurringFrequency } from './invoice-recurrence';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_INTERVAL_MS = 60 * 60 * 1000;
const BATCH_LIMIT = 50;

/** The automationKey marks one generated copy per template and period, so a second run cannot duplicate it. */
export function recurringAutomationKey(templateId: string, scheduledFor: Date): string {
    return `recurring:${templateId}:${scheduledFor.toISOString()}`;
}

function isUniqueViolation(error: unknown): error is { code: string; meta?: { target?: unknown } } {
    return Boolean(error && typeof error === 'object' && (error as { code?: string }).code === 'P2002');
}

function num(value: unknown): number | undefined {
    if (value === null || value === undefined) return undefined;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Recurring invoices. Runs inside the existing background-jobs process on a plain timer
 * (no queue, no extra service). Each run copies every recurring template whose
 * nextRecurringAt has passed into a new DRAFT invoice (the same status the create flow
 * gives every new invoice; nothing is emailed), then advances nextRecurringAt.
 *
 * Idempotency: the copy is created with a per-period automationKey (unique per tenant), and
 * the schedule only advances with a conditional update on the nextRecurringAt that was read.
 * Two overlapping runs, or a crash between the two steps, cannot produce a duplicate.
 */
export class InvoiceRecurringService {
    private intervalId: ReturnType<typeof setInterval> | null = null;
    private running = false;

    start(): void {
        if (this.intervalId) return;
        const intervalMs = Number(process.env.INVOICE_RECURRING_INTERVAL_MS) || DEFAULT_INTERVAL_MS;
        setImmediate(() => { void this.tick(); });
        this.intervalId = setInterval(() => { void this.tick(); }, intervalMs);
        logger.info('[InvoiceRecurring] Recurring invoice generator started', { intervalMs });
    }

    stop(): void {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            this.intervalId = null;
        }
    }

    private async tick(): Promise<void> {
        if (this.running) return;
        this.running = true;
        try {
            await this.processDueRecurringInvoices();
        } catch (error) {
            logger.error('[InvoiceRecurring] Run failed', { error: error instanceof Error ? error.message : String(error) });
        } finally {
            this.running = false;
        }
    }

    async processDueRecurringInvoices(now: Date = new Date(), limit = BATCH_LIMIT): Promise<{ created: number; skipped: number }> {
        const templates = await prisma.invoice.findMany({
            where: {
                isRecurring: true,
                recurringFrequency: { not: null },
                nextRecurringAt: { lte: now },
                status: { notIn: ['CANCELLED', 'REFUNDED'] },
                tenant: { status: { in: ['ACTIVE', 'TRIAL'] } },
            },
            include: { items: { orderBy: { sortOrder: 'asc' } } },
            orderBy: { nextRecurringAt: 'asc' },
            take: limit,
        });

        let created = 0;
        let skipped = 0;
        for (const template of templates) {
            try {
                if (await this.generateNext(template, now)) created += 1;
                else skipped += 1;
            } catch (error) {
                skipped += 1;
                logger.warn('[InvoiceRecurring] Could not generate recurring invoice', {
                    tenantId: template.tenantId,
                    invoiceId: template.id,
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
        return { created, skipped };
    }

    /** Returns true when this call created the copy for the period. */
    async generateNext(template: any, now: Date = new Date()): Promise<boolean> {
        const frequency = template.recurringFrequency;
        const scheduledFor: Date | null = template.nextRecurringAt ? new Date(template.nextRecurringAt) : null;
        if (!isRecurringFrequency(frequency) || !scheduledFor || scheduledFor.getTime() > now.getTime()) return false;

        const automationKey = recurringAutomationKey(template.id, scheduledFor);
        let createdHere = false;
        const existing = await prisma.invoice.findFirst({
            where: { tenantId: template.tenantId, automationKey },
            select: { id: true },
        });
        if (!existing) {
            createdHere = await this.createCopy(template, scheduledFor, automationKey);
        }

        // Next run is counted from the template's issue date so month-end dates do not drift
        // (Jan 31 -> Feb 28 -> Mar 31). It is always strictly after the period just generated.
        const next = initialNextRecurringAt(new Date(template.issueDate), frequency, scheduledFor);
        const advanced = await prisma.invoice.updateMany({
            where: { id: template.id, tenantId: template.tenantId, isRecurring: true, nextRecurringAt: scheduledFor },
            data: { nextRecurringAt: next },
        });
        if (createdHere || advanced.count > 0) {
            logger.info('[InvoiceRecurring] Recurring period processed', {
                tenantId: template.tenantId, invoiceId: template.id, scheduledFor, next, createdHere,
            });
        }
        return createdHere;
    }

    private async createCopy(template: any, scheduledFor: Date, automationKey: string): Promise<boolean> {
        const issueDate = scheduledFor;
        const termDays = Math.max(0, Math.round((new Date(template.dueDate).getTime() - new Date(template.issueDate).getTime()) / DAY_MS));
        const dueDate = new Date(issueDate.getTime() + termDays * DAY_MS);
        const items = (template.items || []).map((item: any, index: number) => ({
            itemName: item.itemName || item.description,
            details: item.details ?? null,
            description: item.description,
            quantity: num(item.quantity) ?? 0,
            unitPrice: num(item.unitPrice) ?? 0,
            taxRate: num(item.taxRate) ?? null,
            sortOrder: item.sortOrder ?? index,
        }));
        if (items.length === 0) throw new Error('Recurring invoice has no line items to copy');

        for (let attempt = 0; attempt < 3; attempt += 1) {
            const invoiceNumber = await this.generateInvoiceNumber(template.tenantId);
            try {
                await invoicesService.create(template.tenantId, {
                    invoiceNumber,
                    clientId: template.clientId,
                    contactId: template.contactId || undefined,
                    projectId: template.projectId || undefined,
                    contractId: template.contractId || undefined,
                    issueDate: issueDate.toISOString(),
                    dueDate: dueDate.toISOString(),
                    paymentTerms: template.paymentTerms ?? undefined,
                    currency: template.currency,
                    taxProvince: template.taxProvince ?? undefined,
                    taxRate: num(template.taxRate) ?? null,
                    taxRates: Array.isArray(template.taxRates) ? template.taxRates : [],
                    businessName: template.businessName ?? undefined,
                    businessEmail: template.businessEmail ?? undefined,
                    businessPhone: template.businessPhone ?? undefined,
                    businessAddress: template.businessAddress ?? undefined,
                    businessGstHstNumber: template.businessGstHstNumber ?? undefined,
                    clientBusinessName: template.clientBusinessName ?? undefined,
                    clientEmail: template.clientEmail ?? undefined,
                    clientPhone: template.clientPhone ?? undefined,
                    clientAddress: template.clientAddress ?? undefined,
                    clientGstHstNumber: template.clientGstHstNumber ?? undefined,
                    discountAmount: num(template.discountAmount) ?? 0,
                    notes: template.notes ?? undefined,
                    terms: template.terms ?? undefined,
                    sendReminder: template.sendReminder ?? true,
                    isRecurring: false,
                    recurringParentId: template.id,
                    items,
                } as any, { automationKey });
                return true;
            } catch (error) {
                if (!isUniqueViolation(error)) throw error;
                // Another run already made this period's copy: nothing to do.
                const winner = await prisma.invoice.findFirst({
                    where: { tenantId: template.tenantId, automationKey },
                    select: { id: true },
                });
                if (winner) return false;
                // Otherwise the invoice number was taken in the meantime: pick a new one.
                if (attempt === 2) throw error;
            }
        }
        return false;
    }

    /** Next free number using the tenant's invoice prefix (same scheme as other generated invoices). */
    private async generateInvoiceNumber(tenantId: string): Promise<string> {
        const settings = await prisma.tenantSettings.findUnique({ where: { tenantId }, select: { invoicePrefix: true } });
        const prefix = settings?.invoicePrefix || 'INV-';
        const count = await prisma.invoice.count({ where: { tenantId } });
        let next = count + 1;
        for (let attempt = 0; attempt < 10_000; attempt += 1) {
            const candidate = `${prefix}${String(next).padStart(5, '0')}`;
            const taken = await prisma.invoice.findFirst({ where: { tenantId, invoiceNumber: candidate }, select: { id: true } });
            if (!taken) return candidate;
            next += 1;
        }
        throw new Error('Unable to allocate a unique invoice number');
    }
}

export const invoiceRecurringService = new InvoiceRecurringService();
