import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Card, CardHead } from "@/components/planora/tpl/ui";
import { Icon, TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AiRecordPicker, type AiRecordOption } from "@/features/sales-ai/components/AiRecordPicker";
import { getAllClients } from "@/features/clients/services/clients-service";
import { getLeads } from "@/features/leads/services/leads-service";
import { getProjects } from "@/features/projects/services/projects-service";
import { generateEmail, getAIContacts } from "@/features/sales-ai";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

const text = (...values: unknown[]) => values.map((value) => String(value || "").trim()).filter(Boolean).join(" ");
const option = (id: unknown, label: string, detail?: string): AiRecordOption | null => id ? { id: String(id), label, detail } : null;
const compact = (items: Array<AiRecordOption | null>) => items.filter(Boolean) as AiRecordOption[];

export default function AIEmailGeneratorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [form, setForm] = useState({ templateType: "cold outreach", tone: "Professional", goal: "Book a Sales CRM demo", leadId: "", dealId: "", contactId: "", clientId: "" });
  const [result, setResult] = useState<any>(null);
  const [contextMessage, setContextMessage] = useState("");
  const handledContextRef = useRef("");
  const goalRef = useRef<HTMLInputElement | null>(null);
  const { toast } = useToast();
  const canGenerate = useCanPerformAction("email_generator", "view");
  const leadsQuery = useQuery({ queryKey: ["ai-records", "leads"], queryFn: () => getLeads({ limit: 200 }) });
  const dealsQuery = useQuery({ queryKey: ["ai-records", "deals"], queryFn: () => getProjects({ limit: 200, sortBy: "updatedAt", sortOrder: "desc" }) });
  const contactsQuery = useQuery({ queryKey: ["ai-records", "contacts"], queryFn: getAIContacts });
  const clientsQuery = useQuery({ queryKey: ["ai-records", "clients"], queryFn: () => getAllClients() });
  const leadOptions = useMemo(() => compact((leadsQuery.data || []).map((lead: any) => option(lead.id, text(lead.firstName, lead.lastName) || lead.fullName || lead.email || "Lead", text(lead.email, lead.organization || lead.companyName)))), [leadsQuery.data]);
  const dealOptions = useMemo(() => compact((dealsQuery.data || []).map((deal: any) => option(deal.id, deal.organization || deal.name || "Deal", text(deal.client?.clientName, deal.dealStatus)))), [dealsQuery.data]);
  const contactOptions = useMemo(() => compact((contactsQuery.data || []).map((contact: any) => option(contact.id, contact.contactName || text(contact.firstName, contact.lastName) || contact.email || "Contact", text(contact.email, contact.company?.clientName || contact.companyName)))), [contactsQuery.data]);
  const clientOptions = useMemo(() => compact((clientsQuery.data || []).map((client: any) => option(client.id || client.Id, client.clientName || client.ClientName || client.name || client.Name || "Organization", client.primaryEmail || client.email))), [clientsQuery.data]);
  const recordLoadFailed = leadsQuery.isError || dealsQuery.isError || contactsQuery.isError || clientsQuery.isError;
  const mutation = useMutation({
    mutationFn: () => generateEmail({
      templateType: form.templateType,
      tone: form.tone,
      goal: form.goal,
      storeDraft: true,
      ...(form.leadId ? { leadId: form.leadId } : {}),
      ...(form.dealId ? { dealId: form.dealId } : {}),
      ...(form.contactId ? { contactId: form.contactId } : {}),
      ...(form.clientId ? { clientId: form.clientId } : {}),
    }),
    onSuccess: setResult,
  });
  const set = (key: string, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const targetType = String(searchParams.get("targetType") || "").trim().toLowerCase();
  const targetId = searchParams.get("targetId")?.trim() || "";
  const requestedContext = useMemo(() => ({
    leadId: searchParams.get("leadId")?.trim() || (targetType === "lead" ? targetId : ""),
    dealId: searchParams.get("dealId")?.trim() || (["deal", "project", "opportunity"].includes(targetType) ? targetId : ""),
    contactId: searchParams.get("contactId")?.trim() || (targetType === "contact" ? targetId : ""),
    clientId: searchParams.get("clientId")?.trim() || (["organization", "account", "client", "company"].includes(targetType) ? targetId : ""),
  }), [searchParams, targetId, targetType]);
  const contextKey = JSON.stringify(requestedContext);

  useEffect(() => {
    const requestedEntries = Object.entries(requestedContext).filter(([, id]) => Boolean(id));
    if (!requestedEntries.length || handledContextRef.current === contextKey) return;

    const optionsByField: Record<string, AiRecordOption[]> = { leadId: leadOptions, dealId: dealOptions, contactId: contactOptions, clientId: clientOptions };
    const loadingByField: Record<string, boolean> = { leadId: leadsQuery.isLoading, dealId: dealsQuery.isLoading, contactId: contactsQuery.isLoading, clientId: clientsQuery.isLoading };
    if (requestedEntries.some(([field]) => loadingByField[field])) return;

    handledContextRef.current = contextKey;
    const invalidFields = requestedEntries.filter(([field, id]) => !optionsByField[field].some((record) => record.id === id));
    if (invalidFields.length) {
      setContextMessage("One or more linked CRM records were not found or are not available to your account.");
      const next = new URLSearchParams(searchParams);
      ["leadId", "dealId", "contactId", "clientId", "targetType", "targetId"].forEach((key) => next.delete(key));
      setSearchParams(next, { replace: true });
      return;
    }

    setForm((current) => ({ ...current, ...requestedContext }));
    const labels = requestedEntries.map(([field, id]) => optionsByField[field].find((record) => record.id === id)?.label).filter(Boolean);
    setContextMessage(labels.length ? `CRM context selected: ${labels.join(", ")}` : "");
  }, [
    clientOptions,
    clientsQuery.isLoading,
    contactOptions,
    contactsQuery.isLoading,
    contextKey,
    dealOptions,
    dealsQuery.isLoading,
    leadOptions,
    leadsQuery.isLoading,
    requestedContext,
    searchParams,
    setSearchParams,
  ]);

  /* The top bar's "Generate Email" action: same as the Generate Email button, but asks for a goal first. */
  useEffect(() => {
    const onGenerate = () => {
      if (!canGenerate) {
        toast({ title: "Access denied", description: "You do not have permission to use the AI email generator.", variant: "destructive" });
        return;
      }
      if (mutation.isPending) return;
      if (!form.goal.trim()) {
        goalRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
        goalRef.current?.focus();
        toast({ title: "Add a goal first", description: "Describe what the email should achieve, then generate it." });
        return;
      }
      mutation.mutate();
    };
    window.addEventListener("zodo:email-generator-run", onGenerate);
    return () => window.removeEventListener("zodo:email-generator-run", onGenerate);
  }, [canGenerate, form.goal, mutation, toast]);

  return (
    <TplPage rootClass="wtp-ai-tool">
      <TplHead page="/ai/email-generator" />
      {recordLoadFailed ? <TplAlert>Some CRM records could not be loaded. Refresh the page and try again.</TplAlert> : null}
      <div className="wtp-grid">
        <Card d={120}>
          <CardHead title="Compose with AI" sub="Pick the email type, tone and the CRM records it should draw on." />
          <div className="wtp-form">
            <div className="space-y-2"><Label>Template Type</Label><Select value={form.templateType} onValueChange={(v) => set("templateType", v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["cold outreach", "demo follow-up", "proposal follow-up", "renewal reminder", "re-engagement"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Tone</Label><Select value={form.tone} onValueChange={(v) => set("tone", v)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["Professional", "Friendly", "Direct"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2 full"><Label>Goal</Label><Input ref={goalRef} value={form.goal} onChange={(e) => set("goal", e.target.value)} /></div>
            <AiRecordPicker label="Lead" optional value={form.leadId} options={leadOptions} onChange={(value) => set("leadId", value)} placeholder="Choose a lead" searchPlaceholder="Search lead name or email..." loading={leadsQuery.isLoading} />
            <AiRecordPicker label="Deal" optional value={form.dealId} options={dealOptions} onChange={(value) => set("dealId", value)} placeholder="Choose a deal" searchPlaceholder="Search deals..." loading={dealsQuery.isLoading} />
            <AiRecordPicker label="Contact" optional value={form.contactId} options={contactOptions} onChange={(value) => set("contactId", value)} placeholder="Choose a contact" searchPlaceholder="Search contact name or email..." loading={contactsQuery.isLoading} />
            <AiRecordPicker label="Organization" optional value={form.clientId} options={clientOptions} onChange={(value) => set("clientId", value)} placeholder="Choose an organization" searchPlaceholder="Search organizations..." loading={clientsQuery.isLoading} />
          </div>
          {contextMessage ? (
            <div style={{ marginTop: 14 }}>
              <TplAlert tone={Object.values(requestedContext).some(Boolean) ? "accent" : "red"}><span role="status">{contextMessage}</span></TplAlert>
            </div>
          ) : null}
          <div className="wtp-row" style={{ marginTop: 18 }}>
            <button type="button" className="btn accent" onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              <Icon name="sparkle" size={17} /> {mutation.isPending ? "Generating…" : "Generate Email"}
            </button>
          </div>
          {mutation.isError ? <div style={{ marginTop: 14 }}><TplAlert>Email generation failed. Check the selected records and try again.</TplAlert></div> : null}
        </Card>
        <Card d={200}>
          <CardHead title="Draft" sub="Stays editable before you send it." />
          <div className="space-y-2">
            <Label>Subject</Label>
            <Input value={result?.subject || ""} onChange={(e) => setResult((current: any) => ({ ...current, subject: e.target.value }))} placeholder="Generated subject will appear here." disabled={!result} />
          </div>
          <div className="space-y-2" style={{ marginTop: 14 }}>
            <Label>Body</Label>
            <Textarea className="min-h-[280px]" value={result?.body || ""} onChange={(e) => setResult((current: any) => ({ ...current, body: e.target.value }))} placeholder="Generated email will appear here and stays editable before sending." />
          </div>
          {result?.draftId ? <div style={{ marginTop: 14 }}><TplAlert tone="green">Draft saved in Sales Inbox. Edits made here are not synced to the saved draft; copy them before sending.</TplAlert></div> : null}
        </Card>
      </div>
    </TplPage>
  );
}
