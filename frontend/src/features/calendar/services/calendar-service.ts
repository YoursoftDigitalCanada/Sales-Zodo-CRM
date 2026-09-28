import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

export interface CalendarEventEntity {
    id: string | number;
    [key: string]: unknown;
}

export type CalendarApiSurface = "calendar" | "meetings";

function calendarApiPath(surface: CalendarApiSurface): string {
    return surface === "meetings" ? "/meetings" : "/calendar";
}

export async function getCalendarEvents(
    params?: Record<string, unknown>,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity[]> {
    const response = await api.get(calendarApiPath(surface), { params: { limit: 200, ...params } });
    return extractApiArray<CalendarEventEntity>(response.data);
}

export async function getCalendarEventById(
    id: string | number,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity> {
    const response = await api.get(`${calendarApiPath(surface)}/${id}`);
    return response.data?.data || response.data;
}

export async function createCalendarEvent(
    data: Record<string, unknown>,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity> {
    const response = await api.post(calendarApiPath(surface), data);
    return response.data?.data || response.data;
}

export async function updateCalendarEvent(
    id: string | number,
    data: Record<string, unknown>,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity> {
    const response = await api.put(`${calendarApiPath(surface)}/${id}`, data);
    return response.data?.data || response.data;
}

export async function deleteCalendarEvent(
    id: string | number,
    surface: CalendarApiSurface = "calendar",
): Promise<void> {
    await api.delete(`${calendarApiPath(surface)}/${id}`);
}
