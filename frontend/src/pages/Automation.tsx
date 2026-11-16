import { useEffect, useMemo, useState } from "react";
import { Activity, AlertTriangle, Bell, CheckCircle2, Play, RefreshCw, RotateCcw, Settings2, ToggleLeft, ToggleRight, Zap } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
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

function Panel({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <section className={`rounded-card border border-border bg-card p-4 shadow-sm ${className}`}>{children}</section>;
}

function Stat({ label, value, icon: Icon }: { label: string; value: number | string; icon: any }) {
  return (
    <Panel>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs uppercase tracking-wide text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-semibold text-foreground">{value}</p>
        </div>
        <Icon className="h-5 w-5 text-info" />
      </div>
    </Panel>
  );
}

function statusBadge(status: string) {
  const value = String(status || "").toUpperCase();
  if (value === "SUCCESS" || value === "SENT") return <Badge className="bg-success">{value}</Badge>;
  if (value === "FAILED") return <Badge variant="destructive">{value}</Badge>;
  if (value === "SKIPPED" || value === "CANCELLED") return <Badge variant="secondary">{value}</Badge>;
  return <Badge variant="outline">{value || "ACTIVE"}</Badge>;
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

  const stats = useMemo(() => ({
    activeRules: rules.filter((rule) => rule.isActive).length,
    scheduled: reminders.filter((reminder) => ["SCHEDULED", "PENDING", "PROCESSING"].includes(String(reminder.status || "").toUpperCase())).length,
    failedRuns: runs.filter((run) => run.status === "FAILED").length,
    recentRuns: runs.length,
  }), [rules, reminders, runs]);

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

  return (
    <main className="page-shell">
      <div className="mx-auto max-w-7xl space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <div className="flex items-center gap-2 text-sm font-medium text-info"><Zap className="h-4 w-4" /> Settings</div>
            <h1 className="crm-toolbar-title">Sales Automation</h1>
            <p className="text-sm text-muted-foreground">Tenant-safe rules, reminder schedules, and automation run logs for sales operations.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={load} disabled={loading}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
            {canRun && <Button onClick={seedDefaults}><Play className="mr-2 h-4 w-4" />Seed Defaults</Button>}
          </div>
        </div>

        {loadError && <p role="alert" className="text-sm text-destructive">{loadError}</p>}
        {loading && <p role="status" className="text-sm text-muted-foreground">Loading automation...</p>}
        <div className="grid gap-3 md:grid-cols-4">
          <Stat label="Active Rules" value={loading ? "..." : stats.activeRules} icon={Settings2} />
          <Stat label="Scheduled Reminders" value={loading ? "..." : stats.scheduled} icon={Bell} />
          <Stat label="Failed Runs" value={loading ? "..." : stats.failedRuns} icon={Activity} />
          <Stat label="Recent Runs" value={loading ? "..." : stats.recentRuns} icon={CheckCircle2} />
        </div>

        <Tabs defaultValue="rules" className="space-y-4">
          <TabsList className="flex h-auto flex-wrap justify-start">
            <TabsTrigger value="overview">Overview</TabsTrigger>
            <TabsTrigger value="rules">Rules</TabsTrigger>
            <TabsTrigger value="reminders">Reminders</TabsTrigger>
            <TabsTrigger value="runs">Runs / Logs</TabsTrigger>
            <TabsTrigger value="defaults">Templates / Defaults</TabsTrigger>
            {isAdmin && <TabsTrigger value="repair">Repair</TabsTrigger>}
          </TabsList>

          <TabsContent value="overview">
            <Panel>
              <h2 className="mb-3 text-base font-semibold text-foreground">Recent Automation Activity</h2>
              <RunsTable rows={runs.slice(0, 8)} onOpen={(target) => navigate(target)} onRetry={retryRun} canRetry={canRun} loading={loading} hasError={Boolean(loadError)} />
            </Panel>
          </TabsContent>

          <TabsContent value="rules">
            <Panel>
              <h2 className="mb-3 text-base font-semibold text-foreground">Rules</h2>
              <Table>
                <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>Trigger</TableHead><TableHead>Actions</TableHead><TableHead>Priority</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></TableRow></TableHeader>
                <TableBody>{rules.map((rule) => (
                  <TableRow key={rule.id}>
                    <TableCell><p className="font-medium">{rule.name}</p><p className="text-xs text-muted-foreground">{rule.description}</p></TableCell>
                    <TableCell className="font-mono text-xs">{rule.triggerType}</TableCell>
                    <TableCell>{Array.isArray(rule.actions) ? rule.actions.length : 0}</TableCell>
                    <TableCell>{rule.priority}</TableCell>
                    <TableCell>{rule.isActive ? <Badge className="bg-success">ACTIVE</Badge> : <Badge variant="secondary">DISABLED</Badge>}</TableCell>
                    <TableCell>{canUpdate ? <Button variant="ghost" size="sm" onClick={() => toggleRule(rule)}>{rule.isActive ? <ToggleRight className="mr-1 h-4 w-4" /> : <ToggleLeft className="mr-1 h-4 w-4" />}{rule.isActive ? "Disable" : "Enable"}</Button> : "-"}</TableCell>
                  </TableRow>
                ))}{!loading && !loadError && rules.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No automation rules.</TableCell></TableRow>}</TableBody>
              </Table>
            </Panel>
          </TabsContent>

          <TabsContent value="reminders">
            <Panel>
              <h2 className="mb-3 text-base font-semibold text-foreground">Scheduled Reminders</h2>
              <Table>
                <TableHeader><TableRow><TableHead>When</TableHead><TableHead>Type</TableHead><TableHead>Entity</TableHead><TableHead>Channel</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></TableRow></TableHeader>
                <TableBody>{reminders.map((reminder) => (
                  <TableRow key={reminder.id}>
                    <TableCell>{reminder.scheduledFor ? new Date(reminder.scheduledFor).toLocaleString() : "-"}</TableCell>
                    <TableCell className="font-mono text-xs">{reminder.reminderType}</TableCell>
                    <TableCell>{reminder.entityType} · {reminder.entityId}</TableCell>
                    <TableCell>{reminder.channel}</TableCell>
                    <TableCell>{statusBadge(reminder.status)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {automationTarget(reminder) ? <Button variant="ghost" size="sm" onClick={() => navigate(automationTarget(reminder)!)}>Open</Button> : null}
                        {canUpdate && ["SCHEDULED", "PENDING"].includes(String(reminder.status || "").toUpperCase()) ? <Button variant="ghost" size="sm" onClick={() => cancelReminder(reminder.id)}>Cancel</Button> : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}{!loading && !loadError && reminders.length === 0 && <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No reminders.</TableCell></TableRow>}</TableBody>
              </Table>
            </Panel>
          </TabsContent>

          <TabsContent value="runs"><Panel><RunsTable rows={runs} onOpen={(target) => navigate(target)} onRetry={retryRun} canRetry={canRun} loading={loading} hasError={Boolean(loadError)} /></Panel></TabsContent>
          <TabsContent value="defaults">
            <Panel>
              <h2 className="mb-2 text-base font-semibold text-foreground">Default Sales Automation Templates</h2>
              <p className="mb-4 text-sm text-muted-foreground">Install or repair the standard lead, proposal, invoice, payment, document, and bookkeeping automations for this tenant.</p>
              {canRun && <Button onClick={seedDefaults}><Play className="mr-2 h-4 w-4" />Seed Defaults</Button>}
            </Panel>
          </TabsContent>
          {isAdmin && <TabsContent value="repair"><RepairPanel canRun={canRun} /></TabsContent>}
        </Tabs>
      </div>
    </main>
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
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-body-text">Investigate provider delivery and existing CRM records before resolving uncertain effects or requeuing events.</p>
        <Button variant="outline" onClick={load} disabled={loading || busy}><RefreshCw className="mr-2 h-4 w-4" />Refresh</Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <Panel>
        <h2 className="mb-1 flex items-center gap-2 text-base font-semibold text-foreground"><AlertTriangle className="h-4 w-4 text-warning" />Needs Review</h2>
        <p className="mb-3 text-sm text-muted-foreground">An external action may already have happened. Do not retry until its outcome is verified.</p>
        {loading ? <p className="text-sm text-muted-foreground">Loading repair queue...</p> : reviewKeys.length === 0 ? <p className="text-sm text-muted-foreground">No uncertain side effects.</p> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Updated</TableHead><TableHead>Event</TableHead><TableHead>Record</TableHead><TableHead>Action</TableHead><TableHead>Error</TableHead><TableHead>Review</TableHead></TableRow></TableHeader>
              <TableBody>{reviewKeys.map((key) => (
                <TableRow key={key.id}>
                  <TableCell className="whitespace-nowrap">{new Date(key.updatedAt).toLocaleString()}</TableCell>
                  <TableCell className="font-mono text-xs">{key.eventName || "-"}</TableCell>
                  <TableCell className="max-w-48 break-all text-xs">{key.entityType || "-"} · {key.entityId || "-"}</TableCell>
                  <TableCell className="font-mono text-xs">{key.actionType}</TableCell>
                  <TableCell className="max-w-xs break-words text-xs text-destructive">{key.error || "Outcome uncertain"}</TableCell>
                  <TableCell><Button size="sm" variant="outline" disabled={!canRun} onClick={() => setReviewTarget(key)}>Review</Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </Panel>
      <Panel>
        <h2 className="mb-1 text-base font-semibold text-foreground">Failed Events</h2>
        <p className="mb-3 text-sm text-muted-foreground">Requeue only after resolving any related uncertain side effect above.</p>
        {loading ? <p className="text-sm text-muted-foreground">Loading failed events...</p> : failedEvents.length === 0 ? <p className="text-sm text-muted-foreground">No failed events.</p> : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Updated</TableHead><TableHead>Event</TableHead><TableHead>Record</TableHead><TableHead>Attempts</TableHead><TableHead>Error</TableHead><TableHead>Action</TableHead></TableRow></TableHeader>
              <TableBody>{failedEvents.map((event) => (
                <TableRow key={event.id}>
                  <TableCell className="whitespace-nowrap">{new Date(event.updatedAt).toLocaleString()}</TableCell>
                  <TableCell className="font-mono text-xs">{event.eventName}</TableCell>
                  <TableCell className="max-w-48 break-all text-xs">{event.entityType} · {event.entityId}</TableCell>
                  <TableCell>{event.attemptCount}/{event.maxAttempts}</TableCell>
                  <TableCell className="max-w-xs break-words text-xs text-destructive">{event.lastError || "-"}</TableCell>
                  <TableCell><Button size="sm" variant="outline" disabled={!canRun} onClick={() => setRetryTarget(event)}><RotateCcw className="mr-1 h-4 w-4" />Requeue</Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          </div>
        )}
      </Panel>

      <Dialog open={Boolean(reviewTarget)} onOpenChange={(open) => { if (!open && !busy) closeReview(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Resolve uncertain automation</DialogTitle>
            <DialogDescription>Check the provider and CRM records independently. Record what you found; this step never sends the action again.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <p className="break-all text-body-text">{reviewTarget?.eventName} · {reviewTarget?.entityType} · {reviewTarget?.entityId} · {reviewTarget?.actionType}</p>
            <label className="flex items-start gap-2"><input type="radio" name="review-resolution" checked={resolution === "CONFIRMED_COMPLETED"} onChange={() => setResolution("CONFIRMED_COMPLETED")} /> <span>Confirmed completed. Block duplicate execution.</span></label>
            <label className="flex items-start gap-2"><input type="radio" name="review-resolution" checked={resolution === "CONFIRMED_NOT_EXECUTED"} onChange={() => setResolution("CONFIRMED_NOT_EXECUTED")} /> <span>Confirmed not executed. Permit a later retry.</span></label>
            <label htmlFor="review-evidence" className="block font-medium">Evidence</label>
            <Textarea id="review-evidence" value={evidence} onChange={(event) => setEvidence(event.target.value)} maxLength={2000} placeholder="Provider message ID, delivery log, or CRM record checked (do not paste credentials)" />
            <p className="text-xs text-muted-foreground">20-2000 characters. The decision and evidence are recorded in the audit log.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={closeReview} disabled={busy}>Cancel</Button>
            <Button onClick={resolveReview} disabled={busy || !resolution || evidence.trim().length < 20}>Record Review</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(retryTarget)} onOpenChange={(open) => { if (!open && !busy) setRetryTarget(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Requeue failed event?</DialogTitle>
            <DialogDescription>Processing may create tasks, emails, or other side effects. Verify no related action is still awaiting review before continuing.</DialogDescription>
          </DialogHeader>
          <p className="break-all text-sm text-body-text">{retryTarget?.eventName} · {retryTarget?.entityType} · {retryTarget?.entityId}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRetryTarget(null)} disabled={busy}>Cancel</Button>
            <Button onClick={retryEvent} disabled={busy}>Requeue Event</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RunsTable({ rows, onOpen, onRetry, canRetry, loading, hasError }: { rows: AutomationRecord[]; onOpen: (target: string) => void; onRetry: (id: string) => void; canRetry: boolean; loading: boolean; hasError: boolean }) {
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Created</TableHead><TableHead>Trigger</TableHead><TableHead>Entity</TableHead><TableHead>Status</TableHead><TableHead>Side Effects</TableHead><TableHead>Error</TableHead><TableHead>Actions</TableHead></TableRow></TableHeader>
      <TableBody>{rows.map((run) => {
        const target = automationTarget(run);
        const canRepairRun = canRetry
          && String(run.status || "").toUpperCase() === "FAILED"
          && Boolean(run.input?.idempotencyKey);
        return (
          <TableRow key={run.id}>
            <TableCell>{run.createdAt ? new Date(run.createdAt).toLocaleString() : "-"}</TableCell>
            <TableCell className="font-mono text-xs">{run.triggerType}</TableCell>
            <TableCell>{run.entityType} · {run.entityId}</TableCell>
            <TableCell>{statusBadge(run.status)}</TableCell>
            <TableCell className="max-w-xs truncate text-xs text-body-text">{actionSummary(run)}</TableCell>
            <TableCell className="max-w-md truncate text-xs text-destructive">{run.error || "-"}</TableCell>
            <TableCell>
              <div className="flex flex-wrap gap-1">
                {target ? <Button variant="ghost" size="sm" onClick={() => onOpen(target)}>Open</Button> : null}
                {canRepairRun ? <Button variant="ghost" size="sm" onClick={() => onRetry(run.id)}>Retry</Button> : null}
                {!target && !canRepairRun ? "-" : null}
              </div>
            </TableCell>
          </TableRow>
        );
      })}{!loading && !hasError && rows.length === 0 && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No automation runs.</TableCell></TableRow>}</TableBody>
    </Table>
  );
}
