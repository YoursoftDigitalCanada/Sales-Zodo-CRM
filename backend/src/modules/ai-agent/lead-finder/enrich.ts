// src/modules/ai-agent/lead-finder/enrich.ts
// Read a business's own website (home + contact/about pages only) for the
// contact details it publishes: email, phone, social profiles.
import { robotsAllows, safeGet } from './safe-fetch';

export interface WebsiteContacts {
    emails: string[];
    phones: string[];
    socials: Record<string, string>;
    /** Pages actually read. */
    pagesRead: string[];
    /** Where the first email was found. */
    emailSourceUrl?: string;
    blockedByRobots?: boolean;
    error?: string;
}

const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}/gi;
const BAD_EMAIL = /\.(png|jpe?g|gif|svg|webp|css|js)$|@(example|sentry|wixpress|domain|email)\.|^(no-?reply|donotreply)@|u003e/i;
const SOCIAL_HOSTS: Record<string, RegExp> = {
    facebook: /^(www\.)?facebook\.com$/i,
    instagram: /^(www\.)?instagram\.com$/i,
    linkedin: /^([a-z]+\.)?linkedin\.com$/i,
    x: /^(www\.)?(x|twitter)\.com$/i,
    youtube: /^(www\.)?youtube\.com$/i,
};

function decodeEntities(html: string): string {
    return html.replace(/&#64;|&#x40;/gi, '@').replace(/&#46;|&#x2e;/gi, '.').replace(/\s*\[at\]\s*/gi, '@').replace(/\s*\(at\)\s*/gi, '@');
}

function extract(html: string, base: URL) {
    const text = decodeEntities(html);
    const emails = new Set<string>();
    for (const m of text.matchAll(/mailto:([^"'?>\s]+)/gi)) emails.add(decodeURIComponent(m[1]).toLowerCase());
    for (const m of text.replace(/<[^>]+>/g, ' ').matchAll(EMAIL_RE)) emails.add(m[0].toLowerCase());
    const phones = new Set<string>();
    for (const m of text.matchAll(/tel:([+\d\s().-]{7,20})/gi)) phones.add(m[1].trim());
    const socials: Record<string, string> = {};
    const links: string[] = [];
    for (const m of html.matchAll(/href\s*=\s*["']([^"'#]+)["']/gi)) {
        let url: URL;
        try { url = new URL(m[1], base); } catch { continue; }
        for (const [name, pattern] of Object.entries(SOCIAL_HOSTS)) {
            if (!socials[name] && pattern.test(url.hostname) && url.pathname.length > 1) socials[name] = url.toString().slice(0, 300);
        }
        if (url.hostname === base.hostname && /contact|about|team|connect/i.test(url.pathname)) links.push(url.pathname);
    }
    return { emails: [...emails].filter((e) => !BAD_EMAIL.test(e) && e.length <= 120), phones: [...phones], socials, links };
}

export async function enrichFromWebsite(website: string): Promise<WebsiteContacts> {
    const result: WebsiteContacts = { emails: [], phones: [], socials: {}, pagesRead: [] };
    let origin: URL;
    try {
        origin = new URL(/^https?:\/\//i.test(website) ? website : `https://${website}`);
    } catch {
        return { ...result, error: 'Website address is not valid.' };
    }
    const domain = origin.hostname.replace(/^www\./, '');
    const emails = new Set<string>();
    const phones = new Set<string>();
    try {
        const home = await safeGet(origin.toString());
        const allowed = await robotsAllows(home.url, ['/', '/contact', '/contact-us', '/about']);
        if (!allowed['/']) return { ...result, blockedByRobots: true };
        result.pagesRead.push(home.url.toString());
        const first = extract(home.text, home.url);
        first.emails.forEach((e) => emails.add(e));
        first.phones.forEach((p) => phones.add(p));
        Object.assign(result.socials, first.socials);
        if (first.emails.length) result.emailSourceUrl = home.url.toString();

        const candidates = [...new Set([...first.links, '/contact', '/contact-us'])].slice(0, 4);
        const robots = await robotsAllows(home.url, candidates);
        for (const path of candidates) {
            if (emails.size >= 3 || result.pagesRead.length >= 3) break;
            if (!robots[path]) continue;
            try {
                const page = await safeGet(new URL(path, home.url).toString(), 5000);
                if (page.status >= 400) continue;
                result.pagesRead.push(page.url.toString());
                const found = extract(page.text, page.url);
                if (found.emails.length && !result.emailSourceUrl) result.emailSourceUrl = page.url.toString();
                found.emails.forEach((e) => emails.add(e));
                found.phones.forEach((p) => phones.add(p));
                for (const [k, v] of Object.entries(found.socials)) if (!result.socials[k]) result.socials[k] = v;
            } catch { /* one page failing is fine */ }
        }
    } catch (error) {
        result.error = (error as Error).message.slice(0, 200);
    }
    // Same-domain addresses first: they belong to the business.
    result.emails = [...emails].sort((a, b) => Number(b.endsWith(`@${domain}`)) - Number(a.endsWith(`@${domain}`))).slice(0, 5);
    result.phones = [...phones].slice(0, 3);
    return result;
}
