import api from "@/lib/axios";

export type AutomationRecord = Record<string, any>;

export type AutomationReviewResolution = "CONFIRMED_COMPLETED" | "CONFIRMED_NOT_EXECUTED";

export interface AutomationReviewKey {
  id: string;
  eventName: string | null;
  entityType: string | null;
  entityId: string | null;
  actionType: string;
  status: "NEEDS_REVIEW";
  error: string | null;
  retryCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface FailedAutomationEvent {
  id: string;
  eventName: string;
  entityType: string;
  entityId: string;
  attemptCount: number;
  maxAttempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
  nextAttemptAt: string;
}

function extract<T>(res: any): T {
  return res.data?.data ?? res.data ?? res;
}

export async function getAutomationRules(params?: Record<string, unknown>) {
  const res = await api.get("/automation/rules", { params });
  return extract<AutomationRecord[]>(res);
}

export async function createAutomationRule(data: AutomationRecord) {
  const res = await api.post("/automation/rules", data);
  return extract<AutomationRecord>(res);
}

export async function updateAutomationRule(id: string, data: AutomationRecord) {
  const res = await api.put(`/automation/rules/${id}`, data);
  return extract<AutomationRecord>(res);
}

export async function enableAutomationRule(id: string) {
  const res = await api.post(`/automation/rules/${id}/enable`);
  return extract<AutomationRecord>(res);
}

export async function disableAutomationRule(id: string) {
  const res = await api.post(`/automation/rules/${id}/disable`);
  return extract<AutomationRecord>(res);
}

export async function deleteAutomationRule(id: string) {
  await api.delete(`/automation/rules/${id}`);
}

export async function getAutomationRuns(params?: Record<string, unknown>) {
  const res = await api.get("/automation/runs", { params });
  return extract<AutomationRecord[]>(res);
}

export async function retryAutomationRun(id: string) {
  const res = await api.post(`/automation/runs/${id}/retry`);
  return extract<AutomationRecord>(res);
}

export async function getAutomationReviewKeys() {
  const res = await api.get("/automation/idempotency/needs-review");
  return extract<AutomationReviewKey[]>(res);
}

export async function resolveAutomationReviewKey(id: string, resolution: AutomationReviewResolution, evidence: string) {
  const res = await api.post(`/automation/idempotency/${id}/resolve`, { resolution, evidence });
  return extract<AutomationRecord>(res);
}

export async function getFailedAutomationEvents() {
  const res = await api.get("/automation/outbox/failed");
  return extract<FailedAutomationEvent[]>(res);
}

export async function retryFailedAutomationEvent(id: string) {
  const res = await api.post(`/automation/outbox/${id}/retry`);
  return extract<AutomationRecord>(res);
}

export async function getAutomationReminders(params?: Record<string, unknown>) {
  const res = await api.get("/automation/reminders", { params });
  return extract<AutomationRecord[]>(res);
}

export async function cancelAutomationReminder(id: string) {
  const res = await api.post(`/automation/reminders/${id}/cancel`);
  return extract<AutomationRecord>(res);
}

export async function seedAutomationDefaults() {
  const res = await api.post("/automation/seed-defaults");
  return extract<AutomationRecord>(res);
}
