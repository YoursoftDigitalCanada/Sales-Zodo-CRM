// src/modules/ai-agent/lead-finder/safe-fetch.ts
// Fetch a public web page for contact lookup: public addresses only (no
// internal network), small pages, short timeouts, and robots.txt obeyed.
import { lookup } from 'dns/promises';
import { isIP } from 'net';

const USER_AGENT = 'ZodoCRM-LeadFinder/1.0 (business contact lookup)';
const MAX_BYTES = 600_000;

function privateAddress(address: string): boolean {
    if (isIP(address) === 6) {
        const a = address.toLowerCase();
        if (a === '::1' || a === '::' || a.startsWith('fe80') || a.startsWith('fc') || a.startsWith('fd')) return true;
        const mapped = /::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(a);
        return mapped ? privateAddress(mapped[1]) : false;
    }
    const [a, b] = address.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

export async function assertPublicUrl(raw: string): Promise<URL> {
    const url = new URL(raw);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Only public web pages can be read.');
    if (url.port && !['80', '443'].includes(url.port)) throw new Error('Only standard web ports are allowed.');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw new Error('Only public web pages can be read.');
    const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
    if (!addresses.length || addresses.some(({ address }) => privateAddress(address))) throw new Error('Only public web pages can be read.');
    return url;
}

async function readLimited(response: Response): Promise<string> {
    if (!response.body) return '';
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < MAX_BYTES) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        total += value.length;
    }
    await reader.cancel().catch(() => undefined);
    return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8').slice(0, MAX_BYTES);
}

/** GET a page, following up to 3 redirects, each hop re-checked. */
export async function safeGet(raw: string, timeoutMs = 6000): Promise<{ url: URL; status: number; text: string; type: string }> {
    let url = await assertPublicUrl(raw);
    for (let hop = 0; hop < 4; hop++) {
        const response = await fetch(url, {
            redirect: 'manual',
            headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5' },
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
            await response.body?.cancel().catch(() => undefined);
            url = await assertPublicUrl(new URL(response.headers.get('location')!, url).toString());
            continue;
        }
        const type = response.headers.get('content-type') || '';
        const text = /text|html|xml/.test(type) || !type ? await readLimited(response) : '';
        return { url, status: response.status, text, type };
    }
    throw new Error('Too many redirects.');
}

/** Which paths a robots.txt allows for user-agent * (and ours). Longest matching rule wins; Allow wins ties. */
export function robotsTxtAllows(text: string, paths: string[]): Record<string, boolean> {
    const rules: Array<{ allow: boolean; path: string }> = [];
    let applies = false;
    let inAgents = false;
    for (const line of text.split(/\r?\n/)) {
        const clean = line.replace(/#.*/, '').trim();
        const match = /^([a-z-]+)\s*:\s*(.*)$/i.exec(clean);
        if (!match) continue;
        const field = match[1].toLowerCase();
        const value = match[2].trim();
        if (field === 'user-agent') {
            if (!inAgents) applies = false;
            inAgents = true;
            if (value === '*' || /zodocrm/i.test(value)) applies = true;
            continue;
        }
        inAgents = false;
        if (applies && (field === 'disallow' || field === 'allow') && value) rules.push({ allow: field === 'allow', path: value });
    }
    const allow: Record<string, boolean> = {};
    for (const path of paths) {
        let best: { allow: boolean; path: string } | null = null;
        for (const rule of rules) {
            const anchored = rule.path.endsWith('$');
            const body = (anchored ? rule.path.slice(0, -1) : rule.path).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
            const pattern = new RegExp('^' + body + (anchored ? '$' : ''));
            if (pattern.test(path) && (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow))) best = rule;
        }
        allow[path] = best ? best.allow : true;
    }
    return allow;
}

/** robots.txt rules for user-agent * (and ours); a missing robots.txt allows all. */
export async function robotsAllows(origin: URL, paths: string[]): Promise<Record<string, boolean>> {
    try {
        const res = await safeGet(new URL('/robots.txt', origin).toString(), 4000);
        if (res.status >= 400) return Object.fromEntries(paths.map((p) => [p, true]));
        return robotsTxtAllows(res.text, paths);
    } catch {
        return Object.fromEntries(paths.map((p) => [p, true]));
    }
}
