import type { PlanKey } from "@/lib/enabled-features";

export type WhatsAppProvider = "meta" | "twilio";

/** The WhatsApp sender of this workspace, as the server reports it (see GET /ai-rep/messaging/summary). */
export interface WhatsAppConnection {
  id: string;
  provider: WhatsAppProvider;
  phoneNumber: string;
  status: "connected" | "paused";
  /** When the account last answered a request; empty until it has. */
  lastSyncTime: string;
  providerLabel: string;
  descriptor: string;
}

export interface WhatsAppPlanAccess {
  enabled: boolean;
  maxNumbers: number;
  manualMessagingOnly: boolean;
  automation: boolean;
  teamAssignment: boolean;
  analytics: boolean;
}

export const WHATSAPP_PLAN_ACCESS: Record<PlanKey, WhatsAppPlanAccess> = {
  basic: {
    enabled: false,
    maxNumbers: 0,
    manualMessagingOnly: true,
    automation: false,
    teamAssignment: false,
    analytics: false,
  },
  standard: {
    enabled: true,
    maxNumbers: 1,
    manualMessagingOnly: true,
    automation: false,
    teamAssignment: false,
    analytics: false,
  },
  // The server keeps one messaging account and one WhatsApp number per workspace, on every plan. There is no team
  // assignment or analytics feature for WhatsApp, so none is claimed.
  premium: {
    enabled: true,
    maxNumbers: 1,
    manualMessagingOnly: false,
    automation: true,
    teamAssignment: false,
    analytics: false,
  },
};

function readTenantRecord(): Record<string, unknown> {
  if (typeof window === "undefined") {
    return {};
  }

  try {
    const raw = window.localStorage.getItem("tenant");
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function getCurrentTenantPlan(): PlanKey {
  const tenant = readTenantRecord();
  const plan = String(tenant.plan || "").trim().toLowerCase();

  if (plan === "basic" || plan === "standard" || plan === "premium") {
    return plan;
  }

  return "standard";
}

export function getCurrentTenantId(): string {
  const tenant = readTenantRecord();
  return String(tenant.id || "default-tenant");
}

export function getWhatsAppPlanAccess(plan: PlanKey = getCurrentTenantPlan()): WhatsAppPlanAccess {
  return WHATSAPP_PLAN_ACCESS[plan];
}

export function formatWhatsAppDate(value: string): string {
  if (!value) return "Not checked yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleString();
}

export function getProviderLabel(provider: WhatsAppProvider): string {
  return provider === "meta" ? "Meta" : "Twilio";
}

/** The connections shown on the WhatsApp page and used by the lead and client buttons. Nothing is stored in the browser. */
export function connectionsFromSummary(summary: {
  connected: boolean;
  whatsappFrom?: string | null;
  whatsappPaused?: boolean;
  lastOkAt?: string | null;
} | null | undefined): WhatsAppConnection[] {
  if (!summary?.connected || !summary.whatsappFrom) return [];
  return [
    {
      id: "twilio-whatsapp",
      provider: "twilio",
      phoneNumber: summary.whatsappFrom,
      status: summary.whatsappPaused ? "paused" : "connected",
      lastSyncTime: summary.lastOkAt ?? "",
      providerLabel: "Twilio",
      descriptor: summary.whatsappPaused ? "Paused after repeated provider errors" : "Twilio WhatsApp sender",
    },
  ];
}

/** The number a message goes to: the same choice as the server (mobile number first, else the phone number). */
export function leadMessagingNumber(lead: { mobileNo?: string | null; phone?: string | null }): string | null {
  return lead.mobileNo?.trim() || lead.phone?.trim() || null;
}
