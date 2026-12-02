import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { mergeWhereWithAccess } from '../../common/access/data-access';
import { CopilotAccess } from './copilot-permission.guard';
import { DiscoveryCandidate, DiscoveryResult, DiscoveryQuery, prepareDiscoveryResults } from './discovery-candidates';

const norm = (v?: string | null) => (v || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
const digits = (v?: string | null) => (v || '').replace(/\D/g, '');
const host = (v?: string | null) => { try { return v ? new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`).hostname.toLowerCase().replace(/^www\./, '') : ''; } catch { return ''; } };
export interface LeadMatchRow { id: string; companyName: string | null; organization: string | null; firstName: string; lastName: string; city: string | null; location: string | null; phone: string | null; mobileNo: string | null; website: string | null; }
export interface MatchedDiscoveryResult extends DiscoveryResult { crmMatchIds: string[]; matchCheck: 'complete'; }
export function matchingLeadIds(candidate: DiscoveryCandidate, leads: LeadMatchRow[]): string[] {
  const domain = host(candidate.website), phone = digits(candidate.phone), name = norm(candidate.name), city = norm(candidate.city);
  return leads.filter(lead => {
    if (domain && domain === host(lead.website)) return true;
    if (phone.length >= 7 && [lead.phone, lead.mobileNo].some(v => digits(v).length >= 7 && phone.slice(-10) === digits(v).slice(-10))) return true;
    return Boolean(name && city && [lead.companyName, lead.organization, `${lead.firstName} ${lead.lastName}`].map(norm).includes(name) && [lead.city, lead.location].map(norm).includes(city));
  }).map(lead => lead.id);
}
/** Re-run immediately before import; scoped scan fails closed above 10,000 visible leads. */
export class DiscoveryMatchingService {
  async prepare(query: DiscoveryQuery, candidates: DiscoveryCandidate[], access: CopilotAccess): Promise<MatchedDiscoveryResult[]> {
    access.require('leads', 'view');
    const results = prepareDiscoveryResults(query, candidates);
    if (!results.length) return [];
    const leads: LeadMatchRow[] = [];
    for (let skip = 0; skip <= 10000; skip += 500) {
      const page = await prisma.lead.findMany({
        where: mergeWhereWithAccess<Prisma.LeadWhereInput>({ tenantId: access.tenantId }, access.leadWhere()),
        select: { id: true, companyName: true, organization: true, firstName: true, lastName: true, city: true, location: true, phone: true, mobileNo: true, website: true },
        orderBy: { id: 'asc' }, skip, take: 500,
      });
      leads.push(...page);
      if (page.length < 500) break;
      if (skip === 10000) throw new Error('CRM duplicate check exceeded its safe limit.');
    }
    return results.map(result => {
      const crmMatchIds = matchingLeadIds(result, leads);
      return { ...result, duplicate: result.duplicate || crmMatchIds.length > 0, crmMatchIds, matchCheck: 'complete' as const };
    });
  }
}
export const discoveryMatchingService = new DiscoveryMatchingService();
