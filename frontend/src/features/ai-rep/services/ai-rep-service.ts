import api from "@/lib/axios";
import type {
  AiRepCall,
  AiRepCallList,
  VoiceConnection,
  VoiceConnectionInput,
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
  // ── Phone calls ──────────────────────────────────────────────────────
  async calls(params: { leadId?: string; limit?: number; cursor?: string } = {}): Promise<AiRepCallList> {
    return unwrap(await api.get("/ai-rep/calls", { params }));
  },
  async call(id: string): Promise<AiRepCall> {
    return unwrap(await api.get(`/ai-rep/calls/${encodeURIComponent(id)}`));
  },
  /** The recording as a Blob. It is loaded with the user's sign-in, through the CRM; the platform key never reaches the browser. */
  async recording(id: string): Promise<Blob> {
    const response = await api.get(`/ai-rep/calls/${encodeURIComponent(id)}/recording`, { responseType: "blob" });
    return response.data as Blob;
  },
  async doNotCall(leadId: string): Promise<{ suppressed: number; platformTold: boolean }> {
    return unwrap(await api.post(`/ai-rep/leads/${encodeURIComponent(leadId)}/do-not-call`));
  },
  async voiceConnection(): Promise<VoiceConnection> {
    return unwrap(await api.get("/ai-rep/calls/connection"));
  },
  async saveVoiceConnection(input: VoiceConnectionInput): Promise<VoiceConnection> {
    return unwrap(await api.put("/ai-rep/calls/connection", input));
  },
  async removeVoiceConnection(): Promise<VoiceConnection> {
    return unwrap(await api.delete("/ai-rep/calls/connection"));
  },
  async testVoiceConnection(): Promise<{ ok: boolean; message: string }> {
    return unwrap(await api.post("/ai-rep/calls/connection/test"));
  },
};
