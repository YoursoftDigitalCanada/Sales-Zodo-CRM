import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/components/ui/use-toast";
import { WorkspaceMetric } from "@/components/crm/WorkspaceUi";
import { CrmPageHeader } from "@/components/crm/CrmPageHeader";
import { createSequence, getSequences, startSequence, updateSequence } from "@/features/engagement/services/engagement-service";
import { getLeadById, getLeads } from "@/features/leads/services/leads-service";
import { getProjectById, getProjects } from "@/features/projects/services/projects-service";
import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import { AlertCircle, CheckCircle2, GitBranch, Layers3, Pause, Play, Plus, TimerReset } from "lucide-react";

const emptySequence = { sequenceName: "", targetType: "Lead", status: "DRAFT", stopCondition: "manual", steps: [{ type: "task", title: "First follow-up", delayDays: 0 }] };

function hasRunnableSteps(steps: Array<Record<string, unknown>> = []) {
  return steps.length > 0 && steps.every((step) =>
    ["task", "call"].includes(String(step.type).toLowerCase())
    && Boolean(String(step.title || "").trim())
    && Number.isInteger(Number(step.delayDays))
    && Number(step.delayDays) >= 0
    && Number(step.delayDays) <= 365,
  );
}

function normalizeTargetType(value: string | null) {
  const normalized = String(value || "").trim().toLowerCase();
  if (["deal", "project", "opportunity"].includes(normalized)) return "Deal";
  if (normalized === "contact") return "Contact";
  if (normalized === "lead") return "Lead";
  return "";
}

function targetLabel(record: Record<string, any>, type: string) {
  if (type === "Deal") return record.name || record.organization || record.dealName || "Deal";
  if (type === "Contact") return record.contactName || [record.firstName, record.lastName].filter(Boolean).join(" ") || record.email || "Contact";
  return [record.firstName, record.lastName].filter(Boolean).join(" ") || record.fullName || record.email || "Lead";
}

export default function SequencesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreateSequences = useCanPerformAction("sequences", "create");
  const canUpdateSequences = useCanPerformAction("sequences", "update");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<any>(emptySequence);
  const [targetContext, setTargetContext] = useState<{ type: string; id: string; label: string } | null>(null);
  const [enrollSequence, setEnrollSequence] = useState<any>(null);
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [targetSearch, setTargetSearch] = useState("");
  const handledContextRef = useRef("");
  const requestedTargetType = normalizeTargetType(searchParams.get("targetType"));
  const requestedTargetId = searchParams.get("targetId")?.trim()
    || (searchParams.get("contactId")?.trim() && requestedTargetType === "Contact" ? searchParams.get("contactId")!.trim() : "");
  const contextKey = `${requestedTargetType}:${requestedTargetId}`;
  const sequencesQuery = useQuery({ queryKey: ["sequences"], queryFn: getSequences });
  const targetRecordsQuery = useQuery({
    queryKey: ["sequences", "target-record", requestedTargetType, requestedTargetId],
    queryFn: async () => {
      if (requestedTargetType === "Deal") return getProjectById(requestedTargetId);
      if (requestedTargetType === "Contact") {
        const response = await api.get(`/contacts/${requestedTargetId}`);
        return response.data?.data || response.data;
      }
      return getLeadById(requestedTargetId);
    },
    enabled: Boolean(requestedTargetType && requestedTargetId),
  });
  const enrollmentTargetsQuery = useQuery({
    queryKey: ["sequences", "enrollment-targets", enrollSequence?.targetType, targetSearch],
    queryFn: async () => {
      if (enrollSequence?.targetType === "Deal") return getProjects({ limit: 100, search: targetSearch, sortBy: "updatedAt", sortOrder: "desc" });
      if (enrollSequence?.targetType === "Contact") {
        const response = await api.get("/contacts", { params: { limit: 100, search: targetSearch } });
        return extractApiArray<Record<string, unknown>>(response.data);
      }
      return getLeads({ limit: 100, search: targetSearch });
    },
    enabled: Boolean(enrollSequence && !targetContext),
  });
  const saveMutation = useMutation({
    mutationFn: () => {
      if (!String(form.sequenceName || "").trim()) throw new Error("Enter a sequence name.");
      if (!hasRunnableSteps(form.steps)) throw new Error("Add a title to every task or call step.");
      if (form.steps.some((step: any) => !Number.isInteger(Number(step.delayDays)) || Number(step.delayDays) < 0 || Number(step.delayDays) > 365)) throw new Error("Each delay must be a whole number of days from 0 to 365.");
      return form.id ? updateSequence(form.id, form) : createSequence(form);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["sequences"] }); setOpen(false); toast({ title: "Sequence saved" }); },
    onError: (error: any) => toast({ title: "Sequence save failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const actionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "PAUSED" }) => updateSequence(id, { status }),
    onSuccess: (_data, variables) => { queryClient.invalidateQueries({ queryKey: ["sequences"] }); toast({ title: variables.status === "PAUSED" ? "Sequence paused" : "Sequence activated" }); },
    onError: (error: any) => toast({ title: "Sequence action failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const startMutation = useMutation({
    mutationFn: ({ id, type, targetId }: { id: string; type: string; targetId: string }) => {
      if (!targetId) throw new Error("Select a CRM record to enroll.");
      return startSequence(id, { targetType: type, targetId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["sequences"] });
      setEnrollSequence(null);
      setSelectedTargetId("");
      toast({ title: "Follow-up tasks scheduled" });
    },
    onError: (error: any) => toast({ title: "Sequence could not start", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });

  useEffect(() => { if (!open) setForm(emptySequence); }, [open]);
  const setStep = (index: number, key: string, value: any) => setForm((current: any) => ({ ...current, steps: current.steps.map((step: any, i: number) => i === index ? { ...step, [key]: value } : step) }));
  const sequences = useMemo(() => sequencesQuery.data || [], [sequencesQuery.data]);
  const contextualSequences = useMemo(
    () => targetContext ? sequences.filter((sequence) => normalizeTargetType(sequence.targetType) === targetContext.type) : sequences,
    [sequences, targetContext],
  );

  useEffect(() => {
    if (!requestedTargetId || handledContextRef.current === contextKey) return;
    if (!requestedTargetType) {
      handledContextRef.current = contextKey;
      toast({ title: "Unsupported sequence target", description: "This sequence link does not reference a supported CRM record.", variant: "destructive" });
      const next = new URLSearchParams(searchParams);
      ["targetType", "targetId", "contactId"].forEach((key) => next.delete(key));
      setSearchParams(next, { replace: true });
      return;
    }
    if (targetRecordsQuery.isLoading) return;

    handledContextRef.current = contextKey;
    const record = targetRecordsQuery.isError ? null : targetRecordsQuery.data;
    if (!record) {
      toast({ title: "CRM record unavailable", description: "The sequence target was not found or is not available to your account.", variant: "destructive" });
      const next = new URLSearchParams(searchParams);
      ["targetType", "targetId", "contactId"].forEach((key) => next.delete(key));
      setSearchParams(next, { replace: true });
      return;
    }

    setTargetContext({ type: requestedTargetType, id: requestedTargetId, label: targetLabel(record, requestedTargetType) });
  }, [contextKey, requestedTargetId, requestedTargetType, searchParams, setSearchParams, targetRecordsQuery.data, targetRecordsQuery.isError, targetRecordsQuery.isLoading, toast]);

  // Top header "New Sequence" dispatches this event; the in-page button stays
  // as the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:sequences-create", () => {
    if (canCreateSequences) setOpen(true);
  });

  return (
    <div className="min-h-screen bg-background">
      <main className="space-y-5 px-4 py-6 sm:px-6 lg:px-8">
        <CrmPageHeader page="/sequences" actions={canCreateSequences ? <Button onClick={() => setOpen(true)} className="gap-2 bg-primary hover:bg-brand-active md:hidden"><Plus size={16} />New Sequence</Button> : undefined} />
        {targetContext ? <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#A5F3FC] bg-brand-hover px-4 py-3 text-sm text-[#155E75]"><span>Starting a sequence for <strong>{targetContext.label}</strong> ({targetContext.type}).</span><Button variant="outline" size="sm" onClick={() => { setTargetContext(null); const next = new URLSearchParams(searchParams); ["targetType", "targetId", "contactId"].forEach((key) => next.delete(key)); setSearchParams(next, { replace: true }); }}>Clear context</Button></div> : null}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <WorkspaceMetric title="Total Sequences" value={sequences.length} icon={GitBranch} />
          <WorkspaceMetric title="Active" value={sequences.filter((item) => item.status === "ACTIVE").length} icon={CheckCircle2} tone="green" delay={0.04} />
          <WorkspaceMetric title="Paused" value={sequences.filter((item) => item.status === "PAUSED").length} icon={Pause} tone="amber" delay={0.08} />
          <WorkspaceMetric title="Workflow Steps" value={sequences.reduce((sum, item) => sum + (item.steps?.length || 0), 0)} icon={Layers3} tone="blue" delay={0.12} />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {contextualSequences.map((sequence) => (
            <div key={sequence.id} className="rounded-md border border-border bg-card p-5">
              <div className="flex items-start justify-between gap-3">
                <div><h2 className="font-semibold text-foreground">{sequence.sequenceName}</h2><p className="mt-1 text-sm text-muted-foreground">{sequence.targetType} · {(sequence.enrollments || []).filter((enrollment: any) => enrollment.status === "ACTIVE").length} active enrollments</p></div>
                <Badge variant="outline">{sequence.status}</Badge>
              </div>
              <div className="mt-4 space-y-2">{(sequence.steps || []).map((step: any, index: number) => <div key={index} className="rounded-md bg-background px-3 py-2 text-sm text-muted-foreground">{index + 1}. {step.type} · {step.title || step.subject || "Step"} {step.delayDays ? `· wait ${step.delayDays}d` : ""}</div>)}</div>
              {!hasRunnableSteps(sequence.steps || []) && <p className="mt-3 flex items-center gap-2 text-sm text-amber-700"><AlertCircle size={15} />Update unsupported steps or invalid delays before enrolling records.</p>}
              {canUpdateSequences && <div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" size="sm" onClick={() => { setForm(sequence); setOpen(true); }}>Edit</Button><Button variant="outline" size="sm" disabled={actionMutation.isPending || (sequence.status !== "ACTIVE" && !hasRunnableSteps(sequence.steps || []))} onClick={() => actionMutation.mutate({ id: sequence.id, status: sequence.status === "ACTIVE" ? "PAUSED" : "ACTIVE" })} aria-label={`${sequence.status === "ACTIVE" ? "Pause" : "Activate"} ${sequence.sequenceName}`} title={sequence.status === "ACTIVE" ? "Pause and cancel open follow-up tasks" : "Activate for new enrollments"}>{sequence.status === "ACTIVE" ? <Pause size={14} /> : <Play size={14} />}</Button>{sequence.status === "ACTIVE" && hasRunnableSteps(sequence.steps || []) ? <Button size="sm" onClick={() => { setEnrollSequence(sequence); setTargetSearch(""); setSelectedTargetId(targetContext?.type === sequence.targetType ? targetContext.id : ""); }} className="gap-2 bg-primary hover:bg-brand-active"><Play size={14} />Enroll {targetContext?.type === sequence.targetType ? targetContext.label : "record"}</Button> : null}</div>}
            </div>
          ))}
          {!contextualSequences.length && <div className="rounded-md border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground md:col-span-2"><TimerReset className="mx-auto mb-3 text-primary" />{targetContext ? `No ${targetContext.type.toLowerCase()} sequences are available for this record.` : "Create a sequence to automate your sales follow-up."}</div>}
        </div>
      </main>
      <Dialog open={open && (form.id ? canUpdateSequences : canCreateSequences)} onOpenChange={(nextOpen) => {
        if (!nextOpen || (form.id ? canUpdateSequences : canCreateSequences)) setOpen(nextOpen);
      }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{form.id ? "Edit Sequence" : "Create Sequence"}</DialogTitle>
            <DialogDescription>Configure a tenant-scoped sequence and the steps that run for its selected audience.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Sequence Name</Label><Input value={form.sequenceName} onChange={(e) => setForm((c: any) => ({ ...c, sequenceName: e.target.value }))} /></div>
            <div className="space-y-2"><Label>Target Type</Label><Select value={form.targetType} onValueChange={(value) => setForm((c: any) => ({ ...c, targetType: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["Lead", "Contact", "Deal"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-2"><Label>Status</Label><Select value={form.status} onValueChange={(value) => setForm((c: any) => ({ ...c, status: value }))}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["DRAFT", "ACTIVE", "PAUSED"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
            <div className="md:col-span-2 space-y-3">
              <div className="flex items-center justify-between"><Label>Steps</Label><Button type="button" variant="outline" size="sm" onClick={() => setForm((c: any) => ({ ...c, steps: [...(c.steps || []), { type: "task", title: "Follow up", delayDays: 1 }] }))}>Add Step</Button></div>
              {(form.steps || []).map((step: any, index: number) => (
                <div key={index} className="grid grid-cols-2 gap-2 rounded-lg border border-border p-3 md:grid-cols-4">
                  <Select value={step.type} onValueChange={(value) => setStep(index, "type", value)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["task", "call"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select>
                  <Input className="md:col-span-2" value={step.title || ""} onChange={(e) => setStep(index, "title", e.target.value)} placeholder="Step title" />
                  <div className="flex gap-1"><Input type="number" min={0} max={365} value={step.delayDays ?? 0} onChange={(e) => setStep(index, "delayDays", Number(e.target.value))} aria-label={`Delay days for step ${index + 1}`} /><Button type="button" variant="ghost" size="sm" disabled={form.steps.length === 1} onClick={() => setForm((current: any) => ({ ...current, steps: current.steps.filter((_: any, i: number) => i !== index) }))} aria-label={`Remove step ${index + 1}`}>Remove</Button></div>
                </div>
              ))}
            </div>
          </div>
          <DialogFooter><Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="bg-primary hover:bg-brand-active">{saveMutation.isPending ? "Saving..." : "Save Sequence"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={Boolean(enrollSequence)} onOpenChange={(nextOpen) => { if (!nextOpen) { setEnrollSequence(null); setSelectedTargetId(""); } }}>
        <DialogContent>
          <DialogHeader><DialogTitle>Enroll a {enrollSequence?.targetType?.toLowerCase() || "record"}</DialogTitle><DialogDescription>Follow-up tasks will be scheduled for this CRM record according to the sequence delays.</DialogDescription></DialogHeader>
          <div className="space-y-2"><Label>CRM record</Label>{targetContext && enrollSequence && targetContext.type === enrollSequence.targetType ? <p className="text-sm">{targetContext.label}</p> : <><Input value={targetSearch} onChange={(event) => setTargetSearch(event.target.value)} placeholder="Search by name or email" aria-label="Search CRM records" /><Select value={selectedTargetId} onValueChange={setSelectedTargetId}><SelectTrigger><SelectValue placeholder={enrollmentTargetsQuery.isLoading ? "Loading records..." : "Select record"} /></SelectTrigger><SelectContent>{(enrollmentTargetsQuery.data || []).map((record: any) => <SelectItem key={record.id} value={String(record.id)}>{targetLabel(record, enrollSequence?.targetType || "Lead")}</SelectItem>)}</SelectContent></Select></>}{enrollmentTargetsQuery.isError && !targetContext ? <p className="text-sm text-red-600">Could not load records. Close and try again.</p> : null}</div>
          <DialogFooter><Button variant="outline" onClick={() => setEnrollSequence(null)}>Cancel</Button><Button disabled={!selectedTargetId || startMutation.isPending} onClick={() => startMutation.mutate({ id: enrollSequence.id, type: enrollSequence.targetType, targetId: selectedTargetId })}>Schedule follow-ups</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
