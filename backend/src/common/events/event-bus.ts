import { EventEmitter } from 'events';
import { createHash } from 'crypto';
import { logger } from '../utils/logger';

// ── Event Type Definitions ──────────────────────────────────────────────

export interface LeadCreatedEvent {
    tenantId: string;
    leadId: string;
    leadName: string;
    ownerId?: string;
    ownerUserId?: string;
    source?: string;
    email?: string;
    phone?: string;
    companyName?: string;
    serviceType?: string;
    propertyAddress?: string;
    leadNumber?: string;
}

export interface LeadStatusChangedEvent {
    tenantId: string;
    leadId: string;
    leadName: string;
    oldStatus: string;
    newStatus: string;
    ownerId?: string;
    ownerUserId?: string;
    email?: string;
    companyName?: string;
}

export interface LeadUpdatedEvent {
    tenantId: string;
    leadId: string;
    leadName?: string;
    changedFields: string[];
    ownerId?: string;
    ownerUserId?: string;
}

export interface LeadContactedEvent {
    tenantId: string;
    leadId: string;
    leadName?: string;
    ownerId?: string;
    ownerUserId?: string;
    contactMethod?: string;
    contactedAt?: Date;
}

export interface LeadConvertedEvent {
    tenantId: string;
    leadId: string;
    leadName: string;
    clientId: string;
    contactId?: string;
    dealId?: string;
    clientType: string;
    convertedByUserId: string;
    ownerUserId?: string;
}

export interface LeadStaleEvent {
    tenantId: string;
    leadId: string;
    leadName?: string;
    ownerId?: string;
    ownerUserId?: string;
    daysInactive?: number;
}

export interface LeadDisqualifiedEvent {
    tenantId: string;
    leadId: string;
    leadName?: string;
    ownerId?: string;
    ownerUserId?: string;
    reason: string;
}

export interface ClientCreatedEvent {
    tenantId: string;
    clientId: string;
    clientName: string;
    clientType: string;
    ownerUserId?: string;
}

export interface ProjectCreatedEvent {
    tenantId: string;
    projectId: string;
    projectName: string;
    clientId?: string;
    assignedToUserId?: string;
}

export interface InvoiceStatusChangedEvent {
    tenantId: string;
    invoiceId: string;
    invoiceNumber: string;
    oldStatus: string;
    newStatus: string;
    clientId?: string;
    contactId?: string;
    projectId?: string;
    proposalId?: string;
    contractId?: string;
    ownerUserId?: string;
}

export interface TaskCompletedEvent {
    tenantId: string;
    taskId: string;
    taskTitle: string;
    completedByUserId: string;
}

export interface InvoiceCreatedEvent {
    tenantId: string;
    invoiceId: string;
    invoiceNumber: string;
    clientId?: string;
    contactId?: string;
    projectId?: string;
    proposalId?: string;
    contractId?: string;
    amount?: number | string;
}

export interface InvoiceUpdatedEvent {
    tenantId: string;
    invoiceId: string;
    invoiceNumber: string;
    clientId?: string;
    updatedFields: string[];
}

export interface PaymentReceivedEvent {
    tenantId: string;
    paymentId?: string;
    invoiceId: string;
    invoiceNumber: string;
    clientId?: string;
    contactId?: string;
    projectId?: string;
    proposalId?: string;
    contractId?: string;
    amount?: number | string;
    refundAmount?: number | string;
    status?: string;
    paidByUserId?: string;
}

export interface BookingCreatedEvent {
    tenantId: string;
    bookingId: string;
    clientId?: string;
    serviceType?: string;
}

export interface BookingConfirmedEvent {
    tenantId: string;
    bookingId: string;
    clientId?: string;
}

export interface BookingCancelledEvent {
    tenantId: string;
    bookingId: string;
    clientId?: string;
}

export interface ExpenseCreatedEvent {
    tenantId: string;
    expenseId: string;
    amount?: number | string;
    category?: string;
    submittedById?: string;
}

export interface ExpenseApprovedEvent {
    tenantId: string;
    expenseId: string;
    amount?: number | string;
    approvedById: string;
}

export interface ExpenseUpdatedEvent {
    tenantId: string;
    expenseId: string;
    amount?: number | string;
    category?: string;
    updatedById?: string;
}

export interface ExpenseDeletedEvent {
    tenantId: string;
    expenseId: string;
    deletedById?: string;
}

export interface ClientUpdatedEvent {
    tenantId: string;
    clientId: string;
    clientName: string;
    updatedFields: string[];
}

export interface ClientDeletedEvent {
    tenantId: string;
    clientId: string;
    clientName: string;
}

// ── New Domain Events (MP4/MP6) ─────────────────────────────────────────

export interface ContactCreatedEvent {
    tenantId: string;
    contactId: string;
    contactName: string;
    companyId?: string;
}

export interface ContactUpdatedEvent {
    tenantId: string;
    contactId: string;
    contactName: string;
    updatedFields: string[];
}

export interface ContactDeletedEvent {
    tenantId: string;
    contactId: string;
    contactName: string;
}

export interface CalendarEventCreatedEvent {
    tenantId: string;
    eventId: string;
    title: string;
    startDate?: string;
}

export interface EmployeeCreatedEvent {
    tenantId: string;
    employeeId: string;
    employeeName: string;
    department?: string;
}

export interface ApplicationStatusChangedEvent {
    tenantId: string;
    applicationId: string;
    oldStatus: string;
    newStatus: string;
    candidateId?: string;
    jobId?: string;
}

export interface OrderStatusChangedEvent {
    tenantId: string;
    orderId: string;
    orderNumber: string;
    oldStatus: string;
    newStatus: string;
}

export interface FileUploadedEvent {
    tenantId: string;
    fileId: string;
    fileName: string;
    mimeType?: string;
}

export interface GroupCreatedEvent {
    tenantId: string;
    groupId: string;
    groupName: string;
}

export interface GroupUpdatedEvent {
    tenantId: string;
    groupId: string;
    groupName: string;
    updatedFields: string[];
}

export interface LifecycleAtRiskEvent {
    tenantId: string;
    clientId: string;
    clientName: string;
    previousStage: string;
    inactivityDays: number;
}

// ── Service Events ──────────────────────────────────────────────────────

export interface ServiceCreatedEvent {
    tenantId: string;
    serviceId: string;
    serviceName: string;
    category?: string;
}

export interface ServiceUpdatedEvent {
    tenantId: string;
    serviceId: string;
    serviceName: string;
    updatedFields: string[];
}

export interface ServiceDeletedEvent {
    tenantId: string;
    serviceId: string;
    serviceName: string;
}

export interface ServiceSelectedEvent {
    tenantId: string;
    serviceId: string;
    serviceName: string;
    clientId?: string;
    bookingId?: string;
    projectId?: string;
}

// ── Client Lifecycle Events ─────────────────────────────────────────────

export interface ClientLifecycleChangedEvent {
    tenantId: string;
    clientId: string;
    clientName?: string;
    previousStage: string;
    newStage: string;
    trigger?: string;
}

// ── Project Status Events ───────────────────────────────────────────────

export interface ProjectStatusChangedEvent {
    tenantId: string;
    projectId: string;
    projectName: string;
    previousStatus: string;
    newStatus: string;
    clientId?: string;
}

// ── Invoice Sent Event ──────────────────────────────────────────────────

export interface InvoiceSentEvent {
    tenantId: string;
    invoiceId: string;
    invoiceNumber: string;
    clientId?: string;
    contactId?: string;
    projectId?: string;
    proposalId?: string;
    contractId?: string;
    recipientEmail?: string;
}

export interface InvoiceDueEvent {
    tenantId: string;
    invoiceId: string;
    invoiceNumber: string;
    clientId?: string;
    contactId?: string;
    projectId?: string;
    proposalId?: string;
    contractId?: string;
    ownerUserId?: string;
    dueDate?: Date;
    amountDue?: number | string;
}

export interface CustomerSuccessEvent {
    tenantId: string;
    customerId: string;
    clientId?: string;
    contactId?: string;
    dealId?: string;
    projectId?: string;
    invoiceId?: string;
    contractId?: string;
    ownerId?: string;
    ownerUserId?: string;
    customerName?: string;
    trigger?: string;
}
// ── Calendar Completion Events ──────────────────────────────────────────

export interface CalendarEventCompletedEvent {
    tenantId: string;
    eventId: string;
    title: string;
    eventType: string;
    category?: string;
    leadId?: string;
    clientId?: string;
    createdById?: string;
    createdByUserId?: string;
    description?: string;
}

// ── Quote Events ────────────────────────────────────────────────────────

export interface QuoteCreatedEvent {
    tenantId: string;
    quoteId: string;
    quoteNumber: string;
    clientId?: string;
    leadId?: string;
    total?: number | string;
}

export interface QuoteStatusChangedEvent {
    tenantId: string;
    quoteId: string;
    quoteNumber: string;
    oldStatus: string;
    newStatus: string;
    clientId?: string;
    leadId?: string;
    total: number;
    createdById?: string;
    items: { description: string; quantity: number; unitPrice: number; total: number }[];
}

// ── Estimation & Proposal Workflow Events ───────────────────────────────

export interface LeadQualifiedEvent {
    tenantId: string;
    leadId: string;
    leadName: string;
    estimationMethod: 'PHYSICAL_INSPECTION' | 'AI_ESTIMATION' | 'BOTH' | 'SALES_QUALIFICATION';
    propertyAddress?: string;
    ownerId?: string;
    ownerUserId?: string;
}

export interface InspectionCompletedEvent {
    tenantId: string;
    leadId: string;
    inspectionId: string;
    inspectorName?: string;
    totalEstimate?: number;
}

export interface AIEstimateCompletedEvent {
    tenantId: string;
    leadId: string;
    estimateId: string;
    roofAreaSqft?: number;
    totalEstimate?: number;
}

export interface ReportsReadyEvent {
    tenantId: string;
    leadId: string;
    leadName: string;
    estimationMethod: 'PHYSICAL_INSPECTION' | 'AI_ESTIMATION' | 'BOTH';
    inspectionId?: string;
    estimateId?: string;
    ownerId?: string;
    ownerUserId?: string;
}

export interface ProposalSentEvent {
    tenantId: string;
    proposalId: string;
    leadId: string;
    leadName: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    contactId?: string;
    leadEmail?: string;
    leadPhone?: string;
    quoteId: string;
    quoteNumber: string;
    proposalPdfUrl?: string;
    aiReportUrl?: string;
    deliveryMethod: 'email' | 'sms' | 'email_sms';
    publicToken: string;
    proposalLink: string;
    total: number;
    salesRepId: string;
    ownerUserId?: string;
    recipientEmail?: string;
    emailAlreadySent?: boolean;
    smsAlreadySent?: boolean;
}

export interface ProposalViewedEvent {
    tenantId: string;
    proposalId: string;
    leadId: string;
    leadName: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    contactId?: string;
    ownerUserId?: string;
    viewCount: number;
}

export interface ProposalAcceptedEvent {
    tenantId: string;
    proposalId: string;
    leadId: string;
    leadName: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    contactId?: string;
    quoteId: string;
    quoteNumber: string;
    total: number;
    clientEmail?: string;
    clientPhone?: string;
    signedPdfUrl?: string;
    salesRepId?: string;
    ownerUserId?: string;
}

export interface ProposalDeclinedEvent {
    tenantId: string;
    proposalId: string;
    leadId: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    contactId?: string;
    quoteId: string;
    quoteNumber: string;
    ownerUserId?: string;
    reason?: string;
}

export interface ProposalCreatedEvent {
    tenantId: string;
    proposalId: string;
    proposalNumber: string;
    leadId?: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    contactId?: string;
    quoteId: string;
    total?: number;
    ownerId?: string;
    ownerUserId?: string;
}

export interface ProposalReminderDueEvent {
    tenantId: string;
    proposalId: string;
    reminderType: string;
    leadId?: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    ownerUserId?: string;
}

export interface ProposalExpiredEvent {
    tenantId: string;
    proposalId: string;
    leadId?: string;
    dealId?: string;
    projectId?: string;
    clientId?: string;
    ownerUserId?: string;
}

export interface ProposalGeneratedEvent {
    tenantId: string;
    leadId: string;
    leadName: string;
    proposalId: string;
    quoteId: string;
    quoteNumber: string;
    estimateId: string;
    total: number;
    pdfUrl?: string;
    ownerId?: string;
    ownerUserId?: string;
}

export interface ContractSentEvent {
    tenantId: string;
    contractId: string;
    contractNumber?: string;
    clientId?: string;
    contactId?: string;
    projectId?: string;
    quoteId?: string;
    ownerUserId?: string;
    recipientEmail?: string;
}

export interface ContractSignedEvent extends ContractSentEvent {
    signedAt?: Date;
}

export interface ContractCreatedEvent extends ContractSentEvent {
    value?: number | string;
}

export interface ContractViewedEvent extends ContractSentEvent {
    viewCount?: number;
}

export interface ContractReminderDueEvent extends ContractSentEvent {
    reminderType: string;
}

export interface ContractDeclinedEvent extends ContractSentEvent {
    reason?: string;
    declinedByRole?: string;
}

export interface ContractExpiringEvent extends ContractSentEvent {
    expiresAt?: Date;
    daysUntilExpiry?: number;
}

export interface ContractExpiredEvent extends ContractSentEvent {
    expiredAt?: Date;
}

export interface DealWonEvent {
    tenantId: string;
    leadId?: string;
    leadName?: string;
    dealId?: string;
    projectId?: string;
    dealName?: string;
    clientId?: string;
    quoteId?: string;
    total?: number;
    ownerUserId?: string;
    ownerId?: string;
}

export interface DealCreatedEvent {
    tenantId: string;
    dealId: string;
    projectId: string;
    dealName: string;
    clientId?: string;
    contactId?: string;
    leadId?: string;
    stageName?: string;
    value?: number;
    probability?: number;
    expectedCloseDate?: Date;
    ownerId?: string;
    ownerUserId?: string;
}

export interface DealStageChangedEvent {
    tenantId: string;
    dealId: string;
    projectId: string;
    dealName: string;
    clientId?: string;
    contactId?: string;
    leadId?: string;
    previousStageName?: string;
    newStageName: string;
    value?: number;
    probability?: number;
    lostReason?: string;
    changedById?: string;
    ownerId?: string;
    ownerUserId?: string;
}

export interface DealValueChangedEvent {
    tenantId: string;
    dealId: string;
    projectId: string;
    dealName: string;
    previousValue?: number;
    newValue?: number;
    ownerId?: string;
    ownerUserId?: string;
}

export interface DealOwnerChangedEvent {
    tenantId: string;
    dealId: string;
    projectId: string;
    dealName: string;
    previousOwnerId?: string;
    newOwnerId?: string;
}

export interface DealStaleEvent {
    tenantId: string;
    dealId: string;
    projectId: string;
    dealName?: string;
    clientId?: string;
    daysInactive?: number;
    ownerId?: string;
    ownerUserId?: string;
    escalate?: boolean;
}

export interface DealLostEvent {
    tenantId: string;
    dealId: string;
    projectId: string;
    dealName: string;
    clientId?: string;
    leadId?: string;
    lostReason: string;
    ownerId?: string;
    ownerUserId?: string;
}

// ── Stage 6: Project Stage Changed ──────────────────────────────────────

export interface ProjectStageChangedEvent {
    tenantId: string;
    projectId: string;
    projectName: string;
    clientId?: string;
    clientName?: string;
    previousStageSlug?: string;
    previousStageName?: string;
    newStageSlug: string;
    newStageName: string;
    contractValue?: number;
    changedById?: string;
    projectManagerId?: string;
    salesRepId?: string;
}

// ── Event Map ───────────────────────────────────────────────────────────

export interface CRMEventMap {
    'lead.created': LeadCreatedEvent;
    'lead.updated': LeadUpdatedEvent;
    'lead.statusChanged': LeadStatusChangedEvent;
    'lead.contacted': LeadContactedEvent;
    'lead.stale': LeadStaleEvent;
    'lead.converted': LeadConvertedEvent;
    'lead.disqualified': LeadDisqualifiedEvent;
    'client.created': ClientCreatedEvent;
    'client.updated': ClientUpdatedEvent;
    'client.deleted': ClientDeletedEvent;
    'project.created': ProjectCreatedEvent;
    'invoice.created': InvoiceCreatedEvent;
    'invoice.updated': InvoiceUpdatedEvent;
    'invoice.statusChanged': InvoiceStatusChangedEvent;
    'invoice.dueSoon': InvoiceDueEvent;
    'invoice.overdue': InvoiceDueEvent;
    'invoice.paid': InvoiceStatusChangedEvent;
    'invoice.partiallyPaid': InvoiceStatusChangedEvent;
    'payment.received': PaymentReceivedEvent;
    'payment.failed': PaymentReceivedEvent;
    'payment.refunded': PaymentReceivedEvent;
    'payment.partially_refunded': PaymentReceivedEvent;
    'payment.partiallyRefunded': PaymentReceivedEvent;
    'payment.voided': PaymentReceivedEvent;
    'customer.created': CustomerSuccessEvent;
    'customer.activated': CustomerSuccessEvent;
    'onboarding.started': CustomerSuccessEvent;
    'onboarding.completed': CustomerSuccessEvent;
    'customer.followupDue': CustomerSuccessEvent;
    'booking.created': BookingCreatedEvent;
    'booking.confirmed': BookingConfirmedEvent;
    'booking.cancelled': BookingCancelledEvent;
    'expense.created': ExpenseCreatedEvent;
    'expense.updated': ExpenseUpdatedEvent;
    'expense.approved': ExpenseApprovedEvent;
    'expense.deleted': ExpenseDeletedEvent;
    'task.completed': TaskCompletedEvent;
    // New events (MP4/MP6)
    'contact.created': ContactCreatedEvent;
    'contact.updated': ContactUpdatedEvent;
    'contact.deleted': ContactDeletedEvent;
    'calendar.created': CalendarEventCreatedEvent;
    'employee.created': EmployeeCreatedEvent;
    'application.statusChanged': ApplicationStatusChangedEvent;
    'order.statusChanged': OrderStatusChangedEvent;
    'file.uploaded': FileUploadedEvent;
    'group.created': GroupCreatedEvent;
    'group.updated': GroupUpdatedEvent;
    'lifecycle.atRisk': LifecycleAtRiskEvent;
    'service.created': ServiceCreatedEvent;
    'service.updated': ServiceUpdatedEvent;
    'service.deleted': ServiceDeletedEvent;
    'service.selected': ServiceSelectedEvent;
    'client.lifecycleChanged': ClientLifecycleChangedEvent;
    'project.statusChanged': ProjectStatusChangedEvent;
    'invoice.sent': InvoiceSentEvent;
    'calendar.completed': CalendarEventCompletedEvent;
    'quote.created': QuoteCreatedEvent;
    'quote.statusChanged': QuoteStatusChangedEvent;
    // Estimation & Proposal Workflow
    'lead.qualified': LeadQualifiedEvent;
    'inspection.completed': InspectionCompletedEvent;
    'ai_estimate.completed': AIEstimateCompletedEvent;
    'reports.ready': ReportsReadyEvent;
    'proposal.generated': ProposalGeneratedEvent;
    'proposal.created': ProposalCreatedEvent;
    'proposal.sent': ProposalSentEvent;
    'proposal.viewed': ProposalViewedEvent;
    'proposal.reminderDue': ProposalReminderDueEvent;
    'proposal.accepted': ProposalAcceptedEvent;
    'proposal.declined': ProposalDeclinedEvent;
    'proposal.expired': ProposalExpiredEvent;
    'deal.created': DealCreatedEvent;
    'deal.stageChanged': DealStageChangedEvent;
    'deal.valueChanged': DealValueChangedEvent;
    'deal.ownerChanged': DealOwnerChangedEvent;
    'deal.stale': DealStaleEvent;
    'contract.created': ContractCreatedEvent;
    'contract.sent': ContractSentEvent;
    'contract.viewed': ContractViewedEvent;
    'contract.customerSigned': ContractSignedEvent;
    'contract.reminderDue': ContractReminderDueEvent;
    'contract.signed': ContractSignedEvent;
    'contract.declined': ContractDeclinedEvent;
    'contract.expiring': ContractExpiringEvent;
    'contract.expired': ContractExpiredEvent;
    'deal.won': DealWonEvent;
    'deal.lost': DealLostEvent;
    // Stage 6: Project Execution
    'project.stageChanged': ProjectStageChangedEvent;
}

export type CRMEventName = keyof CRMEventMap;

// ── Typed Event Bus ─────────────────────────────────────────────────────

export class CRMEventBus {
    private emitter = new EventEmitter();
    private handlerKeys = new Map<CRMEventName, Map<Function, string>>();

    constructor() {
        // Increase max listeners since multiple automation rules may subscribe
        this.emitter.setMaxListeners(50);
    }

    /** Emit a transient event. Durable business events use domainEventOutbox.enqueue. */
    emit<E extends CRMEventName>(event: E, payload: CRMEventMap[E]): void {
        logger.debug(`[EventBus] Emitting: ${event}`, { event, tenantId: (payload as any).tenantId });
        setImmediate(() => {
            void this.dispatch(event, payload).catch((err) => {
                logger.error(`[EventBus] Handler error for event "${event}"`, { err, event });
            });
        });
    }

    /** Await all listeners so an outbox worker can retry failed delivery. */
    async dispatch<E extends CRMEventName>(event: E, payload: CRMEventMap[E]): Promise<void> {
        const listeners = this.emitter.listeners(event);
        const results = await Promise.allSettled(
            listeners.map((listener) => Promise.resolve().then(() => listener(payload))),
        );
        const failures = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
        if (failures.length > 0) {
            throw new AggregateError(failures.map((result) => result.reason), `${failures.length} listener(s) failed for ${event}`);
        }
    }

    /** Resume a durable event after the handlers already acknowledged by the worker. */
    async dispatchDurable<E extends CRMEventName>(
        event: E,
        payload: CRMEventMap[E],
        completedKeys: Set<string>,
        acknowledge: (handlerKey: string) => Promise<void>,
    ): Promise<void> {
        const listeners = this.emitter.listeners(event);
        if (listeners.length === 0) throw new Error(`No handler registered for ${event}`);
        const keys = this.handlerKeys.get(event);
        for (const listener of listeners) {
            const key = keys?.get(listener);
            if (!key) throw new Error(`Unidentified handler registered for ${event}`);
            if (completedKeys.has(key)) continue;
            await listener(payload);
            await acknowledge(key);
            completedKeys.add(key);
        }
    }

    /**
     * Subscribe to a typed CRM event.
     */
    on<E extends CRMEventName>(event: E, handler: (payload: CRMEventMap[E]) => void | Promise<void>, handlerKey?: string): void {
        const keys = this.handlerKeys.get(event) || new Map<Function, string>();
        const key = handlerKey || `source:${createHash('sha256').update(handler.toString()).digest('hex')}`;
        if ([...keys.values()].includes(key)) {
            throw new Error(`Duplicate handler identity for ${event}: ${key}`);
        }
        keys.set(handler, key);
        this.handlerKeys.set(event, keys);
        this.emitter.on(event, handler);
    }

    /**
     * Get count of listeners for an event.
     */
    listenerCount(event: CRMEventName): number {
        return this.emitter.listenerCount(event);
    }
}

// Singleton instance
export const eventBus = new CRMEventBus();
