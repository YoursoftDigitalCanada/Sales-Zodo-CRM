// Plain text for the Results tab. A number that was not measured is said so; nothing is guessed.
import type { Rate, ResultsReport } from "./reports-service";

export const NOT_MEASURED = "Not measured";

/** 0.1234 -> "12.3%"; null -> "Not measured". */
export function pctText(rate: Rate | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(rate)) return NOT_MEASURED;
  const v = Math.round(rate * 1000) / 10;
  return `${Number.isInteger(v) ? v.toFixed(0) : v.toFixed(1)}%`;
}

export const countText = (n: number | null | undefined): string => (n === null || n === undefined ? NOT_MEASURED : n.toLocaleString("en-US"));

export function durationText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return NOT_MEASURED;
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return m > 0 ? `${m} min ${s} s` : `${s} s`;
}

export function moneyText(amount: number | null | undefined, currency: string): string {
  if (amount === null || amount === undefined) return NOT_MEASURED;
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const hourText = (h: number): string => `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;

const CHANNEL_NAMES: Record<string, string> = { EMAIL: "Email", CALL: "Call", SMS: "SMS", WHATSAPP: "WhatsApp", MESSAGE: "Message" };
export const channelName = (c: string): string => CHANNEL_NAMES[c] ?? c;

const OUTCOME_NAMES: Record<string, string> = {
  INTERESTED: "Interested",
  MEETING_REQUESTED: "Wants a meeting",
  CALLBACK_REQUESTED: "Asked for a call back",
  NOT_INTERESTED: "Not interested",
  WRONG_NUMBER: "Wrong number",
  DO_NOT_CALL: "Asked not to be called",
  UNCLEAR: "Unclear",
  NO_OUTCOME: "No outcome",
};
export const outcomeName = (o: string): string => OUTCOME_NAMES[o] ?? o;

const TOOL_NAMES: Record<string, string> = {
  get_product_info: "Product details and price",
  check_availability: "Free meeting times",
  book_meeting: "Meeting booked",
  request_callback: "Call back scheduled",
  mark_do_not_call: "Do not call recorded",
};
export const toolName = (t: string): string => TOOL_NAMES[t] ?? t;

const SOURCE_NAMES: Record<string, string> = { LINK: "Booking link", EMAIL: "AI over email", SMS: "AI over SMS", WHATSAPP: "AI over WhatsApp", CALL: "AI on a call", OWNER: "Added by you" };
export const sourceName = (s: string): string => SOURCE_NAMES[s] ?? s;

export const resultsKeys = {
  results: (key: string) => ["ai-rep", "reports", "results", key] as const,
  settings: ["ai-rep", "reports", "settings"] as const,
};

/** True when nothing at all happened in the period (no enrolments, no messages, no calls, no actions). */
export function isEmptyReport(r: ResultsReport): boolean {
  const c = r.channels;
  return r.funnel.stages[0]?.count === 0 && r.timeSaved.actions === 0 && c.email.sent === 0 && c.calls.placed === 0 && c.sms.sent === 0 && c.whatsapp.sent === 0 && r.meetings.booked === 0;
}
