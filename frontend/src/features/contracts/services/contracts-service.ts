import api from "@/lib/axios";
import type { JSONContent } from "@tiptap/core";

export type ContractSectionType = "HEADING" | "PARAGRAPH" | "CLAUSE" | "BULLETS" | "PAGE_BREAK";

export interface ContractDesignSection {
  id: string;
  type: ContractSectionType;
  title?: string;
  body?: string;
  richText?: JSONContent;
  items?: string[];
}

export interface ContractDesign {
  version: 1;
  theme: {
    accentColor: string;
    fontFamily: "helvetica" | "times" | "courier";
    pageSize: "A4" | "LETTER";
    showLogo: boolean;
  };
  sections: ContractDesignSection[];
}

export interface UploadedContractPdf {
  version: 2;
  sourceFileId: string;
  fileName: string;
  checksum: string;
  recipient?: { name: string; email: string; initials: string; side: "left" | "right"; preparedFileId: string; preparedChecksum: string };
}

export interface ContractTemplateEntity {
  id: string;
  name: string;
  kind?: "SALES" | "CONTRACTOR";
  design: ContractDesign;
  createdAt?: string;
  updatedAt?: string;
}

export interface ContractImportDraft {
  design: ContractDesign;
  fields: {
    title?: string;
    kind?: "SALES" | "CONTRACTOR";
    value?: number | string;
    currency?: string;
    startDate?: string;
    endDate?: string;
  };
  warnings: string[];
  reviewRequired: true;
  sourceFileName: string;
}

export interface ContractEntity {
  id: string;
  contractNumber: string;
  title: string;
  description?: string | null;
  status: "DRAFT" | "SENT" | "ACTIVE" | "COMPLETED" | "CANCELLED" | "EXPIRED";
  kind?: "SALES" | "CONTRACTOR";
  client: { id: string; clientName: string; primaryEmail?: string | null } | null;
  clientId?: string | null;
  contact: { id: string; contactName: string; email?: string | null } | null;
  contactId?: string | null;
  project?: { id: string; name: string; clientId?: string | null; quoteId?: string | null } | null;
  quote?: { id: string; quoteNumber: string; clientId?: string | null } | null;
  quoteId?: string | null;
  projectId?: string | null;
  value: number;
  showValue?: boolean;
  currency: string;
  startDate: string;
  endDate: string;
  signedAt?: string | null;
  signingStatus?: string | null;
  declinedAt?: string | null;
  declinedByRole?: string | null;
  declinedByEmail?: string | null;
  declinedByUserId?: string | null;
  declineReason?: string | null;
  customerOpenedAt?: string | null;
  customerViewedAt?: string | null;
  ownerOpenedAt?: string | null;
  customerSignedAt?: string | null;
  ownerViewedAt?: string | null;
  ownerSignedAt?: string | null;
  ownerSignerName?: string | null;
  ownerSigningEmailSentAt?: string | null;
  signedFileId?: string | null;
  signerName?: string | null;
  signingExpiresAt?: string | null;
  signingRecipientEmail?: string | null;
  ownerSignerEmail?: string | null;
  signingEmailSentAt?: string | null;
  terms?: string | null;
  notes?: string | null;
  design?: ContractDesign | UploadedContractPdf | null;
  createdAt: string;
  updatedAt: string;
}

export interface ContractContactEntity {
  id: string;
  contactName?: string;
  firstName?: string;
  lastName?: string;
  email?: string | null;
  companyId?: string | null;
}

export interface ContractQuery {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  clientId?: string;
}

export async function getContracts(params?: ContractQuery): Promise<{ data: ContractEntity[]; meta: { total: number; page: number; limit: number; totalPages: number } }> {
  const response = await api.get("/contracts", { params: { limit: 100, ...params } });
  const payload = response.data;
  return {
    data: payload?.data || [],
    meta: payload?.meta || { total: 0, page: 1, limit: 100, totalPages: 1 },
  };
}

export async function getContractById(id: string): Promise<ContractEntity> {
  const response = await api.get(`/contracts/${encodeURIComponent(id)}`);
  return response.data?.data || response.data;
}

export async function importContractDraft(file: File, onProgress?: (percent: number) => void): Promise<ContractImportDraft> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await api.post("/contracts/import-draft", formData, {
    onUploadProgress: (event) => {
      if (event.total) onProgress?.(Math.min(99, Math.round(event.loaded / event.total * 100)));
    },
  });
  return response.data?.data ?? response.data;
}

export async function uploadReadyContractPdf(id: string, file: File, onProgress?: (percent: number) => void): Promise<ContractEntity> {
  const formData = new FormData();
  formData.append("file", file);
  const response = await api.post(`/contracts/${encodeURIComponent(id)}/ready-pdf`, formData, {
    onUploadProgress: (event) => {
      if (event.total) onProgress?.(Math.min(99, Math.round(event.loaded / event.total * 100)));
    },
  });
  return response.data?.data ?? response.data;
}

export async function prepareReadyContractPdf(id: string, recipientName: string, recipientEmail: string, side: "left" | "right"): Promise<ContractEntity> {
  const response = await api.post(`/contracts/${encodeURIComponent(id)}/ready-pdf/prepare`, { recipientName, recipientEmail, side });
  return response.data?.data ?? response.data;
}

export async function getContractContacts(): Promise<ContractContactEntity[]> {
  const response = await api.get("/contacts", { params: { limit: 100 } });
  const payload = response.data;
  return payload?.data || payload?.items || (Array.isArray(payload) ? payload : []);
}

export async function createContract(data: Record<string, unknown>): Promise<ContractEntity> {
  const response = await api.post("/contracts", data);
  return response.data?.data || response.data;
}

export async function updateContract(id: string, data: Record<string, unknown>): Promise<ContractEntity> {
  const response = await api.put(`/contracts/${id}`, data);
  return response.data?.data || response.data;
}

export async function getContractTemplates(): Promise<ContractTemplateEntity[]> {
  const templates: ContractTemplateEntity[] = [];
  let page = 1;
  while (true) {
    const response = await api.get("/contracts/templates", { params: { page, limit: 100 } });
    const payload = response.data?.data ?? response.data;
    const items: ContractTemplateEntity[] = Array.isArray(payload) ? payload : payload?.data ?? payload?.templates ?? [];
    templates.push(...items);
    const totalPages = response.data?.meta?.totalPages ?? payload?.meta?.totalPages;
    if (!totalPages || page >= totalPages) return templates;
    page += 1;
  }
}

export async function createContractTemplate(data: { name: string; kind?: "SALES" | "CONTRACTOR"; design: ContractDesign }): Promise<ContractTemplateEntity> {
  const response = await api.post("/contracts/templates", data);
  return response.data?.data ?? response.data;
}

export async function updateContractTemplate(id: string, data: { name: string; kind?: "SALES" | "CONTRACTOR"; design: ContractDesign }): Promise<ContractTemplateEntity> {
  const response = await api.patch(`/contracts/templates/${encodeURIComponent(id)}`, data);
  return response.data?.data ?? response.data;
}

export async function deleteContractTemplate(id: string): Promise<void> {
  await api.delete(`/contracts/templates/${encodeURIComponent(id)}`);
}

export async function deleteContract(id: string): Promise<void> {
  await api.delete(`/contracts/${id}`);
}

export async function sendContract(id: string, recipientEmail: string, ownerEmail: string, requestId?: string): Promise<ContractEntity> {
  const response = await api.post(`/contracts/${id}/send`, { recipientEmail, ownerEmail, requestId });
  return response.data?.data || response.data;
}

export async function signContract(id: string): Promise<ContractEntity> {
  const response = await api.post(`/contracts/${id}/sign`);
  return response.data?.data || response.data;
}

export async function declineContract(id: string, reason?: string): Promise<ContractEntity> {
  const response = await api.post(`/contracts/${id}/decline`, { reason });
  return response.data?.data || response.data;
}

export async function saveContractDocument(id: string, variant: "sent" | "signed" = "sent"): Promise<unknown> {
  const response = await api.post(`/contracts/${id}/save-document`, { variant });
  return response.data?.data || response.data;
}

export async function createInvoiceFromContract(id: string): Promise<unknown> {
  const response = await api.post(`/contracts/${id}/create-invoice`);
  return response.data?.data || response.data;
}

export async function downloadContractPdf(id: string): Promise<Blob> {
  const response = await api.get(`/contracts/${id}/pdf`, { responseType: "blob" });
  return response.data;
}
