import api from "@/lib/axios";

export interface ActionPreview {
  title: string;
  fields: Array<{ label: string; value: string }>;
  body?: string;
  warning?: string;
}

export interface AgentAction {
  id: string;
  tool: string;
  kind: "write" | "send";
  preview: ActionPreview;
}

export interface FinderCandidate {
  id: string;
  name: string;
  category?: string;
  address?: string;
  city?: string;
  province?: string;
  phone?: string;
  website?: string;
  rating?: number;
  reviewCount?: number;
  mapsUrl?: string;
  email?: string;
  emailCheck?: { verdict: "valid" | "invalid" | "risky" | "unknown"; reason: string };
  otherEmails: string[];
  emailSourceUrl?: string;
  socials: Record<string, string>;
  personalEmail: boolean;
  suppressed: boolean;
  duplicateLeadIds: string[];
  score: number;
  notes: string[];
}

export interface FinderSearch {
  id: string;
  query: string;
  location: string;
  createdAt: string;
  candidates: FinderCandidate[];
}

export interface TranscriptEntry {
  id: string;
  role: "user" | "assistant";
  text: string;
  at: number;
  actions?: AgentAction[];
  decided?: Record<string, boolean>;
  finder?: FinderSearch[];
  imported?: Record<string, string[]>;
  completed?: Array<{ tool: string; ok: boolean; summary: string }>;
  error?: boolean;
}

export interface ConversationSummary {
  id: string;
  title: string;
  pinned: boolean;
  preview: string;
  needsApproval: boolean;
  lastMessageAt: string;
  createdAt: string;
}

export interface ConversationDetail {
  id: string;
  title: string;
  pinned: boolean;
  createdAt: string;
  transcript: TranscriptEntry[];
  pendingActionIds: string[];
  full: boolean;
}

export interface AgentTurn {
  conversationId: string;
  title: string;
  userEntry?: TranscriptEntry;
  entry?: TranscriptEntry;
  status: "done" | "needs_approval";
  reply: string;
  actions: AgentAction[];
  finder: FinderSearch[];
  completed: Array<{ tool: string; ok: boolean; summary: string }>;
}

export interface AgentStatus {
  configured: boolean;
  model: string;
  leadFinder: boolean;
  unsubscribeLinks: boolean;
  canSendEmail: boolean;
  tools: Array<{ name: string; kind: string }>;
  usedToday: { turns: number; emails: number };
  limits: { turns: number; emails: number };
}

export interface Briefing {
  generatedAt: string;
  summary: string;
  overdueTasks: Array<{ id: string; title: string; due?: string; priority: string }>;
  tasksDueToday: Array<{ id: string; title: string; priority: string }>;
  stalledLeads: Array<{ id: string; name: string; status: string; daysSinceUpdate: number; value: number | null }>;
  newLeads: Array<{ id: string; name: string; status: string; temperature: string }>;
  replies: Array<{ id: string; from: string; subject: string; leadId: string | null; category?: string; nextStep?: string }>;
  followUps: Record<string, number>;
}

const unwrap = <T,>(response: { data?: { data?: T } }): T => response.data?.data as T;

export const agentApi = {
  status: async () => unwrap<AgentStatus>(await api.get("/ai-agent/status")),
  chat: async (body: { conversationId?: string; message: string; page?: string }) =>
    unwrap<AgentTurn>(await api.post("/ai-agent/chat", body, { timeout: 180_000 })),
  decide: async (body: { conversationId: string; decisions: Array<{ id: string; approve: boolean }>; page?: string }) =>
    unwrap<AgentTurn>(await api.post("/ai-agent/decide", body, { timeout: 180_000 })),
  conversations: async (q?: string) =>
    unwrap<ConversationSummary[]>(await api.get("/ai-agent/conversations", { params: q ? { q } : {} })),
  conversation: async (id: string) => unwrap<ConversationDetail>(await api.get(`/ai-agent/conversations/${id}`)),
  updateConversation: async (id: string, patch: { title?: string; pinned?: boolean }) => {
    await api.patch(`/ai-agent/conversations/${id}`, patch);
  },
  deleteConversation: async (id: string) => { await api.delete(`/ai-agent/conversations/${id}`); },
  briefing: async (summary: boolean) => unwrap<Briefing>(await api.get("/ai-agent/briefing", { params: summary ? { summary: 1 } : {}, timeout: 90_000 })),
  importFound: async (body: { searchId: string; ids: string[]; assignToMe?: boolean; conversationId?: string }) =>
    unwrap<{ created: Array<{ id: string; name: string }>; skipped: Array<{ name: string; reason: string }> }>(await api.post("/ai-agent/finder/import", body, { timeout: 120_000 })),
};
