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
  // Phone calls (Phase 2). Calls are off until a connection and a voice agent are set.
  plan: AiRepPlanStep[] | null;
  callsEnabled: boolean;
  callStart: string;
  callEnd: string;
  callDays: number[];
  maxCallAttempts: number;
  maxCallsPerDay: number;
  voiceAgentId: string | null;
  // WhatsApp and SMS (Phase 3). Everything is off until switched on.
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  smsIndiaDltConfirmed: boolean;
  requireMessagingConsent: boolean;
  messageStart: string;
  messageEnd: string;
  maxMessagesPerLeadPerDay: number;
  maxMessagesPerDay: number;
  // Meeting booking (Phase 4). Off until switched on.
  bookingEnabled: boolean;
}

export type AiRepPlanChannel = "EMAIL" | "CALL" | "WHATSAPP" | "SMS";
export type AiRepTemplatePurpose = "INTRO" | "MISSED_CALL" | "FOLLOW_UP";
export interface AiRepPlanStep {
  channel: AiRepPlanChannel;
  day: number;
  purpose?: AiRepTemplatePurpose;
  onlyIf?: "LAST_CALL_UNANSWERED";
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

export type AiRepCallStatus = "DIALING" | "COMPLETED" | "NO_ANSWER" | "BUSY" | "VOICEMAIL" | "FAILED" | "CANCELLED";

export interface AiRepCall {
  id: string;
  enrollmentId: string;
  leadId: string;
  attempt: number;
  toNumber: string;
  status: AiRepCallStatus;
  salesOutcome: string | null;
  callbackAt: string | null;
  durationSeconds: number | null;
  summary: string | null;
  nextAction: string | null;
  sentiment: string | null;
  hasRecording: boolean;
  resultHandledAt: string | null;
  salesCallId: string | null;
  startedAt: string;
  endedAt: string | null;
  /** Only on a single call (the drawer), never in the list. */
  transcript?: Array<{ speaker: "agent" | "lead"; text: string; at?: number }> | null;
  /** The stored transcript was cut (more than 3000 lines, or a very long line). */
  transcriptShortened?: boolean;
}

export interface AiRepCallList {
  items: AiRepCall[];
  nextCursor: string | null;
  /** Only when the list is for one lead. */
  phone?: { hasPhone: boolean; suppressed: boolean };
}

export type VoiceConnection =
  | { connected: false; webhookPath: string }
  | {
      connected: true;
      baseUrl: string;
      enabled: boolean;
      hasApiKey: boolean;
      hasWebhookSecret: boolean;
      failureCount: number;
      lastError: string | null;
      lastOkAt: string | null;
      webhookPath: string;
    };

export interface VoiceConnectionInput {
  baseUrl: string;
  apiKey?: string;
  webhookSecret?: string;
  enabled?: boolean;
}


// ── WhatsApp and SMS (Phase 3) ───────────────────────────────────────────────
export type MessagingChannel = "SMS" | "WHATSAPP";

export type MessagingConnection =
  | { connected: false; webhookUrls: { inbound: string | null; status: string | null } }
  | {
      connected: true;
      accountSid: string | null;
      hasAuthToken: boolean;
      usesServerAccount: boolean;
      serverAccountAvailable: boolean;
      smsFrom: string | null;
      whatsappFrom: string | null;
      messagingServiceSid: string | null;
      sms: { paused: boolean; failureCount: number };
      whatsapp: { paused: boolean; failureCount: number };
      lastError: string | null;
      lastOkAt: string | null;
      webhookUrls: { inbound: string | null; status: string | null };
    };

export interface MessagingConnectionInput {
  accountSid?: string | null;
  authToken?: string;
  smsFrom?: string | null;
  whatsappFrom?: string | null;
  messagingServiceSid?: string | null;
}

export interface MessagingSummary {
  connected: boolean;
  smsFrom?: string | null;
  whatsappFrom?: string | null;
  smsEnabled: boolean;
  whatsappEnabled: boolean;
  whatsappProvider?: WhatsAppProvider;
  smsPaused?: boolean;
  whatsappPaused?: boolean;
  lastOkAt?: string | null;
}

export interface WhatsAppTemplate {
  id: string;
  purpose: AiRepTemplatePurpose;
  name: string;
  contentSid: string;
  language: string;
  variables: string[];
  preview: string | null;
  active: boolean;
  /** Which provider the template belongs to. Meta templates are synced, not typed in. */
  provider?: "TWILIO" | "META";
  providerStatus?: string | null;
  createdAt?: string;
}

export interface WhatsAppTemplateInput {
  purpose: AiRepTemplatePurpose;
  name: string;
  contentSid: string;
  language?: string;
  variables?: string[];
  preview?: string | null;
  active?: boolean;
}

export interface LeadChannelState {
  consent: { given: boolean; at: string | null; source: string | null };
  enabled: boolean;
  senderSet: boolean;
  paused: boolean;
  optedOut: boolean;
  blockedByUser: boolean;
  wrongNumber: boolean;
  /** The lead has written on this channel at least once (a person may then reply without a recorded consent). */
  repliedBefore?: boolean;
  windowOpen?: boolean;
  windowOpensUntil?: string | null;
}

export interface LeadMessaging {
  leadId: string;
  hasNumber: boolean;
  doNotContact: boolean;
  requireConsent: boolean;
  enrollment: { id: string; status: AiRepStatus } | null;
  sms: LeadChannelState;
  whatsapp: LeadChannelState;
}

export interface ConversationItem {
  kind: "EMAIL" | "CALL" | "MESSAGE";
  id: string;
  at: string;
  channel: "EMAIL" | "CALL" | MessagingChannel;
  direction: "INBOUND" | "OUTBOUND";
  title?: string;
  text: string;
  status: string;
  sentBy?: "AI" | "USER" | "LEAD";
  purpose?: string | null;
  errorCode?: string | null;
  durationSeconds?: number | null;
  /** An email of another mailbox: shown without subject or body. */
  restricted?: boolean;
}

export interface ConversationPage {
  items: ConversationItem[];
  nextCursor: string | null;
}

export interface MessagingOverview {
  enabled: boolean;
  sentToday: number;
  sent7Days: number;
  delivered7Days: number;
  failed7Days: number;
  received7Days: number;
  paused: { sms: boolean; whatsapp: boolean };
  recentFailures: Array<{ id: string; leadId: string | null; leadName: string; channel: MessagingChannel; errorCode: string | null; createdAt: string }>;
}


// ── Channels and AI (Settings) ────────────────────────────────────────────────
export type WhatsAppProvider = "TWILIO" | "META";

export type MetaStatus =
  | { configured: false; provider: WhatsAppProvider; webhookUrl: string | null }
  | {
      configured: true;
      provider: WhatsAppProvider;
      wabaId: string;
      phoneNumberId: string;
      displayNumber: string | null;
      hasAccessToken: boolean;
      hasAppSecret: boolean;
      verifyToken: string;
      webhookUrl: string | null;
      status: "NOT_VERIFIED" | "CONNECTED" | "PROBLEM";
      lastVerifiedAt: string | null;
      lastError: string | null;
      signatureProblem?: boolean;
      lastVerifiedWebhookAt?: string | null;
      whatsappSwitchedOff?: boolean;
    };

export interface MetaConnectionInput {
  wabaId: string;
  phoneNumberId: string;
  accessToken?: string;
  appSecret?: string;
}

export interface TemplateSyncResult {
  total: number;
  approved: number;
  created: number;
  updated: number;
  removed: number;
}

export interface CallingReadiness {
  canPlaceCalls: boolean;
  hasOutboundNumber?: boolean;
  outboundNumber: string | null;
  plan: string | null;
  trialEndsAt: string | null;
  problems: string[];
  usesOwnTwilio?: boolean;
  twilioAccountSid: string | null;
  twilioStatus?: string | null;
  /** null or missing: the calling service does not offer the choice. */
  callVoice?: CallVoice | null;
}

/** cedar is heard as male, marin as female. */
export type CallVoice = "cedar" | "marin";

export interface CallingStatus {
  available: boolean;
  notAvailableMessage?: string;
  connected: boolean;
  agentChosen: boolean;
  smsTwilioAccount: { accountSid: string } | null;
  readiness: CallingReadiness | null;
  readinessError: string | null;
  platformMissing?: boolean;
  /** Calling stopped on this side (repeated failures or a Twilio account problem), whatever the platform's readiness says. */
  pause?: { paused: boolean; kind: "TWILIO_ACCOUNT_PROBLEM" | "OUTAGE" | null; reason: string | null; since: string | null };
}
