import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

const unwrap = (response: any) => response.data?.data || response.data;

export async function askSalesAI(message: string, context?: Record<string, unknown>) {
  return unwrap(await api.post("/ai/sales-chat", { message, ...context }));
}

export async function queryCRM(query: string) {
  return unwrap(await api.post("/ai/query-crm", { query }));
}

export async function scoreLead(payload: { leadId: string; autoUpdate?: boolean; confirmUpdate?: boolean }) {
  return unwrap(await api.post("/ai/score-lead", payload));
}

export async function generateEmail(payload: Record<string, unknown>) {
  return unwrap(await api.post("/ai/generate-email", payload));
}

export async function getDealInsights(payload: { dealId: string; confirmUpdate?: boolean }) {
  return unwrap(await api.post("/ai/deal-insights", payload));
}

export async function summarizeActivity(payload: Record<string, unknown>) {
  return unwrap(await api.post("/ai/summarize-activity", payload));
}

export async function getFollowUpSuggestions(payload: Record<string, unknown>) {
  return unwrap(await api.post("/ai/follow-up-suggestions", payload));
}

export async function getAIContacts(): Promise<Array<Record<string, unknown>>> {
  const response = await api.get("/contacts", { params: { limit: 100 } });
  return extractApiArray<Record<string, unknown>>(response.data);
}

export type WriteEmailRefine = "shorter" | "longer" | "formal" | "friendly" | "polish";

export interface WriteEmailPayload {
  instruction?: string;
  refine?: WriteEmailRefine;
  current?: { subject?: string; body?: string };
  to?: string;
  leadId?: string;
  clientId?: string;
  contactId?: string;
  replyTo?: { from?: string; subject?: string; date?: string; text?: string };
}

export interface WrittenEmail {
  subject: string;
  bodyText: string;
  bodyHtml: string;
  recipient: { type: "lead" | "contact" | "client"; id: string; name: string } | null;
}

/** "Help me write": the subject and body from the rep's instruction and CRM facts. */
export async function writeEmail(payload: WriteEmailPayload): Promise<WrittenEmail> {
  return unwrap(await api.post("/ai/write-email", payload));
}
