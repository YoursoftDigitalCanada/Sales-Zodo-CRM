import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

export interface ClientEntity {
  id?: string | number;
  Id?: string | number;
  clientName?: string;
  ClientName?: string;
  name?: string;
  Name?: string;
  type?: string;
  Type?: string;
  clientId?: number;
  ClientId?: number;
  primaryContactName?: string;
  contactPerson?: string;
  ContactPerson?: string;
  primaryContactDesignation?: string;
  designation?: string;
  Designation?: string;
  department?: string;
  primaryEmail?: string;
  lifecycleStage?: string;
  website?: string;
  noOfEmployees?: string;
  annualRevenue?: number;
  invoiceRevenue?: number;
  exchangeRate?: number;
  industry?: string;
  territory?: string;
  organizationAddress?: string;
  streetAddress?: string;
  suite?: string;
  city?: string;
  province?: string;
  postalCode?: string;
  country?: string;
  currency?: string;
  assignedOwner?: Record<string, unknown> | string | null;
  leadSource?: string;
  clientCategory?: string;
  tags?: string[];
  internalNotes?: string;
  preferredContactMethod?: string;
  contactEmail?: string;
  ContactEmail?: string;
  email?: string;
  primaryContactPhone?: string;
  contactNo?: string;
  ContactNo?: string;
  phone?: string;
  mobile?: string;
  isPrimary?: boolean;
  lastInteractionDate?: string;
  lastContacted?: string;
  linkedin?: string;
  notes?: string;
}

export async function getClients(params?: Record<string, unknown>): Promise<ClientEntity[]> {
  const response = await api.get("/clients", { params: { page: 1, limit: 100, ...params } });
  return extractApiArray<ClientEntity>(response.data);
}

export async function getAllClients(params?: Record<string, unknown>): Promise<ClientEntity[]> {
  const limit = 100;
  const clients: ClientEntity[] = [];

  for (let page = 1; page <= 100; page += 1) {
    const response = await api.get("/clients", { params: { ...params, page, limit } });
    const batch = extractApiArray<ClientEntity>(response.data);
    clients.push(...batch);

    const meta = response.data?.meta || response.data?.data?.meta;
    const hasNextPage = typeof meta?.hasNextPage === "boolean"
      ? meta.hasNextPage
      : batch.length === limit;
    if (!hasNextPage) break;
  }

  return clients;
}

export async function getClientById(id: string | number): Promise<ClientEntity> {
  const response = await api.get(`/clients/${id}`);
  return response.data?.data || response.data;
}

export async function createClient(data: Record<string, unknown>): Promise<ClientEntity> {
  const response = await api.post("/clients", data);
  return response.data?.data || response.data;
}

export async function updateClient(id: string | number, data: Record<string, unknown>): Promise<ClientEntity> {
  const response = await api.put(`/clients/${id}`, data);
  return response.data?.data || response.data;
}

export async function deleteClient(id: string | number): Promise<void> {
  await api.delete(`/clients/${id}`);
}
