import { promises as dns } from 'dns';
import https from 'https';
import net from 'net';

export interface ResolvedEndpointAddress {
  address: string;
  family: 4 | 6;
}

export interface SafeLeadSourceEndpoint {
  url: string;
  hostname: string;
  addresses: ResolvedEndpointAddress[];
}

export type EndpointResolver = (
  hostname: string,
) => Promise<ResolvedEndpointAddress[]>;

export class UnsafeLeadSourceEndpointError extends Error {
  constructor(message = 'API endpoint must resolve to a public HTTPS address.') {
    super(message);
    this.name = 'UnsafeLeadSourceEndpointError';
  }
}

const IPV4_BLOCKS: ReadonlyArray<readonly [number, number]> = [
  [ipv4ToNumber('0.0.0.0'), 8],
  [ipv4ToNumber('10.0.0.0'), 8],
  [ipv4ToNumber('100.64.0.0'), 10],
  [ipv4ToNumber('127.0.0.0'), 8],
  [ipv4ToNumber('169.254.0.0'), 16],
  [ipv4ToNumber('172.16.0.0'), 12],
  [ipv4ToNumber('192.0.0.0'), 24],
  [ipv4ToNumber('192.0.2.0'), 24],
  [ipv4ToNumber('192.88.99.0'), 24],
  [ipv4ToNumber('192.168.0.0'), 16],
  [ipv4ToNumber('198.18.0.0'), 15],
  [ipv4ToNumber('198.51.100.0'), 24],
  [ipv4ToNumber('203.0.113.0'), 24],
  [ipv4ToNumber('224.0.0.0'), 4],
  [ipv4ToNumber('240.0.0.0'), 4],
];

const IPV6_GLOBAL_UNICAST_BASE = 0x20000000000000000000000000000000n;
const IPV6_GLOBAL_UNICAST_MASK = prefixMask128(3);
const IPV6_DOCUMENTATION_BASE = parseIpv6('2001:db8::');
const IPV6_TEREDO_BASE = parseIpv6('2001::');
const IPV6_ORCHID_V1_BASE = parseIpv6('2001:10::');
const IPV6_ORCHID_V2_BASE = parseIpv6('2001:20::');
const IPV6_NAT64_BASE = parseIpv6('64:ff9b::');
const IPV6_MAPPED_BASE = parseIpv6('::ffff:0:0');

const defaultResolver: EndpointResolver = async (hostname) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results.map((result) => ({
    address: result.address,
    family: result.family as 4 | 6,
  }));
};

export async function resolveSafeLeadSourceEndpoint(
  rawEndpoint: string,
  resolver: EndpointResolver = defaultResolver,
): Promise<SafeLeadSourceEndpoint> {
  let parsed: URL;
  try {
    parsed = new URL(rawEndpoint);
  } catch {
    throw new UnsafeLeadSourceEndpointError('API endpoint must be a valid HTTPS URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new UnsafeLeadSourceEndpointError('API endpoint must use HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new UnsafeLeadSourceEndpointError('API endpoint credentials must be configured separately.');
  }

  const hostname = normalizeHostname(parsed.hostname);
  if (!hostname || isLocalHostname(hostname)) {
    throw new UnsafeLeadSourceEndpointError();
  }

  let addresses: ResolvedEndpointAddress[];
  const family = net.isIP(hostname);
  if (family === 4 || family === 6) {
    addresses = [{ address: hostname, family }];
  } else {
    try {
      addresses = await resolver(hostname);
    } catch {
      throw new UnsafeLeadSourceEndpointError('API endpoint hostname could not be resolved.');
    }
  }

  if (!addresses.length) {
    throw new UnsafeLeadSourceEndpointError('API endpoint hostname did not resolve to an address.');
  }

  const normalizedAddresses = addresses.map((entry) => ({
    address: normalizeHostname(entry.address),
    family: entry.family,
  }));
  if (normalizedAddresses.some((entry) => (
    (entry.family !== 4 && entry.family !== 6)
    || net.isIP(entry.address) !== entry.family
    || isBlockedNetworkAddress(entry.address)
  ))) {
    throw new UnsafeLeadSourceEndpointError();
  }

  parsed.hostname = hostname.includes(':') ? `[${hostname}]` : hostname;
  parsed.hash = '';
  return {
    url: parsed.toString(),
    hostname,
    addresses: normalizedAddresses,
  };
}

/**
 * Pins the outbound connection to an address that was resolved and validated
 * above. This closes the DNS-rebinding window between validation and connect.
 */
export function createPinnedHttpsAgent(endpoint: SafeLeadSourceEndpoint): https.Agent {
  const selected = endpoint.addresses[0];
  return new https.Agent({
    keepAlive: false,
    lookup: ((hostname: string, options: unknown, callback: (...args: unknown[]) => void) => {
      if (normalizeHostname(hostname) !== endpoint.hostname) {
        const error = new Error('Outbound endpoint hostname changed after validation.');
        (error as NodeJS.ErrnoException).code = 'EACCES';
        callback(error);
        return;
      }

      if (typeof options === 'object' && options !== null && (options as { all?: boolean }).all) {
        callback(null, [selected]);
        return;
      }
      callback(null, selected.address, selected.family);
    }) as any,
  });
}

export function isBlockedNetworkAddress(address: string): boolean {
  const normalized = normalizeHostname(address);
  const family = net.isIP(normalized);
  if (family === 4) return isBlockedIpv4(normalized);
  if (family !== 6) return true;

  const value = parseIpv6(normalized);
  if (value === 0n || value === 1n) return true;

  // IPv4-mapped and NAT64 addresses can otherwise disguise a private IPv4
  // destination behind an apparently global IPv6 literal.
  if (inIpv6Prefix(value, IPV6_MAPPED_BASE, 96) || inIpv6Prefix(value, IPV6_NAT64_BASE, 96)) {
    return isBlockedIpv4(numberToIpv4(Number(value & 0xffffffffn)));
  }

  // Only globally routable unicast IPv6 is valid for an external integration.
  if ((value & IPV6_GLOBAL_UNICAST_MASK) !== IPV6_GLOBAL_UNICAST_BASE) return true;

  return (
    inIpv6Prefix(value, IPV6_DOCUMENTATION_BASE, 32)
    || inIpv6Prefix(value, IPV6_TEREDO_BASE, 32)
    || inIpv6Prefix(value, IPV6_ORCHID_V1_BASE, 28)
    || inIpv6Prefix(value, IPV6_ORCHID_V2_BASE, 28)
  );
}

function isBlockedIpv4(address: string): boolean {
  const value = ipv4ToNumber(address);
  return IPV4_BLOCKS.some(([base, prefix]) => inIpv4Prefix(value, base, prefix));
}

function isLocalHostname(hostname: string): boolean {
  return hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
    || hostname.endsWith('.lan');
}

function normalizeHostname(hostname: string): string {
  return hostname.trim().toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
}

function ipv4ToNumber(address: string): number {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    throw new UnsafeLeadSourceEndpointError();
  }
  return ((((parts[0] * 256) + parts[1]) * 256 + parts[2]) * 256 + parts[3]) >>> 0;
}

function numberToIpv4(value: number): string {
  return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join('.');
}

function inIpv4Prefix(value: number, base: number, prefix: number): boolean {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return (value & mask) === (base & mask);
}

function parseIpv6(address: string): bigint {
  let normalized = normalizeHostname(address).split('%')[0];
  if (normalized.includes('.')) {
    const separator = normalized.lastIndexOf(':');
    const ipv4 = normalized.slice(separator + 1);
    const ipv4Value = ipv4ToNumber(ipv4);
    normalized = `${normalized.slice(0, separator)}:${((ipv4Value >>> 16) & 0xffff).toString(16)}:${(ipv4Value & 0xffff).toString(16)}`;
  }

  const halves = normalized.split('::');
  if (halves.length > 2) throw new UnsafeLeadSourceEndpointError();
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (missing < 0 || (halves.length === 1 && missing !== 0)) {
    throw new UnsafeLeadSourceEndpointError();
  }
  const groups = [...left, ...Array(missing).fill('0'), ...right];
  if (groups.length !== 8) throw new UnsafeLeadSourceEndpointError();

  return groups.reduce((result, group) => {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) throw new UnsafeLeadSourceEndpointError();
    return (result << 16n) | BigInt(parseInt(group, 16));
  }, 0n);
}

function prefixMask128(prefix: number): bigint {
  if (prefix === 0) return 0n;
  return ((1n << BigInt(prefix)) - 1n) << BigInt(128 - prefix);
}

function inIpv6Prefix(value: bigint, base: bigint, prefix: number): boolean {
  const mask = prefixMask128(prefix);
  return (value & mask) === (base & mask);
}
