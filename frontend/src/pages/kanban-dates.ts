/** Due-date helpers for the task pipeline. Dates are calendar days (YYYY-MM-DD) in the form. */

/**
 * Form value -> API value. A day is sent as 12:00 UTC so it reads back as the same calendar day
 * in every time zone from UTC-11 to UTC+11 (UTC midnight shows as the previous day west of UTC).
 * An empty value returns null so the server clears the date.
 */
export function dueDateToApi(value?: string | null): string | null {
  const day = String(value ?? "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return `${day}T12:00:00.000Z`;
}

/**
 * API value -> local Date at midnight of the stored calendar day. Uses the date part only, so both
 * older UTC-midnight values and new noon-UTC values show the day the user picked.
 */
export function parseDueDate(value?: string | null): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? ""));
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** The API's own error message when it sent one, otherwise the fallback. */
export function serverErrorMessage(error: unknown, fallback: string): string {
  const message = (error as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (typeof message === "string" && message.trim()) return message;
  if (Array.isArray(message) && message.length) return message.map(String).join(" ");
  return fallback;
}
