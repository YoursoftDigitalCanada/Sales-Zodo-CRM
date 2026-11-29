import api from "@/lib/axios";

export interface CopilotContext {
    module: string;
    entityId?: string | null;
    page?: string;
}

export interface CopilotResponse {
    answer: string;
    suggestedActions?: string[];
    suggestedFollowUps?: string[];
}

export async function askCopilot(
    message: string,
    context: CopilotContext
): Promise<CopilotResponse> {
    const response = await api.post("/copilot/ask", { message, context });
    return response.data?.data || response.data;
}

export interface CopilotCapabilities {
    advanced: boolean;
    mail: boolean;
    followUpPlan: boolean;
    knowledge: boolean;
    knowledgeManage: boolean;
}

export async function getCopilotCapabilities(): Promise<CopilotCapabilities> {
    const response = await api.get('/copilot/capabilities');
    return response.data?.data || response.data;
}

export interface CopilotMailInput {
    mailAccountId: string;
    to: string[];
    subject: string;
    bodyText: string;
}

export interface CopilotFollowUpInput {
    leadId: string;
    mailAccountId: string;
    taskTitle: string;
    dueDate: string;
    subject: string;
    bodyText: string;
}

export async function previewCopilotMail(input: CopilotMailInput) {
    const response = await api.post('/copilot/mail/preview', input);
    return response.data?.data || response.data;
}

export async function confirmCopilotMail(nonce: string) {
    const response = await api.post('/copilot/mail/confirm', { nonce });
    return response.data?.data || response.data;
}

export async function previewCopilotFollowUp(input: CopilotFollowUpInput) {
    const response = await api.post('/copilot/plans/follow-up/preview', input);
    return response.data?.data || response.data;
}

export async function confirmCopilotFollowUp(nonce: string) {
    const response = await api.post('/copilot/plans/follow-up/confirm', { nonce });
    return response.data?.data || response.data;
}

export async function getCopilotKnowledgeSource(id: string): Promise<{ id: string; title: string; content: string }> {
    const response = await api.get(`/copilot/knowledge/${encodeURIComponent(id)}`);
    return response.data?.data || response.data;
}

export interface CopilotKnowledgeSummary {
    id: string;
    title: string;
    sourceType: string;
    approvedAt: string | null;
    revokedAt: string | null;
    audienceAll: boolean;
}

export async function listCopilotKnowledgeSources(): Promise<CopilotKnowledgeSummary[]> {
    const response = await api.get('/copilot/knowledge');
    return response.data?.data || response.data || [];
}

export async function reviewCopilotKnowledgeSource(id: string): Promise<{ id: string; title: string; content: string }> {
    const response = await api.get(`/copilot/knowledge/${encodeURIComponent(id)}/review`);
    return response.data?.data || response.data;
}

export async function createCopilotKnowledgeSource(input: { title: string; sourceType: 'HELP' | 'DOCUMENT'; content: string; audienceAll: boolean; allowedEmployeeIds: string[] }) {
    const response = await api.post('/copilot/knowledge', input);
    return response.data?.data || response.data;
}

export async function approveCopilotKnowledgeSource(id: string) {
    await api.post(`/copilot/knowledge/${encodeURIComponent(id)}/approve`);
}

export async function revokeCopilotKnowledgeSource(id: string) {
    await api.post(`/copilot/knowledge/${encodeURIComponent(id)}/revoke`);
}
