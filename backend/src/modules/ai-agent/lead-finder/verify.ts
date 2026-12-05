// src/modules/ai-agent/lead-finder/verify.ts
// Email checks before anything is sent: format, the domain takes mail (MX),
// and — when a provider key is set — a mailbox check by ZeroBounce or NeverBounce.
import { resolveMx } from 'dns/promises';
import { agentConfig } from '../agent-config';

export type EmailVerdict = 'valid' | 'invalid' | 'risky' | 'unknown';

export interface EmailCheck {
    email: string;
    verdict: EmailVerdict;
    reason: string;
    provider: 'zerobounce' | 'neverbounce' | 'dns';
}

const FORMAT = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i;

async function dnsCheck(email: string): Promise<EmailCheck> {
    if (!FORMAT.test(email)) return { email, verdict: 'invalid', reason: 'Not a valid address', provider: 'dns' };
    try {
        const mx = await resolveMx(email.split('@')[1]);
        return mx.length
            ? { email, verdict: 'unknown', reason: 'Domain accepts mail; mailbox not checked (no verification provider set)', provider: 'dns' }
            : { email, verdict: 'invalid', reason: 'Domain does not accept mail', provider: 'dns' };
    } catch {
        return { email, verdict: 'invalid', reason: 'Domain does not accept mail', provider: 'dns' };
    }
}

export async function verifyEmail(raw: string): Promise<EmailCheck> {
    const email = raw.trim().toLowerCase();
    const basic = await dnsCheck(email);
    if (basic.verdict === 'invalid') return basic;
    const provider = agentConfig.emailVerifyProvider;
    const key = agentConfig.emailVerifyKey;
    if (provider === 'none' || !key) return basic;
    try {
        if (provider === 'zerobounce') {
            const url = new URL('https://api.zerobounce.net/v2/validate');
            url.searchParams.set('api_key', key);
            url.searchParams.set('email', email);
            const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
            const data = await res.json() as { status?: string; sub_status?: string };
            const status = String(data.status || '').toLowerCase();
            const verdict: EmailVerdict = status === 'valid' ? 'valid'
                : ['invalid', 'spamtrap', 'abuse', 'do_not_mail'].includes(status) ? 'invalid'
                : status === 'catch-all' ? 'risky' : 'unknown';
            return { email, verdict, reason: [status, data.sub_status].filter(Boolean).join(': ') || 'No answer', provider };
        }
        const url = new URL('https://api.neverbounce.com/v4/single/check');
        url.searchParams.set('key', key);
        url.searchParams.set('email', email);
        const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
        const data = await res.json() as { result?: string };
        const result = String(data.result || '').toLowerCase();
        const verdict: EmailVerdict = result === 'valid' ? 'valid'
            : ['invalid', 'disposable'].includes(result) ? 'invalid'
            : result === 'catchall' ? 'risky' : 'unknown';
        return { email, verdict, reason: result || 'No answer', provider };
    } catch (error) {
        return { ...basic, reason: `${basic.reason}; provider check failed (${(error as Error).message.slice(0, 80)})` };
    }
}
