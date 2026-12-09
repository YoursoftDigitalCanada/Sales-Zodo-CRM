// Meta WhatsApp Cloud API (Graph API) for the AI Sales Rep: verify a tenant's token and phone number, send free-form
// text (inside the 24-hour window) and approved templates, list the WABA's templates, and check webhook signatures.
// Every request goes through the SSRF-guarded fetch (https only, no redirects, no private addresses) with a
// whole-response timeout. The access token is only ever sent as a bearer header and is never logged or put in a message.
// An answer that is not a JSON object of the expected shape (HTML, an error page, a truncated body) proves nothing:
// it is "could not verify", never a success and never a definite refusal.

import crypto from 'crypto';
import { cleanProviderText } from '../ai-rep.text';
import { guardedFetch } from '../voice/voice-address';
import { toE164 } from '../voice/phone';
import { TwilioError, TwilioErrorKind, whatsappWindowOpen, WindowClosedError } from './twilio-messaging';

export const META_TIMEOUT_MS = 15_000;
const MAX_RESPONSE_CHARS = 2 * 1024 * 1024;
const MAX_PAGES = 20;
const MAX_TEMPLATES = 2000;

/** The Graph address: https://graph.facebook.com and v21.0 unless META_GRAPH_BASE_URL / META_GRAPH_VERSION say otherwise. */
export function graphBase(): string {
  const base = (process.env.META_GRAPH_BASE_URL || 'https://graph.facebook.com').trim().replace(/\/+$/, '');
  const version = /^v\d{1,2}\.\d$/.test((process.env.META_GRAPH_VERSION || '').trim()) ? (process.env.META_GRAPH_VERSION as string).trim() : 'v21.0';
  return `${base}/${version}`;
}

/** A Meta error (same shape as TwilioError so the one send seam handles both). */
export class MetaError extends TwilioError {
  constructor(message: string, kind: TwilioErrorKind, code?: number, status?: number, definite = true) {
    super(message, kind, code, status, definite);
    this.name = 'MetaError';
  }
}

const ACCOUNT_CODES = new Set([
  0, // AuthException
  3, // capability / permission
  10, // permission denied
  190, // access token invalid or expired
  102, // session invalid
  368, // temporarily blocked for policy violations
  131005, // access denied
  131031, // account locked
  131042, // business eligibility / payment issue
  131045, // phone number not registered
  133010, // phone number not registered
  2388093, // account restricted
]);
// Recipient-level: only this number is affected.
const NUMBER_CODES = new Set([131026, 131021, 1013]);
// Message-level refusals. 131049 (Meta chose not to deliver this message to this person, ecosystem quality) and 130472
// (this person is in a Meta experiment) are about the recipient, never the account. 131009 is "parameter value is not
// valid" (a template value), 131051 an unsupported message type.
const MESSAGE_CODES = new Set([100, 131008, 131009, 131049, 130472, 131051, 131052, 131053]);
const TEMPLATE_CODES = new Set([132000, 132001, 132005, 132007, 132012, 132015, 132016, 132068, 132069, 131058]);
const RATE_CODES = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056, 133016]);
const TRANSIENT_CODES = new Set([1, 2, 131000, 131016, 131057]);

/** Maps a Graph error code (and HTTP status) to the refusal classes the send seam already knows. */
export function classifyMetaError(code: number | undefined, status: number | undefined): { kind: TwilioErrorKind; definite: boolean } {
  if (code === 131047) return { kind: 'WINDOW', definite: true }; // re-engagement: the 24-hour window is closed
  if (code === 131050) return { kind: 'OPT_OUT', definite: true }; // the person stopped marketing messages from this business
  if (code !== undefined) {
    if (TRANSIENT_CODES.has(code)) return { kind: 'TRANSIENT', definite: false };
    if (RATE_CODES.has(code)) return { kind: 'RATE', definite: true };
    if (ACCOUNT_CODES.has(code)) return { kind: 'ACCOUNT', definite: true };
    if (code >= 200 && code <= 299) return { kind: 'ACCOUNT', definite: true }; // permission errors
    if (NUMBER_CODES.has(code)) return { kind: 'NUMBER', definite: true };
    if (TEMPLATE_CODES.has(code) || (code >= 132000 && code <= 132099)) return { kind: 'MESSAGE', definite: true };
    if (MESSAGE_CODES.has(code)) return { kind: 'MESSAGE', definite: true };
  }
  if (status === 401 || status === 403) return { kind: 'ACCOUNT', definite: true };
  if (status === 429) return { kind: 'RATE', definite: true };
  if (status !== undefined && status >= 500) return { kind: 'TRANSIENT', definite: false };
  return { kind: 'MESSAGE', definite: true };
}

/** Delivery-failure codes carried by a status webhook, same meaning. */
export const classifyMetaDeliveryError = (code: number | undefined) => classifyMetaError(code, undefined);

/** Error codes that prove THIS number cannot get WhatsApp messages. */
export const META_BAD_NUMBER_CODES = new Set([131026]);

interface GraphResponse {
  status: number;
  body: Record<string, unknown>;
}

export interface MetaAuth {
  accessToken: string;
  /** With the app secret, every call also carries appsecret_proof, which Meta checks when the app requires it. */
  appSecret?: string;
}

const proof = (auth: MetaAuth): string | undefined =>
  auth.appSecret ? crypto.createHmac('sha256', auth.appSecret).update(auth.accessToken).digest('hex') : undefined;

const unverifiable = (what: string) => new MetaError(`Meta's answer to the ${what} request could not be understood`, 'TRANSIENT', undefined, undefined, false);

/** One Graph request. Throws MetaError: TRANSIENT/indefinite for anything that does not prove an answer. */
async function graph(auth: MetaAuth, method: 'GET' | 'POST', url: string, body?: unknown): Promise<GraphResponse> {
  const secrets = [auth.accessToken, auth.appSecret ?? ''];
  let res: Response;
  let text: string;
  try {
    const signal = AbortSignal.timeout(META_TIMEOUT_MS);
    const withProof = (() => {
      const p = proof(auth);
      if (!p) return url;
      const u = new URL(url);
      u.searchParams.set('appsecret_proof', p);
      return u.toString();
    })();
    res = await guardedFetch(withProof, {
      method,
      redirect: 'manual',
      headers: { Authorization: `Bearer ${auth.accessToken}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    });
    text = await res.text();
  } catch (error) {
    throw new MetaError(`Meta could not be reached: ${(error as Error)?.name === 'TimeoutError' || (error as Error)?.name === 'AbortError' ? 'timed out' : 'network error'}`, 'TRANSIENT', undefined, undefined, false);
  }
  if (text.length > MAX_RESPONSE_CHARS) throw unverifiable('Graph');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  const obj = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  if (res.status >= 200 && res.status < 300) {
    if (!obj) throw unverifiable('Graph'); // HTML or anything that is not a JSON object
    return { status: res.status, body: obj };
  }
  if (res.status >= 300 && res.status < 400) throw new MetaError('Meta answered with a redirect, which is not followed', 'TRANSIENT', undefined, res.status, false);
  const err = obj && typeof obj.error === 'object' && obj.error ? (obj.error as Record<string, unknown>) : null;
  const code = err && typeof err.code === 'number' ? err.code : undefined;
  const { kind, definite } = classifyMetaError(code, res.status);
  // A 4xx that is not Meta's error object (an HTML gateway page) says nothing about our request.
  if (!err && res.status < 500 && res.status !== 401 && res.status !== 403 && res.status !== 429) throw unverifiable('Graph');
  const message = err && typeof err.message === 'string' && err.message.trim() ? cleanProviderText(err.message, 300, secrets) : `Meta answered ${res.status}`;
  throw new MetaError(message, kind, code, res.status, definite);
}

export interface MetaSent {
  sid: string;
  status: string;
}

/** The recipient as Graph wants it: digits with the country code, no plus. */
const waId = (e164: string): string => e164.replace(/^\+/, '');

function toSent(response: GraphResponse): MetaSent {
  const messages = response.body.messages;
  const id = Array.isArray(messages) && messages[0] && typeof messages[0] === 'object' ? (messages[0] as Record<string, unknown>).id : undefined;
  // A 2xx without a message id: the message may exist, so this is an unknown outcome, never a refusal.
  if (typeof id !== 'string' || !id) throw new MetaError('Meta answered without a message id', 'TRANSIENT', undefined, response.status, false);
  return { sid: id, status: 'sent' };
}

export interface MetaSendBase {
  phoneNumberId: string;
  to: string;
}

export async function sendMetaText(auth: MetaAuth, p: MetaSendBase & { body: string; lastInboundAt: Date | null; now?: Date }): Promise<MetaSent> {
  if (!whatsappWindowOpen(p.lastInboundAt, p.now)) throw new WindowClosedError();
  const response = await graph(auth, 'POST', `${graphBase()}/${encodeURIComponent(p.phoneNumberId)}/messages`, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: waId(p.to),
    type: 'text',
    text: { body: p.body, preview_url: false },
  });
  return toSent(response);
}

export async function sendMetaTemplate(auth: MetaAuth, p: MetaSendBase & { name: string; language: string; variables: string[] }): Promise<MetaSent> {
  const response = await graph(auth, 'POST', `${graphBase()}/${encodeURIComponent(p.phoneNumberId)}/messages`, {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: waId(p.to),
    type: 'template',
    template: {
      name: p.name,
      language: { code: p.language },
      ...(p.variables.length ? { components: [{ type: 'body', parameters: p.variables.map((text) => ({ type: 'text', text })) }] } : {}),
    },
  });
  return toSent(response);
}

export interface VerifiedPhone {
  id: string;
  displayNumber: string | null;
  verifiedName: string | null;
  qualityRating: string | null;
}

/** The next page address, only when it stays on the Graph host we call. */
function nextPage(body: Record<string, unknown>): string | null {
  const paging = body.paging && typeof body.paging === 'object' ? (body.paging as Record<string, unknown>) : null;
  const next = paging && typeof paging.next === 'string' ? paging.next : null;
  if (!next) return null;
  try {
    const base = new URL(graphBase());
    const url = new URL(next);
    if (url.origin !== base.origin) throw unverifiable('paging');
    return url.toString();
  } catch (error) {
    if (error instanceof MetaError) throw error;
    throw unverifiable('paging');
  }
}

/**
 * Does the token work, and does this phone number id belong to this WABA? Lists the WABA's phone numbers (every page,
 * at most MAX_PAGES) and looks for the id. Returns the number's details, or null when the list is complete and the id is
 * not in it. Anything unexpected throws (ownership is never assumed).
 */
export async function findWabaPhoneNumber(auth: MetaAuth, wabaId: string, phoneNumberId: string): Promise<VerifiedPhone | null> {
  const query = new URLSearchParams({ fields: 'id,display_phone_number,verified_name,quality_rating', limit: '100' });
  let url: string | null = `${graphBase()}/${encodeURIComponent(wabaId)}/phone_numbers?${query.toString()}`;
  for (let page = 1; url; page++) {
    const response: GraphResponse = await graph(auth, 'GET', url);
    const list = response.body.data;
    if (!Array.isArray(list)) throw unverifiable('phone number');
    for (const entry of list) {
      if (!entry || typeof entry !== 'object') continue;
      const e = entry as Record<string, unknown>;
      if (e.id === phoneNumberId) {
        const display = typeof e.display_phone_number === 'string' ? toE164(e.display_phone_number.replace(/[^\d+]/g, '').replace(/^(\d)/, '+$1')) : null;
        return {
          id: phoneNumberId,
          displayNumber: display,
          verifiedName: typeof e.verified_name === 'string' ? cleanProviderText(e.verified_name, 120) : null,
          qualityRating: typeof e.quality_rating === 'string' ? cleanProviderText(e.quality_rating, 20) : null,
        };
      }
    }
    const next = nextPage(response.body);
    if (!next) return null;
    if (page >= MAX_PAGES) throw unverifiable('phone number'); // more pages than we follow: not sure
    url = next;
  }
  return null;
}

export interface MetaTemplate {
  name: string;
  language: string;
  status: string;
  category: string | null;
  body: string;
  variableCount: number;
  /** Cannot be sent by this CRM (media header, header or button variables, named parameters). */
  unsupported: boolean;
}

const placeholderNumbers = (text: string): number[] => [...new Set([...text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);

/** Reads one entry of the template list; null when it is not a usable record. */
export function parseMetaTemplate(raw: unknown): MetaTemplate | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  if (typeof t.name !== 'string' || !/^[a-z0-9_]{1,512}$/.test(t.name)) return null;
  if (typeof t.language !== 'string' || !/^[a-z]{2,3}(_[A-Za-z]{2,4})?$/.test(t.language)) return null;
  if (typeof t.status !== 'string') return null;
  const components = Array.isArray(t.components) ? (t.components as Array<Record<string, unknown>>) : [];
  const bodyComponent = components.find((c) => c && c.type === 'BODY');
  const body = bodyComponent && typeof bodyComponent.text === 'string' ? bodyComponent.text.slice(0, 1024) : '';
  const numbers = placeholderNumbers(body);
  let unsupported = !body || numbers.some((n, i) => n !== i + 1) || /\{\{\s*[A-Za-z_]/.test(body);
  for (const c of components) {
    if (!c) continue;
    if (c.type === 'HEADER' && (c.format !== 'TEXT' || (typeof c.text === 'string' && /\{\{/.test(c.text)))) unsupported = true;
    if (c.type === 'BUTTONS' && Array.isArray(c.buttons) && (c.buttons as Array<Record<string, unknown>>).some((b) => b && (b.type === 'COPY_CODE' || b.type === 'FLOW' || (typeof b.url === 'string' && /\{\{/.test(b.url))))) unsupported = true;
  }
  return {
    name: t.name,
    language: t.language,
    status: t.status.toUpperCase().slice(0, 20),
    category: typeof t.category === 'string' ? t.category.slice(0, 30) : null,
    // eslint-disable-next-line no-control-regex
    body: cleanProviderText(body, 1024).length ? body.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '') : '',
    variableCount: numbers.length,
    unsupported,
  };
}

/** Every template of the WABA, all pages. Throws when an answer is not a list (nothing partial is ever returned). */
export async function listMetaTemplates(auth: MetaAuth, wabaId: string): Promise<MetaTemplate[]> {
  const query = new URLSearchParams({ fields: 'name,language,status,category,components', limit: '100' });
  let url: string | null = `${graphBase()}/${encodeURIComponent(wabaId)}/message_templates?${query.toString()}`;
  const out: MetaTemplate[] = [];
  for (let page = 1; url; page++) {
    const response: GraphResponse = await graph(auth, 'GET', url);
    const list = response.body.data;
    if (!Array.isArray(list)) throw unverifiable('template list');
    for (const item of list) {
      const t = parseMetaTemplate(item);
      if (t) out.push(t);
    }
    if (out.length > MAX_TEMPLATES) throw unverifiable('template list');
    const next = nextPage(response.body);
    if (!next) return out;
    if (page >= MAX_PAGES) throw unverifiable('template list');
    url = next;
  }
  return out;
}

/** Meta signs the raw body with the app secret: `X-Hub-Signature-256: sha256=<hex HMAC-SHA256>`. Constant-time compare. */
export function metaSignature(appSecret: string, rawBody: Buffer): string {
  return `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
}

export function verifyMetaSignature(appSecret: string, rawBody: Buffer, header: string | undefined): boolean {
  if (!appSecret || !header || header.length > 200) return false;
  const expected = Buffer.from(metaSignature(appSecret, rawBody));
  const given = Buffer.from(header.trim().toLowerCase());
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
