import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

export interface NotificationEntity {
    id: string;
    type: string;
    title: string;
    message: string;
    isRead: boolean;
    link?: string;
    actionUrl?: string;
    actionLabel?: string;
    metadata?: Record<string, unknown>;
    createdAt: string;
    [key: string]: unknown;
}

export interface NotificationCounts {
    total: number;
    unread: number;
    [key: string]: unknown;
}

export interface NotificationPage {
    data: NotificationEntity[];
    meta: {
        page: number;
        total: number;
        hasNextPage: boolean;
    };
}

export async function getNotificationPage(params: { page: number; limit: number; isRead?: boolean; type?: string }): Promise<NotificationPage> {
    const response = await api.get("/notifications", { params });
    const meta = response.data?.meta;
    if (!Array.isArray(response.data?.data) || !meta || typeof meta.page !== "number" || typeof meta.total !== "number" || typeof meta.hasNextPage !== "boolean") {
        throw new Error("Notification pagination data is unavailable");
    }
    return { data: extractApiArray<NotificationEntity>(response.data), meta };
}

export async function getNotifications(params?: Record<string, unknown>): Promise<NotificationEntity[]> {
    const response = await api.get("/notifications", { params });
    return extractApiArray<NotificationEntity>(response.data);
}

export async function getNotificationById(id: string): Promise<NotificationEntity> {
    const response = await api.get(`/notifications/${id}`);
    return response.data?.data || response.data;
}

export async function getNotificationCounts(): Promise<NotificationCounts> {
    const response = await api.get("/notifications/counts");
    return response.data?.data || response.data;
}

export async function markNotificationAsRead(id: string): Promise<void> {
    await api.post(`/notifications/${id}/read`);
}

export async function markManyAsRead(ids: string[]): Promise<void> {
    await api.post("/notifications/read", { notificationIds: ids });
}

export async function markAllAsRead(): Promise<void> {
    await api.post("/notifications/read-all");
}

export async function deleteNotification(id: string): Promise<void> {
    await api.delete(`/notifications/${id}`);
}
