/** Events sent to a new webhook when the user leaves the field as it is. */
export const DEFAULT_WEBHOOK_EVENTS = "session.started, behavior.detected, js_error.detected";

/**
 * Event names typed into the webhook form. Accepts a comma or line separated list
 * ("session.started, behavior.detected") and also a JSON array (["session.started"]),
 * so neither format saves stray brackets or quotes as part of an event name.
 */
export function parseWebhookEvents(text: string): string[] {
  const raw = String(text || "").trim();
  if (!raw) return [];
  if (raw.startsWith("[")) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return [...new Set(parsed.map((item) => String(item).trim()).filter(Boolean))];
    } catch {
      // Not valid JSON: fall through and read it as a plain list.
    }
  }
  const names = raw
    .split(/[,\n]/)
    .map((item) => item.trim().replace(/^[[\s"']+|[\]\s"']+$/g, ""))
    .filter(Boolean);
  return [...new Set(names)];
}

/** True for an absolute http(s) URL with a host. */
export function isValidWebhookUrl(value: string): boolean {
  const text = String(value || "").trim();
  if (!text) return false;
  try {
    const url = new URL(text);
    return (url.protocol === "https:" || url.protocol === "http:") && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** "5242880" bytes -> "5 MB". */
export function formatBytes(bytes: number | null | undefined): string {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size >= 10 || unit === 0 ? Math.round(size) : size.toFixed(1)} ${units[unit]}`;
}
