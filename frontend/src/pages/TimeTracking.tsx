import { useCallback, useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { AlertCircle, BarChart3, Calendar as CalendarIcon, Download, List, Loader2, Pencil, Plus, RefreshCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/use-toast";
import {
  ActiveTimer,
  AddTimeEntryDialog,
  defaultTimerState,
  ProjectBreakdown,
  StatsCards,
  TimeEntriesTable,
  WeeklyOverview,
  type Project,
  type Task,
  type TimeEntry,
  type TimerState,
  type ViewMode,
  type WeeklyData,
} from "@/components/time-tracking";
import { formatDuration, localDateKey } from "@/components/time-tracking/utils";
import {
  clockIn,
  clockOut,
  createTimeEntry,
  deleteTimeEntry,
  getTimeEntries,
  updateTimeEntry,
  type ApiTimeEntry,
} from "@/features/time-tracking/services/time-tracking-service";
import { getProjects, type ProjectEntity } from "@/features/projects/services/projects-service";
import { getTasks, type TaskEntity } from "@/features/tasks/services/tasks-service";
import { canPerformAction } from "@/lib/access-control";

const PROJECT_COLORS = ["hsl(var(--primary))", "hsl(var(--primary))", "hsl(var(--info))", "hsl(var(--warning))", "hsl(var(--success))", "hsl(var(--info))"];
const UNASSIGNED_PROJECT_ID = "unassigned";

function errorMessage(error: unknown, fallback: string) {
  const candidate = error as { response?: { data?: { message?: string } }; message?: string };
  return candidate.response?.data?.message || candidate.message || fallback;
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
          return <button key={day} type="button" onClick={() => setSelectedDay(day)} aria-label={date.toLocaleDateString("en-CA", { dateStyle: "full" })} aria-pressed={selectedDay === day} className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-md border p-1 text-sm sm:min-h-20 ${selectedDay === day ? "border-primary bg-info" : "border-border hover:bg-background"}`}>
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
  const [apiEntries, setApiEntries] = useState<ApiTimeEntry[]>([]);
  const [projectRecords, setProjectRecords] = useState<ProjectEntity[]>([]);
  const [taskRecords, setTaskRecords] = useState<TaskEntity[]>([]);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimeEntry | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>("list");
  const [isLoading, setIsLoading] = useState(true);
  const [isMutating, setIsMutating] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lookupWarning, setLookupWarning] = useState("");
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
    ]);

    try {
      const entries = await getTimeEntries("month");
      setApiEntries(entries);
      const active = entries.find((entry) => entry.status === "CLOCKED_IN");
      setTimerState(active ? {
        isRunning: true,
        isPaused: false,
        startTime: new Date(active.startTime),
        pausedTime: 0,
        projectId: active.projectId,
        taskId: active.taskId,
        description: active.description || "",
        isBillable: active.billable,
      } : defaultTimerState);
      setPauseStartedAt(null);
    } catch (error) {
      setLoadError(errorMessage(error, "Time tracking data could not be loaded."));
    } finally {
      setIsLoading(false);
    }

    const [projectsResult, tasksResult] = await lookupPromise;
    setProjectRecords(projectsResult.status === "fulfilled" ? projectsResult.value : []);
    setTaskRecords(tasksResult.status === "fulfilled" ? tasksResult.value : []);

    const unavailableLookups = [
      canViewProjects && projectsResult.status === "rejected" ? "deal" : null,
      canViewTasks && tasksResult.status === "rejected" ? "task" : null,
    ].filter(Boolean);
    if (unavailableLookups.length) {
      setLookupWarning(`Time entries loaded, but ${unavailableLookups.join(" and ")} names are unavailable with your current access.`);
    }
  }, [canViewProjects, canViewTasks]);

  useEffect(() => { void loadData(); }, [loadData]);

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
    setPauseStartedAt(Date.now());
    setTimerState((state) => ({ ...state, isPaused: true }));
  };

  const handleResumeTimer = () => {
    const addedPauseSeconds = pauseStartedAt
      ? Math.max(0, Math.floor((Date.now() - pauseStartedAt) / 1000))
      : 0;
    setTimerState((state) => ({
      ...state,
      isPaused: false,
      pausedTime: state.pausedTime + addedPauseSeconds,
    }));
    setPauseStartedAt(null);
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

  const handleSaveEntry = async (entry: Partial<TimeEntry>) => {
    setIsMutating(true);
    try {
      if (editingEntry) await updateTimeEntry(editingEntry.id, toMutationInput(entry));
      else await createTimeEntry(toMutationInput(entry));
      const wasEditing = Boolean(editingEntry);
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

  const handleDeleteEntry = async (entryId: string) => {
    if (!window.confirm("Delete this time entry? This cannot be undone.")) return;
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
    await handleSaveEntry({ ...entry, id: undefined, startTime, endTime, createdAt: undefined, updatedAt: undefined });
  };

  const handleContinueEntry = (entry: TimeEntry) => {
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

  const table = <TimeEntriesTable entries={completedEntries} projects={projects} tasks={tasks} onEdit={(entry) => { setEditingEntry(entry); setShowAddDialog(true); }} onDelete={(id) => void handleDeleteEntry(id)} onDuplicate={(entry) => void handleDuplicateEntry(entry)} onContinue={handleContinueEntry} canCreate={canCreateEntry} canEdit={canUpdateEntry} canDelete={canDeleteEntry} />;

  return (
    <div className="min-h-full">
      <header className="crm-module-header border-b border-border bg-card px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div><h1 className="crm-toolbar-title">Time Tracking</h1><p className="mt-1 text-sm text-muted-foreground">Record billable and internal work against live CRM deals.</p></div>
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <Tabs value={viewMode} onValueChange={(value) => setViewMode(value as ViewMode)}><TabsList className="bg-background"><TabsTrigger value="list" aria-label="List view"><List size={16} /><span className="hidden sm:inline">List</span></TabsTrigger><TabsTrigger value="weekly" aria-label="Weekly view"><BarChart3 size={16} /><span className="hidden sm:inline">Weekly</span></TabsTrigger><TabsTrigger value="calendar" aria-label="Calendar view"><CalendarIcon size={16} /><span className="hidden sm:inline">Calendar</span></TabsTrigger></TabsList></Tabs>
            <Button variant="outline" size="icon" onClick={() => void loadData()} aria-label="Refresh time entries"><RefreshCw size={16} /></Button>
            <DropdownMenu><DropdownMenuTrigger asChild><Button variant="outline" className="gap-2" disabled={isLoading || Boolean(loadError) || completedEntries.length === 0}><Download size={16} /><span className="hidden sm:inline">Export</span></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={exportCsv}>Export CSV</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
            {canCreateEntry && <motion.button whileHover={{ scale: 1.02 }} whileTap={{ scale: 0.98 }} onClick={() => { setEditingEntry(null); setShowAddDialog(true); }} className="flex h-10 items-center gap-2 rounded-md bg-primary px-3 font-medium text-primary-foreground sm:px-4"><Plus size={18} />Add Entry</motion.button>}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6">
        {loadError && <div className="flex items-center justify-between gap-3 rounded-md border border-destructive bg-destructive p-4 text-sm text-destructive"><span className="flex items-center gap-2"><AlertCircle size={18} />{loadError}</span><Button variant="outline" size="sm" onClick={() => void loadData()}>Retry</Button></div>}
        {lookupWarning && <div className="rounded-md border border-warning bg-warning p-4 text-sm text-warning">{lookupWarning}</div>}
        {isLoading ? <div className="flex min-h-[360px] items-center justify-center text-muted-foreground"><Loader2 className="mr-2 animate-spin" size={20} />Loading time entries...</div> : loadError ? null : <>
          <StatsCards todaySeconds={todaySeconds} weekSeconds={weekSeconds} monthSeconds={monthSeconds} billableSeconds={billableSeconds} earnings={earnings} />
          {(timerState.isRunning ? canUpdateEntry : canCreateEntry && canUpdateEntry) ? <div className={isMutating ? "pointer-events-none opacity-70" : ""}><ActiveTimer timerState={timerState} projects={projects} tasks={tasks} onStart={() => void handleStartTimer()} onPause={handlePauseTimer} onResume={handleResumeTimer} onStop={() => void handleStopTimer()} onUpdateTimer={(updates) => setTimerState((state) => ({ ...state, ...updates }))} /></div> : <div className="rounded-card border border-border bg-card p-4 text-sm text-muted-foreground">You have view-only access to time tracking. Ask an administrator for create and update access to use the timer.</div>}
          {viewMode === "weekly" ? <div className="grid gap-6 lg:grid-cols-2"><WeeklyOverview data={weeklyData} /><ProjectBreakdown projects={projects} onViewProject={(id) => id !== UNASSIGNED_PROJECT_ID && navigate(`/deals?dealId=${encodeURIComponent(id)}`)} /></div> : viewMode === "calendar" ? <TimeEntriesCalendar entries={completedEntries} canEdit={canUpdateEntry} onEdit={(entry) => { setEditingEntry(entry); setShowAddDialog(true); }} /> : <div className="grid grid-cols-1 gap-6 lg:grid-cols-3"><div className="space-y-6 lg:col-span-1"><WeeklyOverview data={weeklyData} /><ProjectBreakdown projects={projects} onViewProject={(id) => id !== UNASSIGNED_PROJECT_ID && navigate(`/deals?dealId=${encodeURIComponent(id)}`)} /></div><div className="lg:col-span-2">{table}</div></div>}
        </>}
      </main>

      <AddTimeEntryDialog open={showAddDialog} onOpenChange={setShowAddDialog} projects={projects} tasks={tasks} editingEntry={editingEntry} onSave={handleSaveEntry} />
    </div>
  );
}
