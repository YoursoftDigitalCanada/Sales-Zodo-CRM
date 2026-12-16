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
  MessagingConnection,
  MetaStatus,
  MetaConnectionInput,
  TemplateSyncResult,
  CallingStatus,
  CallVoice,
  WhatsAppProvider,
  MessagingConnectionInput,
  MessagingSummary,
  MessagingChannel,
  MessagingOverview,
  WhatsAppTemplate,
  WhatsAppTemplateInput,
  LeadMessaging,
  ConversationPage,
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
  // ── WhatsApp and SMS ─────────────────────────────────────────────────
  async messagingSummary(): Promise<MessagingSummary> {
    return unwrap(await api.get("/ai-rep/messaging/summary"));
  },
  // ── Channels and AI ──────────────────────────────────────────────────
  async metaStatus(): Promise<MetaStatus> {
    return unwrap(await api.get("/ai-rep/messaging/meta"));
  },
  async saveMeta(input: MetaConnectionInput): Promise<MetaStatus> {
    return unwrap(await api.put("/ai-rep/messaging/meta", input));
  },
  async removeMeta(): Promise<MetaStatus> {
    return unwrap(await api.delete("/ai-rep/messaging/meta"));
  },
  async testMeta(): Promise<{ ok: boolean; message: string }> {
    return unwrap(await api.post("/ai-rep/messaging/meta/test"));
  },
  async rotateMetaVerifyToken(): Promise<MetaStatus> {
    return unwrap(await api.post("/ai-rep/messaging/meta/verify-token/rotate"));
  },
  async syncMetaTemplates(): Promise<TemplateSyncResult> {
    return unwrap(await api.post("/ai-rep/messaging/meta/templates/sync"));
  },
  async setWhatsAppProvider(provider: WhatsAppProvider): Promise<unknown> {
    return unwrap(await api.put("/ai-rep/messaging/whatsapp-provider", { provider }));
  },
  async callingStatus(): Promise<CallingStatus> {
    return unwrap(await api.get("/ai-rep/calls/provisioning"));
  },
  async turnOnCalling(input: { greetingName?: string } = {}): Promise<CallingStatus> {
    return unwrap(await api.post("/ai-rep/calls/provisioning/enable", input));
  },
  async reconnectCalling(): Promise<CallingStatus> {
    return unwrap(await api.post("/ai-rep/calls/provisioning/reconnect"));
  },
  async turnOffCalling(): Promise<CallingStatus> {
    return unwrap(await api.delete("/ai-rep/calls/provisioning"));
  },
  async connectCallNumber(input: { accountSid?: string; authToken?: string; phoneNumber: string; useSmsAccount?: boolean }): Promise<unknown> {
    return unwrap(await api.put("/ai-rep/calls/provisioning/twilio", input));
  },
  async disconnectCallNumber(): Promise<{ disconnected: boolean; webhooksRestored: boolean }> {
    return unwrap(await api.delete("/ai-rep/calls/provisioning/twilio"));
  },
  async setCallVoice(voice: CallVoice): Promise<CallingStatus> {
    return unwrap(await api.put("/ai-rep/calls/provisioning/voice", { voice }));
  },
  async testCall(to: string): Promise<{ placed: boolean; message?: string; status?: string }> {
    return unwrap(await api.post("/ai-rep/calls/provisioning/test-call", { to }));
  },
  async messagingConnection(): Promise<MessagingConnection> {
    return unwrap(await api.get("/ai-rep/messaging/connection"));
  },
  async saveMessagingConnection(input: MessagingConnectionInput): Promise<MessagingConnection> {
    return unwrap(await api.put("/ai-rep/messaging/connection", input));
  },
  async removeMessagingConnection(): Promise<MessagingConnection> {
    return unwrap(await api.delete("/ai-rep/messaging/connection"));
  },
  async testMessagingConnection(): Promise<{ ok: boolean; message: string }> {
    return unwrap(await api.post("/ai-rep/messaging/connection/test"));
  },
  async templates(): Promise<{ items: WhatsAppTemplate[] }> {
    return unwrap(await api.get("/ai-rep/messaging/templates"));
  },
  async createTemplate(input: WhatsAppTemplateInput): Promise<WhatsAppTemplate> {
    return unwrap(await api.post("/ai-rep/messaging/templates", input));
  },
  async updateTemplate(id: string, patch: Partial<WhatsAppTemplateInput>): Promise<WhatsAppTemplate> {
    return unwrap(await api.put(`/ai-rep/messaging/templates/${encodeURIComponent(id)}`, patch));
  },
  async deleteTemplate(id: string): Promise<{ deleted: boolean }> {
    return unwrap(await api.delete(`/ai-rep/messaging/templates/${encodeURIComponent(id)}`));
  },
  async sendTestMessage(input: { channel: MessagingChannel; to: string; templateId?: string }): Promise<{ sent: boolean; status: string; note?: string }> {
    return unwrap(await api.post("/ai-rep/messaging/test", input));
  },
  async messagingOverview(): Promise<MessagingOverview> {
    return unwrap(await api.get("/ai-rep/messaging/overview"));
  },
  async leadMessaging(leadId: string): Promise<LeadMessaging> {
    return unwrap(await api.get(`/ai-rep/leads/${encodeURIComponent(leadId)}/messaging`));
  },
  async setConsent(leadId: string, input: { sms?: boolean; whatsapp?: boolean; source?: string }): Promise<LeadMessaging> {
    return unwrap(await api.put(`/ai-rep/leads/${encodeURIComponent(leadId)}/messaging-consent`, input));
  },
  async doNotMessage(leadId: string, channel: MessagingChannel, blocked: boolean): Promise<LeadMessaging> {
    return unwrap(await api.post(`/ai-rep/leads/${encodeURIComponent(leadId)}/do-not-message`, { channel, blocked }));
  },
  async conversation(leadId: string, params: { before?: string; limit?: number } = {}): Promise<ConversationPage> {
    return unwrap(await api.get(`/ai-rep/leads/${encodeURIComponent(leadId)}/conversation`, { params }));
  },
  async sendMessage(leadId: string, input: { channel: MessagingChannel; text: string; clientKey: string }): Promise<{ sent: boolean; status: string; note?: string }> {
    return unwrap(await api.post(`/ai-rep/leads/${encodeURIComponent(leadId)}/messages`, input));
  },
};
