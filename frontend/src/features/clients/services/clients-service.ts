import api from "@/lib/axios";
import { API_ORIGIN } from "@/services/api/config";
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

/** Backend maximum per request (enforced server-side). */
export const API_PAGE_SIZE = 100;
/** Default ceiling for "load everything" helpers, so one call never pulls an unbounded list. */
export const DEFAULT_LOAD_CAP = 5000;

export interface LoadAllResult<T> {
  items: T[];
  /** True when the cap was reached and the server still has more records. */
  capped: boolean;
}

export interface LoadAllOptions {
  /** Extra query params sent with every page (filters, sort, search). */
  params?: Record<string, unknown>;
  /** Stop after this many records. Defaults to DEFAULT_LOAD_CAP. */
  cap?: number;
}

function pageItems<T>(payload: unknown): T[] {
  const nested = (payload as { data?: unknown } | null)?.data;
  if (nested && typeof nested === "object" && !Array.isArray(nested) && Array.isArray((nested as { data?: unknown }).data)) {
    return (nested as { data: T[] }).data;
  }
  return extractApiArray<T>(payload);
}

/**
 * Page through a list endpoint (100 per request, the backend maximum) until the last page or
 * the cap. Used by pages whose search, filters and totals run client-side over the full list.
 */
export async function loadAllPages<T>(path: string, { params, cap = DEFAULT_LOAD_CAP }: LoadAllOptions = {}): Promise<LoadAllResult<T>> {
  const items: T[] = [];
  for (let page = 1; ; page += 1) {
    const response = await api.get(path, { params: { ...params, page, limit: API_PAGE_SIZE } });
    const batch = pageItems<T>(response.data);
    items.push(...batch);

    const meta = response.data?.meta || response.data?.data?.meta;
    const hasNextPage = typeof meta?.hasNextPage === "boolean" ? meta.hasNextPage : batch.length === API_PAGE_SIZE;
    if (!hasNextPage || batch.length === 0) return { items, capped: false };
    if (items.length >= cap) return { items: items.slice(0, cap), capped: true };
  }
}

/** Every account visible to the user, up to `cap` (default 5,000), with a flag when more exist. */
export function loadAllClients(options: LoadAllOptions = {}): Promise<LoadAllResult<ClientEntity>> {
  return loadAllPages<ClientEntity>("/clients", options);
}

/** Previous hard stop of getAllClients; kept so existing callers do not lose records. */
export const ALL_CLIENTS_CAP = 10000;

/**
 * Full account list for dropdowns and pickers that filter locally. The array carries a
 * `capped` flag (true when the server has more than `cap` accounts) so callers can say so.
 */
export async function getAllClients(params?: Record<string, unknown>, cap = ALL_CLIENTS_CAP): Promise<ClientEntity[] & { capped: boolean }> {
  const { items, capped } = await loadAllClients({ params, cap });
  return Object.assign(items, { capped });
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

/** Upload an organization logo file (PNG, JPG or WEBP, 2 MB max); the server sets clientLogo. */
export async function uploadClientLogo(id: string | number, file: File): Promise<ClientEntity> {
  const formData = new FormData();
  formData.append("logo", file);
  const response = await api.post(`/clients/${id}/logo`, formData, {
    headers: { "Content-Type": "multipart/form-data" },
  });
  return response.data?.data || response.data;
}

/** Logos uploaded through the API are stored as "/uploads/..." paths served by the API origin. */
export function resolveClientLogoUrl(value?: string | null): string {
  if (!value) return "";
  return value.startsWith("/uploads/") ? `${API_ORIGIN}${value}` : value;
}

export async function deleteClient(id: string | number): Promise<void> {
  await api.delete(`/clients/${id}`);
}
