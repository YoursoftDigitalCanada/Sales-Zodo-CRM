/**
 * Plain-language text for a list that failed to load (UX-058). Only a request
 * that got no response at all (offline, DNS, CORS, timeout) is a connection
 * problem; a response from the server says what actually went wrong.
 */

type MaybeAxiosError = {
  isAxiosError?: boolean;
  code?: string;
  request?: unknown;
  response?: { status?: number; data?: unknown };
  message?: string;
};

export type LoadFailureKind = "network" | "auth" | "forbidden" | "not-found" | "server" | "client" | "unknown";

const MAX_SERVER_TEXT = 160;

/** The message a JSON error body carries, if it is short and readable. */
function serverText(data: unknown): string {
  if (!data || typeof data !== "object") return "";
  const body = data as { message?: unknown; error?: unknown };
  const raw = typeof body.message === "string" ? body.message : typeof body.error === "string" ? body.error : "";
  const text = raw.trim().replace(/[.!\s]+$/, "");
  return text && text.length <= MAX_SERVER_TEXT ? text : "";
}

export function loadFailureKind(error: unknown): LoadFailureKind {
  const err = (error ?? {}) as MaybeAxiosError;
  const status = err.response?.status;
  if (!err.response) {
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline || err.isAxiosError || err.request || err.code === "ERR_NETWORK" || err.code === "ECONNABORTED") return "network";
    return "unknown";
  }
  if (status === 401) return "auth";
  if (status === 403) return "forbidden";
  if (status === 404) return "not-found";
  if (typeof status === "number" && status >= 500) return "server";
  if (typeof status === "number" && status >= 400) return "client";
  return "unknown";
}

/**
 * `what` is the thing being loaded, in lower case and plural: "tasks", "events", "employees".
 */
export function loadFailureMessage(error: unknown, what: string): string {
  const kind = loadFailureKind(error);
  const detail = serverText((error as MaybeAxiosError | null)?.response?.data);
  switch (kind) {
    case "network":
      return `Could not reach the server to load ${what}. Check your connection and try again.`;
    case "auth":
      return `Your session has ended. Sign in again to see your ${what}.`;
    case "forbidden":
      return `You do not have permission to view ${what}.`;
    case "server":
      return detail
        ? `The server had a problem loading ${what}: ${detail}. Try again.`
        : `The server had a problem loading ${what}. Try again.`;
    case "not-found":
    case "client":
      return detail ? `${capitalize(what)} could not be loaded: ${detail}.` : `${capitalize(what)} could not be loaded. Try again.`;
    default:
      return `${capitalize(what)} could not be loaded. Try again.`;
  }
}

function capitalize(text: string) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}
