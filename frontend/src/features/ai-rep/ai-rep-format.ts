// Wording and small rules for the AI Sales Rep screens. Raw codes are never shown to people.
import type { AiRepKnowledge, AiRepStatus } from "./types";

export const STATUS_LABELS: Record<AiRepStatus, string> = {
  PENDING_APPROVAL: "Waiting for your approval",
  ACTIVE: "Working",
  PAUSED: "Paused",
  WAITING_HUMAN: "Needs you",
  COMPLETED: "Finished",
  STOPPED: "Stopped",
};

export const STATUS_TONES: Record<AiRepStatus, string> = {
  PENDING_APPROVAL: "amber",
  ACTIVE: "green",
  PAUSED: "muted",
  WAITING_HUMAN: "red",
  COMPLETED: "accent",
  STOPPED: "muted",
};

const OUTCOME_LABELS: Record<string, string> = {
  INTERESTED: "Interested",
  NOT_INTERESTED: "Not interested",
  NO_RESPONSE: "No response",
  OPTED_OUT: "Opted out",
  UNREACHABLE: "Cannot be reached",
  TAKEN_OVER: "Taken over by a person",
  MEETING_BOOKED: "Meeting booked",
};

const EVENT_LABELS: Record<string, string> = {
  ENROLLED: "Added",
  PRODUCT_CHOSEN: "Product chosen",
  DRAFT_READY: "Draft ready",
  DRAFT_APPROVED: "Draft approved",
  EMAIL_SENT: "Email sent",
  REPLY_RECEIVED: "Reply received",
  AUTO_REPLIED: "Answered",
  HANDOVER: "Handed to you",
  RESCHEDULED: "Rescheduled",
  PAUSED: "Paused",
  RESUMED: "Resumed",
  STOPPED: "Stopped",
  COMPLETED: "Finished",
  TAKEN_OVER: "Taken over",
  SKIPPED: "Skipped",
  CALL_STARTED: "Call started",
  CALL_FINISHED: "Call finished",
  DO_NOT_CALL: "Do not call",
  MESSAGE_SENT: "Message sent",
  MESSAGE_RECEIVED: "Message received",
  MESSAGE_FAILED: "Message failed",
  OPT_OUT: "Opted out",
  OPT_IN: "Opted in",
  ERROR: "Problem",
  DECIDED: "AI decided the next step",
  DETAILS_FOUND: "Lead details filled in",
  MEETING_OFFERED: "Meeting times offered",
  MEETING_BOOKED: "Meeting booked",
  MEETING_CANCELLED: "Meeting cancelled",
  MEETING_RESCHEDULED: "Meeting moved",
  MEETING_REMINDER: "Meeting reminder sent",
  CALL_TOOL: "Looked something up during the call",
  CALL_FOLLOW_UP: "Follow-up needed after a call lookup",
};

/** Own-property lookup, so codes like "toString" or "__proto__" never return Object.prototype members. */
const lookup = (map: Record<string, string>, key: string | null | undefined): string | undefined =>
  key && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : undefined;

export const statusLabel = (status: string | null | undefined): string => lookup(STATUS_LABELS, status) || "Unknown";

export const statusTone = (status: string | null | undefined): string => lookup(STATUS_TONES, status) || "muted";

export const outcomeLabel = (outcome: string | null | undefined): string => lookup(OUTCOME_LABELS, outcome) || "";

export const eventLabel = (type: string): string => lookup(EVENT_LABELS, type) || "Update";

/** "2 of 4". */
export const stepLabel = (step: number, total: number): string => `${Math.min(Math.max(step, 0), total)} of ${total}`;

/** What is still missing before the AI Sales Rep can be switched on. Same rule as the server. */
export function knowledgeMissing(knowledge: Partial<AiRepKnowledge> | null | undefined): string[] {
  const k = knowledge ?? {};
  const missing: string[] = [];
  if (!String(k.pitch ?? "").trim()) missing.push("pitch");
  if (!String(k.callToAction ?? "").trim()) missing.push("call to action");
  const products = Array.isArray(k.products) ? k.products.filter((p) => p && String(p.name ?? "").trim()) : [];
  if (products.length === 0) missing.push("at least one product");
  return missing;
}

/**
 * Rows that are partly filled in and would be dropped on save: a question without an answer,
 * an objection without an answer (or the other way round), a product with details but no name.
 * Saving is blocked until these are completed or removed, so nothing the user typed is lost silently.
 */
export function knowledgeIncomplete(knowledge: Partial<AiRepKnowledge> | null | undefined): string[] {
  const k = knowledge ?? {};
  const has = (v: unknown) => String(v ?? "").trim() !== "";
  const problems: string[] = [];
  (Array.isArray(k.products) ? k.products : []).forEach((p, i) => {
    if (p && !has(p.name) && (has(p.description) || has(p.idealFor) || has(p.price) || (p.benefits ?? []).some(has))) {
      problems.push(`Product ${i + 1} needs a name`);
    }
  });
  (Array.isArray(k.faqs) ? k.faqs : []).forEach((f, i) => {
    if (!f) return;
    if (has(f.question) && !has(f.answer)) problems.push(`Question ${i + 1} needs an answer`);
    else if (!has(f.question) && has(f.answer)) problems.push(`Question ${i + 1} needs the question`);
  });
  (Array.isArray(k.objections) ? k.objections : []).forEach((o, i) => {
    if (!o) return;
    if (has(o.objection) && !has(o.answer)) problems.push(`Objection ${i + 1} needs an answer`);
    else if (!has(o.objection) && has(o.answer)) problems.push(`Objection ${i + 1} needs the objection`);
  });
  return problems;
}

export const missingText = (missing: string[]): string =>
  missing.length === 0 ? "" : `Still missing: ${missing.join(", ")}.`;

/** Drops empty rows and blank values so the server's strict validation accepts the knowledge. */
export function cleanKnowledge(k: AiRepKnowledge): AiRepKnowledge {
  const trim = (v: string | undefined) => (v ?? "").trim();
  const list = (v: string[] | undefined) => (v ?? []).map(trim).filter(Boolean);
  const out: AiRepKnowledge = {
    pitch: trim(k.pitch),
    callToAction: trim(k.callToAction),
    products: (k.products ?? [])
      .filter((p) => trim(p.name))
      .map((p) => {
        const benefits = list(p.benefits);
        return {
          name: trim(p.name),
          description: trim(p.description),
          ...(trim(p.idealFor) ? { idealFor: trim(p.idealFor) } : {}),
          ...(trim(p.price) ? { price: trim(p.price) } : {}),
          ...(benefits.length ? { benefits } : {}),
        };
      }),
    offers: list(k.offers),
    faqs: (k.faqs ?? []).filter((f) => trim(f.question) && trim(f.answer)).map((f) => ({ question: trim(f.question), answer: trim(f.answer) })),
    objections: (k.objections ?? [])
      .filter((o) => trim(o.objection) && trim(o.answer))
      .map((o) => ({ objection: trim(o.objection), answer: trim(o.answer) })),
    neverSay: list(k.neverSay),
  };
  if (trim(k.bookingLink)) out.bookingLink = trim(k.bookingLink);
  if (k.tone) out.tone = k.tone;
  return out;
}

export const errorText = (error: any): string =>
  error?.response?.data?.message || error?.response?.data?.error?.message || error?.message || "Something went wrong. Try again.";

export const ENROLLMENT_STATUS_LIST: AiRepStatus[] = ["PENDING_APPROVAL", "ACTIVE", "WAITING_HUMAN", "PAUSED", "COMPLETED", "STOPPED"];

/** "0, 3, 7" gives [0, 3, 7]; anything that is not a list of whole numbers gives null. */
export function parseGaps(text: string): number[] | null {
  const parts = text.split(",").map((p) => p.trim()).filter((p) => p !== "");
  if (!parts.length || parts.some((p) => !/^\d+$/.test(p))) return null;
  return parts.map(Number);
}

/** An enrollment that is still being worked (not finished or stopped). */
export const isLiveStatus = (status: string | null | undefined): boolean =>
  status === "PENDING_APPROVAL" || status === "ACTIVE" || status === "PAUSED" || status === "WAITING_HUMAN";

/** One sentence for the result of "Assign to AI Sales Rep" on several leads. */
export function enrollSummary(results: Array<{ enrolled: boolean; reason?: string }>): { title: string; description?: string } {
  const added = results.filter((r) => r.enrolled).length;
  const skipped = results.filter((r) => !r.enrolled);
  const reasons = Array.from(new Set(skipped.map((r) => r.reason).filter((r): r is string => !!r)));
  const title = added === 0 ? "No leads were added" : `${added} ${added === 1 ? "lead" : "leads"} added to the AI Sales Rep`;
  if (skipped.length === 0) return { title };
  const skippedText = `${skipped.length} skipped`;
  return { title, description: reasons.length ? `${skippedText}: ${reasons.slice(0, 3).join("; ")}` : skippedText };
}

/** True when the text is an IANA time zone name this browser knows, for example "America/Toronto". */
export function isValidTimeZone(value: string): boolean {
  if (!value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.trim() });
    return true;
  } catch {
    return false;
  }
}

/** Same rule as the server: one value per email, first is 0, each larger than the last, at most 60. */
export function gapsValid(gaps: number[] | null, emailSteps: number): gaps is number[] {
  if (!gaps || gaps.length !== emailSteps || gaps[0] !== 0) return false;
  return gaps.every((g, i) => g <= 60 && (i === 0 || g > gaps[i - 1]));
}

/** Gaps for a new number of emails: keeps the existing values and adds 4 days per extra email. */
export function extendGaps(base: number[], steps: number): number[] {
  const next: number[] = [];
  for (let i = 0; i < steps; i++) next.push(base[i] ?? (i === 0 ? 0 : Math.min(60, next[i - 1] + 4)));
  return next;
}

// ── Phone calls ─────────────────────────────────────────────────────────

const CALL_STATUS_LABELS: Record<string, string> = {
  DIALING: "In progress",
  COMPLETED: "Answered",
  NO_ANSWER: "No answer",
  BUSY: "Busy",
  VOICEMAIL: "Voicemail",
  FAILED: "Could not connect",
  CANCELLED: "Cancelled",
};

const SALES_OUTCOME_LABELS: Record<string, string> = {
  INTERESTED: "Interested",
  MEETING_REQUESTED: "Wants a meeting",
  CALLBACK_REQUESTED: "Asked for a call back",
  NOT_INTERESTED: "Not interested",
  WRONG_NUMBER: "Wrong number",
  DO_NOT_CALL: "Asked not to be called",
  UNCLEAR: "Needs a person",
};

/** What a call came to, in plain words: the conversation's outcome when there was one, else the status. */
export function callResultLabel(call: { status: string; salesOutcome: string | null }): string {
  return lookup(SALES_OUTCOME_LABELS, call.salesOutcome) || lookup(CALL_STATUS_LABELS, call.status) || "Unknown";
}

export function callResultTone(call: { status: string; salesOutcome: string | null }): string {
  if (call.status === "DIALING") return "accent";
  switch (call.salesOutcome) {
    case "INTERESTED":
    case "MEETING_REQUESTED":
      return "green";
    case "CALLBACK_REQUESTED":
      return "amber";
    case "NOT_INTERESTED":
    case "WRONG_NUMBER":
    case "DO_NOT_CALL":
      return "red";
    default:
  }
  return call.status === "COMPLETED" ? "accent" : "muted";
}

/** 143 gives "2:23"; nothing known gives "-". */
export function durationText(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) return "-";
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** 12.4 gives "0:12". */
export const clockText = (seconds: number | undefined): string => durationText(seconds);

/** A call is still open until the CRM has acted on its result. */
export const isCallOpen = (call: { resultHandledAt: string | null }): boolean => !call.resultHandledAt;

/** Same rules as the server's plan check: first step day 0, days never go backwards, at least one email, at most 12 steps. */
export function planProblem(plan: Array<{ channel: string; day: number; purpose?: string }>): string | null {
  if (plan.length < 1) return "Add at least one step.";
  if (plan.length > 12) return "A plan can have at most 12 steps.";
  if (plan[0].day !== 0) return "The first step must be on day 0.";
  for (let i = 0; i < plan.length; i++) {
    if (!Number.isInteger(plan[i].day) || plan[i].day < 0 || plan[i].day > 90) return "Each day must be a whole number from 0 to 90.";
    if (i > 0 && plan[i].day < plan[i - 1].day) return "Days must not go backwards.";
  }
  const seen = new Set<string>();
  for (const step of plan) {
    const key = `${step.channel}:${step.day}`;
    if (seen.has(key)) return "The same kind of step cannot be on the same day twice. Move one to another day.";
    seen.add(key);
  }
  if (plan.some((s) => (s.channel === "WHATSAPP" || s.channel === "SMS") && !s.purpose)) return "Choose what each WhatsApp or SMS step is for.";
  if (!plan.some((s) => s.channel === "EMAIL")) return "The plan needs at least one email.";
  return null;
}

/**
 * The same address rules as the server: https only, no sign-in details, no query, and no private or internal
 * address. (Plain http to this computer is allowed only in development builds.) Returns the problem, or null.
 */
export function baseUrlProblem(raw: string): string | null {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return "Enter a full address that starts with https://";
  }
  if (url.username || url.password || url.search || url.hash) return "The address must not contain a sign-in, a question mark or a #.";
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const loopback = host === "localhost" || host === "127.0.0.1" || host === "[::1]";
  if (url.protocol === "http:" && loopback && import.meta.env.DEV) return null;
  if (url.protocol !== "https:") return "The address must start with https://";
  if (host.startsWith("[")) return "Use a host name, not an IPv6 address.";
  const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224) {
      return "That is a private or internal address. Use the public address of the service.";
    }
    return null;
  }
  if (!host.includes(".") || /\.(localhost|local|internal|localdomain|lan|home|corp|intranet)$/.test(host)) {
    return "That is a private or internal address. Use the public address of the service.";
  }
  return null;
}

/** Like errorText, but also reads the message out of an error answer that arrived as a Blob (file downloads). */
export async function errorTextAsync(error: any): Promise<string> {
  const data = error?.response?.data;
  if (typeof Blob !== "undefined" && data instanceof Blob) {
    try {
      const raw = typeof data.text === "function"
        ? await data.text()
        : await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result ?? ""));
            reader.onerror = () => reject(reader.error);
            reader.readAsText(data);
          });
      const body = JSON.parse(raw) as { message?: unknown; error?: { message?: unknown } | string };
      const message = body.message ?? (typeof body.error === "string" ? body.error : body.error?.message);
      if (typeof message === "string" && message.trim()) return message;
    } catch {
      /* not JSON: fall through to the generic text */
    }
    return error?.message || "Something went wrong. Try again.";
  }
  return errorText(error);
}

export const DEFAULT_CALL_PLAN = [
  { channel: "EMAIL", day: 0 },
  { channel: "CALL", day: 1 },
  { channel: "EMAIL", day: 3 },
  { channel: "CALL", day: 5 },
  { channel: "EMAIL", day: 7 },
  { channel: "EMAIL", day: 12 },
] as const;

/** "Call" or "Email" for the next planned action; anything else (or nothing) reads as an email, as in Phase 1. */
export const nextActionName = (type: string | null | undefined): string =>
  type === "CALL" ? "Call" : type === "WHATSAPP" ? "WhatsApp" : type === "SMS" ? "SMS" : "Email";

/** The suggested plan when calls and messaging are both on. */
export const DEFAULT_MESSAGING_PLAN = [
  { channel: "EMAIL", day: 0 },
  { channel: "CALL", day: 1 },
  { channel: "WHATSAPP", day: 1, purpose: "MISSED_CALL", onlyIf: "LAST_CALL_UNANSWERED" },
  { channel: "EMAIL", day: 3 },
  { channel: "CALL", day: 5 },
  { channel: "WHATSAPP", day: 7, purpose: "FOLLOW_UP" },
  { channel: "EMAIL", day: 12 },
] as const;

export const PURPOSE_LABELS: Record<string, string> = { INTRO: "First hello", MISSED_CALL: "Missed call", FOLLOW_UP: "Follow-up" };

/** Plain words for a provider error code on a failed message (the code is shown beside it). */
export function messageErrorText(code: string | null | undefined): string {
  switch (code) {
    case "UNCONFIRMED": return "The provider never confirmed it";
    case "21211": case "21614": case "63024": return "The number is not valid";
    case "21610": return "The person had replied STOP";
    case "63016": case "63018": return "Outside the 24-hour window";
    case "30003": case "30005": return "The phone could not be reached";
    case "30007": return "Blocked as spam by the carrier";
    case "30008": return "Delivery failed (carrier)";
    case "63032": case "63049": return "WhatsApp did not deliver it";
    case undefined: case null: case "": return "Delivery failed";
    default: return "Delivery failed";
  }
}
