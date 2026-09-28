import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

export interface ServiceEntity {
    id: string;
    name: string;
    description?: string;
    category?: string;
    basePrice?: number;
    durationMinutes?: number;
    isActive: boolean;
    createdAt: string;
    updatedAt: string;
    [key: string]: unknown;
}

export interface CreateServicePayload {
    name: string;
    description?: string | null;
    category?: string | null;
    basePrice?: number | null;
    durationMinutes?: number | null;
}

export interface UpdateServicePayload {
    name?: string;
    description?: string | null;
    category?: string | null;
    basePrice?: number | null;
    durationMinutes?: number | null;
    isActive?: boolean;
}

export interface ServiceListPage {
    services: ServiceEntity[];
    total: number;
    totalPages: number;
}

export interface ServiceSummary {
    total: number;
    active: number;
    inactive: number;
    avgPrice: number;
}

export async function getServicesPage(params: Record<string, string>): Promise<ServiceListPage> {
    const response = await api.get('/services', { params });
    const payload = response.data;
    if (!Array.isArray(payload?.data) || typeof payload?.meta?.total !== 'number') {
        throw new Error('Services response has an unexpected format.');
    }
    return {
        services: payload.data as ServiceEntity[],
        total: payload.meta.total,
        totalPages: Number(payload.meta.totalPages) || 0,
    };
}

export async function getServiceSummary(): Promise<ServiceSummary> {
    const response = await api.get('/services/summary');
    const summary = response.data?.data;
    if (!summary || !['total', 'active', 'inactive', 'avgPrice'].every((field) => typeof summary[field] === 'number')) {
        throw new Error('Service summary has an unexpected format.');
    }
    return summary as ServiceSummary;
}

export async function getServices(params?: Record<string, string>): Promise<ServiceEntity[]> {
    const response = await api.get("/services", { params });
    return extractApiArray<ServiceEntity>(response.data);
}

export async function getServiceById(id: string): Promise<ServiceEntity> {
    const response = await api.get(`/services/${id}`);
    return response.data?.data || response.data;
}

export async function createService(data: CreateServicePayload): Promise<ServiceEntity> {
    const response = await api.post("/services", data);
    return response.data?.data || response.data;
}

export async function updateService(id: string, data: UpdateServicePayload): Promise<ServiceEntity> {
    const response = await api.patch(`/services/${id}`, data);
    return response.data?.data || response.data;
}

export async function deactivateService(id: string): Promise<ServiceEntity> {
    const response = await api.patch(`/services/${id}/deactivate`);
    return response.data?.data || response.data;
}

export async function deleteService(id: string): Promise<void> {
    await api.delete(`/services/${id}`);
}
