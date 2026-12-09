// Address checks for the AI agent platform connection (server-side request forgery guard).
// The base URL is typed by an admin, so it must never point the CRM server at a private,
// loopback, link-local or cloud-metadata address, neither by a literal address nor by a
// public-looking name that resolves to one. Plain http to localhost is allowed only when
// NODE_ENV is not production (local development with a mock platform).

import dns from 'dns';
import http from 'http';
import https from 'https';
import net from 'net';
import { Readable } from 'stream';

const LOOPBACK_NAMES = new Set(['localhost', '127.0.0.1', '::1']);

function inRange4(b: number[], prefix: number[], bits: number): boolean {
  let left = bits;
  for (let i = 0; i < 4 && left > 0; i++, left -= 8) {
    const mask = left >= 8 ? 0xff : (0xff << (8 - left)) & 0xff;
    if ((b[i] & mask) !== (prefix[i] & mask)) return false;
  }
  return true;
}

const BLOCKED_V4: Array<[number[], number]> = [
  [[0, 0, 0, 0], 8],
  [[10, 0, 0, 0], 8],
  [[100, 64, 0, 0], 10],
  [[127, 0, 0, 0], 8],
  [[169, 254, 0, 0], 16],
  [[172, 16, 0, 0], 12],
  [[192, 0, 0, 0], 24],
  [[192, 0, 2, 0], 24],
  [[192, 168, 0, 0], 16],
  [[198, 18, 0, 0], 15],
  [[198, 51, 100, 0], 24],
  [[203, 0, 113, 0], 24],
  [[224, 0, 0, 0], 3],
];

function parseV4(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  return nums.some((n) => !(n >= 0 && n <= 255)) ? null : nums;
}

/** The 16 bytes of an IPv6 address (handles ::, and a dotted tail). */
function parseV6(ip: string): number[] | null {
  let text = ip.split('%')[0].toLowerCase();
  const tail = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (tail) {
    const v4 = parseV4(tail[1]);
    if (!v4) return null;
    text = text.slice(0, -tail[1].length) + ((v4[0] << 8) | v4[1]).toString(16) + ':' + ((v4[2] << 8) | v4[3]).toString(16);
  }
  const halves = text.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if (halves.length === 1 ? head.length !== 8 : missing < 1) return null;
  const groups = halves.length === 1 ? head : [...head, ...Array(missing).fill('0'), ...rest];
  const bytes: number[] = [];
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    const n = parseInt(g, 16);
    bytes.push(n >> 8, n & 0xff);
  }
  return bytes.length === 16 ? bytes : null;
}

/** True for an address the CRM server must never call (private, loopback, link-local, reserved, metadata). */
export function isBlockedAddress(ip: string): boolean {
  const kind = net.isIP(ip);
  if (kind === 4) {
    const b = parseV4(ip);
    return !b || BLOCKED_V4.some(([p, bits]) => inRange4(b, p, bits));
  }
  if (kind === 6) {
    const b = parseV6(ip);
    if (!b) return true;
    const zeros = (from: number, to: number) => b.slice(from, to).every((x) => x === 0);
    if (zeros(0, 15) && (b[15] === 0 || b[15] === 1)) return true; // :: and ::1
    if (zeros(0, 10) && b[10] === 0xff && b[11] === 0xff) return isBlockedAddress(b.slice(12).join('.')); // ::ffff:a.b.c.d
    if (zeros(0, 12)) return true; // ::a.b.c.d (deprecated IPv4-compatible)
    if (b[0] === 0x00 && b[1] === 0x64 && b[2] === 0xff && b[3] === 0x9b && zeros(4, 12)) return isBlockedAddress(b.slice(12).join('.')); // NAT64
    if (b[0] === 0x20 && b[1] === 0x02) return isBlockedAddress(b.slice(2, 6).join('.')); // 6to4
    if ((b[0] & 0xfe) === 0xfc) return true; // fc00::/7 unique local (includes fd00::/8)
    if (b[0] === 0xfe && (b[1] & 0xc0) >= 0x80) return true; // fe80::/10 link-local and fec0::/10
    if (b[0] === 0xff) return true; // multicast
    if (b[0] === 0x20 && b[1] === 0x01 && b[2] === 0x0d && b[3] === 0xb8) return true; // documentation
    return false;
  }
  return false;
}

const INTERNAL_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.lan', '.home', '.corp', '.intranet'];

function bareHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === 'production';
}

/** Plain http to this machine: allowed only outside production, for local testing. */
export function isLocalDevUrl(url: URL): boolean {
  return !isProduction() && url.protocol === 'http:' && LOOPBACK_NAMES.has(bareHost(url.hostname));
}

/** A host name or literal that is internal by its form (no DNS needed). */
function internalHostForm(host: string): boolean {
  if (net.isIP(host)) return isBlockedAddress(host);
  if (!host.includes('.')) return true; // single label such as "intranet" or "localhost"
  return INTERNAL_SUFFIXES.some((s) => host.endsWith(s));
}

/** Address rules for a base URL typed by an admin. */
export function validVoiceBaseUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    if (url.username || url.password || url.search || url.hash) return false;
    if (isLocalDevUrl(url)) return true;
    if (url.protocol !== 'https:') return false;
    return !internalHostForm(bareHost(url.hostname));
  } catch {
    return false;
  }
}

type LookupCallback = (err: NodeJS.ErrnoException | null, address?: string | dns.LookupAddress[], family?: number) => void;

/** A dns lookup that fails when any answer is a blocked address: the check is on the address the socket really uses. */
function guardedLookup(allowLocal: boolean) {
  return (hostname: string, options: dns.LookupOptions | number | undefined, callback: LookupCallback) => {
    const opts: dns.LookupOptions = typeof options === 'object' && options ? options : { family: typeof options === 'number' ? options : 0 };
    dns.lookup(hostname, { ...opts, all: true }, (err, addresses) => {
      if (err) return callback(err);
      const list = addresses as dns.LookupAddress[];
      const bad = list.find((a) => isBlockedAddress(a.address) && !(allowLocal && LOOPBACK_NAMES.has(a.address)));
      if (bad || !list.length) return callback(Object.assign(new Error('Address not allowed'), { code: 'EBLOCKEDADDR' }) as NodeJS.ErrnoException);
      if (opts.all) return callback(null, list);
      callback(null, list[0].address, list[0].family);
    });
  };
}

/**
 * fetch-compatible request that checks the connected address (not just the name), never follows
 * redirects (a 3xx is returned as is and treated as an error by the caller), and refuses
 * private addresses even when a public name points at one.
 */
export function guardedFetch(input: string | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  const allowLocal = isLocalDevUrl(url);
  const host = bareHost(url.hostname);
  if (!allowLocal && (url.protocol !== 'https:' || internalHostForm(host))) {
    return Promise.reject(new Error('Address not allowed'));
  }
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise<Response>((resolve, reject) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => { headers[k] = v; });
    const body = typeof init.body === 'string' ? init.body : undefined;
    if (body !== undefined) headers['content-length'] = String(Buffer.byteLength(body));
    const req = lib.request(
      url,
      {
        method: init.method || 'GET',
        headers,
        signal: init.signal ?? undefined,
        lookup: guardedLookup(allowLocal) as never,
      },
      (res) => {
        const responseHeaders = new Headers();
        for (const [k, v] of Object.entries(res.headers)) {
          if (Array.isArray(v)) v.forEach((x) => responseHeaders.append(k, x));
          else if (v !== undefined) responseHeaders.set(k, v);
        }
        const status = res.statusCode || 502;
        const empty = status === 204 || status === 205 || status === 304 || (init.method || 'GET') === 'HEAD';
        if (empty) res.resume();
        resolve(new Response(empty ? null : (Readable.toWeb(res) as never), { status, headers: responseHeaders }));
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
