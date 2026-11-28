import { useEffect, useRef, useState } from "react";
import api from "@/lib/axios";
import { canPerformAction } from "@/lib/access-control";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Candidate = { id: string; name: string; company: string; email?: string; phone?: string; reason: string; status: string; duplicateLeadId?: string; duplicateEntityType?: string; duplicateEntityId?: string; createdLeadId?: string };
type Campaign = { id: string; name: string; status: string; criteria?: { regions?: string[]; industries?: string[]; jobTitles?: string[]; exclusions?: string[] }; maxCandidates: number; maxPaidLookups: number; maxCredits: number; candidates?: Candidate[] };
type Status = { contextReady: boolean; providerConfigured: boolean; providerType?: string | null; providerVerified: boolean; discoveryEnabled: boolean; sendingEnabled: boolean };
type DiscoveredPerson = { id: string; firstName: string; lastName: string; company: string; title: string; region: string; industry: string; website: string };
type DiscoveryPreview = { query: { region: string; titles: string[]; industries: string[]; page: number }; results: DiscoveredPerson[]; capacityLeft: number; costCredits: number; previewToken: string };
const unwrap = (response: { data: { data?: unknown } }) => response.data?.data ?? response.data;
const lines = (value: string) => value.split(/[\n,]/).map(item => item.trim()).filter(Boolean);

export default function ProspectingPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [selected, setSelected] = useState<Campaign | null>(null);
  const [name, setName] = useState("");
  const [regions, setRegions] = useState("");
  const [industries, setIndustries] = useState("");
  const [jobTitles, setJobTitles] = useState("");
  const [exclusions, setExclusions] = useState("");
  const [maxCandidates, setMaxCandidates] = useState(20);
  const [maxPaidLookups, setMaxPaidLookups] = useState(0);
  const [maxCredits, setMaxCredits] = useState(20);
  const [providerKey, setProviderKey] = useState("");
  const [providerType, setProviderType] = useState<"apollo" | "bettercontact">("apollo");
  const [discoveryPreview, setDiscoveryPreview] = useState<DiscoveryPreview | null>(null);
  const [discoveryPage, setDiscoveryPage] = useState(1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ acceptedCount: number; rejectedCount: number; capacityLeft: number; previewToken: string; errors: { row: number; reason: string }[] } | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [reviewSelection, setReviewSelection] = useState<string[]>([]);
  const [contactDetails, setContactDetails] = useState<Record<string, { email: string; phone: string }>>({});
  const pendingCreateKey = useRef<{ signature: string; key: string } | null>(null);
  const pendingImportKey = useRef<string | null>(null);
  const pendingDiscoveryKey = useRef<string | null>(null);
  const canCreate = canPerformAction("automation", "create");
  const canUpdate = canPerformAction("automation", "update");
  const canManageProvider = canPerformAction("settings", "update");
  const canReview = canPerformAction("leads", "import");
  const canSeeCandidates = canPerformAction("leads", "view");
  const canRun = canPerformAction("automation", "run") && canReview;
  const canCreateLead = canPerformAction("leads", "create") && canReview;
  const load = async () => {
    try {
      const [state, list] = await Promise.all([api.get("/prospecting/status"), api.get("/prospecting/campaigns")]);
      const nextStatus = unwrap(state) as Status; setStatus(nextStatus);
      if (nextStatus.providerType === "apollo" || nextStatus.providerType === "bettercontact") setProviderType(nextStatus.providerType);
      setCampaigns(unwrap(list) as Campaign[]);
      setError("");
    } catch { setError("Could not load prospecting settings or campaigns."); }
  };
  useEffect(() => { void load(); }, []);
  const saveProvider = async () => {
    setBusy(true); setError("");
    try { await api.put("/prospecting/provider", { provider: providerType, apiKey: providerKey }); setProviderKey(""); await load(); }
    catch { setError("Could not save provider credentials. No lookup was made."); }
    finally { setBusy(false); }
  };
  const testProvider = async () => {
    setBusy(true); setError("");
    try { await api.post("/prospecting/provider/test"); await load(); }
    catch { setError("Provider connection check failed. Verify the key or try again later. No lookup was made."); }
    finally { setBusy(false); }
  };
  const createDraft = async () => {
    setBusy(true); setError("");
    try {
      const payload = {
        name, criteria: { regions: lines(regions), industries: lines(industries), jobTitles: lines(jobTitles), companySizes: [], exclusions: lines(exclusions), language: "English" },
        maxCandidates, maxPaidLookups, maxCredits,
      };
      const signature = JSON.stringify(payload);
      if (pendingCreateKey.current?.signature !== signature) pendingCreateKey.current = { signature, key: crypto.randomUUID() };
      const response = await api.post("/prospecting/campaigns", { ...payload, idempotencyKey: pendingCreateKey.current.key });
      pendingCreateKey.current = null;
      setSelected(unwrap(response) as Campaign);
      await load();
    } catch { setError("Could not save campaign. Check your business context, criteria, and permissions."); }
    finally { setBusy(false); }
  };
  const open = async (id: string) => {
    setDiscoveryPreview(null); pendingDiscoveryKey.current = null;
    try { const campaign = unwrap(await api.get(`/prospecting/campaigns/${id}`)) as Campaign; setSelected(campaign); setName(campaign.name); setRegions((campaign.criteria?.regions || []).join("\n")); setIndustries((campaign.criteria?.industries || []).join("\n")); setJobTitles((campaign.criteria?.jobTitles || []).join("\n")); setExclusions((campaign.criteria?.exclusions || []).join("\n")); setMaxCandidates(campaign.maxCandidates); setMaxPaidLookups(campaign.maxPaidLookups); setMaxCredits(campaign.maxCredits); setPreview(null); setCsvFile(null); setReviewSelection([]); pendingImportKey.current = null; const page = canSeeCandidates ? unwrap(await api.get(`/prospecting/campaigns/${id}/candidates`)) as { candidates: Candidate[]; nextCursor: string | null } : { candidates: [], nextCursor: null }; setCandidates(page.candidates); setNextCursor(page.nextCursor); setError(""); }
    catch { setError("Could not load this campaign."); }
  };
  const saveChanges = async () => {
    if (!selected) return;
    setBusy(true); setError("");
    try { await api.patch(`/prospecting/campaigns/${selected.id}`, { name, criteria: { regions: lines(regions), industries: lines(industries), jobTitles: lines(jobTitles), companySizes: [], exclusions: lines(exclusions), language: "English" }, maxCandidates, maxPaidLookups, maxCredits }); await open(selected.id); await load(); }
    catch { setError("Could not update this campaign draft."); }
    finally { setBusy(false); }
  };
  const review = async (candidateId: string, reviewStatus: "APPROVED" | "REJECTED" | "DUPLICATE") => {
    if (!selected) return;
    try { await api.post(`/prospecting/campaigns/${selected.id}/candidates/${candidateId}/review`, { status: reviewStatus }); await open(selected.id); }
    catch { setError("Candidate could not be reviewed. It may have been reviewed already."); }
  };
  const previewCsv = async () => {
    if (!selected || !csvFile) return;
    setBusy(true); setError("");
    try { const form = new FormData(); form.append("file", csvFile); setPreview(unwrap(await api.post(`/prospecting/campaigns/${selected.id}/imports/preview`, form)) as typeof preview); }
    catch { setError("CSV preview failed. Use firstName,lastName,companyName,email,phone,region headers and check campaign targeting."); }
    finally { setBusy(false); }
  };
  const importCsv = async () => {
    if (!selected || !csvFile || !preview) return;
    setBusy(true); setError("");
    try { const form = new FormData(); form.append("file", csvFile); form.append("previewToken", preview.previewToken); pendingImportKey.current ||= crypto.randomUUID(); form.append("idempotencyKey", pendingImportKey.current); await api.post(`/prospecting/campaigns/${selected.id}/imports`, form); pendingImportKey.current = null; await open(selected.id); }
    catch { setError("Import failed. Check campaign capacity, CSV rows, and permissions. Preview the file again before retrying."); }
    finally { setBusy(false); }
  };
  const previewDiscovery = async () => {
    if (!selected) return;
    setBusy(true); setError(""); setDiscoveryPreview(null); pendingDiscoveryKey.current = null;
    try { setDiscoveryPreview(unwrap(await api.post(`/prospecting/campaigns/${selected.id}/discovery/preview`, {
      region: selected.criteria?.regions?.[0], titles: (selected.criteria?.jobTitles || []).slice(0, 5), industries: (selected.criteria?.industries || []).slice(0, 5), page: discoveryPage,
    })) as DiscoveryPreview); }
    catch { setError("Discovery failed. Check your Apollo People Search key, campaign region, and provider access."); }
    finally { setBusy(false); }
  };
  const confirmDiscovery = async () => {
    if (!selected || !discoveryPreview) return;
    setBusy(true); setError("");
    try { pendingDiscoveryKey.current ||= crypto.randomUUID(); await api.post(`/prospecting/campaigns/${selected.id}/discovery/confirm`, {
      ...discoveryPreview, idempotencyKey: pendingDiscoveryKey.current,
    }); pendingDiscoveryKey.current = null; setDiscoveryPreview(null); await open(selected.id); }
    catch { setError("Discovery import failed. Reload preview if it expired or campaign capacity changed."); }
    finally { setBusy(false); }
  };
  const createLead = async (candidateId: string) => {
    if (!selected) return;
    if (!window.confirm("Create a CRM lead from this approved candidate? The CRM will check for duplicates again.")) return;
    setBusy(true); setError("");
    try { const result = unwrap(await api.post(`/prospecting/campaigns/${selected.id}/candidates/${candidateId}/create-lead`)) as { leadId: string }; await open(selected.id); window.location.assign(`/leads/${result.leadId}`); }
    catch { setError("Lead was not created. Check the candidate's details and possible CRM duplicates."); }
    finally { setBusy(false); }
  };
  const saveContactDetails = async (candidateId: string) => {
    if (!selected) return;
    const details = contactDetails[candidateId];
    if (!details?.email || !details.phone) return;
    setBusy(true); setError("");
    try { await api.patch(`/prospecting/campaigns/${selected.id}/candidates/${candidateId}/contact-details`, details); await open(selected.id); }
    catch { setError("Contact details were not saved. Check CRM validation and possible duplicates."); }
    finally { setBusy(false); }
  };
  const moreCandidates = async () => {
    if (!selected || !nextCursor) return;
    try { const page = unwrap(await api.get(`/prospecting/campaigns/${selected.id}/candidates?cursor=${nextCursor}`)) as { candidates: Candidate[]; nextCursor: string | null }; setCandidates(current => [...current, ...page.candidates]); setNextCursor(page.nextCursor); }
    catch { setError("Could not load more candidates."); }
  };
  const batchReview = async (reviewStatus: "APPROVED" | "REJECTED" | "DUPLICATE") => {
    if (!selected || !reviewSelection.length) return;
    setBusy(true); setError("");
    try { const response = unwrap(await api.post(`/prospecting/campaigns/${selected.id}/candidates/batch-review`, { candidateIds: reviewSelection, status: reviewStatus })) as { results: { reviewed: boolean }[] }; await open(selected.id); const skipped = response.results.filter(item => !item.reviewed).length; if (skipped) setError(`${skipped} candidates were already reviewed or unavailable.`); }
    catch { setError("Batch review failed. Reload the campaign and try again."); }
    finally { setBusy(false); }
  };
  const downloadTemplate = () => {
    const blob = new Blob(["firstName,lastName,companyName,email,phone,region,industry,jobTitle,website\n"], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a"); link.href = url; link.download = "zodo-prospects-template.csv"; link.click();
    URL.revokeObjectURL(url);
  };
  const archive = async () => {
    if (!selected) return;
    try { await api.post(`/prospecting/campaigns/${selected.id}/archive`); setSelected(null); await load(); }
    catch { setError("Could not archive this campaign draft."); }
  };
  return <main className="page-shell mx-auto max-w-5xl space-y-6 p-6">
    <header><h1 className="text-2xl font-semibold">Prospecting</h1><p className="text-muted-foreground">Import and review prospects before creating CRM leads.</p></header>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <section className="rounded-lg border bg-card p-4 space-y-2">
      <h2 className="font-semibold">Foundation status</h2>
      <p>Business context: {status?.contextReady ? "Ready" : "Needs services, ideal customer, and service area"}</p>
      <p>Provider credential: {status?.providerVerified ? "Connection verified" : status?.providerConfigured ? "Stored, not verified" : "Not configured"}</p>
      <p>People discovery: {status?.discoveryEnabled ? "Available for preview" : "Configure a People Search key"}. Email sending: disabled.</p>
      <a className="text-primary underline" href="/ai/business-context">Edit business context</a>
    </section>
    {canManageProvider && <section className="rounded-lg border bg-card p-4 space-y-3">
      <h2 className="font-semibold">Discovery provider</h2><p className="text-sm text-muted-foreground">Apollo People Search finds people without email or phone. Search uses 0 Apollo credits; lead creation needs contact details later.</p>
      <Label htmlFor="provider-type">Provider</Label><select id="provider-type" className="rounded border bg-background p-2" value={providerType} onChange={event => setProviderType(event.target.value as "apollo" | "bettercontact")}><option value="apollo">Apollo People Search</option><option value="bettercontact">BetterContact (later enrichment)</option></select>
      <Label htmlFor="provider-key">API key</Label><Input id="provider-key" type="password" autoComplete="off" value={providerKey} onChange={event => setProviderKey(event.target.value)} />
      <div className="flex gap-2"><Button disabled={busy || providerKey.length < 8} onClick={saveProvider}>Save credential</Button>{providerType === "bettercontact" && <Button variant="outline" disabled={busy || !status?.providerConfigured} onClick={testProvider}>Test connection</Button>}</div>
    </section>}
    {canCreate && <section className="rounded-lg border bg-card p-4 space-y-3">
      <h2 className="font-semibold">New campaign draft</h2>
      <Label htmlFor="campaign-name">Campaign name</Label><Input id="campaign-name" value={name} onChange={event => setName(event.target.value)} />
      <Label htmlFor="campaign-regions">Regions, one per line</Label><Textarea id="campaign-regions" value={regions} onChange={event => setRegions(event.target.value)} />
      <Label htmlFor="campaign-industries">Industries</Label><Textarea id="campaign-industries" value={industries} onChange={event => setIndustries(event.target.value)} />
      <Label htmlFor="campaign-titles">Decision maker titles</Label><Textarea id="campaign-titles" value={jobTitles} onChange={event => setJobTitles(event.target.value)} />
      <Label htmlFor="campaign-exclusions">Exclusions</Label><Textarea id="campaign-exclusions" value={exclusions} onChange={event => setExclusions(event.target.value)} />
      <Label htmlFor="campaign-limit">Maximum candidates</Label><Input id="campaign-limit" type="number" min={1} max={200} value={maxCandidates} onChange={event => setMaxCandidates(Number(event.target.value))} />
      <Label htmlFor="lookup-limit">Maximum paid email lookups</Label><Input id="lookup-limit" type="number" min={0} max={maxCandidates} value={maxPaidLookups} onChange={event => setMaxPaidLookups(Number(event.target.value))} />
      <Label htmlFor="credit-limit">Maximum provider credits</Label><Input id="credit-limit" type="number" min={0} max={10000} step="0.1" value={maxCredits} onChange={event => setMaxCredits(Number(event.target.value))} />
      <Button disabled={busy || !status?.contextReady || !name.trim() || !regions.trim()} onClick={createDraft}>Save draft</Button>
      {selected?.status === "DRAFT" && canUpdate && <Button variant="outline" disabled={busy || !name.trim() || !regions.trim()} onClick={saveChanges}>Save changes to selected draft</Button>}
    </section>}
    <section className="rounded-lg border bg-card p-4 space-y-3"><h2 className="font-semibold">Campaign drafts</h2>
      {campaigns.length === 0 ? <p className="text-muted-foreground">No campaigns yet.</p> : campaigns.map(campaign => <Button key={campaign.id} variant="outline" className="mr-2" onClick={() => open(campaign.id)}>{campaign.name} · {campaign.status}</Button>)}
    </section>
    {selected && <section className="rounded-lg border bg-card p-4 space-y-3"><h2 className="font-semibold">{selected.name}</h2><p>Budget: up to {selected.maxCandidates} candidates. CSV import costs 0 provider credits; paid lookups and sending are disabled.</p>{selected.status === "DRAFT" && canUpdate && <Button variant="outline" onClick={archive}>Archive draft</Button>}
      {selected.status === "DRAFT" && canRun && status?.discoveryEnabled && <div className="space-y-2 border-t pt-3"><h3 className="font-medium">Find people</h3><p className="text-sm text-muted-foreground">Search the first campaign region and selected titles. Results have no email or phone and require review. Cost: 0 provider credits.</p><Label htmlFor="discovery-page">Results page (1–5)</Label><Input id="discovery-page" type="number" min={1} max={5} value={discoveryPage} onChange={event => setDiscoveryPage(Number(event.target.value))} /><Button variant="outline" disabled={busy} onClick={previewDiscovery}>Preview people</Button>{discoveryPreview && <div className="space-y-2"><p>{discoveryPreview.results.length} people found; {discoveryPreview.capacityLeft} campaign places available.</p>{discoveryPreview.results.map(person => <p key={person.id} className="text-sm">{person.firstName} {person.lastName} · {person.title} · {person.company}</p>)}<Button disabled={busy || !discoveryPreview.results.length || discoveryPreview.results.length > discoveryPreview.capacityLeft} onClick={confirmDiscovery}>Confirm to review queue</Button></div>}</div>}
      {selected.status === "DRAFT" && canRun && <div className="space-y-2 border-t pt-3"><Label htmlFor="prospect-csv">Import prospects from CSV</Label><p className="text-sm text-muted-foreground">Required headers: firstName,lastName,companyName,email,phone,region. Optional: industry,jobTitle,website.</p><Button variant="outline" onClick={downloadTemplate}>Download CSV template</Button><Input id="prospect-csv" type="file" accept=".csv,text/csv" onChange={event => { setCsvFile(event.target.files?.[0] || null); setPreview(null); pendingImportKey.current = null; }} /><Button variant="outline" disabled={busy || !csvFile} onClick={previewCsv}>Preview CSV</Button>{preview && <div><p>{preview.acceptedCount} eligible, {preview.rejectedCount} skipped. {preview.capacityLeft} campaign places available. Cost: 0 credits.</p>{preview.errors.map(item => <p key={item.row} className="text-sm">Row {item.row}: {item.reason}</p>)}<Button disabled={busy || preview.acceptedCount === 0 || preview.acceptedCount > preview.capacityLeft} onClick={importCsv}>Confirm import</Button></div>}</div>}
      {reviewSelection.length > 0 && <div className="flex flex-wrap gap-2"><p>{reviewSelection.length} selected (maximum 50)</p><Button variant="outline" disabled={busy} onClick={() => batchReview("APPROVED")}>Approve selected</Button><Button variant="outline" disabled={busy} onClick={() => batchReview("REJECTED")}>Reject selected</Button><Button variant="outline" disabled={busy} onClick={() => batchReview("DUPLICATE")}>Mark selected duplicate</Button></div>}
      {candidates.length ? candidates.map(candidate => <div key={candidate.id} className="border-t py-3"><strong>{candidate.name} · {candidate.company}</strong><p>{candidate.email} {candidate.phone}</p><p>{candidate.reason}</p><p>Status: {candidate.status}{candidate.duplicateEntityId ? ` · Possible duplicate ${candidate.duplicateEntityType} ${candidate.duplicateEntityId}` : ""}</p>{candidate.createdLeadId && <a className="text-primary underline" href={`/leads/${candidate.createdLeadId}`}>Open CRM lead</a>}{canReview && candidate.status === "PENDING" && <div className="flex gap-2"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reviewSelection.includes(candidate.id)} onChange={event => setReviewSelection(current => event.target.checked ? current.length < 50 ? [...current, candidate.id] : current : current.filter(id => id !== candidate.id))} />Select</label><Button variant="outline" onClick={() => review(candidate.id, "APPROVED")}>Approve candidate</Button><Button variant="outline" onClick={() => review(candidate.id, "REJECTED")}>Reject</Button><Button variant="outline" onClick={() => review(candidate.id, "DUPLICATE")}>Mark duplicate</Button></div>}{canReview && candidate.status === "APPROVED" && !candidate.createdLeadId && (!candidate.email || !candidate.phone) && <div className="space-y-2"><p className="text-sm text-muted-foreground">Add contact details you have verified before creating a lead.</p><Input aria-label={`Email for ${candidate.name}`} type="email" placeholder="Verified email" value={contactDetails[candidate.id]?.email || ""} onChange={event => setContactDetails(current => ({ ...current, [candidate.id]: { email: event.target.value, phone: current[candidate.id]?.phone || "" } }))} /><Input aria-label={`Phone for ${candidate.name}`} type="tel" placeholder="Verified phone" value={contactDetails[candidate.id]?.phone || ""} onChange={event => setContactDetails(current => ({ ...current, [candidate.id]: { email: current[candidate.id]?.email || "", phone: event.target.value } }))} /><Button variant="outline" disabled={busy || !contactDetails[candidate.id]?.email || !contactDetails[candidate.id]?.phone} onClick={() => saveContactDetails(candidate.id)}>Save contact details</Button></div>}{canCreateLead && candidate.status === "APPROVED" && !candidate.createdLeadId && candidate.email && candidate.phone && <Button disabled={busy} onClick={() => createLead(candidate.id)}>Create CRM lead</Button>}</div>) : <p className="text-muted-foreground">{canSeeCandidates ? "No candidates yet. Import a CSV to start review." : "Lead view permission is required to see candidates."}</p>}{nextCursor && <Button variant="outline" onClick={moreCandidates}>Load more</Button>}
    </section>}
  </main>;
}
