import api from "@/lib/axios";
import type {
  AiRepOverview,
  AiRepSettings,
  AiRepSettingsPatch,
  AiRepEvent,
  AiRepEnrollment,
  EnrollmentList,
  EnrollResult,
  ListParams,
  SettingsResponse,
} from "../types";

const unwrap = (response: any) => response.data?.data || response.data;

export const aiRepApi = {
  async getSettings(): Promise<SettingsResponse> {
    return unwrap(await api.get("/ai-rep/settings"));
  },
  async updateSettings(patch: AiRepSettingsPatch): Promise<{ settings: AiRepSettings; knowledgeReady: boolean }> {
    return unwrap(await api.put("/ai-rep/settings", patch));
  },
  async overview(): Promise<AiRepOverview> {
    return unwrap(await api.get("/ai-rep/overview"));
  },
  async list(params: ListParams = {}): Promise<EnrollmentList> {
    const { leadIds, ...rest } = params;
    return unwrap(await api.get("/ai-rep/enrollments", { params: { ...rest, ...(leadIds?.length ? { leadIds: leadIds.join(",") } : {}) } }));
  },
  async enroll(leadIds: string[]): Promise<{ results: EnrollResult[] }> {
    return unwrap(await api.post("/ai-rep/enrollments", { leadIds }));
  },
  async forLead(leadId: string): Promise<{ enrollment: AiRepEnrollment | null; events: AiRepEvent[] }> {
    return unwrap(await api.get(`/ai-rep/leads/${encodeURIComponent(leadId)}`));
  },
  async approve(id: string, edits?: { subject?: string; body?: string }) {
    return unwrap(await api.post(`/ai-rep/enrollments/${encodeURIComponent(id)}/approve`, edits ?? {}));
  },
  async pause(id: string) {
    return unwrap(await api.post(`/ai-rep/enrollments/${encodeURIComponent(id)}/pause`));
  },
  async resume(id: string) {
    return unwrap(await api.post(`/ai-rep/enrollments/${encodeURIComponent(id)}/resume`));
  },
  async stop(id: string) {
    return unwrap(await api.post(`/ai-rep/enrollments/${encodeURIComponent(id)}/stop`));
  },
  async takeover(id: string) {
    return unwrap(await api.post(`/ai-rep/enrollments/${encodeURIComponent(id)}/takeover`));
  },
  async pauseAll(): Promise<AiRepSettings> {
    return unwrap(await api.post("/ai-rep/pause-all"));
  },
  async resumeAll(): Promise<AiRepSettings> {
    return unwrap(await api.post("/ai-rep/resume-all"));
  },
};
