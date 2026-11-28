import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

export interface CalendarEventEntity {
    id: string | number;
    [key: string]: unknown;
}

export type CalendarApiSurface = "calendar" | "meetings";

const MEETINGS_EVENT_TYPE = "MEETING";

function isNotFound(error: unknown): boolean {
    const status = (error as { response?: { status?: number } } | null)?.response?.status;
    return status === 404;
}

/**
 * Meetings used to live behind their own `/meetings` surface. Older deployments
 * only mount `/calendar`, which returns 404 for `/meetings` and breaks every
 * Meetings screen. Retry on the shared calendar surface instead, keeping the
 * meeting-only semantics by pinning `eventType=MEETING` where the backend
 * supports it (the meetings controller does exactly that server-side too).
 */
async function requestWithMeetingsFallback<T>(
    surface: CalendarApiSurface,
    request: (path: string, usedFallback: boolean) => Promise<T>,
): Promise<T> {
    if (surface !== "meetings") return request("/calendar", false);
    try {
        return await request("/meetings", false);
    } catch (error) {
        if (!isNotFound(error)) throw error;
        return request("/calendar", true);
    }
}

export async function getCalendarEvents(
    params?: Record<string, unknown>,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity[]> {
    const query: Record<string, unknown> = { limit: 200, ...params };
    const response = await requestWithMeetingsFallback(surface, (path, usedFallback) =>
        api.get(path, {
            params: usedFallback && !query.eventType
                ? { ...query, eventType: MEETINGS_EVENT_TYPE }
                : query,
        }),
    );
    return extractApiArray<CalendarEventEntity>(response.data);
}

export async function getCalendarEventById(
    id: string | number,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity> {
    const response = await requestWithMeetingsFallback(surface, (path) => api.get(`${path}/${id}`));
    return response.data?.data || response.data;
}

export async function createCalendarEvent(
    data: Record<string, unknown>,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity> {
    const response = await requestWithMeetingsFallback(surface, (path, usedFallback) =>
        api.post(path, usedFallback ? { ...data, eventType: MEETINGS_EVENT_TYPE } : data),
    );
    return response.data?.data || response.data;
}

export async function updateCalendarEvent(
    id: string | number,
    data: Record<string, unknown>,
    surface: CalendarApiSurface = "calendar",
): Promise<CalendarEventEntity> {
    const response = await requestWithMeetingsFallback(surface, (path, usedFallback) =>
        api.put(
            `${path}/${id}`,
            usedFallback ? { ...data, eventType: MEETINGS_EVENT_TYPE } : data,
        ),
    );
    return response.data?.data || response.data;
}

export async function deleteCalendarEvent(
    id: string | number,
    surface: CalendarApiSurface = "calendar",
): Promise<void> {
    await requestWithMeetingsFallback(surface, (path) => api.delete(`${path}/${id}`));
}
