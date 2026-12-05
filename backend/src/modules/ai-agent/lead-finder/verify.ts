// src/modules/ai-agent/lead-finder/verify.ts
// Email check before anything is sent: the address is well formed and its
// domain takes mail (MX records). No paid verification service.
import { resolveMx } from 'dns/promises';

export type EmailVerdict = 'valid' | 'invalid' | 'risky' | 'unknown';

export interface EmailCheck {
    email: string;
    verdict: EmailVerdict;
    reason: string;
    provider: 'dns';
}

const FORMAT = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/i;

export async function verifyEmail(raw: string): Promise<EmailCheck> {
    const email = raw.trim().toLowerCase();
    if (!FORMAT.test(email)) return { email, verdict: 'invalid', reason: 'Not a valid address', provider: 'dns' };
    try {
        const mx = await resolveMx(email.split('@')[1]);
        return mx.length
            ? { email, verdict: 'valid', reason: 'Domain accepts mail (mailbox itself not checked)', provider: 'dns' }
            : { email, verdict: 'invalid', reason: 'Domain does not accept mail', provider: 'dns' };
    } catch {
        return { email, verdict: 'invalid', reason: 'Domain does not accept mail', provider: 'dns' };
    }
}
