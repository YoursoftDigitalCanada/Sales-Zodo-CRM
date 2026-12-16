// One-click AI calling: the CRM sets a business up on the AI agent platform by itself (platform contract:
// ai-agent-platform/docs/crm-provisioning.md). The platform address and the provisioning secret are operator-level server
// settings (AI_VOICE_PLATFORM_URL, CRM_PROVISIONING_SECRET): they are never sent to the browser, and with either one
// missing the feature says "not available on this server yet" while everything else keeps working.
// All platform calls are server-side through the SSRF-guarded fetch with a whole-response timeout. A platform that is down,
// slow or answers something that is not JSON changes nothing here. Secrets the platform returns are stored encrypted in the
// existing voice connection the Phase 2 code already uses; the owner's Twilio token is passed on to the platform and is
// never stored by the CRM.

import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';
import { BadRequestError, ServiceUnavailableError } from '../../../common/errors/HttpErrors';
import { decryptSecret, encryptSecret } from '../../../common/utils/secret-crypto';
import { agentConfig } from '../../ai-agent/agent-config';
import { cleanProviderText } from '../ai-rep.text';
import { withTenantLock } from '../ai-rep.lock';
import { disconnect } from '../ai-rep.calls';
import { guardedFetch, validVoiceBaseUrl } from './voice-address';
import { toE164 } from './phone';
import { VOICE_MAX_FAILURES } from './voice-connection';

export const PLATFORM_TIMEOUT_MS = 20_000;
export const READINESS_CACHE_MS = 30_000;
const SID_ACCOUNT = /^AC[0-9a-fA-F]{32}$/;
const TOKEN = /^[A-Za-z0-9]{16,64}$/;

export interface ProvisioningServer {
  baseUrl: string;
  secret: string;
}

/** The server's platform address and secret, or null when calling is not set up on this server. */
export function provisioningServer(): ProvisioningServer | null {
  const baseUrl = (process.env.AI_VOICE_PLATFORM_URL || '').trim().replace(/\/+$/, '');
  const secret = (process.env.CRM_PROVISIONING_SECRET || '').trim();
  if (!baseUrl || secret.length < 32 || !validVoiceBaseUrl(baseUrl)) return null;
  return { baseUrl, secret };
}

export const NOT_AVAILABLE_MESSAGE = 'AI calling is not available on this server yet. The server operator has to connect it to the AI calling platform first.';

/** Every code the platform can answer with, as a plain sentence that says what to do. */
const PLATFORM_SENTENCES: Record<string, string> = {
  UNAUTHORIZED: 'The AI calling platform did not accept this server. The server operator needs to check the provisioning secret.',
  RATE_LIMITED: 'Too many requests to the AI calling platform. Wait a minute and try again.',
  TENANT_NOT_FOUND: 'Your business is not set up for AI calling yet. Click "Turn on AI calling" first.',
  ORGANIZATION_DELETED: 'Your business was removed from the AI calling platform. Contact support to set it up again.',
  AGENT_MISSING: 'The AI calling agent is missing. Click "Reconnect" to set it up again.',
  PLAN_LIMIT: 'Your AI calling plan does not include another phone number. Disconnect the current one first, or upgrade the plan.',
  NO_PHONE_NUMBERS_CONFIGURED: 'No shared phone numbers are available. Connect your own Twilio number instead.',
  NO_PHONE_NUMBER_AVAILABLE: 'No shared phone number is free. Connect your own Twilio number instead.',
  PHONE_NUMBER_NOT_ALLOWED: 'That number cannot be used here. Use a number from your own Twilio account.',
  PHONE_NUMBER_UNAVAILABLE: 'That number is already used by another business on the calling platform. Use a different number.',
  PHONE_NUMBER_NOT_ON_ACCOUNT: 'That number is not on the Twilio account you entered. Check the number (with its country code) and the account.',
  PHONE_NUMBER_NOT_VOICE_CAPABLE: 'That number cannot make voice calls (it has no voice capability, or it is attached to a SIP trunk). Use a Twilio number with Voice enabled.',
  PHONE_NUMBER_ALREADY_ASSIGNED: 'That number is already assigned to another agent. Use a different number.',
  TELEPHONY_UNAVAILABLE: 'Twilio could not be reached just now, so nothing was changed. Try again in a moment.',
  TWILIO_CREDENTIALS_INVALID: 'Twilio did not accept that Account SID and Auth Token. Copy them again from the Twilio console (Account info).',
  TWILIO_ACCOUNT_PROBLEM: 'Your Twilio account has a problem (it may be suspended, closed or out of balance). Fix it in the Twilio console, then connect the number again.',
  TWILIO_NOT_CONNECTED: 'No Twilio number is connected yet. Connect your Twilio number first.',
  OWN_TWILIO_IN_USE: 'This business already uses its own Twilio account for calls. Disconnect the number before using another way.',
  NO_PHONE_NUMBER: 'No phone number is connected yet. Connect your Twilio number first.',
  DO_NOT_CALL: 'That number is on the do-not-call list, so it cannot be called.',
  OUTSIDE_CALLING_HOURS: 'It is outside calling hours (08:00 to 20:00 in your business time zone). Try the test call during the day.',
  BUSY: 'A call is already in progress. Wait for it to finish, then try again.',
  USAGE_LIMIT: 'The calling minutes of your plan are used up for this period. Upgrade the plan or wait for the next period.',
  TEST_CALL_LIMIT: 'You have reached the limit of 5 test calls an hour. Try again later.',
};

/** The platform could not be reached, or answered something that is not an answer: nothing was changed. */
/** A number exactly as the owner typed it: digits, spaces, dots, dashes, brackets and a leading plus. Anything else ("ext 5") is refused, never cleaned. */
/** Free text that reaches the platform (and its prompt): control, bidi and zero-width characters out, spaces collapsed, bounded. */
// eslint-disable-next-line no-control-regex
const cleanName = (raw: unknown, max = 120): string => (typeof raw === 'string' ? raw : '').replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();

const strictPhone = (raw: string): string | null => (typeof raw === 'string' && /^\+?[\d\s().-]{7,25}$/.test(raw.trim()) ? toE164(raw) : null);

export class PlatformDown extends Error {
  /** Numbers the platform says it did (or did not) put back on Twilio, when a disconnect failed part-way. */
  numbers?: { restored: string[]; notRestored: string[] };
  constructor(message: string) {
    super(message);
    this.name = 'PlatformDown';
  }
}

/** The platform answered with an error code. */
export class PlatformRefused extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'PlatformRefused';
  }
  numbers?: { restored: string[]; notRestored: string[] };
}

const sentenceFor = (code: string, message: string, secrets: string[]): string =>
  PLATFORM_SENTENCES[code] ?? `The AI calling platform refused the request${code ? ` (${cleanProviderText(code, 40)})` : ''}${message ? `: ${cleanProviderText(message, 160, secrets)}` : ''}.`;

interface PlatformAnswer {
  status: number;
  body: Record<string, unknown>;
}

/** restoredNumbers / notRestoredNumbers (or failedNumbers) from the error body, at the top level or inside `details`. */
function numberLists(obj: Record<string, unknown>): { restored: string[]; notRestored: string[] } | undefined {
  const sources = [obj, obj.details && typeof obj.details === 'object' && !Array.isArray(obj.details) ? (obj.details as Record<string, unknown>) : {}];
  const pick = (...keys: string[]) => {
    for (const src of sources) for (const k of keys) {
      const v = src[k];
      if (Array.isArray(v)) return v.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/[^\d+*().\- ]/g, '').slice(0, 25)).filter(Boolean).slice(0, 10);
    }
    return null;
  };
  const restored = pick('restoredNumbers');
  const notRestored = pick('notRestoredNumbers', 'failedNumbers');
  return restored || notRestored ? { restored: restored ?? [], notRestored: notRestored ?? [] } : undefined;
}

async function platform(server: ProvisioningServer, method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown, secrets: string[] = []): Promise<PlatformAnswer> {
  const url = `${server.baseUrl}/api/v1/provisioning/crm${path}`;
  let res: Response;
  let text: string;
  try {
    res = await guardedFetch(url, {
      method,
      redirect: 'manual',
      headers: { Authorization: `Bearer ${server.secret}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(PLATFORM_TIMEOUT_MS),
    });
    text = await res.text();
  } catch (error) {
    throw new PlatformDown(`The AI calling platform could not be reached (${(error as Error)?.name === 'TimeoutError' || (error as Error)?.name === 'AbortError' ? 'timed out' : 'network error'}).`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  if (res.status >= 200 && res.status < 300) {
    if (!obj) throw new PlatformDown('The AI calling platform answered with something that could not be understood.');
    return { status: res.status, body: obj };
  }
  const numbers = obj ? numberLists(obj) : undefined;
  // The provisioning routes answer 404 (no code) when the platform has provisioning switched off.
  if (res.status === 404 && !(obj && typeof obj.code === 'string' && obj.code)) throw new PlatformRefused(NOT_AVAILABLE_MESSAGE, 'PROVISIONING_OFF', 404);
  if (res.status >= 500 && res.status !== 503) throw new PlatformDown(`The AI calling platform had an error (${res.status}).`);
  const code = obj && typeof obj.code === 'string' ? obj.code.toUpperCase() : '';
  if (!obj && res.status !== 401 && res.status !== 429) throw new PlatformDown(`The AI calling platform answered with something that could not be understood (${res.status}).`);
  const rawMessage = obj ? (Array.isArray(obj.message) ? obj.message.join('; ') : typeof obj.message === 'string' ? obj.message : '') : '';
  const effectiveCode = code || (res.status === 401 ? 'UNAUTHORIZED' : res.status === 429 ? 'RATE_LIMITED' : '');
  if (res.status === 503 && !code) {
    const down = new PlatformDown('The AI calling platform is not available right now.');
    down.numbers = numbers;
    throw down;
  }
  const refused = new PlatformRefused(sentenceFor(effectiveCode, rawMessage, [server.secret, ...secrets]), effectiveCode, res.status);
  refused.numbers = numbers;
  throw refused;
}

/** Platform errors become plain sentences for the owner; a platform that is down is a 503 and changes nothing. */
function toHttp(error: unknown): never {
  if (error instanceof PlatformDown) throw new ServiceUnavailableError(`${error.message} Nothing was changed; try again in a moment.`);
  if (error instanceof PlatformRefused) throw new BadRequestError(error.message, error.code || 'PLATFORM_ERROR');
  throw error;
}

function requireServer(): ProvisioningServer {
  const server = provisioningServer();
  if (!server) throw new BadRequestError(NOT_AVAILABLE_MESSAGE, 'CALLING_NOT_AVAILABLE');
  return server;
}

// ── Readiness (cached briefly) ─────────────────────────────────────────────────

export interface CallingReadiness {
  canPlaceCalls: boolean;
  problems: string[];
  hasOutboundNumber: boolean;
  /** Masked by the platform (country code and last four digits). */
  outboundNumber: string | null;
  plan: string | null;
  trialEndsAt: string | null;
  usesOwnTwilio: boolean;
  twilioAccountSid: string | null;
  twilioStatus: 'NOT_CONNECTED' | 'ACTIVE' | 'PROBLEM';
  twilioLastError: string | null;
  connectionActive: boolean;
  /** The voice of the AI's calls; null when the platform does not offer the choice (yet). */
  callVoice: CallVoice | null;
}

/** cedar is heard as male (the default), marin as female. */
export const CALL_VOICES = ['cedar', 'marin'] as const;
export type CallVoice = (typeof CALL_VOICES)[number];

const cache = new Map<string, { at: number; value: CallingReadiness | null }>();
export const clearReadinessCache = (tenantId?: string): void => {
  if (tenantId) cache.delete(tenantId);
  else cache.clear();
};

const maskNumber = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (/^\+\d{1,4}\*{2,}\d{4}$/.test(t)) return t;
  const digits = t.replace(/\D/g, '');
  return digits.length >= 6 ? `+${digits.slice(0, Math.max(1, digits.length - 10))}${'*'.repeat(6)}${digits.slice(-4)}` : null;
};

/** The platform's readiness, cleaned: only known fields, bounded text, no provider text shown raw. */
export function cleanReadiness(raw: unknown): CallingReadiness {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const trial = typeof r.trialEndsAt === 'string' && Number.isFinite(Date.parse(r.trialEndsAt)) ? new Date(r.trialEndsAt).toISOString() : null;
  const status = r.twilioStatus === 'ACTIVE' || r.twilioStatus === 'PROBLEM' ? r.twilioStatus : 'NOT_CONNECTED';
  return {
    canPlaceCalls: r.canPlaceCalls === true,
    problems: (Array.isArray(r.problems) ? r.problems : []).filter((p): p is string => typeof p === 'string').slice(0, 8).map((p) => cleanProviderText(p, 240)),
    hasOutboundNumber: r.hasOutboundNumber === true,
    outboundNumber: maskNumber(r.outboundNumber),
    plan: typeof r.plan === 'string' && r.plan.trim() ? cleanProviderText(r.plan, 30) : null,
    trialEndsAt: trial,
    usesOwnTwilio: r.usesOwnTwilio === true,
    twilioAccountSid: typeof r.twilioAccountSid === 'string' && /^AC\.\.\.[0-9A-Za-z]{4}$/.test(r.twilioAccountSid) ? r.twilioAccountSid : null,
    twilioStatus: status,
    twilioLastError: typeof r.twilioLastError === 'string' && r.twilioLastError.trim() ? cleanProviderText(r.twilioLastError, 200) : null,
    connectionActive: r.connectionActive === true,
    callVoice: CALL_VOICES.find((v) => v === r.callVoice) ?? null,
  };
}

/** null = this business is not on the platform yet. Throws PlatformDown / PlatformRefused otherwise. */
async function fetchReadiness(server: ProvisioningServer, tenantId: string, fresh = false): Promise<CallingReadiness | null> {
  const hit = cache.get(tenantId);
  if (!fresh && hit && Date.now() - hit.at < READINESS_CACHE_MS) return hit.value;
  let value: CallingReadiness | null;
  try {
    const answer = await platform(server, 'GET', `/tenants/${encodeURIComponent(tenantId)}`);
    value = cleanReadiness(answer.body.readiness ?? answer.body);
  } catch (error) {
    if (error instanceof PlatformRefused && error.code === 'TENANT_NOT_FOUND') value = null;
    else throw error;
  }
  cache.set(tenantId, { at: Date.now(), value });
  return value;
}

// ── Status ─────────────────────────────────────────────────────────────────────

/** The tenant's own Twilio account already in the CRM messaging connection (never the server's), masked. */
async function smsAccount(tenantId: string): Promise<{ accountSid: string; authToken: string } | null> {
  const row = await prisma.aiRepMessagingConnection.findUnique({ where: { tenantId }, select: { accountSid: true, authTokenEncrypted: true } });
  if (!row?.accountSid || !row.authTokenEncrypted) return null;
  const token = decryptSecret(row.authTokenEncrypted);
  return token ? { accountSid: row.accountSid, authToken: token } : null;
}

const maskSid = (sid: string) => `${sid.slice(0, 2)}...${sid.slice(-4)}`;

const ACCOUNT_PROBLEM_MARK = 'Twilio account problem';
/** The pause on THIS side (not the platform's readiness): calling stopped here after repeated failures or an account problem. */
function pauseOf(c: { enabled: boolean; failureCount: number; lastError: string | null; pausedAt: Date | null } | null) {
  if (!c || !c.enabled || c.failureCount < VOICE_MAX_FAILURES) return { paused: false, kind: null as string | null, reason: null as string | null, since: null as Date | null };
  const account = (c.lastError ?? '').startsWith(ACCOUNT_PROBLEM_MARK);
  return {
    paused: true,
    kind: account ? 'TWILIO_ACCOUNT_PROBLEM' : 'OUTAGE',
    reason: account ? cleanName((c.lastError ?? '').slice(ACCOUNT_PROBLEM_MARK.length).replace(/^:\s*/, ''), 200) || null : null,
    since: c.pausedAt,
  };
}

export async function getProvisioningStatus(tenantId: string) {
  const server = provisioningServer();
  const [connection, settings, sms] = await Promise.all([
    prisma.aiRepVoiceConnection.findUnique({ where: { tenantId }, select: { enabled: true, failureCount: true, lastError: true, pausedAt: true } }),
    prisma.aiRepSettings.findUnique({ where: { tenantId }, select: { voiceAgentId: true, callsEnabled: true } }),
    smsAccount(tenantId),
  ]);
  const base = {
    available: Boolean(server),
    notAvailableMessage: server ? null : NOT_AVAILABLE_MESSAGE,
    connected: Boolean(connection),
    enabled: connection?.enabled ?? false,
    agentChosen: Boolean(settings?.voiceAgentId),
    callsEnabled: settings?.callsEnabled ?? false,
    smsTwilioAccount: sms ? { accountSid: maskSid(sms.accountSid) } : null,
    pause: pauseOf(connection),
  };
  if (!server) return { ...base, readiness: null as CallingReadiness | null, readinessError: null as string | null };
  try {
    const readiness = await fetchReadiness(server, tenantId);
    // Connected here but the platform has no record of the business: it must be set up again there.
    return { ...base, readiness, readinessError: null as string | null, platformMissing: Boolean(connection) && readiness === null };
  } catch (error) {
    if (error instanceof PlatformRefused && error.code === 'PROVISIONING_OFF') return { ...base, available: false, notAvailableMessage: NOT_AVAILABLE_MESSAGE, readiness: null as CallingReadiness | null, readinessError: null as string | null };
    if (error instanceof PlatformDown) return { ...base, readiness: null as CallingReadiness | null, readinessError: `${error.message} The status could not be checked.` };
    if (error instanceof PlatformRefused) return { ...base, readiness: null as CallingReadiness | null, readinessError: error.message };
    throw error;
  }
}

// ── Actions ────────────────────────────────────────────────────────────────────

async function storedGreeting(tenantId: string): Promise<string> {
  const row = await prisma.aiRepSettings.findUnique({ where: { tenantId }, select: { callGreeting: true } });
  return (row?.callGreeting ?? '').slice(0, 120);
}

async function businessProfile(tenantId: string): Promise<{ name: string; timezone: string }> {
  const [tenant, settings] = await Promise.all([
    prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true } }),
    prisma.tenantSettings.findUnique({ where: { tenantId }, select: { timezone: true, integrations: true } }),
  ]);
  const integrations = (settings?.integrations && typeof settings.integrations === 'object' ? settings.integrations : {}) as Record<string, unknown>;
  const company = typeof integrations.companyName === 'string' ? integrations.companyName : '';
  const name = cleanName(company.trim() || tenant?.name || '');
  if (!name) throw new BadRequestError('Set your company name in Settings, Company first.');
  return { name, timezone: settings?.timezone || 'UTC' };
}

/** The address the platform posts results to (built from the configured public API origin, never from a request). */
export function voiceWebhookUrl(tenantId: string): string | null {
  const base = agentConfig.publicApiBase;
  return base ? `${base.replace(/\/+$/, '')}/api/v1/public/ai-rep/voice-events/${tenantId}` : null;
}

export interface TurnOnInput {
  /** The name the AI says when it greets ("Hi, this is the assistant of ..."). Defaults to the business name. */
  greetingName?: string;
  /** Only the explicit "Reconnect" action: asks the platform for new keys. */
  rotate?: boolean;
}

/**
 * "Turn on AI calling" / "Reconnect": finds or creates the business on the platform (idempotent), and stores the keys it
 * returns, encrypted, in the existing voice connection. Under a per-tenant lock; the platform is called first and the
 * keys are stored in one write afterwards, so a platform that is down leaves nothing half saved. Keys come back null on a
 * repeat call: the stored ones are kept (new ones only on an explicit Reconnect).
 */
export async function turnOnCalling(tenantId: string, input: TurnOnInput = {}) {
  const server = requireServer();
  const webhookUrl = voiceWebhookUrl(tenantId);
  if (!webhookUrl) throw new BadRequestError('The public address of this CRM is not configured on the server, so the calling platform cannot report results back.', 'CALLING_NOT_AVAILABLE');
  const profile = await businessProfile(tenantId);
  const chosen = cleanName(input.greetingName);
  // The greeting chosen at Turn on is kept, so Reconnect (a key change only) does not change what the assistant says.
  const greeting = chosen || (await storedGreeting(tenantId)) || profile.name;

  await withTenantLock(tenantId, 'calling', async () => {
    const existing = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId } });
    // A stored key belongs to the address it was issued by: never keep it while pointing at another platform.
    if (existing && existing.baseUrl !== server.baseUrl && !input.rotate) {
      throw new BadRequestError('This workspace is connected to a different AI calling platform. Click "Reconnect" to connect to the one this server uses.', 'RECONNECT_NEEDED');
    }
    const put = async (rotate: boolean): Promise<PlatformAnswer> => {
      try {
        return await platform(server, 'PUT', `/tenants/${encodeURIComponent(tenantId)}`, {
          businessName: profile.name,
          timezone: profile.timezone,
          webhookUrl,
          agent: { greetingBusinessName: greeting },
          ...(rotate ? { rotate: true } : {}),
        });
      } catch (error) {
        return toHttp(error);
      }
    };
    let answer = await put(Boolean(input.rotate));
    // Recoverable: an earlier attempt may have been answered with keys that could not be saved here (the database failed
    // right after). With nothing stored, ask for new keys once, here, under the lock.
    if (!existing && !input.rotate && answer.body.apiKey == null && answer.body.webhookSecret == null && typeof answer.body.agentId === 'string') {
      // Only when this CRM has a record that it was given keys for this business before (a marker written the moment keys
      // arrived). Without it the business may belong to another deployment sharing this tenant id: never break it silently.
      const marker = await prisma.aiRepSettings.findUnique({ where: { tenantId }, select: { callingProvisionedAt: true } });
      if (!marker?.callingProvisionedAt) {
        throw new BadRequestError('Your business is already set up on the AI calling platform, but this CRM has no record of setting it up. Press "Reconnect" to get new keys (this stops any other system that uses the old ones).', 'RECONNECT_NEEDED');
      }
      answer = await put(true);
    }
    const b = answer.body;
    const agentId = typeof b.agentId === 'string' && b.agentId ? b.agentId : null;
    const apiKey = typeof b.apiKey === 'string' && b.apiKey ? b.apiKey : null;
    const secret = typeof b.webhookSecret === 'string' && b.webhookSecret ? b.webhookSecret : null;
    if (!agentId || (apiKey === null) !== (secret === null)) throw new ServiceUnavailableError('The AI calling platform answered with something that could not be understood. Nothing was changed; try again.');
    if (apiKey === null && !existing) {
      // The business exists on the platform but this CRM holds no key (a repeat call returns none). Only Reconnect asks for new ones.
      throw new BadRequestError('Your business is already set up on the AI calling platform, but this CRM has no key for it. Click "Reconnect" to get a new one.', 'RECONNECT_NEEDED');
    }
    // The moment keys have arrived, remember it in its own write: if the save below fails, the next attempt may re-issue them.
    if (apiKey && secret) {
      await prisma.aiRepSettings.upsert({ where: { tenantId }, create: { tenantId, callingProvisionedAt: new Date() }, update: { callingProvisionedAt: new Date() } }).catch(() => undefined);
    }
    await prisma.$transaction(async (tx) => {
      if (apiKey && secret) {
        const data = { baseUrl: server.baseUrl, apiKeyEncrypted: encryptSecret(apiKey), webhookSecretEncrypted: encryptSecret(secret), enabled: true, failureCount: 0, lastError: null };
        await tx.aiRepVoiceConnection.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data });
      } else {
        await tx.aiRepVoiceConnection.updateMany({ where: { tenantId }, data: { baseUrl: server.baseUrl, enabled: true } });
      }
      const greetingData = chosen ? { callGreeting: chosen } : {};
      await tx.aiRepSettings.upsert({ where: { tenantId }, create: { tenantId, voiceAgentId: agentId, ...greetingData }, update: { voiceAgentId: agentId, ...greetingData } });
    });
  });
  clearReadinessCache(tenantId);
  logger.info('[AI Rep] AI calling turned on', { tenantId, rotate: Boolean(input.rotate) });
  return getProvisioningStatus(tenantId);
}

export interface ConnectNumberInput {
  accountSid?: string;
  authToken?: string;
  phoneNumber: string;
  /** Use the Twilio account already connected for SMS and WhatsApp, so the token is not typed twice. */
  useSmsAccount?: boolean;
}

export async function connectNumber(tenantId: string, input: ConnectNumberInput) {
  const server = requireServer();
  const phone = strictPhone(input.phoneNumber);
  if (!phone) throw new BadRequestError('phoneNumber: write the number with its country code, for example +14165550123');
  let creds: { accountSid: string; authToken: string } | null;
  if (input.useSmsAccount) {
    creds = await smsAccount(tenantId);
    if (!creds) throw new BadRequestError('No Twilio account is connected for SMS yet. Enter the Account SID and Auth Token here.');
  } else {
    const accountSid = (input.accountSid ?? '').trim();
    const authToken = (input.authToken ?? '').trim();
    if (!SID_ACCOUNT.test(accountSid)) throw new BadRequestError('accountSid: an Account SID starts with AC and has 34 characters');
    if (!TOKEN.test(authToken)) throw new BadRequestError('authToken: paste the Auth Token from the Twilio console (letters and digits)');
    creds = { accountSid, authToken };
  }
  const connection = await prisma.aiRepVoiceConnection.findUnique({ where: { tenantId }, select: { id: true } });
  if (!connection) throw new BadRequestError('Turn on AI calling first, then connect your number.', 'TENANT_NOT_FOUND');
  const secrets = [creds.authToken, creds.accountSid];
  // The number being replaced (as last seen in the readiness), so a failed clean-up can name it.
  const previousNumber = cache.get(tenantId)?.value?.outboundNumber ?? null;
  const answer = await withTenantLock(tenantId, 'calling', async () => {
    try {
      return await platform(server, 'PUT', `/tenants/${encodeURIComponent(tenantId)}/twilio`, { accountSid: creds!.accountSid, authToken: creds!.authToken, phoneNumber: phone }, secrets);
    } catch (error) {
      return toHttp(error);
    }
  });
  clearReadinessCache(tenantId);
  // The platform re-verified the account when it saved the number: a pause for an account problem ends here.
  await prisma.aiRepVoiceConnection.updateMany({ where: { tenantId, lastError: { startsWith: 'Twilio account problem' } }, data: { failureCount: 0, lastError: null, pausedAt: null, accountNotifiedAt: null } });
  const b = answer.body;
  // Numbers this account was not allowed to call were blocked for calls; a successful (re)connect may mean the owner
  // lifted the restriction (trial upgraded, country enabled), so they are tried again and blocked again only if refused.
  if (b.connected === true) {
    await prisma.aiRepSuppression.deleteMany({ where: { tenantId, channel: 'PHONE', source: 'destination-not-allowed' } }); // = DESTINATION_BLOCKED_SOURCE in ai-rep.guard (not imported: import cycle)
  }
  return {
    connected: b.connected === true,
    outboundNumber: maskNumber(b.outboundNumber),
    twilioAccountSid: typeof b.twilioAccountSid === 'string' && /^AC\.\.\.[0-9A-Za-z]{4}$/.test(b.twilioAccountSid) ? b.twilioAccountSid : maskSid(creds.accountSid),
    previousCleanup: b.previousCleanup === 'restored' || b.previousCleanup === 'failed' ? b.previousCleanup : null,
    previousNumber,
    readiness: b.readiness ? cleanReadiness(b.readiness) : null,
  };
}

export async function disconnectNumber(tenantId: string) {
  const server = requireServer();
  const answer = await withTenantLock(tenantId, 'calling', async () => {
    try {
      return await platform(server, 'DELETE', `/tenants/${encodeURIComponent(tenantId)}/twilio`);
    } catch (error) {
      const lists = (error instanceof PlatformDown || error instanceof PlatformRefused) && error.numbers;
      if (lists && (lists.notRestored.length > 0 || lists.restored.length > 0)) {
        const done = lists.restored.length ? ` Webhooks were put back on ${lists.restored.join(', ')}.` : '';
        const left = lists.notRestored.length ? ` Twilio could not be reached to put the webhooks back on ${lists.notRestored.join(', ')}: open the Twilio console, Phone Numbers, open that number and set its voice and messaging webhooks to what you used before.` : '';
        throw new ServiceUnavailableError(`The number may be only partly disconnected.${done}${left} Press Disconnect number again once Twilio is reachable.`);
      }
      return toHttp(error);
    }
  });
  clearReadinessCache(tenantId);
  return { disconnected: answer.body.disconnected === true, webhooksRestored: answer.body.webhooksRestored === true };
}

/** The male or female voice of this business's AI calls. It is stored on the calling platform and used from the next call. */
export async function setCallVoice(tenantId: string, voice: CallVoice) {
  const server = requireServer();
  await withTenantLock(tenantId, 'calling', async () => {
    try {
      await platform(server, 'PUT', `/tenants/${encodeURIComponent(tenantId)}/voice`, { voice });
    } catch (error) {
      toHttp(error);
    }
  });
  clearReadinessCache(tenantId);
  return getProvisioningStatus(tenantId);
}

export async function testCall(tenantId: string, to: string) {
  const server = requireServer();
  const phone = strictPhone(to);
  if (!phone) throw new BadRequestError('to: write the number with its country code, for example +14165550123');
  let answer: PlatformAnswer;
  try {
    answer = await platform(server, 'POST', `/tenants/${encodeURIComponent(tenantId)}/test-call`, { to: phone });
  } catch (error) {
    return toHttp(error);
  }
  clearReadinessCache(tenantId);
  const callId = typeof answer.body.callId === 'string' ? answer.body.callId : null;
  const status = typeof answer.body.status === 'string' ? cleanProviderText(answer.body.status, 30) : 'DIALING';
  // A call the platform accepted but has not confirmed yet settles later by itself: it is still a call on its way.
  const message = callId
    ? 'The test call is on its way. Answer your phone: the assistant will say it is a test call and hang up.'
    : 'The platform did not confirm that a call was started. Check the readiness list above, wait a minute and try again.';
  return { placed: Boolean(callId), callId, status, message };
}

/** "Turn off AI calling": the platform revokes the key first; only then is the local connection removed and calls switched off. */
export async function turnOffCalling(tenantId: string) {
  const server = requireServer();
  await withTenantLock(tenantId, 'calling', async () => {
    try {
      await platform(server, 'DELETE', `/tenants/${encodeURIComponent(tenantId)}/connection`);
    } catch (error) {
      if (!(error instanceof PlatformRefused && error.code === 'TENANT_NOT_FOUND')) toHttp(error);
    }
    await disconnect(tenantId);
  });
  clearReadinessCache(tenantId);
  return getProvisioningStatus(tenantId);
}
