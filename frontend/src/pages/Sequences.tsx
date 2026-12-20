// Ported from the Planora template (pages/Workflows.jsx). Keep in step with the
// template; sequences, enrollments and permissions come from the CRM.
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import Icon from "@/components/planora/tpl/Icon";
import { Card, Chip, CountUp, Empty, Field, Menu, Modal, PageHead, Ring, SearchInput, Segmented, Select, Toggle } from "@/components/planora/tpl/ui";
import { ago, cx, num, sum, uid } from "@/components/planora/tpl/format";
import { useNow } from "@/components/planora/tpl/hooks";
import { useToast } from "@/components/ui/use-toast";
import { createSequence, getSequences, startSequence, updateSequence } from "@/features/engagement/services/engagement-service";
import { getLeadById, getLeads } from "@/features/leads/services/leads-service";
import { getProjectById, getProjects } from "@/features/projects/services/projects-service";
import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import "./workflow-pages.css";

const emptySequence = { sequenceName: "", targetType: "Lead", status: "DRAFT", stopCondition: "manual", steps: [{ type: "task", title: "First follow-up", delayDays: 0 }] };

const TARGET_ICON: Record<string, string> = { Lead: "userPlus", Contact: "user", Deal: "briefcase" };
const STEP_ICON: Record<string, string> = { task: "note", call: "phone" };

/* Starting points for the CRM sequence form (they only pre-fill it). */
const TEMPLATES = [
  { id: "tp1", name: "New lead follow-up", blurb: "Call fast, recap, then try again before the lead goes cold.", targetType: "Lead", steps: [{ type: "call", title: "Intro call", delayDays: 0 }, { type: "task", title: "Send recap email", delayDays: 1 }, { type: "call", title: "Second attempt", delayDays: 3 }], tone: "accent" },
  { id: "tp2", name: "Proposal chase", blurb: "Walk the buyer through the proposal and keep it moving.", targetType: "Deal", steps: [{ type: "call", title: "Walk through proposal", delayDays: 1 }, { type: "task", title: "Send revised terms", delayDays: 4 }], tone: "green" },
  { id: "tp3", name: "Revive a quiet deal", blurb: "Nudge the owner when a deal stops moving.", targetType: "Deal", steps: [{ type: "task", title: "Check the next step", delayDays: 0 }, { type: "call", title: "Decision call", delayDays: 3 }], tone: "amber" },
  { id: "tp4", name: "Contact re-engagement", blurb: "Share something useful, then book a catch-up.", targetType: "Contact", steps: [{ type: "task", title: "Share a useful resource", delayDays: 0 }, { type: "call", title: "Catch-up call", delayDays: 7 }], tone: "pink" },
];

function isValidDelay(value: unknown) {
  if (value === "" || value === null || value === undefined) return false;
  const days = Number(value);
  return Number.isInteger(days) && days >= 0 && days <= 365;
}

/** The first problem with a sequence's steps, or null when every step can run. */
function stepsProblem(steps: Array<Record<string, unknown>> = []): string | null {
  if (!steps.length) return "Add at least one task or call step.";
  if (!steps.every((step) => ["task", "call"].includes(String(step.type).toLowerCase()) && Boolean(String(step.title || "").trim()))) {
    return "Add a title to every task or call step.";
  }
  if (!steps.every((step) => isValidDelay(step.delayDays))) return "Each delay must be a whole number of days from 0 to 365.";
  return null;
}

function hasRunnableSteps(steps: Array<Record<string, unknown>> = []) {
  return stepsProblem(steps) === null;
}

/** A labelled group for button rows: unlike Field's <label>, clicking the caption does not press the first button. */
function FieldGroup({ label, children }: { label: string; children: ReactNode }) {
  const id = useMemo(() => `fg-${uid()}`, []);
  return (
    <div className="field" role="group" aria-labelledby={id}>
      <span className="field-label" id={id}>{label}</span>
      {children}
    </div>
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

const triggerOf = (targetType: string) => ({ icon: TARGET_ICON[normalizeTargetType(targetType)] || "bolt", label: `${normalizeTargetType(targetType) || targetType || "Record"} enrolled` });
const stepsOf = (steps: any[] = []) => steps.map((step) => ({
  icon: STEP_ICON[String(step.type).toLowerCase()] || "bolt",
  label: `Day ${Number(step.delayDays) || 0} · ${step.title || step.subject || "Step"}`,
}));

/* ---------------- the trigger → steps row ---------------- */
function Flow({ trigger, steps, step = -1, compact = false, bare = false }: any) {
  const nodes = [{ ...trigger, kind: "trigger" }, ...steps.map((s: any) => ({ ...s, kind: "step" }))];
  return (
    <div className={cx("flow", compact && "compact", bare && "bare")}>
      {nodes.map((n: any, i: number) => (
        <div key={`${n.label}-${i}`} className="flow-seg" style={{ "--i": i }}>
          {i > 0 ? (
            <i className={cx("flow-link", step >= i && "lit")}>
              <b />
            </i>
          ) : null}
          <div className={cx("flow-node", n.kind, step > i && "done", step === i && "active")}>
            <span className="flow-ic">
              <Icon name={step > i ? "check" : n.icon} size={compact ? 15 : 17} stroke={step > i ? 2.6 : 1.9} />
            </span>
            {bare ? null : <small>{n.label}</small>}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ---------------- one sequence card ---------------- */
function WorkflowCard({ w, d, k, canUpdate, busy, onToggle, onEdit, onEnroll, enrollLabel }: any) {
  const now = useNow(30000);
  const enrollments: any[] = w.enrollments || [];
  const active = enrollments.filter((e) => e.status === "ACTIVE").length;
  const completed = enrollments.filter((e) => String(e.status).toUpperCase() === "COMPLETED").length;
  const rate = enrollments.length ? (completed / enrollments.length) * 100 : 0;
  const last = enrollments.reduce((latest, e) => Math.max(latest, new Date(e.startedAt || e.createdAt || 0).getTime() || 0), 0);
  const enabled = w.status === "ACTIVE";
  const runnable = hasRunnableSteps(w.steps || []);
  const canToggle = canUpdate && !busy && (enabled || runnable);

  return (
    <Card className={cx("wf", !enabled && "off")} d={d} k={k}>
      <header className="wf-head rv" style={{ "--i": 0 }}>
        <span className="wf-ic">
          <Icon name={triggerOf(w.targetType).icon} size={19} />
        </span>
        <div className="wf-title">
          <h4>{w.sequenceName}</h4>
          <span className="wf-sub">
            <Chip tone="muted" className="sm">
              {normalizeTargetType(w.targetType) || w.targetType}
            </Chip>
            <Chip tone={enabled ? "green" : w.status === "PAUSED" ? "amber" : "muted"} className="sm">
              {w.status}
            </Chip>
            <span>{last ? `Last enrolled ${ago(last, now).toLowerCase()}` : `${active} active enrollments`}</span>
          </span>
        </div>
        {canUpdate ? (
          <span className={cx(!canToggle && "wf-locked")} title={enabled ? "Pause and cancel open follow-up tasks" : "Activate for new enrollments"}>
            <Toggle on={enabled} onChange={() => canToggle && onToggle(w)} label={`${enabled ? "Pause" : "Activate"} ${w.sequenceName}`} />
          </span>
        ) : null}
        {canUpdate ? (
          <Menu
            items={[
              { label: "Edit", icon: "edit", run: () => onEdit(w) },
              ...(enabled && runnable ? [{ label: enrollLabel, icon: "play", run: () => onEnroll(w) }] : []),
              "divider",
              { label: enabled ? "Pause" : "Activate", icon: enabled ? "pause" : "play", run: () => canToggle && onToggle(w) },
            ]}
          />
        ) : null}
      </header>

      <div className="rv" style={{ "--i": 1 }}>
        <Flow trigger={triggerOf(w.targetType)} steps={stepsOf(w.steps)} />
      </div>

      {!runnable ? (
        <p className="wf-warn rv" style={{ "--i": 2 }}>
          <Icon name="info" size={14} /> Update unsupported steps or invalid delays before enrolling records.
        </p>
      ) : null}

      <footer className="wf-foot rv" style={{ "--i": 2 }}>
        <span className="wf-stat">
          <b>
            <CountUp value={active} duration={900} />
          </b>
          active
        </span>
        <span className="wf-rate">
          <Ring value={rate / 100} size={30} stroke={4} color={rate >= 50 ? "var(--green)" : "var(--amber)"} />
          <b>{Math.round(rate)}%</b> completed
        </span>
        {canUpdate && enabled && runnable ? (
          <button type="button" className="btn sm outline" onClick={() => onEnroll(w)}>
            <Icon name="play" size={14} />
            {enrollLabel}
          </button>
        ) : null}
      </footer>
    </Card>
  );
}

/* ---------------- builder dialog ---------------- */
function Builder({ open, onClose, init, saving, onSave }: any) {
  const [name, setName] = useState(init?.sequenceName ?? "");
  const [targetType, setTargetType] = useState(normalizeTargetType(init?.targetType) || "Lead");
  const [status, setStatus] = useState(init?.status ?? "DRAFT");
  const [steps, setSteps] = useState<any[]>(() => (init?.steps?.length ? init.steps : emptySequence.steps).map((s: any) => ({ ...s, key: uid() })));
  const [tried, setTried] = useState(false);
  const snapshot = (n: string, t: string, st: string, list: any[]) => JSON.stringify([n, t, st, list.map(({ key: _key, ...rest }) => rest)]);
  const [initialSnapshot] = useState(() => snapshot(name, targetType, status, steps));
  const problem = stepsProblem(steps);

  // Escape, a backdrop click or Cancel asks before throwing away a half-built sequence.
  const requestClose = async () => {
    if (saving) return;
    if (snapshot(name, targetType, status, steps) !== initialSnapshot
      && !(await confirmDialog("Discard the changes to this sequence?", { title: "Discard unsaved changes?", confirmLabel: "Discard", cancelLabel: "Keep editing" }))) return;
    onClose();
  };

  const setStep = (key: string, field: string, value: any) => setSteps((list) => list.map((s) => (s.key === key ? { ...s, [field]: value } : s)));
  const save = () => {
    if (!name.trim() || problem) {
      setTried(true);
      return;
    }
    onSave({ ...(init || emptySequence), sequenceName: name, targetType, status, steps: steps.map(({ key: _key, ...rest }) => rest) });
  };

  return (
    <Modal
      open={open}
      onClose={() => void requestClose()}
      title={init?.id ? "Edit sequence" : init?.sequenceName ? "Customise template" : "Create sequence"}
      sub="Configure a tenant-scoped sequence and the steps that run for its selected audience."
      icon="workflow"
      width={660}
      className="wf-builder"
      footer={
        <>
          <span className="grow" />
          <button type="button" className="btn ghost" onClick={() => void requestClose()}>
            Cancel
          </button>
          <button type="button" className="btn accent" onClick={save} disabled={saving}>
            <Icon name="check" size={16} stroke={2.2} /> {saving ? "Saving…" : "Save sequence"}
          </button>
        </>
      }
    >
      <div className="form">
        <Field label="Sequence name" hint={tried && !name.trim() ? "Enter a sequence name." : null}>
          <input className={cx("input", tried && !name.trim() && "invalid")} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. New lead follow-up" autoFocus />
        </Field>
        <FieldGroup label="Who gets enrolled">
          <div className="wb-triggers">
            {["Lead", "Contact", "Deal"].map((type, i) => (
              <button key={type} type="button" className={cx("wb-trigger", targetType === type && "on")} onClick={() => setTargetType(type)} style={{ "--i": i }} aria-pressed={targetType === type}>
                <span>
                  <Icon name={TARGET_ICON[type]} size={17} />
                </span>
                {type}
              </button>
            ))}
          </div>
        </FieldGroup>
        <FieldGroup label="Status">
          <Segmented size="sm" items={[{ value: "DRAFT", label: "Draft" }, { value: "ACTIVE", label: "Active" }, { value: "PAUSED", label: "Paused" }]} value={status} onChange={setStatus} label="Sequence status" />
        </FieldGroup>
        <FieldGroup label={`Then do this (${steps.length})`}>
          <ol className="wb-steps wb-steps-edit">
            {steps.map((s, i) => (
              <li key={s.key} style={{ "--i": i }}>
                <em>{i + 1}</em>
                <select className="input wb-type" value={s.type} onChange={(e) => setStep(s.key, "type", e.target.value)} aria-label={`Type of step ${i + 1}`}>
                  <option value="task">Task</option>
                  <option value="call">Call</option>
                </select>
                <input className={cx("input", tried && !String(s.title || "").trim() && "invalid")} value={s.title || ""} onChange={(e) => setStep(s.key, "title", e.target.value)} placeholder="Step title" aria-label={`Title of step ${i + 1}`} />
                <label className="wb-delay">
                  <span>Day</span>
                  <input className={cx("input", tried && !isValidDelay(s.delayDays) && "invalid")} type="number" min={0} max={365} value={s.delayDays ?? ""} onChange={(e) => setStep(s.key, "delayDays", e.target.value === "" ? "" : Number(e.target.value))} aria-label={`Delay days for step ${i + 1}`} />
                </label>
                <button type="button" disabled={steps.length === 1} onClick={() => setSteps((l) => l.filter((x) => x.key !== s.key))} aria-label={`Remove step ${i + 1}`}>
                  <Icon name="close" size={14} stroke={2.2} />
                </button>
              </li>
            ))}
          </ol>
          {tried && problem ? <small className="field-hint" role="alert">{problem}</small> : null}
          <div className="wb-add">
            <button type="button" onClick={() => setSteps((l) => [...l, { type: "task", title: "Follow up", delayDays: 1, key: uid() }])}>
              <Icon name="plus" size={13} stroke={2.6} /> Task step
            </button>
            <button type="button" onClick={() => setSteps((l) => [...l, { type: "call", title: "Follow-up call", delayDays: 1, key: uid() }])}>
              <Icon name="plus" size={13} stroke={2.6} /> Call step
            </button>
          </div>
        </FieldGroup>
        <div className="wb-preview">
          <span className="eyebrow">Preview</span>
          <Flow trigger={triggerOf(targetType)} steps={stepsOf(steps)} compact />
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================
   Page
   ============================================================ */
export default function SequencesPage() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const canCreateSequences = useCanPerformAction("sequences", "create");
  const canUpdateSequences = useCanPerformAction("sequences", "update");
  const [cat, setCat] = useState("All");
  const [statusFilter, setStatusFilter] = useState("all");
  const [q, setQ] = useState("");
  const [builder, setBuilder] = useState<{ key: string; open: boolean; init: any } | null>(null);
  const [targetContext, setTargetContext] = useState<{ type: string; id: string; label: string } | null>(null);
  const [enrollSequence, setEnrollSequence] = useState<any>(null);
  const [selectedTargetId, setSelectedTargetId] = useState("");
  const [targetSearch, setTargetSearch] = useState("");
  const [debouncedTargetSearch, setDebouncedTargetSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedTargetSearch(targetSearch.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [targetSearch]);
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
    queryKey: ["sequences", "enrollment-targets", enrollSequence?.targetType, debouncedTargetSearch],
    queryFn: async () => {
      if (enrollSequence?.targetType === "Deal") return getProjects({ limit: 100, search: debouncedTargetSearch, sortBy: "updatedAt", sortOrder: "desc" });
      if (enrollSequence?.targetType === "Contact") {
        const response = await api.get("/contacts", { params: { limit: 100, search: debouncedTargetSearch } });
        return extractApiArray<Record<string, unknown>>(response.data);
      }
      return getLeads({ limit: 100, search: debouncedTargetSearch });
    },
    enabled: Boolean(enrollSequence && !targetContext),
  });

  const openBuilder = (init: any = null) => {
    if (init?.id ? !canUpdateSequences : !canCreateSequences) return;
    setBuilder({ key: uid(), open: true, init });
  };
  const closeBuilder = () => {
    setBuilder((b) => (b ? { ...b, open: false } : b));
    window.setTimeout(() => setBuilder((b) => (b && !b.open ? null : b)), 280);
  };

  /* The top bar's "New Sequence" action. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateSequences) {
        toast({ title: "Access denied", description: "You do not have permission to create sequences.", variant: "destructive" });
        return;
      }
      setBuilder({ key: uid(), open: true, init: null });
    };
    window.addEventListener("zodo:sequences-create", onCreate);
    return () => window.removeEventListener("zodo:sequences-create", onCreate);
  }, [canCreateSequences, toast]);

  const saveMutation = useMutation({
    mutationFn: (form: any) => {
      if (!String(form.sequenceName || "").trim()) throw new Error("Enter a sequence name.");
      const problem = stepsProblem(form.steps);
      if (problem) throw new Error(problem);
      return form.id ? updateSequence(form.id, form) : createSequence(form);
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["sequences"] }); closeBuilder(); toast({ title: "Sequence saved" }); },
    onError: (error: any) => toast({ title: "Sequence save failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  const actionMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: "ACTIVE" | "PAUSED" }) => updateSequence(id, { status }),
    onSuccess: (_data, variables) => { queryClient.invalidateQueries({ queryKey: ["sequences"] }); toast({ title: variables.status === "PAUSED" ? "Sequence paused" : "Sequence activated" }); },
    onError: (error: any) => toast({ title: "Sequence action failed", description: error?.response?.data?.message || error?.message, variant: "destructive" }),
  });
  // Pausing cancels open follow-up tasks, so it needs a confirmation; activating does not.
  const toggleSequence = async (sequence: any) => {
    const pausing = sequence.status === "ACTIVE";
    if (pausing && !(await confirmDialog(`Pause "${sequence.sequenceName}"? Its open follow-up tasks will be cancelled.`, { title: "Pause sequence?", confirmLabel: "Pause and cancel tasks", cancelLabel: "Keep running" }))) return;
    actionMutation.mutate({ id: sequence.id, status: pausing ? "PAUSED" : "ACTIVE" });
  };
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

  const workflows = useMemo(() => sequencesQuery.data || [], [sequencesQuery.data]);
  const contextual = useMemo(
    () => (targetContext ? workflows.filter((sequence) => normalizeTargetType(sequence.targetType) === targetContext.type) : workflows),
    [workflows, targetContext],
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

  const clearContext = () => {
    setTargetContext(null);
    const next = new URLSearchParams(searchParams);
    ["targetType", "targetId", "contactId"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  };

  const categoryOf = (w: any) => normalizeTargetType(w.targetType) || String(w.targetType || "Other");
  const cats = ["All", ...new Set(contextual.map(categoryOf))];
  const term = q.trim().toLowerCase();
  const shown = contextual
    .filter((w) => cat === "All" || categoryOf(w) === cat)
    .filter((w) => statusFilter === "all" || w.status === statusFilter)
    .filter((w) => !term || String(w.sequenceName || "").toLowerCase().includes(term) || (w.steps || []).some((s: any) => String(s.title || "").toLowerCase().includes(term)));

  const active = workflows.filter((w) => w.status === "ACTIVE").length;
  const paused = workflows.filter((w) => w.status === "PAUSED").length;
  const drafts = workflows.filter((w) => w.status === "DRAFT").length;
  const allEnrollments = workflows.flatMap((w) => w.enrollments || []);
  const activeEnrollments = allEnrollments.filter((e: any) => e.status === "ACTIVE").length;
  const totalSteps = sum(workflows.map((w) => w.steps?.length || 0));
  const completedRate = allEnrollments.length ? (allEnrollments.filter((e: any) => String(e.status).toUpperCase() === "COMPLETED").length / allEnrollments.length) * 100 : 0;

  const startEnroll = (sequence: any) => {
    setEnrollSequence(sequence);
    setTargetSearch("");
    setSelectedTargetId(targetContext?.type === sequence.targetType ? targetContext.id : "");
  };
  const enrollLabelFor = (sequence: any) => `Enroll ${targetContext?.type === sequence.targetType ? targetContext.label : "record"}`;
  const enrollFixed = Boolean(targetContext && enrollSequence && targetContext.type === enrollSequence.targetType);

  return (
    <div className="pl-tpl">
      <div className="wf-page">
        <PageHead eyebrow="Automation" title="Sales Sequences" sub="Put follow-up on autopilot — every enrolled record gets its calls and tasks on schedule.">
          {canCreateSequences ? (
            <button type="button" className="btn outline" onClick={() => document.getElementById("wf-templates")?.scrollIntoView({ behavior: "smooth", block: "center" })}>
              <Icon name="layers" size={17} /> Templates
            </button>
          ) : null}
          {canCreateSequences ? (
            <button type="button" className="btn accent" onClick={() => openBuilder()}>
              <Icon name="plus" size={17} stroke={2.4} /> New sequence
            </button>
          ) : null}
        </PageHead>

        {targetContext ? (
          <div className="wf-notice" role="status">
            <Icon name="info" size={17} />
            <span>
              Starting a sequence for <strong>{targetContext.label}</strong> ({targetContext.type}).
            </span>
            <button type="button" className="btn outline sm" onClick={clearContext}>
              Clear context
            </button>
          </div>
        ) : null}

        <section className="wf-kpis">
          <Card className="wk" d={80}>
            <span className="wk-ic rv" style={{ "--i": 0 }}>
              <Icon name="bolt" size={18} />
            </span>
            <small className="rv" style={{ "--i": 1 }}>
              Active sequences
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              <CountUp value={active} /> <em>/ {workflows.length}</em>
            </strong>
          </Card>
          <Card className="wk" d={160}>
            <span className="wk-ic green rv" style={{ "--i": 0 }}>
              <Icon name="users" size={18} />
            </span>
            <small className="rv" style={{ "--i": 1 }}>
              Active enrollments
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              <CountUp value={activeEnrollments} />
            </strong>
          </Card>
          <Card className="wk" d={240}>
            <span className="wk-ic amber rv" style={{ "--i": 0 }}>
              <Icon name="layers" size={18} />
            </span>
            <small className="rv" style={{ "--i": 1 }}>
              Workflow steps
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              <CountUp value={totalSteps} format={(n: number) => num(Math.round(n))} /> <em>· {paused} paused</em>
            </strong>
          </Card>
          <Card className="wk wk-ring" d={320}>
            <div>
              <small className="rv" style={{ "--i": 0 }}>
                Enrollments completed
              </small>
              <strong className="rv" style={{ "--i": 1 }}>
                <CountUp value={completedRate} format={(n: number) => `${n.toFixed(1)}%`} />
              </strong>
            </div>
            <Ring value={completedRate / 100} size={64} stroke={8} color="var(--green)">
              <Icon name="checkCircle" size={20} style={{ color: "var(--green)" }} />
            </Ring>
          </Card>
        </section>

        {canCreateSequences ? (
          <Card className="wf-templates" d={400} id="wf-templates">
            <header className="card-head rv">
              <div>
                <h3>Start from a template</h3>
                <p>Common follow-up cadences you can adjust before saving</p>
              </div>
              <span className="chip accent">
                <Icon name="bolt" size={13} /> {workflows.length} sequence{workflows.length === 1 ? "" : "s"}
              </span>
            </header>
            <div className="tpl-grid">
              {TEMPLATES.map((tp, i) => (
                <button key={tp.id} type="button" className={cx("tpl", tp.tone)} onClick={() => openBuilder({ sequenceName: tp.name, targetType: tp.targetType, status: "DRAFT", stopCondition: "manual", steps: tp.steps })} style={{ "--i": i }}>
                  <Flow trigger={triggerOf(tp.targetType)} steps={stepsOf(tp.steps)} compact bare />
                  <strong>{tp.name}</strong>
                  <small>{tp.blurb}</small>
                  <span className="tpl-go">
                    Use template <Icon name="arrowRight" size={14} />
                  </span>
                </button>
              ))}
            </div>
          </Card>
        ) : null}

        <div className="toolbar wf-toolbar rv" style={{ "--i": 0 }}>
          <Segmented items={cats.map((c) => ({ value: c, label: c, count: c === "All" ? contextual.length : contextual.filter((w) => categoryOf(w) === c).length }))} value={cats.includes(cat) ? cat : "All"} onChange={setCat} label="Target type" />
          <Select
            value={statusFilter}
            onChange={setStatusFilter}
            icon="filter"
            label="Filter by status"
            options={[
              { value: "all", label: "All statuses" },
              { value: "ACTIVE", label: `Active (${active})` },
              { value: "PAUSED", label: `Paused (${paused})` },
              { value: "DRAFT", label: `Draft (${drafts})` },
            ]}
          />
          <span className="grow" />
          <SearchInput value={q} onChange={setQ} placeholder="Search sequences…" />
        </div>

        {sequencesQuery.isError ? (
          <Card className="wf-empty" d={480}>
            <div role="alert">
              <Empty icon="info" title="Sequences could not be loaded" body="Check your connection and try again." action={<button type="button" className="btn accent sm" onClick={() => void sequencesQuery.refetch()}>Retry</button>} />
            </div>
          </Card>
        ) : shown.length ? (
          <div className="wf-grid">
            {shown.map((w, i) => (
              <WorkflowCard
                key={w.id}
                w={w}
                d={480 + i * 80}
                k={i}
                canUpdate={canUpdateSequences}
                busy={actionMutation.isPending}
                onToggle={toggleSequence}
                onEdit={(sequence: any) => openBuilder(sequence)}
                onEnroll={startEnroll}
                enrollLabel={enrollLabelFor(w)}
              />
            ))}
          </div>
        ) : (
          <Card className="wf-empty" d={480}>
            <Empty
              icon="workflow"
              title={sequencesQuery.isLoading ? "Loading sequences…" : contextual.length ? "No sequences match" : "No sequences yet"}
              body={sequencesQuery.isLoading ? undefined : contextual.length
                ? "Try another target type, status or search term."
                : targetContext ? `No ${targetContext.type.toLowerCase()} sequences are available for this record.` : "Create a sequence to automate your sales follow-up."}
              action={sequencesQuery.isLoading ? null : contextual.length ? (
                <button type="button" className="btn accent sm" onClick={() => { setQ(""); setCat("All"); setStatusFilter("all"); }}>
                  Clear filters
                </button>
              ) : canCreateSequences ? (
                <button type="button" className="btn accent sm" onClick={() => openBuilder()}>
                  New sequence
                </button>
              ) : null}
            />
          </Card>
        )}

        {builder ? <Builder key={builder.key} open={builder.open} onClose={closeBuilder} init={builder.init} saving={saveMutation.isPending} onSave={(form: any) => saveMutation.mutate(form)} /> : null}

        {enrollSequence ? (
          <Modal
            open={Boolean(enrollSequence)}
            onClose={() => { setEnrollSequence(null); setSelectedTargetId(""); }}
            title={`Enroll a ${enrollSequence?.targetType?.toLowerCase() || "record"}`}
            sub="Follow-up tasks will be scheduled for this CRM record according to the sequence delays."
            icon="play"
            footer={
              <>
                <span className="grow" />
                <button type="button" className="btn ghost" onClick={() => setEnrollSequence(null)}>
                  Cancel
                </button>
                <button type="button" className="btn accent" disabled={!selectedTargetId || startMutation.isPending} onClick={() => startMutation.mutate({ id: enrollSequence.id, type: enrollSequence.targetType, targetId: selectedTargetId })}>
                  <Icon name="check" size={16} stroke={2.2} /> Schedule follow-ups
                </button>
              </>
            }
          >
            <div className="form">
              <Field label="CRM record">
                {enrollFixed ? (
                  <p className="wf-record">{targetContext!.label}</p>
                ) : (
                  <>
                    <input className="input" value={targetSearch} onChange={(event) => setTargetSearch(event.target.value)} placeholder="Search by name or email" aria-label="Search CRM records" />
                    <select className="input" value={selectedTargetId} onChange={(event) => setSelectedTargetId(event.target.value)} aria-label="Select record">
                      <option value="">{enrollmentTargetsQuery.isLoading ? "Loading records…" : "Select record"}</option>
                      {(enrollmentTargetsQuery.data || []).map((record: any) => (
                        <option key={record.id} value={String(record.id)}>
                          {targetLabel(record, enrollSequence?.targetType || "Lead")}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </Field>
              {enrollmentTargetsQuery.isError && !targetContext ? <p className="wf-error">Could not load records. Close and try again.</p> : null}
            </div>
          </Modal>
        ) : null}
      </div>
    </div>
  );
}
