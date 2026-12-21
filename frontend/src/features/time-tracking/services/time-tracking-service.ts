import api from "@/lib/axios";
import { extractApiArray, extractApiData } from "@/types/api";

export interface ApiTimeEntry {
  id: string;
  description: string | null;
  startTime: string;
  endTime: string | null;
  duration: number | null;
  billable: boolean;
  hourlyRate: number | string | null;
  phase: string | null;
  notes: string | null;
  status: "CLOCKED_IN" | "COMPLETED" | "APPROVED" | "REJECTED";
  taskId: string | null;
  projectId: string | null;
  createdAt: string;
  updatedAt: string;
  project?: { name?: string | null } | null;
  task?: { title?: string | null } | null;
}

export interface TimeEntryMutationInput {
  description?: string;
  startTime: string;
  endTime: string;
  projectId?: string;
  taskId?: string;
  billable: boolean;
  hourlyRate?: number;
  phase?: string;
  notes?: string;
}

export interface ClockInInput {
  description?: string;
  projectId?: string;
  taskId?: string;
  billable: boolean;
  hourlyRate?: number;
}

export async function getTimeEntries(range: "week" | "month" = "month"): Promise<ApiTimeEntry[]> {
  const response = await api.get("/crew/time/entries", { params: { range } });
  return extractApiArray<ApiTimeEntry>(response.data);
}

export async function clockIn(input: ClockInInput): Promise<ApiTimeEntry> {
  const response = await api.post("/crew/time/clock-in", input);
  return extractApiData<ApiTimeEntry>(response.data);
}

export async function clockOut(pausedSeconds = 0): Promise<ApiTimeEntry> {
  const response = await api.post("/crew/time/clock-out", { pausedSeconds });
  return extractApiData<ApiTimeEntry>(response.data);
}

export async function createTimeEntry(input: TimeEntryMutationInput): Promise<ApiTimeEntry> {
  const response = await api.post("/crew/time/entries", input);
  return extractApiData<ApiTimeEntry>(response.data);
}

export async function updateTimeEntry(id: string, input: TimeEntryMutationInput): Promise<ApiTimeEntry> {
  const response = await api.put(`/crew/time/entries/${id}`, input);
  return extractApiData<ApiTimeEntry>(response.data);
}

export async function deleteTimeEntry(id: string): Promise<void> {
  await api.delete(`/crew/time/entries/${id}`);
}

/** Ids of the deals (jobs) the signed-in user is a member of: the only ones time can be logged to. */
export async function getLoggableProjectIds(): Promise<string[]> {
  // /crew/time/projects needs only the time-tracking module (/crew/jobs is roofing-only).
  const response = await api.get("/crew/time/projects");
  return extractApiArray<{ id?: string }>(response.data)
    .map((job) => job?.id)
    .filter((id): id is string => typeof id === "string" && id.length > 0);
}
