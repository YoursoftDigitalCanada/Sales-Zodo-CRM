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
  ERROR: "Problem",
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
