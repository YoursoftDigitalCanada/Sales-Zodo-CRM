import { randomUUID } from 'crypto';
import { Request } from 'express';
import { CreateLeadSchema } from '@contracts/lead';
import { PHONE_VALIDATION_MESSAGE } from '@contracts/contact';
import type { CreateLeadDto } from '@contracts/lead';
import { CopilotResponse } from './copilot-intelligence.service';
import { CopilotAccess } from './copilot-permission.guard';
import { parseDiscoveryIntent, DiscoveryQuery, DiscoveryResult } from './discovery-candidates';
import { discoveryPolicy, discoveryTenantEnabled } from './discovery-policy';
import { GooglePlacesDiscoverySource } from './discovery-google-places.source';
import { agentConfig } from '../ai-agent/agent-config';
import { BbbDiscoverySource } from './discovery-bbb.source';
import { discoveryMatchingService } from './discovery-matching.service';
import { discoverySnapshotService, DiscoverySnapshot } from './discovery-snapshot.service';
import { copilotSessionService } from './copilot-session.service';
import { leadsManager } from '../leads/leads.manager';
import { DuplicateLeadError } from '../leads/leads.service';

const reply = (answer: string): CopilotResponse => ({ answer, suggestedActions: [], suggestedFollowUps: [] });
const sources = [new BbbDiscoverySource(), new GooglePlacesDiscoverySource()];
const enabled = (tenant: string) => discoveryTenantEnabled(tenant, process.env.COPILOT_DISCOVERY_TENANTS || '');
const cancel = /^(cancel|stop|no)$/i;
const confirm = /^(yes|confirm|create)$/i;
type Draft = { kind: 'discovery_import'; nonce: string; snapshotId: string; selected: number[]; cursor: number; field: 'fullName' | 'email' | 'phone' | 'confirm'; details: Record<number, { fullName?: string; email?: string; phone?: string }>; createdAt: number };

function format(results: DiscoveryResult[], indexes?: number[]): string {
  if (!results.length) return 'No matching businesses were found. No leads were created.';
  return results.map((r, i) => `${indexes?.[i] || i + 1}. **${r.name}**${r.city ? ` — ${r.city}` : ''} · website: ${r.websiteStatus === 'listed' ? 'Listed' : r.websiteStatus === 'not_listed' ? 'Not listed in checked source' : 'Unknown'}${r.duplicate ? ' · possible CRM duplicate' : ''}\n   ${r.sourceUrl}${r.phone ? ` · ${r.phone}` : ''}`).join('\n');
}
function requestedFilter(message: string): 'listed' | 'not_listed' | 'unknown' | null {
  if (/\b(?:without|no|missing)\s+(?:a\s+)?website\b|website\s+(?:not listed|missing)/i.test(message)) return 'not_listed';
  if (/\bunknown\s+website\b/i.test(message)) return 'unknown';
  if (/\bwith\s+(?:a\s+)?website\b/i.test(message)) return 'listed';
  return null;
}
function selectedIndexes(message: string, size: number): number[] | null {
  const match = /^(?:select|choose|import)\s+([\d,\s]+)$/i.exec(message.trim());
  if (!match) return null;
  const values = [...new Set(match[1].split(/[\s,]+/).filter(Boolean).map(Number))];
  if (!values.length || values.some(v => !Number.isInteger(v) || v < 1 || v > size)) throw new Error(`Choose numbers between 1 and ${size}.`);
  return values;
}
function contactName(value: string): { firstName: string; lastName: string } | null {
  const parts = value.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const firstName = parts.shift()!;
  const lastName = parts.join(' ');
  return CreateLeadSchema.shape.firstName.safeParse(firstName).success && CreateLeadSchema.shape.lastName.safeParse(lastName).success ? { firstName, lastName } : null;
}

export class CopilotDiscoveryChatService {
  async tryHandle(req: Request, message: string, access: CopilotAccess): Promise<CopilotResponse | null> {
    const tenant = access.tenantId, employee = req.employee!.id;
    const state = await copilotSessionService.getState(tenant, employee);
    const draft = state.pendingAction as Draft | undefined;
    if (draft?.kind === 'discovery_import') return this.continueImport(req, message.trim(), access, draft);
    if (!enabled(tenant)) return null;
    const intent = parseDiscoveryIntent(message);
    if (intent.kind !== 'none') {
      access.require('leads', 'view');
      if (state.pendingAction) return reply('Finish or cancel your current CRM action before searching for businesses.');
      if (intent.kind === 'clarify') return reply(intent.question);
      return this.search(intent.query, tenant, employee, access, message);
    }
    if (state.pendingAction || !state.lastCandidates?.[0]?.snapshotId) return null;
    const snapshot = await discoverySnapshotService.load(tenant, employee, String(state.lastCandidates[0].snapshotId));
    if (!snapshot) { await copilotSessionService.setState(tenant, employee, { ...state, lastCandidates: null }); return /^\s*(?:select|choose|import|filter|show)\b/i.test(message) ? reply('Those discovery results expired. Run a new search.') : null; }
    const filter = requestedFilter(message);
    if (filter && /\b(?:filter|show|only|without|with|unknown|website)\b/i.test(message)) {
      access.require('leads', 'view');
      const rows = snapshot.results.map((r, i) => ({ r, i: i + 1 })).filter(({ r }) => r.websiteStatus === filter);
      return { ...reply(`${format(rows.map(x => x.r), rows.map(x => x.i))}\n\nWebsite status reflects only checked source data. Select a numbered result with **select 1,2**.`), discoveryResults: rows.map(({ r, i }) => ({ ...r, number: i })) };
    }
    let selected: number[] | null;
    try { selected = selectedIndexes(message, snapshot.results.length); }
    catch (error) { return reply(error instanceof Error ? error.message : 'Invalid selection.'); }
    if (!selected) return null;
    access.require('leads', 'create');
    const checked = await this.recheck(snapshot, selected, access);
    if (checked.some(r => r.duplicate)) return reply('One or more selected businesses may already exist in the CRM. Review the marked results and choose different numbers. Nothing was created.\n\n' + format(checked, selected));
    const next: Draft = { kind: 'discovery_import', nonce: randomUUID(), snapshotId: snapshot.id, selected, cursor: 0, field: 'fullName', details: {}, createdAt: Date.now() };
    await copilotSessionService.setState(tenant, employee, { ...state, pendingAction: next as unknown as Record<string, unknown> });
    return reply(`For **${snapshot.results[selected[0] - 1].name}**, what is the contact's full name? Reply **cancel** to stop.`);
  }

  private async search(query: DiscoveryQuery, tenant: string, employee: string, access: CopilotAccess, message: string): Promise<CopilotResponse> {
    const allowed = (process.env.COPILOT_DISCOVERY_SOURCES || '').split(',').map(v => v.trim());
    const requested = /google\s*maps?/i.test(message) ? 'google_maps' : /\bBBB\b/i.test(message) ? 'bbb' : null;
    const choices = sources.filter(s => allowed.includes(s.id) && (!requested || requested === s.id));
    if (!choices.length) return reply('Business discovery is disabled for this workspace or requested source. No external search was run.');
    if (!requested && agentConfig.googleMapsKey) choices.sort((a, b) => Number(b.id === 'google_maps') - Number(a.id === 'google_maps'));
    const found: DiscoveryResult[] = [];
    const failures: string[] = [];
    let searchedAtLeastOneSource = false;
    for (const source of choices) {
      try {
        found.push(...await discoveryPolicy.search({ tenantId: tenant, userId: employee, query, source, canViewLeads: access.can('leads', 'view') }));
        searchedAtLeastOneSource = true;
      } catch (error) {
        const reason = error instanceof Error ? error.message : '';
        if (/rate limit|busy|cancelled/i.test(reason)) return reply(`${reason} No leads were created.`);
        if (/disabled|timed out|blocked|layout changed|invalid results|search failed|not configured/i.test(reason)) { failures.push(reason); continue; }
        throw error;
      }
    }
    if (!searchedAtLeastOneSource) return reply(`${failures.join(' ') || 'Business discovery failed.'} No leads were created.`);
    const matched = await discoveryMatchingService.prepare(query, found, access);
    const snapshot = await discoverySnapshotService.save(tenant, employee, matched, query);
    await copilotSessionService.setState(tenant, employee, { lastCandidates: [{ snapshotId: snapshot.id }] });
    const partialFailure = failures.length ? `\n\nSome enabled sources could not be searched: ${failures.join(' ')}` : '';
    return { ...reply(`${format(matched)}\n\n${matched.length ? 'Reply **select 1,2** to prepare leads, or ask to **show without website**. Unknown means the source did not verify a website.' : 'Try a different industry or location.'}${partialFailure}`), discoveryResults: matched.map((result, index) => ({ ...result, number: index + 1 })) };
  }

  private async recheck(snapshot: DiscoverySnapshot, selected: number[], access: CopilotAccess) {
    const query = snapshot.query || { industry: 'business', location: 'unknown', limit: 10, website: 'any' as const };
    return discoveryMatchingService.prepare({ ...query, website: 'any', limit: 10 }, selected.map(i => snapshot.results[i - 1]), access);
  }

  private async continueImport(req: Request, message: string, access: CopilotAccess, draft: Draft): Promise<CopilotResponse> {
    const tenant = access.tenantId, employee = req.employee!.id;
    if (cancel.test(message)) { await copilotSessionService.clearState(tenant, employee); return reply('Discovery import cancelled. Nothing was created.'); }
    access.require('leads', 'create');
    const snapshot = await discoverySnapshotService.load(tenant, employee, draft.snapshotId);
    if (!snapshot || Date.now() - draft.createdAt > 900000) { await copilotSessionService.clearState(tenant, employee); return reply('Discovery results expired. Search again; nothing was created.'); }
    const number = draft.selected[draft.cursor], candidate = snapshot.results[number - 1];
    if (draft.field !== 'confirm' && !candidate) { await copilotSessionService.clearState(tenant, employee); return reply('Discovery selection is invalid. Nothing was created.'); }
    const details = draft.field === 'confirm' ? {} : (draft.details[number] ||= {});
    if (draft.field === 'fullName') {
      if (!contactName(message)) return reply('Please provide a valid contact first and last name.');
      details.fullName = message.trim(); draft.field = 'email';
      return this.saveAndReply(tenant, employee, draft, `What is the contact email for **${candidate.name}**?`);
    }
    if (draft.field === 'email') {
      const valid = CreateLeadSchema.shape.email.safeParse(message);
      if (!valid.success) return reply('Please provide a valid email address.');
      details.email = valid.data; draft.field = 'phone';
      if (candidate.phone && CreateLeadSchema.shape.phone.safeParse(candidate.phone).success) {
        details.phone = candidate.phone; return this.advance(tenant, employee, draft, snapshot);
      }
      return this.saveAndReply(tenant, employee, draft, `What is the phone number (Canada, US or India) for **${candidate.name}**?`);
    }
    if (draft.field === 'phone') {
      const valid = CreateLeadSchema.shape.phone.safeParse(message);
      if (!valid.success) return reply(PHONE_VALIDATION_MESSAGE);
      details.phone = valid.data;
      return this.advance(tenant, employee, draft, snapshot);
    }
    if (!confirm.test(message)) return reply(this.preview(snapshot, draft));
    const consumed = await copilotSessionService.consumePendingAction(tenant, employee, draft.kind, draft.nonce);
    if (!consumed) return reply('This import was already processed or expired. Search leads before retrying.');
    const results: string[] = [];
    for (const index of draft.selected) {
      const row = snapshot.results[index - 1];
      try {
        access.require('leads', 'create');
        const fresh = await this.recheck(snapshot, [index], access);
        if (fresh[0]?.duplicate) { results.push(`${index}. ${row.name}: skipped, possible CRM duplicate.`); continue; }
        const values = draft.details[index];
        const name = contactName(values?.fullName || '');
        if (!name) { results.push(`${index}. ${row.name}: missing contact details.`); continue; }
        const data = CreateLeadSchema.parse({ ...name, email: values.email, phone: values.phone, companyName: row.name,
          city: row.city, website: row.website, leadType: 'Outbound', leadSourceUTM: row.source,
          landingPageURL: row.sourceUrl, notes: `Discovery source: ${row.source}\nSource ID: ${row.sourceId}\nSource URL: ${row.sourceUrl}\nCaptured at: ${snapshot.createdAt}` }) as CreateLeadDto;
        const lead = await leadsManager.createLead(req, tenant, data, employee);
        results.push(`${index}. ${row.name}: created [lead](/leads/${lead.id}).`);
      } catch (error) {
        if (error instanceof DuplicateLeadError) results.push(`${index}. ${row.name}: skipped, duplicate detected at save.`);
        else results.push(`${index}. ${row.name}: failed to create; check the lead form and try again.`);
      }
    }
    return reply(`Import finished:\n${results.join('\n')}`);
  }

  private async advance(tenant: string, employee: string, draft: Draft, snapshot: DiscoverySnapshot): Promise<CopilotResponse> {
    draft.cursor++;
    if (draft.cursor < draft.selected.length) {
      draft.field = 'fullName';
      return this.saveAndReply(tenant, employee, draft, `For **${snapshot.results[draft.selected[draft.cursor] - 1].name}**, what is the contact's full name?`);
    }
    draft.field = 'confirm';
    return this.saveAndReply(tenant, employee, draft, this.preview(snapshot, draft));
  }
  private async saveAndReply(tenant: string, employee: string, draft: Draft, answer: string): Promise<CopilotResponse> {
    await copilotSessionService.setState(tenant, employee, { pendingAction: draft as unknown as Record<string, unknown>, lastCandidates: [{ snapshotId: draft.snapshotId }] });
    return reply(answer);
  }
  private preview(snapshot: DiscoverySnapshot, draft: Draft): string {
    return `Review before creating:\n${draft.selected.map(i => {
      const row = snapshot.results[i - 1], d = draft.details[i];
      return `${i}. ${row.name} — ${d.fullName}, ${d.email}, ${d.phone}; source: ${row.sourceUrl}`;
    }).join('\n')}\n\nReply **yes** to create these leads or **cancel**. Duplicate checks and permissions run again before each save.`;
  }
}
export const copilotDiscoveryChatService = new CopilotDiscoveryChatService();
