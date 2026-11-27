import { useEffect, useState } from "react";
import api from "@/lib/axios";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { canPerformAction } from "@/lib/access-control";

type Field = "businessName" | "description" | "services" | "idealCustomer" | "serviceArea" | "openingHours" | "frequentlyAskedQuestions" | "agentInstructions" | "escalationInstructions" | "approvedWhatsAppTemplate";
type Context = Record<Field, string>;
const empty: Context = { businessName: "", description: "", services: "", idealCustomer: "", serviceArea: "", openingHours: "", frequentlyAskedQuestions: "", agentInstructions: "", escalationInstructions: "", approvedWhatsAppTemplate: "" };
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
];
export default function BusinessAiContextPage() {
  const { toast } = useToast();
  const [form, setForm] = useState<Context>(empty);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const canEdit = canPerformAction("settings", "update");
  useEffect(() => { api.get("/copilot/business-context").then((response) => {
    const data = response.data?.data || response.data;
    setForm(Object.fromEntries(Object.keys(empty).map((key) => [key, data?.[key] || ""])) as Context);
  }).catch(() => setError("Could not load business context. Please retry.")).finally(() => setLoading(false)); }, []);
  async function save() {
    setSaving(true); setError("");
    try { await api.put("/copilot/business-context", form); toast({ title: "Business context saved" }); }
    catch { setError("Could not save business context. Please retry."); }
    finally { setSaving(false); }
  }
  return <div className="mx-auto max-w-4xl space-y-6 p-6">
    <div><h1 className="text-2xl font-semibold">Business AI Context</h1><p className="text-muted-foreground">Give your future call and WhatsApp agent accurate information about your business.</p></div>
    <div className="rounded-lg border bg-card p-4 text-sm"><strong>Automation status: Not configured</strong><p className="mt-1 text-muted-foreground">Calls and WhatsApp messages are disabled. This page saves approved business context only.</p></div>
    {error && <p role="alert" className="text-destructive">{error}</p>}
    {loading ? <p>Loading business context…</p> : <div className="space-y-5">{fields.map(({ key, label, hint }) => <div key={key} className="space-y-2"><Label htmlFor={key}>{label}</Label>{key === "businessName" ? <Input id={key} value={form[key]} disabled={!canEdit} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /> : <Textarea id={key} value={form[key]} disabled={!canEdit} onChange={(event) => setForm({ ...form, [key]: event.target.value })} rows={key === "frequentlyAskedQuestions" ? 7 : 4} />}<p className="text-xs text-muted-foreground">{hint}</p></div>)}{canEdit && <Button disabled={saving} onClick={save}>{saving ? "Saving…" : "Save business context"}</Button>}</div>}
  </div>;
}
