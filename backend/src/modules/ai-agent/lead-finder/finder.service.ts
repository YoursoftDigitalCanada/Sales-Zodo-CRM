// src/modules/ai-agent/lead-finder/finder.service.ts
// Find businesses (Google Places), read their websites for contact details,
// check emails, flag CRM duplicates, score them — then import only the ones
// the user ticks in the review table.
import { randomUUID } from 'crypto';
import { Prisma } from '@prisma/client';
import { ImportLeadSchema } from '@contracts/lead';
import { isValidCanadianPhoneNumber } from '@contracts/contact';
import { prisma } from '../../../config/database';
import { getRedisClient } from '../../../config/redis';
import { mergeWhereWithAccess } from '../../../common/access/data-access';
import { CopilotAccess } from '../../copilot/copilot-permission.guard';
import { matchingLeadIds } from '../../copilot/discovery-matching.service';
import { leadsService } from '../../leads/leads.service';
type CreateLeadInput = Parameters<typeof leadsService.create>[1];
import { agentConfig } from '../agent-config';
import { consumeLimit } from '../agent-limits';
import { auditAgentAction, AgentActor } from '../agent-audit';
import { isPersonalEmail, outreachService } from '../outreach.service';
import { searchPlaces } from './places';
import { enrichFromWebsite } from './enrich';
import { EmailCheck, verifyEmail } from './verify';

export interface FinderCandidate {
    id: string;
    name: string;
    category?: string;
    address?: string;
    city?: string;
    province?: string;
    postalCode?: string;
    phone?: string;
    website?: string;
    rating?: number;
    reviewCount?: number;
    mapsUrl?: string;
    email?: string;
    emailCheck?: EmailCheck;
    otherEmails: string[];
    emailSourceUrl?: string;
    socials: Record<string, string>;
    personalEmail: boolean;
    suppressed: boolean;
    duplicateLeadIds: string[];
    score: number;
    notes: string[];
}

export interface FinderSearch {
    id: string;
    tenantId: string;
    query: string;
    location: string;
    createdAt: string;
    candidates: FinderCandidate[];
}

const SEARCH_TTL_SECONDS = 6 * 60 * 60;
const memory = new Map<string, { value: string; expires: number }>();
const searchKey = (tenantId: string, id: string) => `zodo:ai-agent:finder:${tenantId}:${id}`;

async function saveSearch(search: FinderSearch) {
    const raw = JSON.stringify(search);
    const redis = getRedisClient();
    if (redis) {
        try { await redis.set(searchKey(search.tenantId, search.id), raw, 'EX', SEARCH_TTL_SECONDS); return; } catch { /* memory */ }
    }
    memory.set(searchKey(search.tenantId, search.id), { value: raw, expires: Date.now() + SEARCH_TTL_SECONDS * 1000 });
}

export async function loadSearch(tenantId: string, id: string): Promise<FinderSearch | null> {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    const redis = getRedisClient();
    let raw: string | null = null;
    if (redis) { try { raw = await redis.get(searchKey(tenantId, id)); } catch { raw = null; } }
    if (!raw) {
        const entry = memory.get(searchKey(tenantId, id));
        raw = entry && entry.expires > Date.now() ? entry.value : null;
    }
    return raw ? JSON.parse(raw) as FinderSearch : null;
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (next < items.length) {
            const index = next++;
            out[index] = await fn(items[index]);
        }
    }));
    return out;
}

const digits = (value?: string | null) => (value || '').replace(/\D/g, '');
const hostOf = (value?: string) => {
    try { return value ? new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`).hostname.toLowerCase().replace(/^www\./, '') : ''; }
    catch { return ''; }
};

/** Find CRM leads that look like the same business (website, phone, or name + city). */
async function findDuplicates(access: CopilotAccess, candidates: FinderCandidate[]): Promise<void> {
    if (!candidates.length) return;
    const or: Prisma.LeadWhereInput[] = [];
    for (const c of candidates) {
        const host = hostOf(c.website);
        if (host) or.push({ website: { contains: host, mode: 'insensitive' } });
        const phone = digits(c.phone).slice(-7);
        if (phone.length === 7) or.push({ phone: { contains: phone.slice(-4) } });
        or.push({ companyName: { equals: c.name, mode: 'insensitive' } });
        if (c.email) or.push({ email: { equals: c.email, mode: 'insensitive' } });
    }
    const leads = await prisma.lead.findMany({
        where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId: access.tenantId, OR: or }, access.leadWhere()),
        select: { id: true, companyName: true, organization: true, firstName: true, lastName: true, city: true, location: true, phone: true, mobileNo: true, website: true, email: true },
        take: 2000,
    });
    for (const c of candidates) {
        const ids = new Set(matchingLeadIds({ source: 'google_places', sourceId: c.id, sourceUrl: c.mapsUrl || '', name: c.name, city: c.city, phone: c.phone, website: c.website }, leads));
        if (c.email) leads.filter((l) => l.email && l.email.toLowerCase() === c.email).forEach((l) => ids.add(l.id));
        c.duplicateLeadIds = [...ids].slice(0, 5);
    }
}

function score(c: FinderCandidate): number {
    if (c.duplicateLeadIds.length) return 0;
    let s = 0;
    if (c.website) s += 25;
    if (c.email) s += c.emailCheck?.verdict === 'valid' ? 30 : c.emailCheck?.verdict === 'invalid' ? 0 : 15;
    if (c.phone) s += 15;
    if ((c.rating || 0) >= 4 && (c.reviewCount || 0) >= 10) s += 15;
    else if ((c.reviewCount || 0) > 0) s += 5;
    if (Object.keys(c.socials).length) s += 5;
    if (c.personalEmail) s -= 10;
    if (c.suppressed) s -= 20;
    return Math.max(0, Math.min(100, s));
}

export const leadFinderService = {
    async find(access: CopilotAccess, input: { query: string; location: string; limit: number; readWebsites: boolean; verifyEmails: boolean }): Promise<FinderSearch> {
        access.require('leads', 'view');
        await consumeLimit('searches', access.tenantId, agentConfig.limits.searchesPerTenantPerDay);
        const limit = Math.max(1, Math.min(40, Math.floor(input.limit || 20)));
        const places = await searchPlaces(`${input.query} in ${input.location}`, limit);
        const candidates: FinderCandidate[] = places
            .filter((p) => p.businessStatus !== 'CLOSED_PERMANENTLY')
            .map((p) => ({
                id: p.placeId, name: p.name, category: p.category, address: p.address, city: p.city, province: p.province,
                postalCode: p.postalCode, phone: p.phone, website: p.website, rating: p.rating, reviewCount: p.reviewCount,
                mapsUrl: p.mapsUrl, otherEmails: [], socials: {}, personalEmail: false, suppressed: false,
                duplicateLeadIds: [], score: 0, notes: p.businessStatus === 'CLOSED_TEMPORARILY' ? ['Temporarily closed'] : [],
            }));

        if (input.readWebsites) {
            await mapLimit(candidates.filter((c) => c.website), 5, async (c) => {
                const found = await enrichFromWebsite(c.website!);
                if (found.blockedByRobots) c.notes.push('Website does not allow automated reading');
                if (found.error) c.notes.push(`Website not read: ${found.error}`);
                c.email = found.emails[0];
                c.otherEmails = found.emails.slice(1);
                c.emailSourceUrl = found.emailSourceUrl;
                c.socials = found.socials;
                if (!c.phone && found.phones[0]) c.phone = found.phones[0];
            });
        }
        const withEmail = candidates.filter((c) => c.email);
        if (input.verifyEmails && withEmail.length) {
            await mapLimit(withEmail, 4, async (c) => { c.emailCheck = await verifyEmail(c.email!); });
        }
        const suppressed = await outreachService.suppressedAmong(access.tenantId, withEmail.map((c) => c.email!));
        for (const c of withEmail) {
            c.personalEmail = isPersonalEmail(c.email!);
            c.suppressed = suppressed.has(c.email!.toLowerCase());
            if (c.personalEmail) c.notes.push('Personal email address: no cold sequences');
            if (c.suppressed) c.notes.push('On do-not-email list');
        }
        await findDuplicates(access, candidates);
        candidates.forEach((c) => { c.score = score(c); });
        candidates.sort((a, b) => b.score - a.score);

        const search: FinderSearch = {
            id: randomUUID(), tenantId: access.tenantId, query: input.query, location: input.location,
            createdAt: new Date().toISOString(), candidates,
        };
        await saveSearch(search);
        return search;
    },

    /** Import only the ticked businesses as leads. Source and date go on each lead. */
    async importCandidates(access: CopilotAccess, actor: AgentActor, searchId: string, ids: string[], assignToMe: boolean,
        saved?: () => Promise<Omit<FinderSearch, 'tenantId'> | null>) {
        access.require('leads', 'create');
        // Live results last 6 hours; after that, the copy kept in the user's chat history.
        const search = await loadSearch(access.tenantId, searchId) || (saved ? await saved() : null);
        if (!search) throw new Error('These search results have expired. Run the search again.');
        const picked = search.candidates.filter((c) => ids.includes(c.id));
        if (!picked.length) throw new Error('No businesses were selected.');
        await consumeLimit('imports', access.tenantId, agentConfig.limits.importsPerTenantPerDay, picked.length);
        await findDuplicates(access, picked); // re-check right before import

        const created: Array<{ id: string; name: string }> = [];
        const skipped: Array<{ name: string; reason: string }> = [];
        const today = new Date().toISOString().slice(0, 10);
        for (const c of picked) {
            if (c.duplicateLeadIds.length) { skipped.push({ name: c.name, reason: 'Already in the CRM' }); continue; }
            const email = c.email && c.emailCheck?.verdict !== 'invalid' ? c.email : '';
            const phone = c.phone && isValidCanadianPhoneNumber(c.phone) ? c.phone : '';
            const noteLines = [
                `Found by the AI lead finder on ${today} (Google Places search: "${search.query}" in ${search.location}).`,
                c.mapsUrl ? `Google listing: ${c.mapsUrl}` : '',
                c.emailSourceUrl ? `Email published on: ${c.emailSourceUrl}` : '',
                c.emailCheck ? `Email check: ${c.emailCheck.verdict} (${c.emailCheck.reason})` : '',
                c.rating ? `Google rating ${c.rating} from ${c.reviewCount || 0} reviews.` : '',
                Object.entries(c.socials).map(([k, v]) => `${k}: ${v}`).join('\n'),
                'Consent: none on record — business address published publicly. Check CASL rules before emailing.',
            ].filter(Boolean);
            const parsed = ImportLeadSchema.safeParse({
                firstName: c.name.slice(0, 100), lastName: '', companyName: c.name.slice(0, 255), email, phone,
                website: c.website || '', city: c.city?.slice(0, 100) || null, state: c.province?.slice(0, 50) || null,
                propertyAddress: c.address?.slice(0, 500) || null, industry: c.category?.slice(0, 100) || null,
                leadType: 'Outbound', leadSourceUTM: 'ai-lead-finder', landingPageURL: c.mapsUrl?.slice(0, 500) || null,
                notes: noteLines.join('\n'),
                ...(assignToMe ? { assignedToId: actor.employeeId } : {}),
            });
            if (!parsed.success) { skipped.push({ name: c.name, reason: parsed.error.issues[0]?.message || 'Not valid' }); continue; }
            try {
                const lead = await leadsService.create(access.tenantId, parsed.data as unknown as CreateLeadInput, actor.employeeId);
                created.push({ id: lead.id, name: c.name });
                await auditAgentAction(actor, {
                    action: 'CREATE', tool: 'import_found_businesses', entityType: 'Lead', entityId: lead.id,
                    description: `Imported "${c.name}" from the lead finder`,
                    details: { placeId: c.id, searchId, source: 'google_places' },
                });
            } catch (error) {
                skipped.push({ name: c.name, reason: (error as Error).message.slice(0, 160) });
            }
        }
        return { created, skipped };
    },
};
