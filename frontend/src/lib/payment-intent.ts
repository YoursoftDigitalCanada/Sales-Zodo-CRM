const PREFIX = 'sales-crm:payment-intent:v1:';
const fallbackIntents = new Map<string, string>();

function fingerprint(payload: unknown): string {
  const serialized = JSON.stringify(payload);
  let first = 2166136261;
  let second = 374761393;
  for (let index = 0; index < serialized.length; index += 1) {
    const char = serialized.charCodeAt(index);
    first = Math.imul(first ^ char, 16777619);
    second = Math.imul(second ^ char, 2246822519);
  }
  return `${serialized.length.toString(36)}-${(first >>> 0).toString(16)}-${(second >>> 0).toString(16)}`;
}

function storageKey(scope: string, payload: unknown): string {
  return `${PREFIX}${scope}:${fingerprint(payload)}`;
}

function newIdempotencyKey(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key) || fallbackIntents.get(key) || null;
  } catch {
    return fallbackIntents.get(key) || null;
  }
}

function storeKey(key: string, value: string): void {
  fallbackIntents.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // The in-memory fallback still protects retries in this page session.
  }
}

function removeKey(key: string, value: string): void {
  if (readKey(key) !== value) return;
  fallbackIntents.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage may be unavailable in private browsing.
  }
}

export function getPaymentIntentKey(scope: string, payload: unknown): string {
  const key = storageKey(scope, payload);
  const existing = readKey(key);
  if (existing) return existing;
  const created = newIdempotencyKey();
  storeKey(key, created);
  return created;
}

export async function withPaymentIntent<T>(
  scope: string,
  payload: unknown,
  send: (idempotencyKey: string) => Promise<T>,
): Promise<T> {
  const key = storageKey(scope, payload);
  const idempotencyKey = getPaymentIntentKey(scope, payload);
  const result = await send(idempotencyKey);
  removeKey(key, idempotencyKey);
  return result;
}
