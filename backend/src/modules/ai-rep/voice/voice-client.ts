// HTTP client for the AI agent platform's CRM integration (phone calls).
// Contract: docs/ai-sales-rep/PHASE_2_AI_CALLS.md, "The connection".
// Every request has a 15-second timeout and is retried once, on network
// errors only (never on an HTTP answer). The API key is only ever sent in the
// Authorization header and is never logged or put in an error message.

import { Readable } from 'stream';

export const VOICE_TIMEOUT_MS = 15_000;
const BASE_PATH = '/api/v1/integrations/crm';

export interface VoiceStartCallRequest {
  idempotencyKey: string;
  externalLeadId: string;
  to: string;
  lead: { name: string; company?: string; email?: string; timezone?: string; language?: string };
  agentId: string;
  context: {
    product: string;
    productDetails?: string;
    pitch: string;
    offers?: string[];
    faqs?: Array<{ question: string; answer: string }>;
    objections?: Array<{ objection: string; answer: string }>;
    callToAction: string;
    history?: string;
    neverSay?: string[];
    callerName?: string;
  };
}

export interface VoiceStartCallResponse {
  callId: string;
  status: string;
}

export type VoiceCallStatus = 'COMPLETED' | 'NO_ANSWER' | 'BUSY' | 'VOICEMAIL' | 'FAILED' | 'CANCELLED';
export type VoiceSalesOutcome =
  | 'INTERESTED'
  | 'MEETING_REQUESTED'
  | 'CALLBACK_REQUESTED'
  | 'NOT_INTERESTED'
  | 'WRONG_NUMBER'
  | 'DO_NOT_CALL'
  | 'UNCLEAR';

/** The body of a result event and of GET /calls/:id. */
export interface VoiceResultEvent {
  id?: string;
  type?: 'call.finished' | 'call.summarized';
  callId: string;
  externalLeadId?: string;
  idempotencyKey?: string;
  /** DIALING, RINGING, IN_PROGRESS while the call is still open; a final status otherwise. */
  status: VoiceCallStatus | 'DIALING' | 'RINGING' | 'IN_PROGRESS' | 'PENDING' | 'SCHEDULED';
  durationSeconds?: number | null;
  salesOutcome?: VoiceSalesOutcome | null;
  callbackAt?: string | null;
  summary?: string | null;
  nextAction?: string | null;
  sentiment?: string | null;
  transcript?: Array<{ speaker: 'agent' | 'lead'; text: string; at?: number }> | null;
  hasRecording?: boolean;
}

export type VoiceErrorKind = 'DO_NOT_CALL' | 'OUTSIDE_CALLING_HOURS' | 'BUSY' | 'USAGE_LIMIT' | 'HTTP' | 'NETWORK';

export class VoiceError extends Error {
  constructor(
    readonly kind: VoiceErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'VoiceError';
  }
}

export interface VoiceClientOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  /** Injected in tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
}

function cleanBase(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

/** Only https (or http on localhost, for local testing) addresses are accepted. */
export function validVoiceBaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    if (url.username || url.password || url.search || url.hash) return false;
    if (url.protocol === 'https:') return true;
    return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  } catch {
    return false;
  }
}

async function errorText(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { message?: unknown; error?: unknown; code?: unknown };
    const parts = [body.code, body.message ?? body.error].filter((p) => typeof p === 'string') as string[];
    return parts.join(': ').slice(0, 200);
  } catch {
    return '';
  }
}

function typedError(res: Response, detail: string): VoiceError {
  const code = detail.toUpperCase();
  switch (res.status) {
    case 409:
      return new VoiceError('DO_NOT_CALL', detail || 'The number is on the platform do-not-call list', 409);
    case 422:
      return new VoiceError('OUTSIDE_CALLING_HOURS', detail || 'Outside the platform calling hours', 422);
    case 429:
      return new VoiceError('BUSY', detail || 'The platform is already on a call', 429);
    case 402:
      return new VoiceError('USAGE_LIMIT', detail || 'The platform usage limit is reached', 402);
    default:
      return new VoiceError('HTTP', `Platform answered ${res.status}${code ? `: ${detail}` : ''}`, res.status);
  }
}

export function createVoiceClient(options: VoiceClientOptions) {
  const base = cleanBase(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? VOICE_TIMEOUT_MS;
  const doFetch = options.fetchImpl ?? fetch;

  /** One request with a timeout; a second try only when the network failed. */
  async function send(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await doFetch(`${base}${BASE_PATH}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            Accept: 'application/json',
            ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
            ...extraHeaders,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } catch (error) {
        lastError = error;
      } finally {
        clearTimeout(timer);
      }
    }
    // Never include the request (it carries the key) in the message.
    const reason = lastError instanceof Error ? lastError.name : 'error';
    throw new VoiceError('NETWORK', `Could not reach the AI agent platform (${reason})`);
  }

  async function json<T>(res: Response): Promise<T> {
    if (!res.ok) throw typedError(res, await errorText(res));
    return (await res.json()) as T;
  }

  return {
    /** Places one call. The same idempotencyKey returns the same call, never a second one. */
    async startCall(request: VoiceStartCallRequest): Promise<VoiceStartCallResponse> {
      const out = await json<Partial<VoiceStartCallResponse>>(await send('POST', '/calls', request));
      if (!out || typeof out.callId !== 'string' || !out.callId) throw new VoiceError('HTTP', 'Platform answered without a call id');
      return { callId: out.callId, status: String(out.status ?? 'DIALING') };
    },

    /** The latest state of a call (the same body as the newest event). Used to poll a lost webhook. */
    async getCall(callId: string): Promise<VoiceResultEvent> {
      return json<VoiceResultEvent>(await send('GET', `/calls/${encodeURIComponent(callId)}`));
    },

    async cancelCall(callId: string): Promise<void> {
      const res = await send('POST', `/calls/${encodeURIComponent(callId)}/cancel`, {});
      if (!res.ok) throw typedError(res, await errorText(res));
    },

    /** Tells the platform not to dial these numbers (E.164). */
    async addDoNotCall(numbers: string[], reason: string): Promise<void> {
      const res = await send('PUT', '/do-not-call', { numbers: numbers.map((phone) => ({ phone, reason, source: 'sales-crm' })) });
      if (!res.ok) throw typedError(res, await errorText(res));
    },

    /** The recording as a stream, so the browser never sees the platform key. `range` is a pass-through Range header. */
    async streamRecording(callId: string, range?: string) {
      const res = await send('GET', `/calls/${encodeURIComponent(callId)}/recording`, undefined, {
        Accept: 'audio/*',
        ...(range ? { Range: range } : {}),
      });
      if (!res.ok && res.status !== 206) throw typedError(res, await errorText(res));
      if (!res.body) throw new VoiceError('HTTP', 'Platform sent no audio', res.status);
      return {
        status: res.status,
        contentType: res.headers.get('content-type') || 'audio/mpeg',
        contentLength: res.headers.get('content-length'),
        contentRange: res.headers.get('content-range'),
        stream: Readable.fromWeb(res.body as never),
      };
    },

    /** Connection test: the platform's health route for integration keys (assumed GET /health). */
    async health(): Promise<{ ok: true }> {
      const res = await send('GET', '/health');
      if (!res.ok) throw typedError(res, await errorText(res));
      return { ok: true };
    },
  };
}

export type VoiceClient = ReturnType<typeof createVoiceClient>;
