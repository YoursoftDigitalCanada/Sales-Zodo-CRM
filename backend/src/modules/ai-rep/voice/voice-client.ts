// HTTP client for the AI agent platform's CRM integration (phone calls).
// Contract: docs/ai-sales-rep/PHASE_2_AI_CALLS.md, "The connection".
// Every request has a 15-second timeout and is retried once, on network
// errors only (never on an HTTP answer). The API key is only ever sent in the
// Authorization header and is never logged or put in an error message.

import { Readable } from 'stream';
import { guardedFetch, validVoiceBaseUrl } from './voice-address';

export { validVoiceBaseUrl };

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

export type VoiceErrorKind =
  | 'DO_NOT_CALL'
  | 'OUTSIDE_CALLING_HOURS'
  | 'NO_PHONE_NUMBER'
  | 'AGENT_NOT_FOUND'
  | 'BUSY'
  | 'USAGE_LIMIT'
  | 'IDEMPOTENCY_MISMATCH'
  | 'CALL_FINISHED'
  | 'CALL_NOT_FOUND'
  | 'RECORDING_NOT_AVAILABLE'
  | 'CALL_UNCONFIRMED'
  | 'CALL_UNCONFIRMED_PENDING'
  | 'BAD_DESTINATION'
  | 'DESTINATION_NOT_ALLOWED'
  | 'TWILIO_ACCOUNT_PROBLEM'
  | 'RATE_LIMITED'
  | 'HTTP'
  | 'NETWORK';

export class VoiceError extends Error {
  constructor(
    readonly kind: VoiceErrorKind,
    message: string,
    readonly status?: number,
    readonly code?: string,
    /** Whitelisted facts of the platform's error body: only the id of the call it names. */
    readonly details?: { callId?: string },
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

/** A platform message may echo our request: the key and any bearer token are removed before it is stored or logged. */
function scrub(text: string, secret: string): string {
  let out = text;
  if (secret) out = out.split(secret).join('[removed]');
  return out.replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [removed]');
}

/** The platform's error body is {statusCode, code, message, ...}: the `code` decides the kind. */
async function readErrorBody(res: Response, secret: string): Promise<{ code: string; message: string; details?: { callId?: string } }> {
  try {
    const body = (await res.json()) as { message?: unknown; error?: unknown; code?: unknown; details?: { callId?: unknown } };
    const rawId = body.details && typeof body.details === 'object' ? body.details.callId : undefined;
    const callId = typeof rawId === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(rawId) ? rawId : undefined;
    const text = body.message ?? body.error;
    return {
      code: typeof body.code === 'string' ? body.code.toUpperCase() : '',
      message: scrub(Array.isArray(text) ? text.join('; ') : typeof text === 'string' ? text : '', secret).slice(0, 200),
      ...(callId ? { details: { callId } } : {}),
    };
  } catch {
    return { code: '', message: '' };
  }
}

/**
 * The kind comes from the `code` in the error body, never from the status alone: a 409 or 422 with
 * another code (or none) is not a do-not-call or a calling-hours answer. Only 429 and 402, whose
 * meaning is the same whatever the body says, also map from the status. Anything else is `HTTP`.
 */
function typedError(res: Response, body: { code: string; message: string; details?: { callId?: string } }): VoiceError {
  const { code, message, details } = body;
  const st = res.status;
  const fixed: Record<string, [VoiceErrorKind, string]> = {
    DO_NOT_CALL: ['DO_NOT_CALL', 'The number is on the platform do-not-call list'],
    OUTSIDE_CALLING_HOURS: ['OUTSIDE_CALLING_HOURS', 'Outside the platform calling hours'],
    NO_PHONE_NUMBER: ['NO_PHONE_NUMBER', 'The platform has no usable phone number'],
    BUSY: ['BUSY', 'The platform is already on a call'],
    USAGE_LIMIT: ['USAGE_LIMIT', 'The platform usage limit is reached'],
    AGENT_NOT_FOUND: ['AGENT_NOT_FOUND', 'The voice agent was not found on the platform'],
    IDEMPOTENCY_MISMATCH: ['IDEMPOTENCY_MISMATCH', 'The platform has this idempotency key for a different request'],
    CALL_FINISHED: ['CALL_FINISHED', 'The call is already finished'],
    CALL_NOT_FOUND: ['CALL_NOT_FOUND', 'The platform does not know this call'],
    RECORDING_NOT_AVAILABLE: ['RECORDING_NOT_AVAILABLE', 'The recording is not available'],
    CALL_UNCONFIRMED: ['CALL_UNCONFIRMED', 'The platform could not confirm the call start; the call may still be placed'],
    CALL_UNCONFIRMED_PENDING: ['CALL_UNCONFIRMED_PENDING', 'An earlier call to this number is still being confirmed'],
    DESTINATION_NOT_ALLOWED: ['DESTINATION_NOT_ALLOWED', 'The business Twilio account may not call this number'],
    INVALID_DESTINATION: ['BAD_DESTINATION', 'This is not a number that can be called'],
    TWILIO_ACCOUNT_PROBLEM: ['TWILIO_ACCOUNT_PROBLEM', 'The business Twilio account has a problem'],
    RATE_LIMITED: ['RATE_LIMITED', 'The platform is rate limiting requests'],
  };
  const hit = fixed[code];
  if (hit) return new VoiceError(hit[0], message || hit[1], st, code, details);
  // CALL_REJECTED and a 400 without a code are the generic path (HTTP): the words of a message never decide anything.
  if (!code && st === 429) return new VoiceError('BUSY', message || fixed.BUSY[1], st, code);
  if (!code && st === 402) return new VoiceError('USAGE_LIMIT', message || fixed.USAGE_LIMIT[1], st, code);
  // The platform's own message is kept (it is short and never carries our key) so the log says why.
  return new VoiceError('HTTP', `Platform answered ${st}${code ? ` ${code}` : ''}${message ? `: ${message}` : ''}`, st, code);
}

export function createVoiceClient(options: VoiceClientOptions) {
  const base = cleanBase(options.baseUrl);
  const timeoutMs = options.timeoutMs ?? VOICE_TIMEOUT_MS;
  // The default sender checks the resolved address and never follows redirects.
  const errorBody = (res: Response) => readErrorBody(res, options.apiKey);
  const doFetch = options.fetchImpl ?? (guardedFetch as typeof fetch);

  /**
   * One request with a timeout; a second try only when the network failed.
   * The timeout covers the whole answer (headers and body) in the default `text` mode, because a
   * platform that sends headers and then stalls must not hang the caller. `headers` is for calls whose
   * body is not used when they succeed. A `stream` is only covered until its headers arrive (a
   * recording can legitimately take long to play).
   */
  async function send(
    method: string,
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
    mode: 'text' | 'headers' | 'stream' = 'text',
  ): Promise<Response> {
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2; attempt++) {
      const controller = new AbortController();
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' }));
        }, timeoutMs);
      });
      timeout.catch(() => undefined);
      try {
        const work = (async () => {
          const res = await doFetch(`${base}${BASE_PATH}${path}`, {
            method,
            headers: {
              Authorization: `Bearer ${options.apiKey}`,
              Accept: 'application/json',
              ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
              ...extraHeaders,
            },
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: controller.signal,
            redirect: 'manual',
          });
          if (mode === 'stream' && res.ok) return res;
          if (mode === 'headers' && res.ok) {
            // The caller only needs the status: drop the body so the socket is released.
            await res.body?.cancel().catch(() => undefined);
            return res;
          }
          // Read the body here, inside the timeout, and hand back a complete response.
          const text = await res.text();
          return new Response([204, 205, 304].includes(res.status) ? null : text, { status: res.status, headers: res.headers });
        })();
        work.catch(() => undefined);
        return await Promise.race([work, timeout]);
      } catch (error) {
        lastError = error;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    // Never include the request (it carries the key) in the message.
    const reason = lastError instanceof Error ? lastError.name : 'error';
    throw new VoiceError('NETWORK', `Could not reach the AI agent platform (${reason})`);
  }

  async function json<T>(res: Response): Promise<T> {
    if (!res.ok) throw typedError(res, await errorBody(res));
    try {
      return (await res.json()) as T;
    } catch {
      throw new VoiceError('HTTP', 'Platform answered with something that is not JSON', res.status);
    }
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
      const res = await send('POST', `/calls/${encodeURIComponent(callId)}/cancel`, {}, {}, 'headers');
      if (!res.ok) throw typedError(res, await errorBody(res));
    },

    /** Tells the platform not to dial these numbers (E.164). */
    async addDoNotCall(numbers: string[], reason: string): Promise<void> {
      const res = await send('PUT', '/do-not-call', { numbers, reason }, {}, 'headers');
      if (!res.ok) throw typedError(res, await errorBody(res));
    },

    /** The recording as a stream, so the browser never sees the platform key. `range` is a pass-through Range header. */
    async streamRecording(callId: string, range?: string) {
      const res = await send('GET', `/calls/${encodeURIComponent(callId)}/recording`, undefined, {
        Accept: 'audio/*',
        ...(range ? { Range: range } : {}),
      }, 'stream');
      if (res.status === 416) {
        // A Range the recording cannot satisfy: the platform's answer (and its Content-Range) goes to the player as is.
        await res.body?.cancel().catch(() => undefined);
        return { status: 416, contentType: 'audio/mpeg', contentLength: null, contentRange: res.headers.get('content-range'), stream: Readable.from([]) };
      }
      if (!res.ok && res.status !== 206) throw typedError(res, await errorBody(res));
      if (!res.body) throw new VoiceError('HTTP', 'Platform sent no audio', res.status);
      // Only audio is relayed: anything else (html, scripts) must never be served from the CRM origin.
      const contentType = (res.headers.get('content-type') || 'audio/mpeg').trim();
      if (!/^audio\/[a-z0-9.+-]+\s*(;[^\r\n]*)?$/i.test(contentType)) {
        await res.body.cancel().catch(() => undefined);
        throw new VoiceError('HTTP', 'Platform sent something that is not audio', res.status);
      }
      return {
        status: res.status,
        contentType,
        contentLength: res.headers.get('content-length'),
        contentRange: res.headers.get('content-range'),
        stream: Readable.fromWeb(res.body as never),
      };
    },

    /** Connection test: the platform's health route for integration keys (assumed GET /health). */
    async health(): Promise<{ ok: true }> {
      const res = await send('GET', '/health', undefined, {}, 'headers');
      if (!res.ok) throw typedError(res, await errorBody(res));
      return { ok: true };
    },
  };
}

export type VoiceClient = ReturnType<typeof createVoiceClient>;
