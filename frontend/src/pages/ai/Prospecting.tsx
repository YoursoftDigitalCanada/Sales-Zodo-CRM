import { useEffect, useRef, useState } from "react";
import api from "@/lib/axios";
import { canPerformAction } from "@/lib/access-control";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Candidate = { id: string; name: string; company: string; reason: string; status: string };
type Campaign = { id: string; name: string; status: string; criteria?: { regions?: string[]; industries?: string[]; jobTitles?: string[]; exclusions?: string[] }; maxCandidates: number; maxPaidLookups: number; maxCredits: number; candidates?: Candidate[] };
type Status = { contextReady: boolean; providerConfigured: boolean; providerVerified: boolean; discoveryEnabled: boolean; sendingEnabled: boolean };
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
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pendingCreateKey = useRef<{ signature: string; key: string } | null>(null);
  const canCreate = canPerformAction("automation", "create");
  const canUpdate = canPerformAction("automation", "update");
  const canManageProvider = canPerformAction("settings", "update");
  const canReview = canPerformAction("leads", "import");
  const load = async () => {
    try {
      const [state, list] = await Promise.all([api.get("/prospecting/status"), api.get("/prospecting/campaigns")]);
      setStatus(unwrap(state) as Status);
      setCampaigns(unwrap(list) as Campaign[]);
      setError("");
    } catch { setError("Could not load prospecting settings or campaigns."); }
  };
  useEffect(() => { void load(); }, []);
  const saveProvider = async () => {
    setBusy(true); setError("");
    try { await api.put("/prospecting/provider", { apiKey: providerKey }); setProviderKey(""); await load(); }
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
    try { const campaign = unwrap(await api.get(`/prospecting/campaigns/${id}`)) as Campaign; setSelected(campaign); setName(campaign.name); setRegions((campaign.criteria?.regions || []).join("\n")); setIndustries((campaign.criteria?.industries || []).join("\n")); setJobTitles((campaign.criteria?.jobTitles || []).join("\n")); setExclusions((campaign.criteria?.exclusions || []).join("\n")); setMaxCandidates(campaign.maxCandidates); setMaxPaidLookups(campaign.maxPaidLookups); setMaxCredits(campaign.maxCredits); setError(""); }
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
  const archive = async () => {
    if (!selected) return;
    try { await api.post(`/prospecting/campaigns/${selected.id}/archive`); setSelected(null); await load(); }
    catch { setError("Could not archive this campaign draft."); }
  };
  return <main className="page-shell mx-auto max-w-5xl space-y-6 p-6">
    <header><h1 className="text-2xl font-semibold">Prospecting</h1><p className="text-muted-foreground">Configure prospect searches and save campaigns for review.</p></header>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    <section className="rounded-lg border bg-card p-4 space-y-2">
      <h2 className="font-semibold">Foundation status</h2>
      <p>Business context: {status?.contextReady ? "Ready" : "Needs services, ideal customer, and service area"}</p>
      <p>Provider credential: {status?.providerVerified ? "Connection verified" : status?.providerConfigured ? "Stored, not verified" : "Not configured"}</p>
      <p>Prospect discovery and email sending: Disabled for this release</p>
      <a className="text-primary underline" href="/ai/business-context">Edit business context</a>
    </section>
    {canManageProvider && <section className="rounded-lg border bg-card p-4 space-y-3">
      <h2 className="font-semibold">Discovery provider</h2><p className="text-sm text-muted-foreground">Store your BetterContact key for a later release. Saving it does not test the connection or spend credits.</p>
      <Label htmlFor="provider-key">API key</Label><Input id="provider-key" type="password" autoComplete="off" value={providerKey} onChange={event => setProviderKey(event.target.value)} />
      <div className="flex gap-2"><Button disabled={busy || providerKey.length < 8} onClick={saveProvider}>Save credential</Button><Button variant="outline" disabled={busy || !status?.providerConfigured} onClick={testProvider}>Test connection</Button></div>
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
    {selected && <section className="rounded-lg border bg-card p-4 space-y-3"><h2 className="font-semibold">{selected.name}</h2><p>Budget: up to {selected.maxCandidates} candidates, {selected.maxPaidLookups} email lookups, and {selected.maxCredits} provider credits. Nothing has been spent.</p>{selected.status === "DRAFT" && canUpdate && <Button variant="outline" onClick={archive}>Archive draft</Button>}
      {selected.candidates?.length ? selected.candidates.map(candidate => <div key={candidate.id} className="border-t py-3"><strong>{candidate.name} · {candidate.company}</strong><p>{candidate.reason}</p><p>Status: {candidate.status}</p>{canReview && candidate.status === "PENDING" && <div className="flex gap-2"><Button variant="outline" onClick={() => review(candidate.id, "APPROVED")}>Approve for future import</Button><Button variant="outline" onClick={() => review(candidate.id, "REJECTED")}>Reject</Button><Button variant="outline" onClick={() => review(candidate.id, "DUPLICATE")}>Mark duplicate</Button></div>}</div>) : <p className="text-muted-foreground">No candidates yet. Discovery is disabled in this release.</p>}
    </section>}
  </main>;
}
