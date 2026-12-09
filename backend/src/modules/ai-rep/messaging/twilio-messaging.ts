// Twilio Programmable Messaging for the AI Sales Rep: SMS, WhatsApp templates, WhatsApp free-form text, the
// signature check for Twilio's webhooks, and the mapping of Twilio error codes. Plain HTTPS to the fixed Twilio
// API address with a whole-response timeout; the token is only ever sent as the basic-auth password and is never
// logged. The existing sms.service.ts (notifications, proposals) is not touched.

import { cleanProviderText } from '../ai-rep.text';
import crypto from 'crypto';

export const TWILIO_API_BASE = 'https://api.twilio.com/2010-04-01';
export const TWILIO_TIMEOUT_MS = 20_000;
/** A business may send free-form WhatsApp text only this long after the lead's last message. */
export const WHATSAPP_WINDOW_MS = 24 * 60 * 60_000;

export interface TwilioCreds {
  accountSid: string;
  authToken: string;
}

/**
 * ACCOUNT  set-up or account problem (bad credentials, sender not set up, account suspended, daily cap): about the
 *          channel, never about the lead's number.
 * NUMBER   this lead's number cannot get messages (invalid, landline, unreachable, blocked).
 * OPT_OUT  the recipient has opted out at the provider (Twilio 21610).
 * WINDOW   a free-form WhatsApp message outside the 24-hour window.
 * RATE     the provider asks us to slow down: try again soon, nothing is wrong.
 * MESSAGE  this one message was refused (content, length, template): about the message only.
 * TRANSIENT the provider could not be reached or answered 5xx: the outcome is unknown.
 */
export type TwilioErrorKind = 'ACCOUNT' | 'NUMBER' | 'OPT_OUT' | 'WINDOW' | 'RATE' | 'MESSAGE' | 'TRANSIENT';

export class TwilioError extends Error {
  constructor(
    message: string,
    public readonly kind: TwilioErrorKind,
    public readonly code?: number,
    public readonly status?: number,
    /** true = the provider answered and said no (nothing was sent); false = it may have taken the request. */
    public readonly definite: boolean = true,
  ) {
    super(message);
    this.name = 'TwilioError';
  }
}

/** Refused before any request: a free-form WhatsApp text outside the 24-hour window. */
export class WindowClosedError extends TwilioError {
  constructor() {
    super('The 24-hour WhatsApp window is closed: only an approved template can be sent', 'WINDOW', 63016, undefined, true);
    this.name = 'WindowClosedError';
  }
}

const ACCOUNT_CODES = new Set([
  20003, // authentication failed
  20404, // resource (account) not found
  21408, // permission to send to this region is not enabled
  21215, // geo permission
  21606, // From number is not a valid, SMS-capable number of this account
  21611, // From number has a full queue
  21660, // From number does not belong to the account
  21701, // messaging service is not valid
  21703, // messaging service has no senders
  21704, // messaging service is invalid
  21705, // messaging service is inactive
  21609, // invalid status callback
  21608, // trial account: unverified numbers
  30034, // US sender not registered for A2P
  30032, // toll-free number not verified
  63007, // WhatsApp sender not found
  63015, // sandbox
  63038, // WhatsApp daily limit
  63112, // WhatsApp business account disabled
]);
const NUMBER_CODES = new Set([21211, 21214, 21217, 21614, 21612, 21421, 21612, 63003, 63024, 63032, 63049, 30003, 30004, 30005, 30006, 30007]);
const MESSAGE_CODES = new Set([21617, 21619, 21620, 21621, 63005, 63021, 63022, 63030]);
const RATE_CODES = new Set([20429, 63018]);

/** Maps a Twilio error code (and HTTP status) to what it means for us. */
export function classifyTwilioError(code: number | undefined, status: number | undefined): { kind: TwilioErrorKind; definite: boolean } {
  if (code === 21610) return { kind: 'OPT_OUT', definite: true };
  if (code === 63016) return { kind: 'WINDOW', definite: true };
  if (code !== undefined) {
    if (ACCOUNT_CODES.has(code)) return { kind: 'ACCOUNT', definite: true };
    if (NUMBER_CODES.has(code)) return { kind: 'NUMBER', definite: true };
    if (RATE_CODES.has(code)) return { kind: 'RATE', definite: true };
    if (MESSAGE_CODES.has(code)) return { kind: 'MESSAGE', definite: true };
  }
  if (status === 401 || status === 403) return { kind: 'ACCOUNT', definite: true };
  if (status === 429) return { kind: 'RATE', definite: true };
  if (status !== undefined && status >= 500) return { kind: 'TRANSIENT', definite: false };
  // An unknown code on a 4xx: the provider refused this message; it says nothing about the number or the account.
  return { kind: 'MESSAGE', definite: true };
}

/** Delivery error codes that a status callback carries, with the same meaning (a failed delivery never proves a bad account unless the code says so). */
export const classifyDeliveryError = (code: number | undefined) => classifyTwilioError(code, undefined);

const maskNumber = (n: string): string => (n.length > 4 ? `${'*'.repeat(n.length - 4)}${n.slice(-4)}` : '****');
export { maskNumber };

const encodeForm = (params: Record<string, string | undefined>): string => {
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') form.append(k, v);
  return form.toString();
};

const authHeader = (creds: TwilioCreds): string => `Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString('base64')}`;

interface TwilioResponse {
  status: number;
  body: Record<string, unknown>;
}

async function request(creds: TwilioCreds, method: 'GET' | 'POST', path: string, form?: Record<string, string | undefined>, headers: Record<string, string> = {}): Promise<TwilioResponse> {
  return requestUrl(creds, method, `${TWILIO_API_BASE}/Accounts/${encodeURIComponent(creds.accountSid)}${path}`, form, headers);
}

/** The fixed Twilio hosts only (the account API and the messaging API): never an address taken from data. */
const TWILIO_MESSAGING_API_BASE = 'https://messaging.twilio.com';

async function requestUrl(creds: TwilioCreds, method: 'GET' | 'POST', url: string, form?: Record<string, string | undefined>, headers: Record<string, string> = {}): Promise<TwilioResponse> {
  let res: Response;
  let text: string;
  try {
    // One signal covers the connection, the headers and the whole body.
    const signal = AbortSignal.timeout(TWILIO_TIMEOUT_MS);
    res = await fetch(url, {
      method,
      redirect: 'manual',
      headers: { Authorization: authHeader(creds), Accept: 'application/json', ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}), ...headers },
      body: form ? encodeForm(form) : undefined,
      signal,
    });
    text = await res.text();
  } catch (error) {
    // Timeout, reset, DNS: the request may or may not have been taken.
    throw new TwilioError(`Twilio could not be reached: ${(error as Error)?.name === 'TimeoutError' ? 'timed out' : 'network error'}`, 'TRANSIENT', undefined, undefined, false);
  }
  let body: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
  } catch {
    /* not JSON */
  }
  if (res.status >= 200 && res.status < 300) return { status: res.status, body };
  const code = typeof body.code === 'number' ? body.code : undefined;
  const { kind, definite } = classifyTwilioError(code, res.status);
  const message = typeof body.message === 'string' && body.message.trim() ? cleanProviderText(body.message, 300, [creds.authToken, creds.accountSid]) : `Twilio answered ${res.status}`;
  throw new TwilioError(message, kind, code, res.status, definite);
}

export interface SentMessage {
  sid: string;
  status: string;
}

function toSent(response: TwilioResponse): SentMessage {
  const sid = response.body.sid;
  // A 2xx without a message id: the message may exist, so this is an unknown outcome, never a refusal.
  if (typeof sid !== 'string' || !sid) throw new TwilioError('Twilio answered without a message id', 'TRANSIENT', undefined, response.status, false);
  return { sid, status: typeof response.body.status === 'string' ? response.body.status : 'queued' };
}

const idemHeader = (key: string) => ({ 'I-Twilio-Idempotency-Token': key });

export interface SmsRequest {
  to: string;
  body: string;
  from?: string | null;
  messagingServiceSid?: string | null;
  statusCallback?: string;
  idempotencyKey: string;
}

export async function sendSms(creds: TwilioCreds, p: SmsRequest): Promise<SentMessage> {
  if (!p.messagingServiceSid && !p.from) throw new TwilioError('No SMS sender is set up', 'ACCOUNT', 21606, undefined, true);
  const response = await request(
    creds,
    'POST',
    '/Messages.json',
    { To: p.to, Body: p.body, ...(p.messagingServiceSid ? { MessagingServiceSid: p.messagingServiceSid } : { From: p.from as string }), StatusCallback: p.statusCallback },
    idemHeader(p.idempotencyKey),
  );
  return toSent(response);
}

const wa = (n: string): string => `whatsapp:${n}`;

export interface WhatsAppTemplateRequest {
  from: string;
  to: string;
  contentSid: string;
  /** {{1}} is variables[0], {{2}} variables[1] ... */
  variables: string[];
  statusCallback?: string;
  idempotencyKey: string;
}

export async function sendWhatsAppTemplate(creds: TwilioCreds, p: WhatsAppTemplateRequest): Promise<SentMessage> {
  const contentVariables: Record<string, string> = {};
  p.variables.forEach((v, i) => {
    contentVariables[String(i + 1)] = v;
  });
  const response = await request(
    creds,
    'POST',
    '/Messages.json',
    { From: wa(p.from), To: wa(p.to), ContentSid: p.contentSid, ContentVariables: JSON.stringify(contentVariables), StatusCallback: p.statusCallback },
    idemHeader(p.idempotencyKey),
  );
  return toSent(response);
}

/** Is the 24-hour window open (the lead wrote to us less than 24 hours ago)? */
export function whatsappWindowOpen(lastInboundAt: Date | null | undefined, now: Date = new Date()): boolean {
  if (!lastInboundAt) return false;
  const age = now.getTime() - lastInboundAt.getTime();
  return age >= 0 && age < WHATSAPP_WINDOW_MS;
}

export interface WhatsAppTextRequest {
  from: string;
  to: string;
  body: string;
  statusCallback?: string;
  idempotencyKey: string;
  /** The time of the lead's newest WhatsApp message to this sender (from the database). */
  lastInboundAt: Date | null;
  now?: Date;
}

/** Free-form WhatsApp text. Refused here, before any request, when the 24-hour window is closed. */
export async function sendWhatsAppText(creds: TwilioCreds, p: WhatsAppTextRequest): Promise<SentMessage> {
  if (!whatsappWindowOpen(p.lastInboundAt, p.now)) throw new WindowClosedError();
  const response = await request(
    creds,
    'POST',
    '/Messages.json',
    { From: wa(p.from), To: wa(p.to), Body: p.body, StatusCallback: p.statusCallback },
    idemHeader(p.idempotencyKey),
  );
  return toSent(response);
}

/** A cheap authenticated read: do the credentials work and is the account usable? Throws a classified TwilioError. */
export async function checkAccount(creds: TwilioCreds): Promise<void> {
  const response = await request(creds, 'GET', '.json');
  const status = response.body.status;
  if (typeof status === 'string' && status !== 'active') throw new TwilioError(`The Twilio account is ${status}`, 'ACCOUNT', undefined, response.status, true);
}

/** Whitespace-insensitive text comparison (the provider may fold line breaks). */
const sameText = (a: string, b: string): boolean => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

/** How far around the attempt (before the provider call was made, and after) a message of ours can have been created. */
export const LOOKUP_BEFORE_MS = 60_000;
export const LOOKUP_AFTER_MS = 10 * 60_000;

/**
 * Looks for the message(s) a lost answer may hide: sent from the same sender to the same recipient, created within
 * a short window around the attempt (not a calendar day), with the same text. Returns every match: the caller
 * adopts one only when exactly one is left after removing the ids it already knows, and otherwise leaves the row
 * unconfirmed (never re-sent, never marked failed).
 */
export async function findRecentMessages(
  creds: TwilioCreds,
  p: { from: string; to: string; at: Date; channel: 'SMS' | 'WHATSAPP'; body: string },
): Promise<SentMessage[]> {
  const viaService = /^MG[0-9a-fA-F]{32}$/.test(p.from);
  const f = p.channel === 'WHATSAPP' ? wa(p.from) : p.from;
  const t = p.channel === 'WHATSAPP' ? wa(p.to) : p.to;
  const from = p.at.getTime() - LOOKUP_BEFORE_MS;
  const to = p.at.getTime() + LOOKUP_AFTER_MS;
  const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const query = new URLSearchParams({ To: t, 'DateSent>': iso(from - 1000), 'DateSent<': iso(to + 1000), PageSize: '50' });
  if (!viaService) query.set('From', f);
  const response = await request(creds, 'GET', `/Messages.json?${query.toString()}`);
  const list = Array.isArray(response.body.messages) ? (response.body.messages as Array<Record<string, unknown>>) : [];
  const found: SentMessage[] = [];
  for (const m of list) {
    if (m.direction !== 'outbound-api' && m.direction !== undefined) continue;
    if (typeof m.sid !== 'string') continue;
    const at = Date.parse(String(m.date_created ?? ''));
    if (!Number.isFinite(at) || at < from || at > to) continue;
    if (viaService && m.messaging_service_sid !== p.from) continue;
    // The body is the marker: a different message to the same person in the same minutes is not ours.
    if (typeof m.body !== 'string' || !sameText(m.body, p.body)) continue;
    found.push({ sid: m.sid, status: typeof m.status === 'string' ? m.status : 'queued' });
  }
  return found;
}

/** An answer that does not prove anything (an unknown shape, an error object, a page that is not JSON): never a confirmation. */
const unverifiable = (what: string) => new TwilioError(`Twilio's answer to the ${what} check could not be understood`, 'TRANSIENT', undefined, undefined, false);

/** Most pages followed when looking for a sender in a list. */
const MAX_LOOKUP_PAGES = 5;

/**
 * Does the account own this phone number? Asks for the exact number (the PhoneNumber filter) and follows
 * `next_page_uri` (at most MAX_LOOKUP_PAGES pages). true = the number is in a list of the account; false = the list
 * (every page) is there and the number is not. Anything else (an answer that is not a list, an error, a timeout)
 * throws: ownership is never assumed.
 */
export async function accountOwnsNumber(creds: TwilioCreds, number: string): Promise<boolean> {
  let response = await request(creds, 'GET', `/IncomingPhoneNumbers.json?${new URLSearchParams({ PhoneNumber: number, PageSize: '50' }).toString()}`);
  for (let page = 1; ; page++) {
    const list = response.body.incoming_phone_numbers;
    if (!Array.isArray(list)) throw unverifiable('phone number');
    if (list.some((n) => n && typeof n === 'object' && (n as Record<string, unknown>).phone_number === number)) return true;
    const next = response.body.next_page_uri;
    if (typeof next !== 'string' || !next || page >= MAX_LOOKUP_PAGES) {
      if (typeof next === 'string' && next) throw unverifiable('phone number'); // more pages than we follow: not sure
      return false;
    }
    if (!next.startsWith('/2010-04-01/')) throw unverifiable('phone number');
    response = await requestUrl(creds, 'GET', `https://api.twilio.com${next}`);
  }
}

/** Does the account have this WhatsApp sender (senders API)? Same rules as accountOwnsNumber. */
export async function accountOwnsWhatsAppSender(creds: TwilioCreds, number: string): Promise<boolean> {
  let response = await requestUrl(creds, 'GET', `${TWILIO_MESSAGING_API_BASE}/v2/Channels/Senders?${new URLSearchParams({ Channel: 'whatsapp', PageSize: '100' }).toString()}`);
  for (let page = 1; ; page++) {
    const list = response.body.senders;
    if (!Array.isArray(list)) throw unverifiable('WhatsApp sender');
    if (list.some((x) => x && typeof x === 'object' && String((x as Record<string, unknown>).sender_id ?? '').replace(/^whatsapp:/i, '') === number)) return true;
    const meta = response.body.meta as Record<string, unknown> | undefined;
    const next = meta && typeof meta.next_page_url === 'string' ? meta.next_page_url : null;
    if (!next) return false;
    if (page >= MAX_LOOKUP_PAGES || !next.startsWith(`${TWILIO_MESSAGING_API_BASE}/`)) throw unverifiable('WhatsApp sender');
    response = await requestUrl(creds, 'GET', next);
  }
}

/** Does the account own this messaging service? Only an answer that carries the requested id confirms it; 404 means it is not the account's. */
export async function accountOwnsMessagingService(creds: TwilioCreds, serviceSid: string): Promise<boolean> {
  try {
    const response = await requestUrl(creds, 'GET', `${TWILIO_MESSAGING_API_BASE}/v1/Services/${encodeURIComponent(serviceSid)}`);
    if (response.body.sid === serviceSid) return true;
    throw unverifiable('messaging service');
  } catch (error) {
    if (error instanceof TwilioError && error.status === 404) return false;
    throw error;
  }
}

/**
 * Twilio's request signature: base64(HMAC-SHA1(authToken, url + each field name and value, fields sorted by name)).
 * `params` is the list of fields exactly as received (a repeated name keeps every value). The comparison is
 * constant time. `url` is the public address Twilio called.
 */
export function twilioSignature(authToken: string, url: string, params: Array<[string, string]>): string {
  const sorted = [...params].sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  const data = sorted.reduce((acc, [k, v]) => acc + k + v, url);
  return crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

export function verifyTwilioSignature(authToken: string, url: string, params: Array<[string, string]> | Record<string, string>, signature: string | undefined): boolean {
  if (!authToken || !signature || signature.length > 200) return false;
  const list = Array.isArray(params) ? params : Object.entries(params);
  const expected = Buffer.from(twilioSignature(authToken, url, list));
  const given = Buffer.from(signature);
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}
