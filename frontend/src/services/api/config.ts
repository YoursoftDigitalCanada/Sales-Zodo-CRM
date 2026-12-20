const LIVE_API_ORIGIN = "https://salesapi.zodo.ca";
// The backend's default PORT (backend/src/config/index.ts) and the Vite dev proxy target.
export const LOCAL_DEV_API_ORIGIN = "http://localhost:3000";
const API_VERSION = "v1";

/**
 * Pick the API origin. Production builds always set VITE_API_URL (deploy.yml,
 * deploy/sales-deploy.sh, the release workflows and .env.production). Without it, a
 * dev server or test run must never fall back to the live API, where it would read and
 * change real customer data, so it uses the local backend instead.
 */
export function resolveApiOrigin(
  configured: string | undefined,
  isDev: boolean,
): string {
  const value = configured?.trim();
  if (value) return value;
  return isDev ? LOCAL_DEV_API_ORIGIN : LIVE_API_ORIGIN;
}

const rawApiOrigin = resolveApiOrigin(import.meta.env.VITE_API_URL, Boolean(import.meta.env.DEV) || import.meta.env.MODE === "test");
if (import.meta.env.DEV && !import.meta.env.VITE_API_URL?.trim() && import.meta.env.MODE !== "test") {
  console.warn(`[api] VITE_API_URL is not set; using the local backend at ${LOCAL_DEV_API_ORIGIN}.`);
}
const normalizedOrigin = rawApiOrigin.replace(/\/+$/, "");

function stripApiPathSuffix(url: string): string {
  return url.replace(/\/api(?:\/v\d+)?$/i, "");
}

function resolveApiBaseUrl(url: string): string {
  if (/\/api\/v\d+$/i.test(url)) {
    return url;
  }

  if (/\/api$/i.test(url)) {
    return `${stripApiPathSuffix(url)}/api/${API_VERSION}`;
  }

  return `${stripApiPathSuffix(url)}/api/${API_VERSION}`;
}

export const API_ORIGIN = stripApiPathSuffix(normalizedOrigin);
export const API_PREFIX = `/api/${API_VERSION}`;
export const API_BASE_URL = resolveApiBaseUrl(normalizedOrigin);

function isAbsoluteUrl(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

export function normalizeApiEndpoint(endpoint: string): string {
  if (!endpoint) return "/";
  if (isAbsoluteUrl(endpoint)) return endpoint;

  let normalized = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  normalized = normalized.replace(/^\/api\/v1(?=\/|$)/i, "");
  normalized = normalized.replace(/^\/api(?=\/|$)/i, "");

  return normalized || "/";
}

export function buildApiUrl(endpoint: string): string {
  if (isAbsoluteUrl(endpoint)) {
    return endpoint;
  }
  return `${API_ORIGIN}${API_PREFIX}${normalizeApiEndpoint(endpoint)}`;
}
