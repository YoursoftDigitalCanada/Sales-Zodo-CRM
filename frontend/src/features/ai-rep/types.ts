// Shapes returned by /api/v1/ai-rep. Mirrors backend/src/modules/ai-rep/ai-rep.types.ts.

export type AiRepStatus = "PENDING_APPROVAL" | "ACTIVE" | "PAUSED" | "WAITING_HUMAN" | "COMPLETED" | "STOPPED";
export type AiRepMode = "APPROVE_FIRST" | "AUTOPILOT";

export interface AiRepProduct {
  name: string;
  description: string;
  idealFor?: string;
  price?: string;
  benefits?: string[];
}

export interface AiRepKnowledge {
  pitch: string;
  products: AiRepProduct[];
  offers?: string[];
  faqs?: Array<{ question: string; answer: string }>;
  objections?: Array<{ objection: string; answer: string }>;
  callToAction: string;
  bookingLink?: string;
  tone?: "friendly" | "formal";
  neverSay?: string[];
}

export interface AiRepSettings {
  id: string;
  tenantId: string;
  enabled: boolean;
  paused: boolean;
  mode: AiRepMode;
  autoAssignNewLeads: boolean;
  knowledge: AiRepKnowledge;
  emailSteps: number;
  stepGapDays: number[];
  quietStart: string;
  quietEnd: string;
  sendDays: number[];
  maxPerLeadPerDay: number;
  maxPerTenantPerDay: number;
  allowPersonalEmails: boolean;
}

export type AiRepSettingsPatch = Partial<Omit<AiRepSettings, "id" | "tenantId">>;

export interface SettingsResponse {
  settings: AiRepSettings;
  knowledgeReady: boolean;
  aiConfigured: boolean;
  suggestedProducts: AiRepProduct[];
}

export interface AiRepEvent {
  id: string;
  enrollmentId: string;
  leadId: string;
  type: string;
  summary: string;
  createdAt: string;
}

export interface AiRepOverview {
  counts: Record<string, number>;
  emailsSentToday: number;
  emailsSent7Days: number;
  replies7Days: number;
  interested: number;
  pendingApprovals: number;
  latestEvents: AiRepEvent[];
}

export interface PendingDraft {
  subject?: string;
  bodyText?: string;
  kind?: string;
}

export interface AiRepEnrollment {
  id: string;
  leadId: string;
  status: AiRepStatus;
  step: number;
  emailSteps: number;
  product: string | null;
  nextActionType: string | null;
  nextActionAt: string | null;
  lastActionAt: string | null;
  outcome: string | null;
  stopReason: string | null;
  pendingDraft: PendingDraft | null;
  lead: { id: string; name: string; companyName: string | null; email: string | null } | null;
}

export interface EnrollmentList {
  items: AiRepEnrollment[];
  nextCursor: string | null;
}

export interface EnrollResult {
  leadId: string;
  enrolled: boolean;
  enrollmentId?: string;
  reason?: string;
}

export interface ListParams {
  status?: AiRepStatus;
  q?: string;
  leadIds?: string[];
  limit?: number;
  cursor?: string;
}
