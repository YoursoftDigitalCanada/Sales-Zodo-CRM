import { useEffect, useState } from "react";
import api from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { canPerformAction } from "@/lib/access-control";

type Field = "businessName" | "description" | "services" | "idealCustomer" | "serviceArea" | "openingHours" | "frequentlyAskedQuestions" | "agentInstructions" | "escalationInstructions" | "approvedWhatsAppTemplate" | "prospectIndustries" | "prospectCompanySizes" | "prospectJobTitles" | "prospectExclusions" | "approvedClaims" | "prospectLanguage";
type Context = Record<Field, string>;
const empty: Context = { businessName: "", description: "", services: "", idealCustomer: "", serviceArea: "", openingHours: "", frequentlyAskedQuestions: "", agentInstructions: "", escalationInstructions: "", approvedWhatsAppTemplate: "", prospectIndustries: "", prospectCompanySizes: "", prospectJobTitles: "", prospectExclusions: "", approvedClaims: "", prospectLanguage: "English" };
const fields: { key: Field; label: string; hint: string }[] = [
  { key: "businessName", label: "Business name", hint: "Name the agent should use when introducing your business." },
  { key: "description", label: "About your business", hint: "What you do, your strengths, and how you help customers." },
  { key: "services", label: "Services and pricing guidance", hint: "Describe services, eligibility, pricing ranges, and when to quote manually." },
  { key: "idealCustomer", label: "Ideal customer", hint: "Who the agent should qualify and what information to collect." },
  { key: "serviceArea", label: "Service area", hint: "Cities, regions, and locations you serve." },
  { key: "openingHours", label: "Hours and availability", hint: "Business hours, holidays, and appointment availability rules." },
  { key: "frequentlyAskedQuestions", label: "Frequently asked questions", hint: "Add approved answers, one question and answer per line or paragraph." },
  { key: "agentInstructions", label: "Conversation instructions", hint: "Tone, qualification questions, and promises the agent may make." },
  { key: "escalationInstructions", label: "Handoff rules", hint: "When to transfer a call or ask a team member to follow up." },
  { key: "approvedWhatsAppTemplate", label: "WhatsApp follow-up draft", hint: "A draft for later review. Saving it does not send messages." },
  { key: "prospectIndustries", label: "Target industries", hint: "Industries to consider for prospect searches." },
  { key: "prospectCompanySizes", label: "Target company sizes", hint: "For example, 10–50 employees or mid-market." },
  { key: "prospectJobTitles", label: "Decision maker titles", hint: "People who normally buy your services." },
  { key: "prospectExclusions", label: "Prospecting exclusions", hint: "Companies, industries, and locations to avoid." },
  { key: "approvedClaims", label: "Approved sales claims", hint: "Claims and proof the agent may use in future messages." },
  { key: "prospectLanguage", label: "Prospecting language", hint: "Language for future research and drafts." },
];
export default function BusinessAiContextPage() {
  const { toast } = useToast();
  const [form, setForm] = useState<Context>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("needs_business_context");
  const [lastUpdatedAt, setLastUpdatedAt] = useState<string | null>(null);
  const canEdit = canPerformAction("settings", "update");
  useEffect(() => { api.get("/copilot/business-context").then((response) => {
    const data = response.data?.data || response.data;
    setForm(Object.fromEntries(Object.keys(empty).map((key) => [key, data?.[key] || ""])) as Context);
    setStatus(data?.automationStatus || "needs_business_context");
    setLastUpdatedAt(data?.lastUpdatedAt || null);
  }).catch(() => setError("Could not load business context. Please retry.")).finally(() => setLoading(false)); }, []);
  async function save() {
    setSaving(true); setError("");
    try { const response = await api.put("/copilot/business-context", form); setStatus(response.data?.data?.automationStatus || "needs_business_context"); setLastUpdatedAt(response.data?.data?.lastUpdatedAt || null); toast({ title: "Business context saved" }); }
    catch { setError("Could not save business context. Please retry."); }
    finally { setSaving(false); }
  }
  return <div className="mx-auto max-w-4xl space-y-6 p-6">
    <div><h1 className="text-2xl font-semibold">Business AI Context</h1><p className="text-muted-foreground">Give your future call and WhatsApp agent accurate information about your business.</p></div>
    <div className="rounded-lg border bg-card p-4 text-sm"><strong>Prospecting context: {status === "ready_for_drafts" ? "Ready for campaign drafts" : "Complete services, ideal customer, and service area"}</strong>{lastUpdatedAt && <p>Last updated: {new Date(lastUpdatedAt).toLocaleString()}</p>}<p className="mt-1 text-muted-foreground">Discovery, calls, email sending, and WhatsApp remain disabled in this foundation release.</p></div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {loading ? <p>Loading business context…</p> : <div className="space-y-5">{fields.map(({ key, label, hint }) => <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label>{key === "businessName" ? <Input id={key} value={form[key]} disabled={!canEdit} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /> : <Textarea id={key} value={form[key]} disabled={!canEdit} onChange={(event) => setForm({ ...form, [key]: event.target.value })} rows={key === "frequentlyAskedQuestions" ? 7 : 4} />}<p className="text-xs text-muted-foreground">{hint}</p></div>)}{canEdit && <Button disabled={saving} onClick={save}>{saving ? "Saving…" : "Save business context"}</Button>}</div>}
  </div>;
}
