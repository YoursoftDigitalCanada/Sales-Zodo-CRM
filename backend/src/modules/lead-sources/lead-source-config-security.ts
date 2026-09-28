import { decryptSecret, encryptSecret, isMaskedSecret } from '../../common/utils/secret-crypto';

export const MASKED_INTEGRATION_SECRET = '••••••••';

const SECRET_KEYS = new Set([
  'apikey',
  'bearertoken',
  'token',
  'accesstoken',
  'refreshtoken',
  'clientsecret',
  'password',
  'secret',
  'webhooksecret',
  'authorization',
  'credentialvalue',
]);

const PRIVATE_LOG_KEYS = new Set([
  ...SECRET_KEYS,
  'email',
  'emailaddress',
  'phone',
  'phonenumber',
  'mobile',
  'mobilenumber',
  'address',
  'streetaddress',
  'firstname',
  'lastname',
  'fullname',
  'name',
]);

function normalizeKey(key: string): string {
  return key.replace(/[^a-z0-9]/gi, '').toLowerCase();
}

export function isIntegrationSecretKey(key: string): boolean {
  return SECRET_KEYS.has(normalizeKey(key));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function transformConfig(
  value: unknown,
  mode: 'protect' | 'reveal' | 'mask',
  previous?: unknown,
): unknown {
  if (Array.isArray(value)) {
    const previousArray = Array.isArray(previous) ? previous : [];
    return value.map((item, index) => transformConfig(item, mode, previousArray[index]));
  }

  if (!isRecord(value)) return value;

  const previousRecord = isRecord(previous) ? previous : {};
  const output: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(value)) {
    if (isIntegrationSecretKey(key)) {
      if (typeof item !== 'string') {
        output[key] = item;
        continue;
      }

      if (mode === 'mask') {
        output[key] = item ? MASKED_INTEGRATION_SECRET : '';
      } else if (mode === 'reveal') {
        output[key] = decryptSecret(item);
      } else if (isMaskedSecret(item) || item === MASKED_INTEGRATION_SECRET) {
        output[key] = previousRecord[key] ?? '';
      } else {
        output[key] = encryptSecret(item);
      }
      continue;
    }

    output[key] = transformConfig(item, mode, previousRecord[key]);
  }

  return output;
}

export function protectIntegrationConfig(value: unknown, previous?: unknown): unknown {
  return transformConfig(value, 'protect', previous);
}

export function revealIntegrationConfig(value: unknown): unknown {
  return transformConfig(value, 'reveal');
}

export function maskIntegrationConfig(value: unknown): unknown {
  return transformConfig(value, 'mask');
}

export function sanitizeLeadSourceLogPayload(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[TRUNCATED]';

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeLeadSourceLogPayload(item, depth + 1));
  }

  if (isRecord(value)) {
    const output: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value).slice(0, 50)) {
      if (PRIVATE_LOG_KEYS.has(normalizeKey(key))) {
        output[key] = '[REDACTED]';
      } else {
        output[key] = sanitizeLeadSourceLogPayload(item, depth + 1);
      }
    }
    return output;
  }

  if (typeof value === 'string') return value.slice(0, 500);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value;
  return undefined;
}
