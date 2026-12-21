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
import { getAllClients, loadAllPages } from "@/features/clients/services/clients-service";
import { copyText } from "@/components/planora/tpl/files";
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
  // Every lead and deal (up to the shared 5,000 cap), not just the first 200, so older records can be picked.
  const leadsQuery = useQuery({ queryKey: ["ai-records", "all-leads"], queryFn: () => loadAllPages<any>("/leads") });
  const dealsQuery = useQuery({ queryKey: ["ai-records", "all-deals"], queryFn: () => loadAllPages<any>("/projects", { params: { sortBy: "updatedAt", sortOrder: "desc" } }) });
  const contactsQuery = useQuery({ queryKey: ["ai-records", "contacts"], queryFn: getAIContacts });
  const clientsQuery = useQuery({ queryKey: ["ai-records", "clients"], queryFn: () => getAllClients() });
  const leadOptions = useMemo(() => compact((leadsQuery.data?.items || []).map((lead: any) => option(lead.id, text(lead.firstName, lead.lastName) || lead.fullName || lead.email || "Lead", text(lead.email, lead.organization || lead.companyName)))), [leadsQuery.data]);
  const dealOptions = useMemo(() => compact((dealsQuery.data?.items || []).map((deal: any) => option(deal.id, deal.organization || deal.name || "Deal", text(deal.client?.clientName, deal.dealStatus)))), [dealsQuery.data]);
  const contactOptions = useMemo(() => compact((contactsQuery.data || []).map((contact: any) => option(contact.id, contact.contactName || text(contact.firstName, contact.lastName) || contact.email || "Contact", text(contact.email, contact.company?.clientName || contact.companyName)))), [contactsQuery.data]);
  const clientOptions = useMemo(() => compact((clientsQuery.data || []).map((client: any) => option(client.id || client.Id, client.clientName || client.ClientName || client.name || client.Name || "Organization", client.primaryEmail || client.email))), [clientsQuery.data]);
  const recordsCapped = Boolean(leadsQuery.data?.capped || dealsQuery.data?.capped || (clientsQuery.data as { capped?: boolean } | undefined)?.capped);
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
  const goalMissing = !form.goal.trim();
  /** Generate, but only with a goal: the in-page button and the top-bar action behave the same. */
  const runGenerate = () => {
    if (mutation.isPending) return;
    if (goalMissing) {
      goalRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      goalRef.current?.focus();
      toast({ title: "Add a goal first", description: "Describe what the email should achieve, then generate it." });
      return;
    }
    mutation.mutate();
  };
  const copyDraft = async () => {
    if (!result) return;
    const ok = await copyText(`Subject: ${result.subject || ""}\n\n${result.body || ""}`);
    toast({ title: ok ? "Email copied" : "Copy blocked by the browser", description: ok ? "Paste it into a new email to send it." : undefined });
  };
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
      runGenerate();
    };
    window.addEventListener("zodo:email-generator-run", onGenerate);
    return () => window.removeEventListener("zodo:email-generator-run", onGenerate);
  });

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
            <div className="space-y-2 full"><Label htmlFor="ai-email-goal">Goal <span aria-hidden="true" className="text-destructive">*</span></Label><Input id="ai-email-goal" ref={goalRef} value={form.goal} onChange={(e) => set("goal", e.target.value)} required aria-required="true" aria-invalid={goalMissing || undefined} placeholder="What should this email achieve?" /></div>
            <AiRecordPicker label="Lead" optional value={form.leadId} options={leadOptions} onChange={(value) => set("leadId", value)} placeholder="Choose a lead" searchPlaceholder="Search lead name or email..." loading={leadsQuery.isLoading} />
            <AiRecordPicker label="Deal" optional value={form.dealId} options={dealOptions} onChange={(value) => set("dealId", value)} placeholder="Choose a deal" searchPlaceholder="Search deals..." loading={dealsQuery.isLoading} />
            <AiRecordPicker label="Contact" optional value={form.contactId} options={contactOptions} onChange={(value) => set("contactId", value)} placeholder="Choose a contact" searchPlaceholder="Search contact name or email..." loading={contactsQuery.isLoading} />
            <AiRecordPicker label="Organization" optional value={form.clientId} options={clientOptions} onChange={(value) => set("clientId", value)} placeholder="Choose an organization" searchPlaceholder="Search organizations..." loading={clientsQuery.isLoading} />
          </div>
          {recordsCapped ? <p className="wtp-muted" style={{ marginTop: 10 }}>Very large lists are cut off at 5,000 records. To write to an older record, open it and start the email from there.</p> : null}
          {contextMessage ? (
            <div style={{ marginTop: 14 }}>
              <TplAlert tone={Object.values(requestedContext).some(Boolean) ? "accent" : "red"}><span role="status">{contextMessage}</span></TplAlert>
            </div>
          ) : null}
          <div className="wtp-row" style={{ marginTop: 18 }}>
            <button type="button" className="btn accent" onClick={runGenerate} disabled={mutation.isPending}>
              <Icon name="sparkle" size={17} /> {mutation.isPending ? "Generating…" : "Generate Email"}
            </button>
          </div>
          {mutation.isError ? <div style={{ marginTop: 14 }}><TplAlert>Email generation failed. Check the selected records and try again.</TplAlert></div> : null}
        </Card>
        <Card d={200}>
          <CardHead title="Draft" sub="Edit it here, then copy it into an email to send." />
          {result && result.aiAvailable === false ? (
            <div style={{ marginBottom: 14 }}>
              <TplAlert tone="amber">AI writing is not set up for this workspace, so this is a standard template filled in with the record details. Review and edit it before sending.</TplAlert>
            </div>
          ) : null}
          <div className="space-y-2">
            <Label>Subject</Label>
            <Input value={result?.subject || ""} onChange={(e) => setResult((current: any) => ({ ...current, subject: e.target.value }))} placeholder="Generated subject will appear here." disabled={!result} />
          </div>
          <div className="space-y-2" style={{ marginTop: 14 }}>
            <Label>Body</Label>
            <Textarea className="min-h-[280px]" value={result?.body || ""} onChange={(e) => setResult((current: any) => ({ ...current, body: e.target.value }))} placeholder="Generated email will appear here and stays editable before sending." disabled={!result} />
          </div>
          {result ? (
            <div className="wtp-row" style={{ marginTop: 14 }}>
              <button type="button" className="btn outline" onClick={copyDraft}>
                <Icon name="copy" size={16} /> Copy email
              </button>
            </div>
          ) : null}
          {result?.draftId ? <div style={{ marginTop: 14 }}><TplAlert tone="green">Draft saved in Sales Inbox. Edits made here are not synced to the saved draft; copy them before sending.</TplAlert></div> : null}
          {result && !result.draftId ? <div style={{ marginTop: 14 }}><TplAlert tone="amber">Not saved as a draft: pick a lead, contact or organization that has an email address to save it in Sales Inbox. Use Copy email to keep this text.</TplAlert></div> : null}
        </Card>
      </div>
    </TplPage>
  );
}
