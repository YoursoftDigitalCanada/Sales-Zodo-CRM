// Ported from the Planora template (pages/Workflows.jsx). Keep in step with the
// template; rules, reminders, runs and the admin repair queue come from the CRM.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import Icon from "@/components/planora/tpl/Icon";
import { Card, Chip, CountUp, Empty, Field, Modal, PageHead, Ring, SearchInput, Segmented, Toggle } from "@/components/planora/tpl/ui";
import { ago, cx, num } from "@/components/planora/tpl/format";
import { useNow } from "@/components/planora/tpl/hooks";
import {
  AutomationRecord,
  AutomationReviewKey,
  AutomationReviewResolution,
  FailedAutomationEvent,
  cancelAutomationReminder,
  disableAutomationRule,
  enableAutomationRule,
  getAutomationReminders,
  getAutomationReviewKeys,
  getAutomationRules,
  getAutomationRuns,
  getFailedAutomationEvents,
  resolveAutomationReviewKey,
  retryFailedAutomationEvent,
  retryAutomationRun,
  seedAutomationDefaults,
} from "@/features/automation";
import { getStoredEmployee, isStoredEmployeeAdmin } from "@/features/auth/lib/auth-storage";
import { resolveNotificationTarget } from "@/features/notifications/utils/notification-navigation";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import "./workflow-pages.css";

type Tab = "overview" | "rules" | "reminders" | "runs" | "defaults" | "repair";

const STATUS_TONE: Record<string, string> = { SUCCESS: "green", SENT: "green", FAILED: "red", SKIPPED: "muted", CANCELLED: "muted" };

function StatusChip({ status }: { status: string }) {
  const value = String(status || "").toUpperCase() || "ACTIVE";
  return <Chip tone={STATUS_TONE[value] || "accent"} className="sm">{value}</Chip>;
}

const dateTime = (value: unknown) => (value ? new Date(String(value)).toLocaleString() : "-");

/** Icon for an automation action/trigger label. */
function actionIcon(label: string) {
  const text = label.toLowerCase();
  if (text.includes("email") || text.includes("mail")) return "mail";
  if (text.includes("task")) return "note";
  if (text.includes("notif") || text.includes("remind")) return "bell";
  if (text.includes("sms") || text.includes("whatsapp") || text.includes("chat")) return "chat";
  if (text.includes("webhook")) return "link";
  if (text.includes("invoice") || text.includes("payment")) return "receipt";
  if (text.includes("document") || text.includes("file")) return "file";
  if (text.includes("tag")) return "tag";
  if (text.includes("assign")) return "userPlus";
  return "bolt";
}

const humanize = (value: unknown) => String(value || "").replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();

function ruleSteps(rule: AutomationRecord) {
  const actions = Array.isArray(rule.actions) ? rule.actions : [];
  return actions.map((item: any) => {
    const label = humanize(typeof item === "string" ? item : item?.type || item?.action || item?.actionType || item?.name || "Action");
    return { icon: actionIcon(label), label };
  });
}

function automationTarget(row: AutomationRecord) {
  const entityType = String(row.entityType || "").toLowerCase();
  const entityId = String(row.entityId || "");
  const metadata = {
    invoiceId: entityType === "invoice" ? entityId : row.input?.invoiceId,
    projectId: entityType === "deal" || entityType === "project" ? entityId : row.input?.dealId || row.input?.projectId,
    leadId: entityType === "lead" ? entityId : row.input?.leadId,
    clientId: entityType === "customer" || entityType === "client" ? entityId : row.input?.clientId || row.input?.customerId,
    proposalId: entityType === "proposal" ? entityId : row.input?.proposalId,
    quoteId: entityType === "quote" ? entityId : row.input?.quoteId,
    contractId: entityType === "contract" ? entityId : row.input?.contractId,
    taskId: entityType === "task" ? entityId : row.input?.taskId,
    expenseId: entityType === "expense" ? entityId : row.input?.expenseId,
    documentId: entityType === "document" || entityType === "file" ? entityId : row.input?.documentId || row.output?.documentId,
  };
  return resolveNotificationTarget({ actionUrl: row.actionUrl, link: row.link, metadata });
}

function actionSummary(row: AutomationRecord) {
  const actions = Array.isArray(row.output?.actions) ? row.output.actions : [];
  const sideEffects = Array.isArray(row.output?.sideEffects) ? row.output.sideEffects : [];
  const planned = Array.isArray(row.plannedActions) ? row.plannedActions : [];
  const values = [...actions, ...sideEffects, ...planned.map((item: any) => item.action || item)].filter(Boolean);
  if (values.length) return values.slice(0, 3).join(", ") + (values.length > 3 ? ` +${values.length - 3}` : "");
  return row.output?.reason || row.input?.actionType || "-";
}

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

/* ---------------- one rule card ---------------- */
function WorkflowCard({ w, runs, d, k, canUpdate, onToggle }: any) {
  const now = useNow(30000);
  const mine = runs.filter((run: AutomationRecord) => run.ruleId === w.id || run.automationRuleId === w.id);
  const ok = mine.filter((run: AutomationRecord) => ["SUCCESS", "SENT"].includes(String(run.status || "").toUpperCase())).length;
  const success = mine.length ? Math.round((ok / mine.length) * 100) : null;
  const last = mine.reduce((latest: number, run: AutomationRecord) => Math.max(latest, new Date(run.createdAt || 0).getTime() || 0), 0);
  const trigger = { icon: actionIcon(String(w.triggerType || "")), label: humanize(w.triggerType) || "Trigger" };

  return (
    <Card className={cx("wf", !w.isActive && "off")} d={d} k={k}>
      <header className="wf-head rv" style={{ "--i": 0 }}>
        <span className="wf-ic">
          <Icon name={trigger.icon} size={19} />
        </span>
        <div className="wf-title">
          <h4>{w.name}</h4>
          <span className="wf-sub">
            <Chip tone="muted" className="sm wf-mono">
              {w.triggerType}
            </Chip>
            <span>{last ? `Last run ${ago(last, now).toLowerCase()}` : `Priority ${w.priority ?? "-"}`}</span>
          </span>
        </div>
        {canUpdate ? <Toggle on={Boolean(w.isActive)} onChange={() => onToggle(w)} label={`${w.isActive ? "Disable" : "Enable"} ${w.name}`} /> : <StatusChip status={w.isActive ? "ACTIVE" : "DISABLED"} />}
      </header>

      <div className="rv" style={{ "--i": 1 }}>
        <Flow trigger={trigger} steps={ruleSteps(w)} />
      </div>
      {w.description ? (
        <p className="wf-desc rv" style={{ "--i": 2 }}>
          {w.description}
        </p>
      ) : null}

      <footer className="wf-foot rv" style={{ "--i": 2 }}>
        <span className="wf-stat">
          <b>
            <CountUp value={mine.length} duration={900} />
          </b>
          recent runs
        </span>
        <span className="wf-rate">
          <Ring value={(success ?? 0) / 100} size={30} stroke={4} color={success != null && success >= 97 ? "var(--green)" : "var(--amber)"} />
          <b>{success != null ? `${success}%` : "—"}</b> success
        </span>
        <span className="wf-stat">
          <b>{Array.isArray(w.actions) ? w.actions.length : 0}</b> actions · priority {w.priority ?? "-"}
        </span>
      </footer>
    </Card>
  );
}

function TableCard({ title, sub, head, columns, children, empty, d = 0 }: any) {
  return (
    <Card className="wf-table-card" d={d}>
      {title ? (
        <header className="card-head rv">
          <div>
            <h3>{title}</h3>
            {sub ? <p>{sub}</p> : null}
          </div>
          {head ? <div className="card-actions">{head}</div> : null}
        </header>
      ) : null}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              {columns.map((column: string) => (
                <th key={column}>{column}</th>
              ))}
            </tr>
          </thead>
          <tbody>{children}</tbody>
        </table>
      </div>
      {empty}
    </Card>
  );
}

function RunsTable({ title, sub, rows, onOpen, onRetry, canRetry, loading, hasError, d }: { title?: string; sub?: string; rows: AutomationRecord[]; onOpen: (target: string) => void; onRetry: (id: string) => void; canRetry: boolean; loading: boolean; hasError: boolean; d?: number }) {
  return (
    <TableCard
      title={title}
      sub={sub}
      d={d}
      columns={["Created", "Trigger", "Entity", "Status", "Side effects", "Error", "Actions"]}
      empty={!loading && !hasError && rows.length === 0 ? <Empty icon="bolt" title="No automation runs." body="Runs appear here as rules fire." /> : null}
    >
      {rows.map((run, i) => {
        const target = automationTarget(run);
        const canRepairRun = canRetry && String(run.status || "").toUpperCase() === "FAILED" && Boolean(run.input?.idempotencyKey);
        return (
          <tr key={run.id} style={{ "--i": i }}>
            <td>{dateTime(run.createdAt)}</td>
            <td className="wf-mono">{run.triggerType}</td>
            <td>{run.entityType} · {run.entityId}</td>
            <td><StatusChip status={run.status} /></td>
            <td className="wf-meta">{actionSummary(run)}</td>
            <td className="wf-err">{run.error || "-"}</td>
            <td>
              <div className="wf-row-actions">
                {target ? <button type="button" className="btn ghost sm" onClick={() => onOpen(target)}>Open</button> : null}
                {canRepairRun ? <button type="button" className="btn outline sm" onClick={() => onRetry(run.id)}>Retry</button> : null}
                {!target && !canRepairRun ? "-" : null}
              </div>
            </td>
          </tr>
        );
      })}
    </TableCard>
  );
}

/* ============================================================
   Page
   ============================================================ */
export default function AutomationPage() {
  const navigate = useNavigate();
  const canUpdate = useCanPerformAction("automation", "update");
  const canRun = useHasPermission("automation.run");
  const isAdmin = isStoredEmployeeAdmin(getStoredEmployee());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [rules, setRules] = useState<AutomationRecord[]>([]);
  const [runs, setRuns] = useState<AutomationRecord[]>([]);
  const [reminders, setReminders] = useState<AutomationRecord[]>([]);
  const [tab, setTab] = useState<Tab>("rules");
  const [q, setQ] = useState("");

  const load = async () => {
    try {
      setLoading(true);
      setLoadError("");
      const [ruleRows, runRows, reminderRows] = await Promise.all([
        getAutomationRules(),
        getAutomationRuns({ limit: 100 }),
        getAutomationReminders({ limit: 200 }),
      ]);
      setRules(ruleRows);
      setRuns(runRows);
      setReminders(reminderRows);
    } catch (error: any) {
      const message = error?.response?.data?.message || "Failed to load automation";
      setLoadError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  /* The top bar's "New Workflow" action. Workflows are added from the default templates,
     so open that section and bring its install button into view. */
  useEffect(() => {
    const onCreate = () => {
      if (!canRun) {
        toast.error("Access denied", { description: "You do not have permission to add automation workflows." });
        return;
      }
      setTab("defaults");
      window.setTimeout(() => {
        const card = document.getElementById("wf-templates");
        card?.scrollIntoView({ behavior: "smooth", block: "center" });
        card?.querySelector<HTMLButtonElement>("button.btn.accent")?.focus();
      }, 60);
    };
    window.addEventListener("zodo:automation-create", onCreate);
    return () => window.removeEventListener("zodo:automation-create", onCreate);
  }, [canRun]);

  const stats = useMemo(() => {
    const ok = runs.filter((run) => ["SUCCESS", "SENT"].includes(String(run.status || "").toUpperCase())).length;
    return {
      activeRules: rules.filter((rule) => rule.isActive).length,
      scheduled: reminders.filter((reminder) => ["SCHEDULED", "PENDING", "PROCESSING"].includes(String(reminder.status || "").toUpperCase())).length,
      failedRuns: runs.filter((run) => run.status === "FAILED").length,
      recentRuns: runs.length,
      rate: runs.length ? (ok / runs.length) * 100 : 0,
    };
  }, [rules, reminders, runs]);

  const seedDefaults = async () => {
    try {
      const result = await seedAutomationDefaults();
      toast.success(`Default rules ready${result?.created ? `: ${result.created} added` : ""}`);
      load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to seed defaults");
    }
  };

  const toggleRule = async (rule: AutomationRecord) => {
    try {
      if (rule.isActive) await disableAutomationRule(rule.id);
      else await enableAutomationRule(rule.id);
      toast.success(`${rule.name} ${rule.isActive ? "disabled" : "enabled"}`);
      load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to update rule");
    }
  };

  const cancelReminder = async (id: string) => {
    try {
      await cancelAutomationReminder(id);
      toast.success("Reminder cancelled");
      load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to cancel reminder");
    }
  };

  const retryRun = async (id: string) => {
    try {
      await retryAutomationRun(id);
      toast.success("Automation retry started");
      load();
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Failed to retry automation run");
    }
  };

  const term = q.trim().toLowerCase();
  const matches = (row: AutomationRecord, fields: unknown[]) => !term || fields.some((field) => String(field ?? "").toLowerCase().includes(term));
  const shownRules = rules.filter((rule) => matches(rule, [rule.name, rule.description, rule.triggerType]));
  const shownRuns = runs.filter((run) => matches(run, [run.triggerType, run.entityType, run.entityId, run.status, run.error]));
  const shownReminders = reminders.filter((reminder) => matches(reminder, [reminder.reminderType, reminder.entityType, reminder.entityId, reminder.channel, reminder.status]));

  const tabs = [
    { value: "overview", label: "Overview" },
    { value: "rules", label: "Rules", count: rules.length },
    { value: "reminders", label: "Reminders", count: reminders.length },
    { value: "runs", label: "Runs / Logs", count: runs.length },
    { value: "defaults", label: "Templates / Defaults" },
    ...(isAdmin ? [{ value: "repair", label: "Repair" }] : []),
  ];

  return (
    <div className="pl-tpl">
      <div className="wf-page">
        <PageHead eyebrow="Automation" title="Automation" sub="Rules that run the moment their trigger fires — reminders, follow-ups and record updates on autopilot.">
          <button type="button" className="btn outline" onClick={load} disabled={loading}>
            <Icon name="refresh" size={17} className={loading ? "spin" : ""} /> Refresh
          </button>
          {canRun ? (
            <button type="button" className="btn accent" onClick={seedDefaults}>
              <Icon name="play" size={17} /> Seed defaults
            </button>
          ) : null}
        </PageHead>

        {loadError ? (
          <div className="wf-notice error" role="alert">
            <Icon name="info" size={17} />
            <span>{loadError}</span>
            <button type="button" className="btn outline sm" onClick={load}>Retry</button>
          </div>
        ) : null}
        {loading ? <p role="status" className="wf-desc">Loading automation...</p> : null}

        <section className="wf-kpis">
          <Card className="wk" d={80}>
            <span className="wk-ic rv" style={{ "--i": 0 }}>
              <Icon name="bolt" size={18} />
            </span>
            <small className="rv" style={{ "--i": 1 }}>
              Active rules
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              {loading ? "..." : <><CountUp value={stats.activeRules} /> <em>/ {rules.length}</em></>}
            </strong>
          </Card>
          <Card className="wk" d={160}>
            <span className="wk-ic green rv" style={{ "--i": 0 }}>
              <Icon name="refresh" size={18} />
            </span>
            <small className="rv" style={{ "--i": 1 }}>
              Recent runs
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              {loading ? "..." : <><CountUp value={stats.recentRuns} /> <em>· {num(stats.failedRuns)} failed</em></>}
            </strong>
          </Card>
          <Card className="wk" d={240}>
            <span className="wk-ic amber rv" style={{ "--i": 0 }}>
              <Icon name="clock" size={18} />
            </span>
            <small className="rv" style={{ "--i": 1 }}>
              Scheduled reminders
            </small>
            <strong className="rv" style={{ "--i": 2 }}>
              {loading ? "..." : <CountUp value={stats.scheduled} />}
            </strong>
          </Card>
          <Card className="wk wk-ring" d={320}>
            <div>
              <small className="rv" style={{ "--i": 0 }}>
                Success rate
              </small>
              <strong className="rv" style={{ "--i": 1 }}>
                {loading ? "..." : stats.recentRuns ? <CountUp value={stats.rate} format={(n: number) => `${n.toFixed(1)}%`} /> : "—"}
              </strong>
            </div>
            <Ring value={stats.rate / 100} size={64} stroke={8} color="var(--green)">
              <Icon name="checkCircle" size={20} style={{ color: "var(--green)" }} />
            </Ring>
          </Card>
        </section>

        <div className="toolbar wf-toolbar wf-tabs rv" style={{ "--i": 0 }}>
          <Segmented items={tabs} value={tab} onChange={(value: Tab) => setTab(value)} label="Automation section" />
          <span className="grow" />
          {tab !== "defaults" && tab !== "repair" ? <SearchInput value={q} onChange={setQ} placeholder="Search workflows, triggers…" /> : null}
        </div>

        {tab === "overview" ? (
          <RunsTable title="Recent automation activity" sub="Latest rule runs" rows={shownRuns.slice(0, 8)} onOpen={(target) => navigate(target)} onRetry={retryRun} canRetry={canRun} loading={loading} hasError={Boolean(loadError)} d={400} />
        ) : null}

        {tab === "rules" ? (
          shownRules.length ? (
            <div className="wf-grid">
              {shownRules.map((rule, i) => (
                <WorkflowCard key={rule.id} w={rule} runs={runs} d={400 + i * 80} k={i} canUpdate={canUpdate} onToggle={toggleRule} />
              ))}
            </div>
          ) : !loading && !loadError ? (
            <Card className="wf-empty" d={400}>
              <Empty
                icon="workflow"
                title={rules.length ? "No rules match" : "No automation rules."}
                body={rules.length ? "Try another search term." : "Seed the default sales automations to get started."}
                action={rules.length ? (
                  <button type="button" className="btn accent sm" onClick={() => setQ("")}>Clear search</button>
                ) : canRun ? (
                  <button type="button" className="btn accent sm" onClick={seedDefaults}>Seed defaults</button>
                ) : null}
              />
            </Card>
          ) : null
        ) : null}

        {tab === "reminders" ? (
          <TableCard
            title="Scheduled reminders"
            sub={`${num(stats.scheduled)} waiting to send`}
            d={400}
            columns={["When", "Type", "Entity", "Channel", "Status", "Action"]}
            empty={!loading && !loadError && shownReminders.length === 0 ? <Empty icon="clock" title="No reminders." /> : null}
          >
            {shownReminders.map((reminder, i) => {
              const target = automationTarget(reminder);
              return (
                <tr key={reminder.id} style={{ "--i": i }}>
                  <td>{dateTime(reminder.scheduledFor)}</td>
                  <td className="wf-mono">{reminder.reminderType}</td>
                  <td>{reminder.entityType} · {reminder.entityId}</td>
                  <td>{reminder.channel}</td>
                  <td><StatusChip status={reminder.status} /></td>
                  <td>
                    <div className="wf-row-actions">
                      {target ? <button type="button" className="btn ghost sm" onClick={() => navigate(target)}>Open</button> : null}
                      {canUpdate && ["SCHEDULED", "PENDING"].includes(String(reminder.status || "").toUpperCase()) ? (
                        <button type="button" className="btn outline sm" onClick={() => cancelReminder(reminder.id)}>Cancel</button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </TableCard>
        ) : null}

        {tab === "runs" ? (
          <RunsTable title="Runs / logs" sub={`${num(runs.length)} recent runs`} rows={shownRuns} onOpen={(target) => navigate(target)} onRetry={retryRun} canRetry={canRun} loading={loading} hasError={Boolean(loadError)} d={400} />
        ) : null}

        {tab === "defaults" ? (
          <Card className="wf-templates" d={400} id="wf-templates">
            <header className="card-head rv">
              <div>
                <h3>Default sales automation templates</h3>
                <p>Install or repair the standard lead, proposal, invoice, payment, document, and bookkeeping automations for this tenant.</p>
              </div>
              <span className="chip accent">
                <Icon name="bolt" size={13} /> {rules.length} rule{rules.length === 1 ? "" : "s"} installed
              </span>
            </header>
            {canRun ? (
              <button type="button" className="btn accent" onClick={seedDefaults}>
                <Icon name="play" size={16} /> Seed defaults
              </button>
            ) : (
              <p className="wf-desc">You need the automation run permission to install the defaults.</p>
            )}
          </Card>
        ) : null}

        {isAdmin && tab === "repair" ? <RepairPanel canRun={canRun} /> : null}
      </div>
    </div>
  );
}

function RepairPanel({ canRun }: { canRun: boolean }) {
  const [reviewKeys, setReviewKeys] = useState<AutomationReviewKey[]>([]);
  const [failedEvents, setFailedEvents] = useState<FailedAutomationEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<AutomationReviewKey | null>(null);
  const [retryTarget, setRetryTarget] = useState<FailedAutomationEvent | null>(null);
  const [resolution, setResolution] = useState<AutomationReviewResolution | null>(null);
  const [evidence, setEvidence] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [keys, events] = await Promise.all([getAutomationReviewKeys(), getFailedAutomationEvents()]);
      setReviewKeys(keys);
      setFailedEvents(events);
    } catch (caught: any) {
      setError(caught?.response?.data?.message || "Failed to load automation repair queue");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void load(); }, []);

  const closeReview = () => {
    setReviewTarget(null);
    setResolution(null);
    setEvidence("");
  };

  const resolveReview = async () => {
    if (!reviewTarget || !resolution || evidence.trim().length < 20 || busy) return;
    setBusy(true);
    try {
      await resolveAutomationReviewKey(reviewTarget.id, resolution, evidence.trim());
      toast.success("Review recorded. No action was sent automatically.");
      closeReview();
      await load();
    } catch (caught: any) {
      toast.error(caught?.response?.data?.message || "Failed to record review");
    } finally {
      setBusy(false);
    }
  };

  const retryEvent = async () => {
    if (!retryTarget || busy) return;
    setBusy(true);
    try {
      await retryFailedAutomationEvent(retryTarget.id);
      toast.success("Event requeued for processing");
      setRetryTarget(null);
      await load();
    } catch (caught: any) {
      toast.error(caught?.response?.data?.message || "Failed to requeue event");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="wf-section">
      <div className="wf-section-intro">
        <p>Investigate provider delivery and existing CRM records before resolving uncertain effects or requeuing events.</p>
        <button type="button" className="btn outline" onClick={load} disabled={loading || busy}>
          <Icon name="refresh" size={16} /> Refresh
        </button>
      </div>
      {error ? (
        <div className="wf-notice error" role="alert">
          <Icon name="info" size={17} />
          <span>{error}</span>
        </div>
      ) : null}

      <TableCard
        title="Needs review"
        sub="An external action may already have happened. Do not retry until its outcome is verified."
        d={80}
        columns={["Updated", "Event", "Record", "Action", "Error", "Review"]}
        empty={loading ? <p className="wf-desc">Loading repair queue...</p> : reviewKeys.length === 0 ? <Empty icon="shield" title="No uncertain side effects." /> : null}
      >
        {!loading && reviewKeys.map((key, i) => (
          <tr key={key.id} style={{ "--i": i }}>
            <td>{new Date(key.updatedAt).toLocaleString()}</td>
            <td className="wf-mono">{key.eventName || "-"}</td>
            <td className="wf-meta">{key.entityType || "-"} · {key.entityId || "-"}</td>
            <td className="wf-mono">{key.actionType}</td>
            <td className="wf-err">{key.error || "Outcome uncertain"}</td>
            <td><button type="button" className="btn outline sm" disabled={!canRun} onClick={() => setReviewTarget(key)}>Review</button></td>
          </tr>
        ))}
      </TableCard>

      <TableCard
        title="Failed events"
        sub="Requeue only after resolving any related uncertain side effect above."
        d={160}
        columns={["Updated", "Event", "Record", "Attempts", "Error", "Action"]}
        empty={loading ? <p className="wf-desc">Loading failed events...</p> : failedEvents.length === 0 ? <Empty icon="checkCircle" title="No failed events." /> : null}
      >
        {!loading && failedEvents.map((event, i) => (
          <tr key={event.id} style={{ "--i": i }}>
            <td>{new Date(event.updatedAt).toLocaleString()}</td>
            <td className="wf-mono">{event.eventName}</td>
            <td className="wf-meta">{event.entityType} · {event.entityId}</td>
            <td>{event.attemptCount}/{event.maxAttempts}</td>
            <td className="wf-err">{event.lastError || "-"}</td>
            <td>
              <button type="button" className="btn outline sm" disabled={!canRun} onClick={() => setRetryTarget(event)}>
                <Icon name="replay" size={14} /> Requeue
              </button>
            </td>
          </tr>
        ))}
      </TableCard>

      {reviewTarget ? (
        <Modal
          open={Boolean(reviewTarget)}
          onClose={() => { if (!busy) closeReview(); }}
          title="Resolve uncertain automation"
          sub="Check the provider and CRM records independently. Record what you found; this step never sends the action again."
          icon="shield"
          width={560}
          footer={
            <>
              <span className="grow" />
              <button type="button" className="btn ghost" onClick={closeReview} disabled={busy}>Cancel</button>
              <button type="button" className="btn accent" onClick={resolveReview} disabled={busy || !resolution || evidence.trim().length < 20}>Record review</button>
            </>
          }
        >
          <div className="form">
            <p className="wf-meta">{reviewTarget?.eventName} · {reviewTarget?.entityType} · {reviewTarget?.entityId} · {reviewTarget?.actionType}</p>
            <label className="wf-choice">
              <input type="radio" name="review-resolution" checked={resolution === "CONFIRMED_COMPLETED"} onChange={() => setResolution("CONFIRMED_COMPLETED")} />
              <span>Confirmed completed. Block duplicate execution.</span>
            </label>
            <label className="wf-choice">
              <input type="radio" name="review-resolution" checked={resolution === "CONFIRMED_NOT_EXECUTED"} onChange={() => setResolution("CONFIRMED_NOT_EXECUTED")} />
              <span>Confirmed not executed. Permit a later retry.</span>
            </label>
            <Field label="Evidence" hint="20-2000 characters. The decision and evidence are recorded in the audit log.">
              <textarea id="review-evidence" className="input" value={evidence} onChange={(event) => setEvidence(event.target.value)} maxLength={2000} placeholder="Provider message ID, delivery log, or CRM record checked (do not paste credentials)" />
            </Field>
          </div>
        </Modal>
      ) : null}

      {retryTarget ? (
        <Modal
          open={Boolean(retryTarget)}
          onClose={() => { if (!busy) setRetryTarget(null); }}
          title="Requeue failed event?"
          sub="Processing may create tasks, emails, or other side effects. Verify no related action is still awaiting review before continuing."
          icon="replay"
          footer={
            <>
              <span className="grow" />
              <button type="button" className="btn ghost" onClick={() => setRetryTarget(null)} disabled={busy}>Cancel</button>
              <button type="button" className="btn accent" onClick={retryEvent} disabled={busy}>Requeue event</button>
            </>
          }
        >
          <p className="wf-meta">{retryTarget?.eventName} · {retryTarget?.entityType} · {retryTarget?.entityId}</p>
        </Modal>
      ) : null}
    </div>
  );
}
