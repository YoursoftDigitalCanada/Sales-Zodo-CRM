import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import api from "@/lib/axios";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/use-toast";
import { WorkspaceMetric } from "@/components/crm/WorkspaceUi";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
import { deleteCall, getCalls, logCall, updateCall } from "@/features/engagement/services/engagement-service";
import { getLeadById, getLeads } from "@/features/leads/services/leads-service";
import { getDealById, getDeals } from "@/features/projects/services/projects-service";
import { getAIContacts } from "@/features/sales-ai";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { CalendarClock, Pencil, Phone, PhoneIncoming, PhoneOutgoing, Plus, Trash2 } from "lucide-react";

const outcomes = ["Connected", "No Answer", "Voicemail", "Wrong Number", "Interested", "Not Interested", "Callback Requested"];
const emptyCall = { direction: "Outbound", outcome: "Connected", duration: "", callNotes: "", nextAction: "", followUpDate: "", leadId: "", contactId: "", clientId: "", projectId: "" };
const dateLabel = (value?: string) => value ? new Date(value).toLocaleString("en-CA", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "-";
const toDateTimeLocal = (value?: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

function textValue(record: Record<string, unknown>, key: string) {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

function leadOptionLabel(lead: Record<string, unknown>) {
  const name = [textValue(lead, "firstName"), textValue(lead, "lastName")].filter(Boolean).join(" ")
    || textValue(lead, "fullName")
    || textValue(lead, "name")
    || "Unnamed lead";
  const email = textValue(lead, "email");
  return email ? `${name} · ${email}` : name;
}

function dealOptionLabel(deal: Record<string, unknown>) {
  const name = textValue(deal, "name") || textValue(deal, "dealName") || textValue(deal, "projectNumber") || "Unnamed deal";
  const company = textValue(deal, "organizationName") || textValue(deal, "clientName");
  return company ? `${name} · ${company}` : name;
}

function contactOptionLabel(contact: Record<string, unknown>) {
  const name = textValue(contact, "contactName")
    || [textValue(contact, "firstName"), textValue(contact, "lastName")].filter(Boolean).join(" ")
    || textValue(contact, "email")
    || "Unnamed contact";
  const email = textValue(contact, "email");
  return email && email !== name ? `${name} · ${email}` : name;
}

function normalizeTargetType(value: string | null) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["deal", "project", "opportunity"].includes(normalized)) return "Deal";
  if (normalized === "contact") return "Contact";
  if (normalized === "lead") return "Lead";
  return "";
}

export default function CallsPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreateCalls = useCanPerformAction("calls", "create");
  const canUpdateCalls = useCanPerformAction("calls", "update");
  const canDeleteCalls = useCanPerformAction("calls", "delete");
  const canManageCalls = canCreateCalls || canUpdateCalls;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>(emptyCall);
  const [editingCall, setEditingCall] = useState<any>(null);
  const handledContextRef = useRef("");
  const targetType = normalizeTargetType(searchParams.get("targetType"));
  const targetId = searchParams.get("targetId")?.trim() || "";
  const contextualDealId = searchParams.get("dealId")?.trim() || (targetType === "Deal" ? targetId : "");
  const contextualContactId = searchParams.get("contactId")?.trim() || (targetType === "Contact" ? targetId : "");
  const contextualLeadId = targetType === "Lead" ? targetId : "";
  const contextKey = [contextualDealId, contextualContactId, contextualLeadId].filter(Boolean).join(":");
  const callsQuery = useQuery({ queryKey: ["sales-calls"], queryFn: () => getCalls() });
  const leadsQuery = useQuery({
    queryKey: ["sales-calls", "lead-options"],
    queryFn: () => getLeads({ limit: 100 }),
    enabled: canManageCalls && (open || Boolean(contextualLeadId)),
  });
  const dealsQuery = useQuery({
    queryKey: ["sales-calls", "deal-options"],
    queryFn: () => getDeals({ limit: 100 }),
    enabled: canManageCalls && (open || Boolean(contextualDealId)),
  });
  const contactsQuery = useQuery({
    queryKey: ["sales-calls", "contact-options"],
    queryFn: getAIContacts,
    enabled: canManageCalls && (open || Boolean(contextualContactId)),
  });
  const linkedDealQuery = useQuery({
    queryKey: ["sales-calls", "linked-deal", contextualDealId],
    queryFn: () => getDealById(contextualDealId),
    enabled: canCreateCalls && Boolean(contextualDealId),
  });
  const linkedContactQuery = useQuery({
    queryKey: ["sales-calls", "linked-contact", contextualContactId],
    queryFn: async () => {
      const response = await api.get(`/contacts/${encodeURIComponent(contextualContactId)}`);
      return (response.data?.data || response.data) as Record<string, unknown>;
    },
    enabled: canCreateCalls && Boolean(contextualContactId),
  });
  const linkedLeadQuery = useQuery({
    queryKey: ["sales-calls", "linked-lead", contextualLeadId],
    queryFn: () => getLeadById(contextualLeadId),
    enabled: canCreateCalls && Boolean(contextualLeadId),
  });
  const closeCallDialog = () => {
    setOpen(false);
    setEditingCall(null);
    setForm(emptyCall);
    if (contextKey) {
      const next = new URLSearchParams(searchParams);
      ["dealId", "contactId", "targetType", "targetId"].forEach((key) => next.delete(key));
      setSearchParams(next, { replace: true });
    }
  };
  const saveMutation = useMutation({
    mutationFn: () => {
      const duration = form.duration === "" ? null : Number(form.duration);
      if (duration !== null && (!Number.isInteger(duration) || duration < 0)) throw new Error("Duration must be a whole number of minutes.");
      if (form.outcome === "Callback Requested" && !form.followUpDate) throw new Error("Choose a follow-up date for a callback.");
      const payload = { ...form, duration, followUpDate: form.followUpDate ? new Date(form.followUpDate).toISOString() : null };
      return editingCall ? updateCall(String(editingCall.id), payload) : logCall(payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales-calls"] });
      toast({ title: editingCall ? "Call updated" : "Call logged" });
      closeCallDialog();
    },
    onError: (error: any) => toast({ title: editingCall ? "Call update failed" : "Call log failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteCall(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sales-calls"] });
      toast({ title: "Call deleted" });
    },
    onError: (error: any) => toast({ title: "Call delete failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  const openCreate = () => {
    setEditingCall(null);
    setForm(emptyCall);
    setOpen(true);
  };

  const openEdit = (call: any) => {
    setEditingCall(call);
    setForm({
      direction: call.direction || "Outbound",
      outcome: call.outcome || "Connected",
      duration: call.duration == null ? "" : String(call.duration),
      callNotes: call.callNotes || "",
      nextAction: call.nextAction || "",
      followUpDate: toDateTimeLocal(call.followUpDate),
      leadId: call.leadId || "",
      contactId: call.contactId || "",
      clientId: call.clientId || "",
      projectId: call.projectId || "",
    });
    setOpen(true);
  };

  const removeCall = (call: any) => {
    if (!window.confirm("Delete this call log? This cannot be undone.")) return;
    deleteMutation.mutate(String(call.id));
  };

  const calls = callsQuery.data || [];
  const leadOptions = useMemo(() => [...(leadsQuery.data || []), ...(linkedLeadQuery.data && !(leadsQuery.data || []).some((lead) => String(lead.id) === contextualLeadId) ? [linkedLeadQuery.data] : [])], [contextualLeadId, leadsQuery.data, linkedLeadQuery.data]);
  const dealOptions = useMemo(() => [...(dealsQuery.data || []), ...(linkedDealQuery.data && !(dealsQuery.data || []).some((deal) => String(deal.id) === contextualDealId) ? [linkedDealQuery.data] : [])], [contextualDealId, dealsQuery.data, linkedDealQuery.data]);
  const contactOptions = useMemo(() => [...(contactsQuery.data || []), ...(linkedContactQuery.data && !(contactsQuery.data || []).some((contact) => String(contact.id) === contextualContactId) ? [linkedContactQuery.data] : [])], [contextualContactId, contactsQuery.data, linkedContactQuery.data]);
  const followUps = calls.filter((call) => call.followUpDate).length;

  useEffect(() => {
    if (!contextKey) {
      handledContextRef.current = "";
      return;
    }
    if (handledContextRef.current === contextKey || !canCreateCalls) return;

    const waitingForContext = (contextualDealId && linkedDealQuery.isPending)
      || (contextualContactId && linkedContactQuery.isPending)
      || (contextualLeadId && linkedLeadQuery.isPending);
    if (waitingForContext) return;

    handledContextRef.current = contextKey;
    const dealExists = !contextualDealId || linkedDealQuery.isSuccess;
    const contactExists = !contextualContactId || linkedContactQuery.isSuccess;
    const leadExists = !contextualLeadId || linkedLeadQuery.isSuccess;

    if (!dealExists || !contactExists || !leadExists) {
      toast({
        title: "Linked CRM record could not be verified",
        description: "The linked record could not be loaded. Refresh or open a new call log without that link.",
        variant: "destructive",
      });
      const next = new URLSearchParams(searchParams);
      ["dealId", "contactId", "targetType", "targetId"].forEach((key) => next.delete(key));
      setSearchParams(next, { replace: true });
      return;
    }

    setEditingCall(null);
    setForm({
      ...emptyCall,
      projectId: contextualDealId,
      contactId: contextualContactId,
      leadId: contextualLeadId,
    });
    setOpen(true);
  }, [
    canCreateCalls,
    contextKey,
    contextualContactId,
    contextualDealId,
    contextualLeadId,
    linkedContactQuery.isPending,
    linkedContactQuery.isSuccess,
    linkedDealQuery.isPending,
    linkedDealQuery.isSuccess,
    linkedLeadQuery.isPending,
    linkedLeadQuery.isSuccess,
    searchParams,
    setSearchParams,
    toast,
  ]);

  // Top header "New Call" dispatches this event; the in-page button stays as
  // the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:calls-create", () => {
    if (canCreateCalls) openCreate();
  });

  return (
    <div className="min-h-full">
      <main className="page-shell">
        <CrmPageHeader page="/calls" actions={canCreateCalls ? <Button onClick={openCreate} className="gap-2 bg-primary hover:bg-brand-active md:hidden"><Plus size={16} />Log Call</Button> : undefined} />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <WorkspaceMetric title="Total Calls" value={calls.length} icon={Phone} />
          <WorkspaceMetric title="Outbound" value={calls.filter((call) => call.direction === "Outbound").length} icon={PhoneOutgoing} tone="blue" delay={0.04} />
          <WorkspaceMetric title="Inbound" value={calls.filter((call) => call.direction === "Inbound").length} icon={PhoneIncoming} tone="green" delay={0.08} />
          <WorkspaceMetric title="Follow-ups" value={followUps} icon={CalendarClock} tone="amber" delay={0.12} />
        </div>
        <div className="overflow-x-auto rounded-card border border-border bg-card">
          <div className="grid min-w-[860px] grid-cols-7 border-b border-border bg-background px-4 py-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground"><span className="col-span-2">Call</span><span>Direction</span><span>Outcome</span><span>Follow-up</span><span>Duration</span><span className="text-right">Actions</span></div>
          {calls.map((call) => (
            <div key={call.id} className="grid min-w-[860px] grid-cols-7 items-center gap-3 border-b border-border px-4 py-3 last:border-0">
              <div className="col-span-2"><p className="font-medium text-foreground">{call.nextAction || "Sales call"}</p><p className="text-sm text-muted-foreground">{call.callNotes || "No notes"}</p></div>
              <Badge variant="outline">{call.direction}</Badge>
              <Badge variant="outline">{call.outcome}</Badge>
              <span className="text-sm text-muted-foreground">{dateLabel(call.followUpDate)}</span>
              <span className="text-sm text-muted-foreground">{call.duration ? `${call.duration} min` : "-"}</span>
              <div className="flex justify-end gap-1">
                {canUpdateCalls ? <Button type="button" size="icon" variant="ghost" title="Edit call" aria-label="Edit call" onClick={() => openEdit(call)}><Pencil size={15} /></Button> : null}
                {canDeleteCalls ? <Button type="button" size="icon" variant="ghost" title="Delete call" aria-label="Delete call" disabled={deleteMutation.isPending} onClick={() => removeCall(call)} className="text-destructive hover:text-destructive"><Trash2 size={15} /></Button> : null}
              </div>
            </div>
          ))}
          {callsQuery.isLoading && <div className="p-8 text-center text-sm text-muted-foreground">Loading calls...</div>}
          {callsQuery.isError && <div className="p-8 text-center text-sm text-destructive">Calls could not be loaded. Refresh and try again.</div>}
          {!callsQuery.isLoading && !callsQuery.isError && !calls.length && <div className="p-8 text-center text-sm text-muted-foreground"><Phone className="mx-auto mb-3 text-primary" />No calls logged yet.</div>}
        </div>
      </main>
      <Dialog open={open && (editingCall ? canUpdateCalls : canCreateCalls)} onOpenChange={(nextOpen) => { if (!nextOpen) closeCallDialog(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingCall ? "Edit Call" : "Log Call"}</DialogTitle>
            <DialogDescription>{editingCall ? "Update the call outcome, follow-up, and linked CRM records." : "Record the call outcome and optionally connect it to a lead or deal."}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Direction</Label><Select value={form.direction} onValueChange={(value) => setForm((c: any) => ({ ...c, direction: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["Outbound", "Inbound"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Outcome</Label><Select value={form.outcome} onValueChange={(value) => setForm((c: any) => ({ ...c, outcome: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{outcomes.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Duration (minutes)</Label><Input type="number" min="0" step="1" value={form.duration} onChange={(e) => setForm((c: any) => ({ ...c, duration: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Follow-up Date</Label><Input type="datetime-local" value={form.followUpDate} onChange={(e) => setForm((c: any) => ({ ...c, followUpDate: e.target.value }))} /></div>
            <div className="space-y-2 md:col-span-2"><Label>Next Action</Label><Input value={form.nextAction} onChange={(e) => setForm((c: any) => ({ ...c, nextAction: e.target.value }))} /></div>
            <div className="space-y-2 md:col-span-2"><Label>Call Notes</Label><Textarea rows={4} value={form.callNotes} onChange={(e) => setForm((c: any) => ({ ...c, callNotes: e.target.value }))} /></div>
            <div className="space-y-2">
              <Label>Lead</Label>
              <Select value={form.leadId || undefined} onValueChange={(value) => setForm((current: any) => ({ ...current, leadId: value === "none" ? "" : value }))} disabled={leadsQuery.isLoading}>
                <SelectTrigger>
                  <SelectValue placeholder={leadsQuery.isLoading ? "Loading leads..." : leadsQuery.isError ? "Lead records unavailable" : "Select a lead (optional)"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No lead</SelectItem>
                  {leadOptions.map((lead) => <SelectItem key={String(lead.id)} value={String(lead.id)}>{leadOptionLabel(lead)}</SelectItem>)}
                  {!leadsQuery.isLoading && !leadsQuery.isError && !leadOptions.length && <SelectItem value="no-leads" disabled>No leads available</SelectItem>}
                  {leadsQuery.isError && <SelectItem value="lead-error" disabled>Unable to load leads</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Deal</Label>
              <Select value={form.projectId || undefined} onValueChange={(value) => setForm((current: any) => ({ ...current, projectId: value === "none" ? "" : value }))} disabled={dealsQuery.isLoading}>
                <SelectTrigger>
                  <SelectValue placeholder={dealsQuery.isLoading ? "Loading deals..." : dealsQuery.isError ? "Deal records unavailable" : "Select a deal (optional)"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No deal</SelectItem>
                  {dealOptions.map((deal) => <SelectItem key={String(deal.id)} value={String(deal.id)}>{dealOptionLabel(deal)}</SelectItem>)}
                  {!dealsQuery.isLoading && !dealsQuery.isError && !dealOptions.length && <SelectItem value="no-deals" disabled>No deals available</SelectItem>}
                  {dealsQuery.isError && <SelectItem value="deal-error" disabled>Unable to load deals</SelectItem>}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Contact</Label>
              <Select value={form.contactId || undefined} onValueChange={(value) => setForm((current: any) => ({ ...current, contactId: value === "none" ? "" : value }))} disabled={contactsQuery.isLoading}>
                <SelectTrigger>
                  <SelectValue placeholder={contactsQuery.isLoading ? "Loading contacts..." : contactsQuery.isError ? "Contact records unavailable" : "Select a contact (optional)"} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No contact</SelectItem>
                  {contactOptions.map((contact) => <SelectItem key={String(contact.id)} value={String(contact.id)}>{contactOptionLabel(contact)}</SelectItem>)}
                  {!contactsQuery.isLoading && !contactsQuery.isError && !contactOptions.length && <SelectItem value="no-contacts" disabled>No contacts available</SelectItem>}
                  {contactsQuery.isError && <SelectItem value="contact-error" disabled>Unable to load contacts</SelectItem>}
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter><Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="bg-primary hover:bg-brand-active">{saveMutation.isPending ? "Saving..." : editingCall ? "Update Call" : "Save Call"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
