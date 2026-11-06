import { Contract, ContractKind, ContractStatus } from '@prisma/client';
import { ContractDesign, UploadedContractPdf } from './contract-design.schema';

// ============================================================================
// CONTRACTS DTOs — Matching Prisma Schema (Contract)
// ============================================================================

export interface CreateContractDto {
    contractNumber?: string;           // auto-generated if not provided
    title: string;
    description?: string | null;
    kind?: ContractKind;
    clientId?: string | null;
    contactId?: string | null;
    quoteId?: string | null;
    projectId?: string | null;
    value?: number;
    showValue?: boolean;
    currency?: string;
    startDate: Date | string;
    endDate: Date | string;
    terms?: string | null;
    notes?: string | null;
    design?: ContractDesign | null;
}

export interface UpdateContractDto extends Partial<CreateContractDto> {
    status?: ContractStatus;
}

export interface ContractQueryDto {
    page?: number;
    limit?: number;
    search?: string;
    status?: ContractStatus;
    kind?: ContractKind;
    clientId?: string;
    sortBy?: 'contractNumber' | 'title' | 'startDate' | 'endDate' | 'value' | 'createdAt';
    sortOrder?: 'asc' | 'desc';
}

export interface ContractResponseDto {
    id: string;
    contractNumber: string;
    title: string;
    description: string | null;
    status: ContractStatus;
    kind: ContractKind;
    client: { id: string; clientName: string; primaryEmail: string | null } | null;
    clientId: string | null;
    contact: { id: string; contactName: string; email: string | null } | null;
    contactId: string | null;
    quote: { id: string; quoteNumber: string; clientId: string | null } | null;
    quoteId: string | null;
    project: { id: string; name: string; clientId: string | null; quoteId: string | null } | null;
    projectId: string | null;
    value: number;
    showValue: boolean;
    currency: string;
    startDate: Date;
    endDate: Date;
    signedAt: Date | null;
    signingStatus: string | null;
    customerOpenedAt: Date | null;
    customerViewedAt: Date | null;
    customerSignedAt: Date | null;
    ownerViewedAt: Date | null;
    ownerOpenedAt: Date | null;
    ownerSignedAt: Date | null;
    declinedAt: Date | null;
    declinedByRole: string | null;
    declinedByEmail: string | null;
    declinedByUserId: string | null;
    declineReason: string | null;
    ownerSignerName: string | null;
    ownerSigningEmailSentAt: Date | null;
    signedFileId: string | null;
    signerName: string | null;
    signingExpiresAt: Date | null;
    signingRecipientEmail: string | null;
    ownerSignerEmail: string | null;
    signingEmailSentAt: Date | null;
    terms: string | null;
    notes: string | null;
    design: ContractDesign | UploadedContractPdf | null;
    createdAt: Date;
    updatedAt: Date;
}

type ContractWithRelations = Contract & {
    client?: { id: string; clientName: string; primaryEmail: string | null } | null;
    contact?: { id: string; contactName: string; email: string | null } | null;
    quote?: { id: string; quoteNumber: string; clientId: string | null } | null;
    project?: { id: string; name: string; clientId: string | null; quoteId: string | null } | null;
};

export function toContractResponseDto(c: ContractWithRelations): ContractResponseDto {
    return {
        id: c.id,
        contractNumber: c.contractNumber,
        title: c.title,
        description: c.description,
        status: c.status,
        kind: c.kind,
        client: c.client ? { id: c.client.id, clientName: c.client.clientName, primaryEmail: c.client.primaryEmail } : null,
        clientId: c.clientId,
        contact: c.contact ? { id: c.contact.id, contactName: c.contact.contactName, email: c.contact.email } : null,
        contactId: c.contactId,
        quote: c.quote ? { id: c.quote.id, quoteNumber: c.quote.quoteNumber, clientId: c.quote.clientId } : null,
        quoteId: c.quoteId,
        project: c.project ? { id: c.project.id, name: c.project.name, clientId: c.project.clientId, quoteId: c.project.quoteId } : null,
        projectId: c.projectId,
        value: Number(c.value),
        showValue: c.showValue,
        currency: c.currency,
        startDate: c.startDate,
        endDate: c.endDate,
        signedAt: c.signedAt,
        signingStatus: c.signingStatus,
        customerOpenedAt: c.customerOpenedAt,
        customerViewedAt: c.customerViewedAt,
        customerSignedAt: c.customerSignedAt,
        ownerViewedAt: c.ownerViewedAt,
        ownerOpenedAt: c.ownerOpenedAt,
        ownerSignedAt: c.ownerSignedAt,
        declinedAt: c.declinedAt,
        declinedByRole: c.declinedByRole,
        declinedByEmail: c.declinedByEmail,
        declinedByUserId: c.declinedByUserId,
        declineReason: c.declineReason,
        ownerSignerName: c.ownerSignerName,
        ownerSigningEmailSentAt: c.ownerSigningEmailSentAt,
        signedFileId: c.signedFileId,
        signerName: c.signerName,
        signingExpiresAt: c.signingExpiresAt,
        signingRecipientEmail: c.signingRecipientEmail,
        ownerSignerEmail: c.ownerSignerEmail,
        signingEmailSentAt: c.signingEmailSentAt,
        terms: c.terms,
        notes: c.notes,
        design: c.design == null ? null : c.design as unknown as ContractDesign | UploadedContractPdf,
        createdAt: c.createdAt,
        updatedAt: c.updatedAt,
    };
}
