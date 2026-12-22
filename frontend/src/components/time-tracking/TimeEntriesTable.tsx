import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Calendar, ChevronDown, Clock, Copy, DollarSign, Edit3, MoreHorizontal, Play, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { FilterPeriod, Project, Task, TimeEntry } from "./types";
import { availableTimeEntryPeriods, formatCurrency, formatDate, formatDuration, formatTime, isToday, isYesterday, projectDotColor, timeEntryPeriodStart } from "./utils";

interface TimeEntriesTableProps {
  entries: TimeEntry[];
  projects: Project[];
  tasks: Task[];
  onEdit: (entry: TimeEntry) => void;
  onDelete: (entryId: string) => void;
  onDuplicate: (entry: TimeEntry) => void;
  onContinue: (entry: TimeEntry) => void;
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
}

export function TimeEntriesTable({
  entries,
  projects,
  tasks,
  onEdit,
  onDelete,
  onDuplicate,
  onContinue,
  canCreate = true,
  canEdit = true,
  canDelete = true,
}: TimeEntriesTableProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [filterPeriod, setFilterPeriod] = useState<FilterPeriod>("thisMonth");
  const availablePeriods = availableTimeEntryPeriods(new Date());

  const filteredEntries = useMemo(() => {
    const { start, end } = timeEntryPeriodStart(filterPeriod, new Date());
    const term = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (entry.startTime < start || (end && entry.startTime >= end)) return false;
      if (!term) return true;
      const project = projects.find((item) => item.id === entry.projectId);
      const task = tasks.find((item) => item.id === entry.taskId);
      return `${entry.description} ${project?.name || ""} ${task?.name || ""}`.toLowerCase().includes(term);
    });
  }, [entries, filterPeriod, projects, searchQuery, tasks]);

  const groupedEntries = filteredEntries.reduce((groups, entry) => {
    const dateKey = isToday(entry.startTime)
      ? "Today"
      : isYesterday(entry.startTime)
        ? "Yesterday"
        : formatDate(entry.startTime);
    (groups[dateKey] ||= []).push(entry);
    return groups;
  }, {} as Record<string, TimeEntry[]>);

  const getProject = (projectId: string) => projects.find((project) => project.id === projectId);
  const getTask = (taskId?: string) => tasks.find((task) => task.id === taskId);
  const hasRowActions = canCreate || canEdit || canDelete;

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="rounded-card border border-border bg-card">
      <div className="border-b border-border p-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <h3 className="text-lg font-semibold text-foreground">Time Entries</h3>
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input type="search" placeholder="Search entries..." value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="w-full pl-9 sm:w-[210px]" />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="justify-between gap-2 sm:justify-center"><Calendar size={16} /><span className="capitalize">{filterPeriod.replace(/([A-Z])/g, " $1").trim()}</span><ChevronDown size={16} /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {availablePeriods.map((period) => (
                  <DropdownMenuItem key={period} onClick={() => setFilterPeriod(period)} className="capitalize">{period.replace(/([A-Z])/g, " $1").trim()}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      {Object.keys(groupedEntries).length > 0 && (
        <div className="overflow-x-auto">
          {/* One table for every day so the columns line up; each day is a heading row. */}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="min-w-[260px]">Entry</TableHead>
                <TableHead className="min-w-[150px]">Time</TableHead>
                <TableHead>Billing</TableHead>
                <TableHead className="text-right">Duration</TableHead>
                {hasRowActions && <TableHead className="w-12"><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            {Object.entries(groupedEntries).map(([date, dateEntries]) => {
              const totalDuration = dateEntries.reduce((total, entry) => total + entry.duration, 0);
              return (
                <TableBody key={date}>
                  <TableRow className="bg-background hover:bg-background">
                    <TableCell colSpan={3} className="py-3">
                      <div className="flex items-center gap-3"><span className="font-medium text-foreground">{date}</span><span className="text-sm text-muted-foreground">({dateEntries.length} {dateEntries.length === 1 ? "entry" : "entries"})</span></div>
                    </TableCell>
                    <TableCell className="py-3 text-right font-semibold text-foreground">{formatDuration(totalDuration)}</TableCell>
                    {/* the day total sits under Duration; the Actions column stays empty */}
                    {hasRowActions && <TableCell className="py-3" />}
                  </TableRow>
                  <AnimatePresence>
                    {dateEntries.map((entry, index) => {
                      const project = getProject(entry.projectId);
                      const task = getTask(entry.taskId);
                      const earnings = entry.isBillable && entry.hourlyRate ? (entry.duration / 3600) * entry.hourlyRate : 0;
                      return (
                        <motion.tr key={entry.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: index * 0.03 }} className="group border-b transition-colors hover:bg-background">
                          <TableCell className="min-w-[260px]">
                            <p className="font-medium text-foreground">{entry.description || "No description"}</p>
                            <div className="mt-1 flex min-w-0 items-center gap-2">
                              {project && <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full bg-sunken px-2 py-0.5 text-xs font-medium text-foreground"><span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: projectDotColor(project.color) }} /><span className="truncate">{project.name}</span></span>}
                              {task && <span className="text-xs text-muted-foreground">{task.name}</span>}
                            </div>
                          </TableCell>
                          <TableCell className="min-w-[150px]"><div className="flex items-center gap-1 text-sm text-muted-foreground"><Clock size={14} className="text-muted-foreground" />{formatTime(entry.startTime)}<span className="text-muted-foreground">-</span>{entry.endTime ? formatTime(entry.endTime) : "Running"}</div></TableCell>
                          <TableCell>{entry.isBillable ? <div className="flex items-center gap-1 text-primary"><DollarSign size={14} /><span className="text-sm font-medium">Billable</span></div> : <span className="text-sm text-muted-foreground">Non-billable</span>}</TableCell>
                          <TableCell className="text-right"><p className="font-semibold text-foreground">{formatDuration(entry.duration)}</p>{earnings > 0 && <p className="text-xs text-primary">{formatCurrency(earnings)}</p>}</TableCell>
                          {hasRowActions && <TableCell className="w-12">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild><button type="button" className="rounded-md p-1.5 opacity-100 transition-all hover:bg-sunken [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-visible:opacity-100 [@media(hover:hover)]:data-[state=open]:opacity-100" aria-label={`Actions for ${entry.description || "time entry"}`}><MoreHorizontal size={16} className="text-muted-foreground" /></button></DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canCreate && canEdit && <DropdownMenuItem onClick={() => onContinue(entry)}><Play size={14} className="mr-2" />Continue</DropdownMenuItem>}
                                {canEdit && <DropdownMenuItem onClick={() => onEdit(entry)}><Edit3 size={14} className="mr-2" />Edit</DropdownMenuItem>}
                                {canCreate && <DropdownMenuItem onClick={() => onDuplicate(entry)}><Copy size={14} className="mr-2" />Duplicate</DropdownMenuItem>}
                                {canDelete && <DropdownMenuSeparator />}
                                {canDelete && <DropdownMenuItem onClick={() => onDelete(entry.id)} className="text-destructive"><Trash2 size={14} className="mr-2" />Delete</DropdownMenuItem>}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>}
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                </TableBody>
              );
            })}
          </Table>
        </div>
      )}

      {Object.keys(groupedEntries).length === 0 && <div className="p-12 text-center"><div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-subtle"><Clock size={24} className="text-muted-foreground" /></div><p className="font-medium text-muted-foreground">No time entries found</p><p className="mt-1 text-sm text-muted-foreground">Try a different date range or search term.</p></div>}
    </motion.div>
  );
}
