import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Calendar, ChevronDown, Clock, Copy, DollarSign, Edit3, MoreHorizontal, Play, Search, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell } from "@/components/ui/table";
import type { FilterPeriod, Project, Task, TimeEntry } from "./types";
import { formatCurrency, formatDate, formatDuration, formatTime, getProjectColor, isToday, isYesterday } from "./utils";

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

function periodStart(period: FilterPeriod, now: Date) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisWeek = new Date(today);
  thisWeek.setDate(today.getDate() - today.getDay());

  if (period === "today") return { start: today, end: new Date(today.getTime() + 86_400_000) };
  if (period === "yesterday") return { start: new Date(today.getTime() - 86_400_000), end: today };
  if (period === "lastWeek") return { start: new Date(thisWeek.getTime() - 7 * 86_400_000), end: thisWeek };
  if (period === "thisMonth") return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: null };
  return { start: thisWeek, end: null };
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
  const [filterPeriod, setFilterPeriod] = useState<FilterPeriod>("thisWeek");

  const filteredEntries = useMemo(() => {
    const { start, end } = periodStart(filterPeriod, new Date());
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
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="rounded-md border border-[rgba(15,23,42,0.06)] bg-white">
      <div className="border-b border-[rgba(15,23,42,0.06)] p-4">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <h3 className="text-lg font-semibold text-[#0F172A]">Time Entries</h3>
          <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0">
              <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
              <Input type="search" placeholder="Search entries..." value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} className="w-full pl-9 sm:w-[210px]" />
            </div>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="justify-between gap-2 sm:justify-center"><Calendar size={16} /><span className="capitalize">{filterPeriod.replace(/([A-Z])/g, " $1").trim()}</span><ChevronDown size={16} /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {(["today", "yesterday", "thisWeek", "lastWeek", "thisMonth"] as FilterPeriod[]).map((period) => (
                  <DropdownMenuItem key={period} onClick={() => setFilterPeriod(period)} className="capitalize">{period.replace(/([A-Z])/g, " $1").trim()}</DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        {Object.entries(groupedEntries).map(([date, dateEntries]) => {
          const totalDuration = dateEntries.reduce((total, entry) => total + entry.duration, 0);
          return (
            <div key={date}>
              <div className="flex items-center justify-between border-b border-[rgba(15,23,42,0.06)] bg-[#F8FAFC] px-4 py-3">
                <div className="flex items-center gap-3"><span className="font-medium text-[#0F172A]">{date}</span><span className="text-sm text-[#475569]">({dateEntries.length} entries)</span></div>
                <span className="font-semibold text-[#0F172A]">{formatDuration(totalDuration)}</span>
              </div>
              <Table>
                <TableBody>
                  <AnimatePresence>
                    {dateEntries.map((entry, index) => {
                      const project = getProject(entry.projectId);
                      const task = getTask(entry.taskId);
                      const colors = project ? getProjectColor(project.color) : null;
                      const earnings = entry.isBillable && entry.hourlyRate ? (entry.duration / 3600) * entry.hourlyRate : 0;
                      return (
                        <motion.tr key={entry.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: index * 0.03 }} className="group transition-colors hover:bg-[#F8FAFC]">
                          <TableCell className="min-w-[260px]">
                            <p className="font-medium text-[#0F172A]">{entry.description || "No description"}</p>
                            <div className="mt-1 flex items-center gap-2">
                              {project && <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium", colors?.bg, colors?.text)}><span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: project.color }} />{project.name}</span>}
                              {task && <span className="text-xs text-[#475569]">{task.name}</span>}
                            </div>
                          </TableCell>
                          <TableCell className="min-w-[150px]"><div className="flex items-center gap-1 text-sm text-[#475569]"><Clock size={14} className="text-[#94A3B8]" />{formatTime(entry.startTime)}<span className="text-[#94A3B8]">-</span>{entry.endTime ? formatTime(entry.endTime) : "Running"}</div></TableCell>
                          <TableCell>{entry.isBillable ? <div className="flex items-center gap-1 text-[#0891B2]"><DollarSign size={14} /><span className="text-sm font-medium">Billable</span></div> : <span className="text-sm text-[#475569]">Non-billable</span>}</TableCell>
                          <TableCell className="text-right"><p className="font-semibold text-[#0F172A]">{formatDuration(entry.duration)}</p>{earnings > 0 && <p className="text-xs text-[#0891B2]">{formatCurrency(earnings)}</p>}</TableCell>
                          {hasRowActions && <TableCell className="w-12">
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild><button type="button" className="rounded-md p-1.5 opacity-100 transition-all hover:bg-[#E2E8F0] sm:opacity-0 sm:group-hover:opacity-100" aria-label="Time entry actions"><MoreHorizontal size={16} className="text-[#475569]" /></button></DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {canCreate && canEdit && <DropdownMenuItem onClick={() => onContinue(entry)}><Play size={14} className="mr-2" />Continue</DropdownMenuItem>}
                                {canEdit && <DropdownMenuItem onClick={() => onEdit(entry)}><Edit3 size={14} className="mr-2" />Edit</DropdownMenuItem>}
                                {canCreate && <DropdownMenuItem onClick={() => onDuplicate(entry)}><Copy size={14} className="mr-2" />Duplicate</DropdownMenuItem>}
                                {canDelete && <DropdownMenuSeparator />}
                                {canDelete && <DropdownMenuItem onClick={() => onDelete(entry.id)} className="text-red-600"><Trash2 size={14} className="mr-2" />Delete</DropdownMenuItem>}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </TableCell>}
                        </motion.tr>
                      );
                    })}
                  </AnimatePresence>
                </TableBody>
              </Table>
            </div>
          );
        })}
      </div>

      {Object.keys(groupedEntries).length === 0 && <div className="p-12 text-center"><div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[#F1F5F9]"><Clock size={24} className="text-[#94A3B8]" /></div><p className="font-medium text-[#475569]">No time entries found</p><p className="mt-1 text-sm text-[#94A3B8]">Try a different date range or search term.</p></div>}
    </motion.div>
  );
}
