import { useCallback, useEffect, useMemo, useState } from "react";
import { Pencil } from "lucide-react";
import { Segmented } from "@/components/planora/tpl/ui";
import { Icon, TplCard, TplKpis, TplLoading, TplPage } from "@/pages/field/TplPage";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import {
  ActiveTimer,
  AddTimeEntryDialog,
  defaultTimerState,
  ProjectBreakdown,
  TimeEntriesTable,
  WeeklyOverview,
  type Project,
  type Task,
  type TimeEntry,
  type TimerState,
  type ViewMode,
  type WeeklyData,
} from "@/components/time-tracking";
import { formatCurrency, formatDuration, formatHoursMinutes, localDateKey, setTimeTrackingCurrency } from "@/components/time-tracking/utils";
import { getGeneralSettings } from "@/features/settings/services/settings-service";
import {
  clockIn,
  clockOut,
  createTimeEntry,
  deleteTimeEntry,
  getLoggableProjectIds,
  getTimeEntries,
  updateTimeEntry,
  type ApiTimeEntry,
} from "@/features/time-tracking/services/time-tracking-service";
import { getProjects, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getTasks, type TaskEntity } from "@/features/tasks/services/tasks-service";
import { canPerformAction } from "@/lib/access-control";
import { confirmDialog } from "@/components/ui/confirm-dialog";

const PROJECT_COLORS = ["hsl(var(--primary))", "hsl(var(--primary))", "hsl(var(--info))", "hsl(var(--warning))", "hsl(var(--success))", "hsl(var(--info))"];
const UNASSIGNED_PROJECT_ID = "unassigned";

function errorMessage(error: unknown, fallback: string) {
  const candidate = error as { response?: { data?: { message?: string } }; message?: string };
  return candidate.response?.data?.message || candidate.message || fallback;
}

/* Pause state lives only in the browser (the API stores start/end, not pauses), so persist it per
   active entry; otherwise a reload while paused, or pausing then reloading, would count paused time as worked. */
const PAUSE_STORAGE_PREFIX = "zodo:time-tracking:pause:";
type StoredPause = { pausedTime: number; pauseStartedAt: number | null };

function readStoredPause(entryId: string): StoredPause | null {
  try {
    const raw = window.localStorage.getItem(PAUSE_STORAGE_PREFIX + entryId);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPause>;
    return {
      pausedTime: Math.max(0, Number(parsed.pausedTime) || 0),
      pauseStartedAt: typeof parsed.pauseStartedAt === "number" ? parsed.pauseStartedAt : null,
    };
  } catch {
    return null;
  }
}

function writeStoredPause(entryId: string | null, pause: StoredPause) {
  if (!entryId) return;
  try {
    window.localStorage.setItem(PAUSE_STORAGE_PREFIX + entryId, JSON.stringify(pause));
  } catch {
    /* storage unavailable: pause still works for this page session */
  }
}

function clearStoredPauses() {
  try {
    Object.keys(window.localStorage)
      .filter((key) => key.startsWith(PAUSE_STORAGE_PREFIX))
      .forEach((key) => window.localStorage.removeItem(key));
  } catch {
    /* ignore */
  }
}

function mapEntry(entry: ApiTimeEntry): TimeEntry {
  const startTime = new Date(entry.startTime);
  const endTime = entry.endTime ? new Date(entry.endTime) : undefined;
  const liveDuration = Math.max(0, Math.floor((Date.now() - startTime.getTime()) / 1000));
  return {
    id: entry.id,
    projectId: entry.projectId || UNASSIGNED_PROJECT_ID,
    taskId: entry.taskId || undefined,
    description: entry.description || entry.phase || "Tracked time",
    startTime,
    endTime,
    duration: entry.duration == null ? liveDuration : entry.duration * 60,
    isBillable: entry.billable,
    hourlyRate: entry.hourlyRate == null ? undefined : Number(entry.hourlyRate),
    createdAt: new Date(entry.createdAt),
    updatedAt: new Date(entry.updatedAt),
  };
}

function buildWeeklyData(entries: TimeEntry[]): WeeklyData[] {
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - today.getDay());
  start.setHours(0, 0, 0, 0);

  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    const next = new Date(day);
    next.setDate(day.getDate() + 1);
    const dayEntries = entries.filter((entry) => entry.startTime >= day && entry.startTime < next);
    const billable = dayEntries.filter((entry) => entry.isBillable).reduce((sum, entry) => sum + entry.duration, 0) / 3600;
    const nonBillable = dayEntries.filter((entry) => !entry.isBillable).reduce((sum, entry) => sum + entry.duration, 0) / 3600;
    return {
      day: day.toLocaleDateString("en-CA", { weekday: "short" }),
      date: day.toLocaleDateString("en-CA", { month: "short", day: "numeric" }),
      hours: billable + nonBillable,
      billable,
      nonBillable,
    };
  });
}

export function TimeEntriesCalendar({ entries, onEdit, canEdit }: { entries: TimeEntry[]; onEdit: (entry: TimeEntry) => void; canEdit: boolean }) {
  const today = new Date();
  const [selectedDay, setSelectedDay] = useState(today.getDate());
  const year = today.getFullYear();
  const month = today.getMonth();
  const firstWeekday = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const entriesByDay = useMemo(() => entries.reduce<Record<string, TimeEntry[]>>((days, entry) => {
    const key = localDateKey(entry.startTime);
    (days[key] ||= []).push(entry);
    return days;
  }, {}), [entries]);
  const selectedDate = new Date(year, month, selectedDay);
  const selectedEntries = entriesByDay[localDateKey(selectedDate)] || [];

  return (
    <section className="rounded-card border border-border bg-card p-3 sm:p-5" aria-label="Time entries calendar">
      <h2 className="mb-4 text-base font-semibold text-foreground">{today.toLocaleDateString("en-CA", { month: "long", year: "numeric" })}</h2>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-muted-foreground sm:gap-2">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => <span key={day} className="py-1">{day}</span>)}
      </div>
      <div className="grid grid-cols-7 gap-1 sm:gap-2">
        {Array.from({ length: firstWeekday }, (_, index) => <span key={`blank-${index}`} aria-hidden="true" />)}
        {Array.from({ length: daysInMonth }, (_, index) => {
          const day = index + 1;
          const date = new Date(year, month, day);
          const dayEntries = entriesByDay[localDateKey(date)] || [];
          const seconds = dayEntries.reduce((total, entry) => total + entry.duration, 0);
          return <button key={day} type="button" onClick={() => setSelectedDay(day)} aria-label={date.toLocaleDateString("en-CA", { dateStyle: "full" })} aria-pressed={selectedDay === day} className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-md border p-1 text-sm sm:min-h-20 ${selectedDay === day ? "border-primary bg-info/10" : "border-border hover:bg-background"}`}>
            <span className="font-semibold">{day}</span>
            {dayEntries.length > 0 && <span className="text-[10px] text-muted-foreground sm:text-xs">{dayEntries.length} {dayEntries.length === 1 ? "entry" : "entries"}</span>}
            {seconds > 0 && <span className="hidden text-xs text-primary sm:block">{Math.round(seconds / 60)}m</span>}
          </button>;
        })}
      </div>
      <div className="mt-5 border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-foreground">{selectedDate.toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric" })}</h3>
        {selectedEntries.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No time entries for this day.</p> : <div className="mt-3 divide-y divide-border">{selectedEntries.map((entry) => <div key={entry.id} className="flex min-w-0 items-center justify-between gap-3 py-3">
          <div className="min-w-0"><p className="break-words text-sm font-medium text-foreground">{entry.description}</p><p className="text-xs text-muted-foreground">{entry.startTime.toLocaleTimeString("en-CA", { hour: "numeric", minute: "2-digit" })}</p></div>
          <div className="flex shrink-0 items-center gap-2"><span className="text-sm tabular-nums">{formatDuration(entry.duration)}</span>{canEdit && <Button type="button" variant="ghost" size="icon" aria-label={`Edit ${entry.description}`} onClick={() => onEdit(entry)}><Pencil size={15} /></Button>}</div>
        </div>)}</div>}
      </div>
    </section>
  );
}

export default function TimeTrackingPage() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [timerState, setTimerState] = useState<TimerState>(defaultTimerState);
  const [pauseStartedAt, setPauseStartedAt] = useState<number | null>(null);
  const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
  const [apiEntries, setApiEntries] = useState<ApiTimeEntry[]>([]);
  const [projectRecords, setProjectRecords] = useState<ProjectEntity[]>([]);
  // Deals the user is a member of. Empty until loaded, and if the lookup fails, so the pickers
  // never offer a deal the save would reject; General work and deals already in use stay.
  const [loggableProjectIds, setLoggableProjectIds] = useState<Set<string>>(new Set());
  const [taskRecords, setTaskRecords] = useState<TaskEntity[]>([]);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimeEntry | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [projectFilter, setProjectFilter] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lookupWarning, setLookupWarning] = useState("");
  const [, setCurrency] = useState("USD");
  const canCreateEntry = canPerformAction("time-tracking", "create");
  const canUpdateEntry = canPerformAction("time-tracking", "update");
  const canDeleteEntry = canPerformAction("time-tracking", "delete");
  const canViewProjects = canPerformAction("projects", "view");
  const canViewTasks = canPerformAction("tasks", "view");

  const loadData = useCallback(async () => {
    setIsLoading(true);
    setLoadError("");
    setLookupWarning("");

    const lookupPromise = Promise.allSettled([
      canViewProjects ? getProjects({ limit: 200 }) : Promise.resolve([] as ProjectEntity[]),
      canViewTasks ? getTasks({ limit: 200 }) : Promise.resolve([] as TaskEntity[]),
      canViewProjects ? getLoggableProjectIds() : Promise.resolve([] as string[]),
    ]);

    try {
      // "month" starts on the 1st, but the Sunday-based week can begin in the previous month,
      // so load the week too and merge, or This Week / Billable undercount early in a month.
      const [monthEntries, weekEntries] = await Promise.all([getTimeEntries("month"), getTimeEntries("week")]);
      const byId = new Map<string, ApiTimeEntry>();
      [...monthEntries, ...weekEntries].forEach((entry) => byId.set(entry.id, entry));
      const entries = [...byId.values()].sort((a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime());
      setApiEntries(entries);
      const active = entries.find((entry) => entry.status === "CLOCKED_IN");
      const storedPause = active ? readStoredPause(active.id) : null;
      if (!active) clearStoredPauses();
      setActiveEntryId(active?.id ?? null);
      setTimerState(active ? {
        isRunning: true,
        isPaused: Boolean(storedPause?.pauseStartedAt),
        startTime: new Date(active.startTime),
        pausedTime: storedPause?.pausedTime ?? 0,
        projectId: active.projectId,
        taskId: active.taskId,
        description: active.description || "",
        isBillable: active.billable,
      } : defaultTimerState);
      setPauseStartedAt(storedPause?.pauseStartedAt ?? null);
    } catch (error) {
      setLoadError(errorMessage(error, "Time tracking data could not be loaded."));
    } finally {
      setIsLoading(false);
    }

    const [projectsResult, tasksResult, loggableResult] = await lookupPromise;
    setLoggableProjectIds(loggableResult.status === "fulfilled" ? new Set(loggableResult.value) : new Set());
    setProjectRecords(projectsResult.status === "fulfilled" ? projectsResult.value : []);
    setTaskRecords(tasksResult.status === "fulfilled" ? tasksResult.value : []);

    const unavailableLookups = [
      canViewProjects && projectsResult.status === "rejected" ? "deal" : null,
      canViewTasks && tasksResult.status === "rejected" ? "task" : null,
    ].filter(Boolean);
    const membershipUnknown = canViewProjects && loggableResult.status === "rejected";
    if (unavailableLookups.length) {
      setLookupWarning(`Time entries loaded, but ${unavailableLookups.join(" and ")} names are unavailable with your current access.`);
    } else if (membershipUnknown) {
      setLookupWarning("Your deals could not be checked, so only General work can be picked for new time. Reload to try again.");
    }
  }, [canViewProjects, canViewTasks]);

  useEffect(() => { void loadData(); }, [loadData]);

  /* Money shows in the workspace currency (Settings → General); USD if it cannot be read. */
  useEffect(() => {
    let cancelled = false;
    getGeneralSettings()
      .then((general) => {
        if (cancelled) return;
        setTimeTrackingCurrency(general?.currency);
        setCurrency(general?.currency || "USD");
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  /* The top bar's "Add Time Entry" action. */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateEntry) {
        toast({ title: "Access denied", description: "You do not have permission to add time entries.", variant: "destructive" });
        return;
      }
      setEditingEntry(null);
      setShowAddDialog(true);
    };
    window.addEventListener("zodo:time-tracking-create", onCreate);
    return () => window.removeEventListener("zodo:time-tracking-create", onCreate);
  }, [canCreateEntry, toast]);

  const completedEntries = useMemo(
    () => apiEntries.filter((entry) => entry.status !== "CLOCKED_IN").map(mapEntry),
    [apiEntries],
  );

  const projects = useMemo<Project[]>(() => {
    const trackedByProject = completedEntries.reduce<Record<string, number>>((totals, entry) => {
      totals[entry.projectId] = (totals[entry.projectId] || 0) + entry.duration / 3600;
      return totals;
    }, {});
    const mapped = projectRecords.map((project, index) => ({
      id: project.id,
      name: project.name,
      color: PROJECT_COLORS[index % PROJECT_COLORS.length],
      client: project.client?.clientName || project.organizationName || project.clientName || "No client",
      budget: Number(project.estimatedHours || 0) || undefined,
      tracked: trackedByProject[project.id] || 0,
    }));
    return [...mapped, {
      id: UNASSIGNED_PROJECT_ID,
      name: "General work",
      color: "hsl(var(--muted-foreground))",
      client: "No deal",
      tracked: trackedByProject[UNASSIGNED_PROJECT_ID] || 0,
    }];
  }, [completedEntries, projectRecords]);

  /* The timer and Add Entry only offer deals the user can log time to (members only, else the
     save fails with "Job not found or access denied"), plus General work and the deal an
     entry or running timer already uses. */
  const pickableProjects = useMemo<Project[]>(() => {
    const keep = new Set<string>([UNASSIGNED_PROJECT_ID, ...loggableProjectIds]);
    if (timerState.projectId) keep.add(timerState.projectId);
    if (editingEntry?.projectId) keep.add(editingEntry.projectId);
    return projects.filter((project) => keep.has(project.id));
  }, [projects, loggableProjectIds, timerState.projectId, editingEntry?.projectId]);

  const tasks = useMemo<Task[]>(() => taskRecords
    .map((task) => ({
      id: String(task.id),
      name: String(task.title || task.name || "Task"),
      projectId: String(task.projectId || ""),
    }))
    .filter((task) => task.projectId), [taskRecords]);

  const weeklyData = useMemo(() => buildWeeklyData(completedEntries), [completedEntries]);
  const now = new Date();
  const todaySeconds = completedEntries.filter((entry) => entry.startTime.toDateString() === now.toDateString()).reduce((sum, entry) => sum + entry.duration, 0);
  const weekSeconds = weeklyData.reduce((sum, day) => sum + day.hours * 3600, 0);
  const monthSeconds = completedEntries.filter((entry) => entry.startTime.getMonth() === now.getMonth() && entry.startTime.getFullYear() === now.getFullYear()).reduce((sum, entry) => sum + entry.duration, 0);
  const billableSeconds = weeklyData.reduce((sum, day) => sum + day.billable * 3600, 0);
  const earnings = completedEntries.filter((entry) => entry.isBillable && entry.hourlyRate).reduce((sum, entry) => sum + (entry.duration / 3600) * (entry.hourlyRate || 0), 0);

  const handleStartTimer = async () => {
    setIsMutating(true);
    try {
      const active = await clockIn({
        description: timerState.description.trim() || undefined,
        projectId: timerState.projectId && timerState.projectId !== UNASSIGNED_PROJECT_ID ? timerState.projectId : undefined,
        taskId: timerState.taskId || undefined,
        billable: timerState.isBillable,
        hourlyRate: undefined,
      });
      setApiEntries((entries) => [active, ...entries.filter((entry) => entry.id !== active.id)]);
      setActiveEntryId(active.id);
      setPauseStartedAt(null);
      writeStoredPause(active.id, { pausedTime: 0, pauseStartedAt: null });
      setTimerState((state) => ({ ...state, isRunning: true, isPaused: false, startTime: new Date(active.startTime), pausedTime: 0 }));
      toast({ title: "Timer started", description: "Your time is now being recorded." });
    } catch (error) {
      toast({ title: "Timer could not start", description: errorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setIsMutating(false);
    }
  };

  const handleStopTimer = async () => {
    setIsMutating(true);
    try {
      const activePauseSeconds = timerState.isPaused && pauseStartedAt
        ? Math.max(0, Math.floor((Date.now() - pauseStartedAt) / 1000))
        : 0;
      await clockOut(timerState.pausedTime + activePauseSeconds);
      clearStoredPauses();
      setActiveEntryId(null);
      setTimerState(defaultTimerState);
      setPauseStartedAt(null);
      await loadData();
      toast({ title: "Time saved", description: "The completed entry is now in your timesheet." });
    } catch (error) {
      toast({ title: "Timer could not stop", description: errorMessage(error, "Please try again."), variant: "destructive" });
    } finally {
      setIsMutating(false);
    }
  };

  const handlePauseTimer = () => {
    const startedAt = Date.now();
    setPauseStartedAt(startedAt);
    setTimerState((state) => ({ ...state, isPaused: true }));
    writeStoredPause(activeEntryId, { pausedTime: timerState.pausedTime, pauseStartedAt: startedAt });
  };

  const handleResumeTimer = () => {
    const addedPauseSeconds = pauseStartedAt
      ? Math.max(0, Math.floor((Date.now() - pauseStartedAt) / 1000))
      : 0;
    const pausedTime = timerState.pausedTime + addedPauseSeconds;
    setTimerState((state) => ({
      ...state,
      isPaused: false,
      pausedTime,
    }));
    setPauseStartedAt(null);
    writeStoredPause(activeEntryId, { pausedTime, pauseStartedAt: null });
  };

  const toMutationInput = (entry: Partial<TimeEntry>) => ({
    description: entry.description,
    startTime: entry.startTime!.toISOString(),
    endTime: entry.endTime!.toISOString(),
    projectId: entry.projectId && entry.projectId !== UNASSIGNED_PROJECT_ID ? entry.projectId : undefined,
    taskId: entry.taskId,
    billable: entry.isBillable !== false,
    hourlyRate: entry.isBillable === false ? undefined : entry.hourlyRate,
  });

  /* `target` is the entry being edited; pass null to always create (e.g. Duplicate). */
  const saveEntry = async (entry: Partial<TimeEntry>, target: TimeEntry | null) => {
    setIsMutating(true);
    try {
      if (target) await updateTimeEntry(target.id, toMutationInput(entry));
      else await createTimeEntry(toMutationInput(entry));
      const wasEditing = Boolean(target);
      setEditingEntry(null);
      await loadData();
      toast({ title: wasEditing ? "Entry updated" : "Entry added", description: "Your timesheet has been updated." });
    } catch (error) {
      toast({ title: "Entry not saved", description: errorMessage(error, "Please check the time range and try again."), variant: "destructive" });
      throw error;
    } finally {
      setIsMutating(false);
    }
  };

  const handleSaveEntry = (entry: Partial<TimeEntry>) => saveEntry(entry, editingEntry);

  const handleDialogOpenChange = (open: boolean) => {
    setShowAddDialog(open);
    if (!open) setEditingEntry(null);
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (!await confirmDialog("Delete this time entry? This cannot be undone.")) return;
    try {
      await deleteTimeEntry(entryId);
      setApiEntries((entries) => entries.filter((entry) => entry.id !== entryId));
      toast({ title: "Entry deleted" });
    } catch (error) {
      toast({ title: "Entry not deleted", description: errorMessage(error, "Please try again."), variant: "destructive" });
    }
  };

  const handleDuplicateEntry = async (entry: TimeEntry) => {
    const startTime = new Date();
    const endTime = new Date(startTime.getTime() + entry.duration * 1000);
    try {
      await saveEntry({ ...entry, id: undefined, startTime, endTime, createdAt: undefined, updatedAt: undefined }, null);
    } catch {
      /* saveEntry already showed the error toast */
    }
  };

  const handleContinueEntry = (entry: TimeEntry) => {
    if (timerState.isRunning) {
      toast({ title: "A timer is already running", description: "Stop the current timer before continuing another entry.", variant: "destructive" });
      return;
    }
    setTimerState({ ...defaultTimerState, projectId: entry.projectId, taskId: entry.taskId || null, description: entry.description, isBillable: entry.isBillable });
  };

  const exportCsv = () => {
    const escape = (value: unknown) => `"${String(value ?? "").replace(/"/g, '""')}"`;
    const rows = completedEntries.map((entry) => {
      const project = projects.find((item) => item.id === entry.projectId);
      const task = tasks.find((item) => item.id === entry.taskId);
      return [entry.startTime.toISOString(), entry.endTime?.toISOString() || "", project?.name || "General work", task?.name || "", entry.description, entry.duration / 3600, entry.isBillable ? "Yes" : "No", entry.hourlyRate || ""];
    });
    const csv = [["Start", "End", "Deal", "Task", "Description", "Hours", "Billable", "Hourly rate"], ...rows].map((row) => row.map(escape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `zodo-time-entries-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const tableEntries = projectFilter ? completedEntries.filter((entry) => entry.projectId === projectFilter) : completedEntries;
  const filteredProject = projectFilter ? projects.find((project) => project.id === projectFilter) : undefined;
  const showProjectEntries = (projectId: string) => {
    setProjectFilter(projectId);
    setViewMode("list");
  };
  const showAllEntries = () => {
    setProjectFilter(null);
    setViewMode("list");
  };
  const openDeal = (projectId: string) => {
    if (projectId !== UNASSIGNED_PROJECT_ID) navigate(`/deals?dealId=${encodeURIComponent(projectId)}`);
  };
  const breakdown = <ProjectBreakdown projects={projects} onViewProject={showProjectEntries} onOpenDeal={openDeal} onViewAll={showAllEntries} />;

  const table = <TimeEntriesTable entries={tableEntries} projects={projects} tasks={tasks} onEdit={(entry) => { setEditingEntry(entry); setShowAddDialog(true); }} onDelete={(id) => void handleDeleteEntry(id)} onDuplicate={(entry) => void handleDuplicateEntry(entry)} onContinue={handleContinueEntry} canCreate={canCreateEntry} canEdit={canUpdateEntry} canDelete={canDeleteEntry} />;

  return (
    <>
      <TplPage
        page="/time-tracking"
        actions={<>
          <Segmented
            items={[{ value: "list", label: "List", icon: "list" }, { value: "weekly", label: "Weekly", icon: "chart" }, { value: "calendar", label: "Calendar", icon: "calendar" }]}
            value={viewMode}
            onChange={(value: string) => setViewMode(value as ViewMode)}
            label="Time view"
          />
          <button type="button" className="btn outline" onClick={() => void loadData()} aria-label="Refresh time entries"><Icon name="refresh" size={17} /></button>
          <DropdownMenu><DropdownMenuTrigger asChild><button type="button" className="btn outline" disabled={isLoading || Boolean(loadError) || completedEntries.length === 0}><Icon name="download" size={17} />Export</button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={exportCsv}>Export CSV</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
          {canCreateEntry && <button type="button" className="btn accent" onClick={() => { setEditingEntry(null); setShowAddDialog(true); }}><Icon name="plus" size={17} />Add Entry</button>}
        </>}
      >
        {loadError && <div className="fw-notice red" role="alert"><Icon name="info" size={18} /><span className="grow">{loadError}</span><button type="button" className="btn outline sm" onClick={() => void loadData()}>Retry</button></div>}
        {lookupWarning && <div className="fw-notice"><Icon name="info" size={18} />{lookupWarning}</div>}
        {isLoading ? <TplCard><TplLoading label="Loading time entries..." /></TplCard> : loadError ? null : <>
          <TplKpis cols={5} tiles={[
            { id: "today", label: "Today", value: formatHoursMinutes(todaySeconds), icon: "clock", note: "Hours tracked" },
            { id: "week", label: "This Week", value: formatHoursMinutes(weekSeconds), icon: "calendar", tone: "var(--blue)", ring: weekSeconds / 3600 / 40, note: "of 40h target" },
            { id: "month", label: "This Month", value: formatHoursMinutes(monthSeconds), icon: "layers", tone: "var(--accent)", note: "Total hours" },
            { id: "billable", label: "Billable", value: formatHoursMinutes(billableSeconds), icon: "dollar", tone: "var(--green)", note: `${((billableSeconds / weekSeconds) * 100 || 0).toFixed(0)}% of week` },
            { id: "earnings", label: "Earnings", value: formatCurrency(earnings), icon: "trend", tone: "var(--amber)", note: "from billable time" },
          ]} />
          <div className="fw-legacy fw-stack">
            {(timerState.isRunning ? canUpdateEntry : canCreateEntry && canUpdateEntry) ? <TplCard className={isMutating ? "pointer-events-none opacity-70" : ""}><ActiveTimer timerState={timerState} projects={pickableProjects} tasks={tasks} onStart={() => void handleStartTimer()} onPause={handlePauseTimer} onResume={handleResumeTimer} onStop={() => void handleStopTimer()} onUpdateTimer={(updates) => setTimerState((state) => ({ ...state, ...updates }))} pauseStartedAt={pauseStartedAt} /></TplCard> : <div className="fw-notice blue"><Icon name="lock" size={18} />You have view-only access to time tracking. Ask an administrator for create and update access to use the timer.</div>}
            {viewMode === "weekly" ? <div className="fw-split even"><WeeklyOverview data={weeklyData} />{breakdown}</div> : viewMode === "calendar" ? <TimeEntriesCalendar entries={completedEntries} canEdit={canUpdateEntry} onEdit={(entry) => { setEditingEntry(entry); setShowAddDialog(true); }} /> : <div className="fw-split lead"><div className="fw-stack"><WeeklyOverview data={weeklyData} />{breakdown}</div><div className="fw-stack">{filteredProject && <div className="fw-notice blue"><Icon name="filter" size={18} /><span className="grow">Showing time entries for {filteredProject.name}</span><button type="button" className="btn outline sm" onClick={() => setProjectFilter(null)}>Show all</button></div>}{table}</div></div>}
          </div>
        </>}
      </TplPage>

      <AddTimeEntryDialog open={showAddDialog} onOpenChange={handleDialogOpenChange} projects={pickableProjects} tasks={tasks} editingEntry={editingEntry} onSave={handleSaveEntry} />
    </>
  );
}
