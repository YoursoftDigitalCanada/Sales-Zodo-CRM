import { lookup } from 'dns/promises';
import http from 'http';
import https from 'https';
import net from 'net';
import { BadRequestError } from '../../common/errors/HttpErrors';
import { ErrorCodes } from '../../common/errors/errorCodes';

const blockedIpv4 = new net.BlockList();
for (const [address, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blockedIpv4.addSubnet(address, prefix, 'ipv4');

const globalIpv6 = new net.BlockList();
globalIpv6.addSubnet('2000::', 3, 'ipv6');
const blockedIpv6 = new net.BlockList();
for (const [address, prefix] of [
  ['2001::', 32], ['2001:2::', 48], ['2001:10::', 28],
  ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20],
] as const) blockedIpv6.addSubnet(address, prefix, 'ipv6');

export function isPublicWebhookAddress(address: string): boolean {
  const family = net.isIP(address);
  if (family === 4) return !blockedIpv4.check(address, 'ipv4');
  if (family === 6) return globalIpv6.check(address, 'ipv6') && !blockedIpv6.check(address, 'ipv6');
  return false;
}

export function validateWebhookUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 2000) {
    throw new BadRequestError('Webhook URL is required or too long', ErrorCodes.VALIDATION_FAILED);
  }
  let parsed: URL;
  try { parsed = new URL(value.trim()); } catch {
    throw new BadRequestError('Webhook URL is invalid', ErrorCodes.VALIDATION_FAILED);
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password) {
    throw new BadRequestError('Webhook URL must use http or https without credentials', ErrorCodes.VALIDATION_FAILED);
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
  if (!host || host === 'localhost' || !host.includes('.') && !net.isIP(host)
    || /\.(localhost|local|internal|test|invalid|lan|localdomain|home\.arpa)$/.test(host)
    || net.isIP(host) !== 0 && !isPublicWebhookAddress(host)) {
    throw new BadRequestError('Private or local webhook URLs are not allowed', ErrorCodes.VALIDATION_FAILED);
  }
  parsed.hash = '';
  return parsed.toString();
}

async function resolvePublicAddress(hostname: string): Promise<{ address: string; family: 4 | 6 }> {
  const host = hostname.replace(/^\[|\]$/g, '');
  const family = net.isIP(host);
  if (family) {
    if (!isPublicWebhookAddress(host)) throw new Error('Private or local webhook address is not allowed');
    return { address: host, family: family as 4 | 6 };
  }
  let timer: NodeJS.Timeout;
  const answers = await Promise.race([
    lookup(host, { all: true }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Webhook DNS lookup timed out')), 5000);
    }),
  ]).finally(() => clearTimeout(timer));
  if (!answers.length || answers.some((answer) => !isPublicWebhookAddress(answer.address))) {
    throw new Error('Webhook DNS resolved to a private or invalid address');
  }
  return { address: answers[0].address, family: answers[0].family as 4 | 6 };
}

export async function postWebhook(
  url: string,
  body: string,
  headers: Record<string, string>,
): Promise<{ ok: boolean; status: number; body: string }> {
  const parsed = new URL(validateWebhookUrl(url));
  const address = await resolvePublicAddress(parsed.hostname);
  const transport = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    let timer: NodeJS.Timeout;
    const finish = (result: { ok: boolean; status: number; body: string }) => {
      clearTimeout(timer);
      resolve(result);
    };
    const fail = (error: Error) => {
      clearTimeout(timer);
      reject(error);
    };
    const request = transport.request(parsed, {
      method: 'POST',
      headers,
      agent: false,
      lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
    }, (response) => {
      const status = response.statusCode || 0;
      if (status >= 300 && status < 400) {
        response.destroy();
        finish({ ok: false, status, body: '' });
        return;
      }
      let responseBody = '';
      response.setEncoding('utf8');
      response.on('data', (chunk: string) => {
        responseBody += chunk.slice(0, Math.max(0, 1000 - responseBody.length));
        if (responseBody.length >= 1000) {
          response.destroy();
          finish({ ok: status >= 200 && status < 300, status, body: responseBody });
        }
      });
      response.on('end', () => finish({ ok: status >= 200 && status < 300, status, body: responseBody }));
      response.on('error', fail);
    });
    timer = setTimeout(() => request.destroy(new Error('Webhook request timed out')), 5000);
    request.on('error', fail);
    request.end(body);
  });
}
