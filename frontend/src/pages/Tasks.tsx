// src/pages/Tasks.tsx

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getTasks as fetchTasksApi, getTaskById, createTask as createTaskApi, updateTask as updateTaskApi, deleteTask as deleteTaskApi, updateTaskStatus } from "@/features/tasks";
import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";
import { getUsers } from "@/features/users";
import { useNavigate, useSearchParams } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { AiInsightBadge, getTaskInsights } from "@/components/ai/AiInsightBadge";
import { motion, AnimatePresence, Reorder } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Calendar } from "@/components/ui/calendar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useToast } from "@/components/ui/use-toast";
import { cn } from "@/lib/utils";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { usePageCreateEvent } from "@/hooks/usePageCreateEvent";
import {
  CheckSquare,
  Square,
  CheckCircle2,
  Circle,
  Clock,
  Calendar as CalendarIcon,
  CalendarDays,
  CalendarClock,
  Plus,
  Search,
  Filter,
  SortAsc,
  SortDesc,
  MoreHorizontal,
  MoreVertical,
  Eye,
  Pencil,
  Trash2,
  Copy,
  Check,
  X,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  LayoutGrid,
  List,
  Columns,
  Flag,
  Tag,
  Paperclip,
  MessageSquare,
  Users,
  User,
  UserPlus,
  Star,
  StarOff,
  Bell,
  BellOff,
  Repeat,
  ArrowRight,
  ArrowUpRight,
  ArrowDownRight,
  RefreshCw,
  Play,
  Pause,
  RotateCcw,
  Target,
  Zap,
  Sparkles,
  Flame,
  AlertCircle,
  AlertTriangle,
  Info,
  CheckCheck,
  ListTodo,
  ListChecks,
  KanbanSquare,
  GripVertical,
  Briefcase,
  FolderOpen,
  FileText,
  Hash,
  AtSign,
  Link as LinkIcon,
  ExternalLink,
  Download,
  Upload,
  Settings,
  Inbox,
  Send,
  Archive,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import "./tasks-reference.css";
import { CoachMark } from "@/features/guidance/CoachMark";

// ============================================
// TYPES
// ============================================

interface SubTask {
  id: string;
  title: string;
  completed: boolean;
}

interface Task {
  id: string;
  title: string;
  description?: string;
  status: "backlog" | "todo" | "in_progress" | "completed" | "cancelled";
  priority: "low" | "medium" | "high";
  dueDate?: Date;
  startDate?: Date;
  completedDate?: Date;
  projectId?: string;
  project?: string;
  referenceDoctype?: "Lead" | "CRM Lead" | "Deal" | "CRM Deal" | "Organization" | "CRM Organization" | "Contact" | "Proposal" | "Contract" | "Invoice" | "";
  referenceDocname?: string;
  projectColor?: string;
  category: string;
  tags?: string[];
  assignees?: Assignee[];
  subtasks?: SubTask[];
  attachments?: number;
  comments?: number;
  isStarred: boolean;
  isRecurring: boolean;
  recurrence?: RecurrenceRule;
  estimatedTime?: number; // in minutes
  actualTime?: number; // in minutes
  createdBy: string;
  createdAt: Date;
  updatedAt?: Date;
}

interface Assignee {
  id: string;
  name: string;
  email: string;
  avatar?: string;
}

interface RecurrenceRule {
  frequency: "daily" | "weekly" | "monthly";
  interval: number;
  endDate?: Date;
}

interface Project {
  id: string;
  name: string;
  color: string;
  taskCount: number;
}

interface TaskReferenceContext {
  type: "Contact";
  id: string;
  label: string;
}

interface TaskCategory {
  id: string;
  name: string;
  icon: LucideIcon;
  color: string;
}

// ============================================
// CONSTANTS & DATA
// ============================================

const taskStatuses = [
  { id: "backlog", name: "Backlog", color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", icon: Inbox },
  { id: "todo", name: "Todo", color: "hsl(var(--primary))", bgColor: "hsl(var(--success) / 0.1)", icon: Circle },
  { id: "in_progress", name: "In Progress", color: "hsl(var(--info))", bgColor: "hsl(var(--info) / 0.1)", icon: Play },
  { id: "completed", name: "Done", color: "hsl(var(--success))", bgColor: "hsl(var(--success) / 0.1)", icon: CheckCircle2 },
  { id: "cancelled", name: "Canceled", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", icon: X },
];

const taskPriorities = [
  { id: "low", name: "Low", color: "hsl(var(--muted-foreground))", bgColor: "hsl(var(--sunken))", icon: Flag },
  { id: "medium", name: "Medium", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: Flag },
  { id: "high", name: "High", color: "hsl(var(--warning))", bgColor: "hsl(var(--warning) / 0.1)", icon: Flag },
];

const taskCategories: TaskCategory[] = [
  { id: "follow_up", name: "Follow-up", icon: MessageSquare, color: "hsl(var(--primary))" },
  { id: "demo", name: "Demo", icon: CalendarClock, color: "hsl(var(--info))" },
  { id: "proposal", name: "Proposal", icon: FileText, color: "hsl(var(--warning))" },
  { id: "qualification", name: "Qualification", icon: Target, color: "hsl(var(--success))" },
  { id: "internal", name: "Internal", icon: Briefcase, color: "hsl(var(--muted-foreground))" },
  { id: "handoff", name: "Handoff", icon: Users, color: "hsl(var(--primary))" },
  { id: "other", name: "Other", icon: FolderOpen, color: "hsl(var(--info))" },
];

const PROJECT_COLORS = ["hsl(var(--info))", "hsl(var(--success))", "hsl(var(--primary))", "hsl(var(--warning))", "#EC4899", "hsl(var(--destructive))", "hsl(var(--info))", "hsl(var(--warning))"];
const DEFAULT_TASK_CATEGORY = "follow_up";










// ============================================

// UTILITY FUNCTIONS
// ============================================

const formatDate = (date: Date): string => {
  return format(date, "MMM d, yyyy");
};

const formatShortDate = (date: Date): string => {
  return format(date, "MMM d");
};

const formatTime = (minutes: number): string => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
};

const getStatusInfo = (statusId: string) => {
  return taskStatuses.find((s) => s.id === statusId) || taskStatuses[0];
};

const getPriorityInfo = (priorityId: string) => {
  return taskPriorities.find((p) => p.id === priorityId) || taskPriorities[0];
};

const getCategoryInfo = (categoryId: string) => {
  return taskCategories.find((c) => c.id === categoryId) || taskCategories[taskCategories.length - 1];
};

const isUuid = (value?: string) => (
  typeof value === "string"
  && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
);

const getProjectColor = (key?: string): string => {
  if (!key) {
    return "hsl(var(--primary))";
  }

  const hash = [...key].reduce((sum, char) => sum + char.charCodeAt(0), 0);
  return PROJECT_COLORS[hash % PROJECT_COLORS.length];
};

const mapApiStatusToTaskStatus = (status?: string): Task["status"] => {
  switch (String(status || "").toUpperCase()) {
    case "PENDING":
    case "BACKLOG":
      return "backlog";
    case "IN_PROGRESS":
      return "in_progress";
    case "DONE":
    case "COMPLETED":
      return "completed";
    case "CANCELLED":
      return "cancelled";
    default:
      return "todo";
  }
};

const mapTaskStatusToApiStatus = (status?: Task["status"]): string => {
  switch (status) {
    case "backlog":
      return "PENDING";
    case "in_progress":
      return "IN_PROGRESS";
    case "completed":
      return "DONE";
    case "cancelled":
      return "CANCELLED";
    default:
      return "TODO";
  }
};

const mapApiPriorityToTaskPriority = (priority?: string): Task["priority"] => {
  const normalized = String(priority || "").toUpperCase();
  if (normalized === "LOW" || normalized === "MEDIUM" || normalized === "HIGH") {
    return normalized.toLowerCase() as Task["priority"];
  }

  return "medium";
};

const mapApiTaskToTask = (task: any): Task => ({
  id: String(task.id),
  title: task.title,
  description: task.description || "",
  status: mapApiStatusToTaskStatus(task.status),
  priority: mapApiPriorityToTaskPriority(task.priority),
  dueDate: task.dueDate ? new Date(task.dueDate) : undefined,
  startDate: task.startDate ? new Date(task.startDate) : undefined,
  completedDate: task.completedAt ? new Date(task.completedAt) : undefined,
  projectId: task.project?.id || undefined,
  project: task.project?.name || undefined,
  referenceDoctype: task.referenceDoctype || "",
  referenceDocname: task.referenceDocname || "",
  projectColor: getProjectColor(task.project?.id || task.project?.name || task.id),
  category: typeof task.category === "string" && task.category ? task.category : DEFAULT_TASK_CATEGORY,
  tags: Array.isArray(task.tags) ? task.tags : [],
  assignees: task.assignedTo
    ? [{
      id: String(task.assignedTo.id),
      name: `${task.assignedTo.user?.firstName || ""} ${task.assignedTo.user?.lastName || ""}`.trim() || "Unassigned",
      email: task.assignedTo.user?.email || "",
      avatar: task.assignedTo.user?.avatar || undefined,
    }]
    : [],
  subtasks: Array.isArray(task.subtasks)
    ? task.subtasks.map((subtask: any) => ({
      id: String(subtask.id),
      title: subtask.title,
      completed: Boolean(subtask.completed),
    }))
    : [],
  attachments: Number(task.attachmentCount || 0),
  comments: Number(task.commentCount || 0),
  isStarred: task.isStarred === true,
  isRecurring: task.isRecurring === true,
  estimatedTime: typeof task.estimatedTime === "number" ? task.estimatedTime : undefined,
  actualTime: typeof task.actualTime === "number" ? task.actualTime : undefined,
  createdBy: `${task.createdBy?.user?.firstName || ""} ${task.createdBy?.user?.lastName || ""}`.trim() || "System",
  createdAt: new Date(task.createdAt),
  updatedAt: task.updatedAt ? new Date(task.updatedAt) : undefined,
});

const buildTaskPayload = (data: Partial<Task>, canAssign = true) => ({
  title: data.title,
  description: data.description || "",
  status: mapTaskStatusToApiStatus(data.status || "todo"),
  priority: String(data.priority || "medium").toUpperCase(),
  dueDate: data.dueDate ? data.dueDate.toISOString() : null,
  startDate: data.startDate ? data.startDate.toISOString() : null,
  ...(canAssign ? { assignedToId: data.assignees?.[0]?.id || null } : {}),
  projectId: data.projectId || null,
  referenceDoctype: data.referenceDoctype || null,
  referenceDocname: data.referenceDocname || null,
  estimatedHours: typeof data.estimatedTime === "number" ? data.estimatedTime / 60 : null,
  actualMinutes: typeof data.actualTime === "number" ? data.actualTime : null,
  category: data.category || DEFAULT_TASK_CATEGORY,
  tags: data.tags || [],
  subtasks: (data.subtasks || []).map((subtask) => ({
    ...(isUuid(subtask.id) ? { id: subtask.id } : {}),
    title: subtask.title,
    completed: Boolean(subtask.completed),
  })),
  isStarred: data.isStarred === true,
  isRecurring: data.isRecurring === true,
});

const getInitials = (name: string): string => {
  return name.split(" ").map((n) => n[0]).join("").toUpperCase();
};

const isOverdue = (task: Task): boolean => {
  if (!task.dueDate || task.status === "completed" || task.status === "cancelled") return false;
  return new Date(task.dueDate) < new Date();
};

const isDueToday = (task: Task): boolean => {
  if (!task.dueDate) return false;
  const today = new Date();
  const dueDate = new Date(task.dueDate);
  return (
    dueDate.getDate() === today.getDate() &&
    dueDate.getMonth() === today.getMonth() &&
    dueDate.getFullYear() === today.getFullYear()
  );
};

const isDueSoon = (task: Task): boolean => {
  if (!task.dueDate || isDueToday(task)) return false;
  const today = new Date();
  const dueDate = new Date(task.dueDate);
  const diffDays = Math.ceil((dueDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  return diffDays > 0 && diffDays <= 3;
};

const getSubtaskProgress = (subtasks?: SubTask[]): number => {
  if (!subtasks || subtasks.length === 0) return 0;
  const completed = subtasks.filter((st) => st.completed).length;
  return Math.round((completed / subtasks.length) * 100);
};

// ============================================
// STAT CARD COMPONENT
// ============================================

const StatCard = ({
  title,
  value,
  subtitle,
  icon: Icon,
  color,
  trend,
  delay = 0,
}: {
  title: string;
  value: number | string;
  subtitle?: string;
  icon: LucideIcon;
  color: string;
  trend?: { value: number; label: string };
  delay?: number;
}) => {
  const tone = title === "Total Tasks" ? "purple" : title === "To Do" || title === "Completed" ? "green" : title === "In Progress" ? "blue" : "red";
  const ring = title === "To Do" || title === "In Progress";
  const line = title === "To Do" || title === "In Progress" || title === "Overdue";
  const squiggle = title === "Total Tasks" || title === "Completed";
  return (
    <motion.article initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay }} className="tk-stat-card">
      <div className="tk-stat-top">
        <span className={`tk-stat-icon ${tone}`}><Icon size={16} strokeWidth={2.2} /></span>
        <div className="tk-stat-text">
          <span className="tk-stat-title">{title}</span>
          <strong className="tk-stat-value">{value}</strong>
          {subtitle && <span className="tk-stat-sub">{subtitle}</span>}
          {trend && <span className="tk-stat-trend"><ArrowUpRight size={11} />{Math.abs(trend.value)}% {trend.label}</span>}
        </div>
        {ring && <svg className="tk-ring" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="16" fill="none" stroke="#e9e9f2" strokeWidth="3.5"/><circle cx="20" cy="20" r="16" fill="none" stroke={color} strokeWidth="3.5" strokeLinecap="round" strokeDasharray={title === "To Do" ? "75 100" : "28 100"} transform="rotate(-90 20 20)"/></svg>}
      </div>
      {line && <span className={`tk-line ${tone}`} />}
      {squiggle && <svg className="tk-squiggle" viewBox="0 0 200 16" preserveAspectRatio="none" aria-hidden="true"><path d="M0 8 Q 10 2 20 8 T 40 8 T 60 8 T 80 8 T 100 8 T 120 8 T 140 8 T 160 8 T 180 8 T 200 8" fill="none" stroke={color} strokeWidth="2"/></svg>}
    </motion.article>
  );
};

const TaskOverview = ({
  tasks,
  total,
  todo,
  inProgress,
  overdue,
  completed,
}: {
  tasks: Task[];
  total: number;
  todo: number;
  inProgress: number;
  overdue: number;
  completed: number;
}) => {
  const safeTotal = Math.max(total, 1);
  const stops = [
    { label: "To Do", value: todo, color: "#3f8cf3" },
    { label: "In Progress", value: inProgress, color: "#5b4bd5" },
    { label: "Overdue", value: overdue, color: "#e5484d" },
    { label: "Completed", value: completed, color: "#28c76f" },
  ];
  const chartStops = [
    { value: tasks.filter(isOverdue).length, color: "#e5484d" },
    { value: tasks.filter((task) => task.status === "todo" && !isOverdue(task)).length, color: "#3f8cf3" },
    { value: tasks.filter((task) => task.status === "in_progress" && !isOverdue(task)).length, color: "#5b4bd5" },
    { value: tasks.filter((task) => task.status === "backlog" && !isOverdue(task)).length, color: "#8b5cf6" },
    { value: completed, color: "#28c76f" },
  ];
  const chartTotal = Math.max(1, chartStops.reduce((sum, item) => sum + item.value, 0));
  let cursor = 0;
  const gradient = total === 0 ? "#e8e8f0 0deg 360deg" : chartStops.map((item) => {
    const start = cursor;
    cursor += (item.value / chartTotal) * 360;
    return `${item.color} ${start}deg ${cursor}deg`;
  }).join(", ");

  return (
    <section className="tk-side-card tk-overview">
      <div className="tk-side-head tk-overview-head">
        <h2>Task Overview</h2>
        <span className="tk-mini-select">All Tasks</span>
      </div>
      <div className="tk-overview-body">
        <div className="tk-donut" style={{ "--tk-donut": `conic-gradient(${gradient || "#e8e8f0 0deg 360deg"})` } as React.CSSProperties} role="img" aria-label={`Task overview chart: ${total} tasks`}>
          <strong className="tk-donut-value">{total}</strong><span className="tk-donut-label">Tasks</span>
        </div>
        <ul className="tk-legend">{stops.map((item) => <li key={item.label}><i className="tk-dot" style={{backgroundColor:item.color}}/><span>{item.label}</span><strong className="tk-legend-val">{item.value} ({Math.round((item.value / safeTotal) * 100)}%)</strong></li>)}</ul>
      </div>
    </section>
  );
};

// ============================================
// TASK LIST ITEM COMPONENT
// ============================================

const TaskListItem = ({
  task,
  onToggleComplete,
  onToggleStar,
  onDuplicate,
  onArchive,
  onClick,
  onEdit,
  onDelete,
  canCreate = true,
  canUpdate = true,
  canDelete = true,
}: {
  task: Task;
  onToggleComplete: () => void;
  onToggleStar: () => void;
  onDuplicate: () => void;
  onArchive: () => void;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canCreate?: boolean;
  canUpdate?: boolean;
  canDelete?: boolean;
}) => {
  const statusInfo = getStatusInfo(task.status);
  const priorityInfo = getPriorityInfo(task.priority);
  const categoryInfo = getCategoryInfo(task.category);
  const CategoryIcon = categoryInfo.icon;
  const subtaskProgress = getSubtaskProgress(task.subtasks);
  const overdue = isOverdue(task);
  const dueToday = isDueToday(task);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      whileHover={{ backgroundColor: "hsl(var(--subtle))" }}
      className={cn(
        "group flex items-start gap-4 p-4 border-b border-border cursor-pointer transition-all",
        task.status === "completed" && "opacity-60"
      )}
      onClick={onClick}
    >
      {/* Checkbox */}
      <div className="pt-0.5" onClick={(e) => e.stopPropagation()}>
        <button
          onClick={onToggleComplete}
          disabled={!canUpdate}
          className={cn(
            "w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all",
            task.status === "completed"
              ? "bg-success border-success text-foreground"
              : canUpdate
                ? "border-border hover:border-primary"
                : "border-border cursor-default"
          )}
        >
          {task.status === "completed" && <Check size={12} />}
        </button>
      </div>

      {/* Main Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            {/* Title & Star */}
            <div className="flex items-center gap-2">
              <h3
                className={cn(
                  "font-medium text-foreground truncate",
                  task.status === "completed" && "line-through text-muted-foreground"
                )}
              >
                {task.title}
              </h3>
              {canUpdate ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    onToggleStar();
                  }}
                  className="opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  {task.isStarred ? (
                    <Star size={16} className="text-warning fill-warning" />
                  ) : (
                    <Star size={16} className="text-muted-foreground hover:text-warning" />
                  )}
                </button>
              ) : null}
              {task.isRecurring && (
                <Repeat size={14} className="text-muted-foreground" />
              )}
            </div>

            {/* Meta Info */}
            <div className="flex items-center flex-wrap gap-3 mt-2">
              {/* Deal */}
              {task.project && (
                <span
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium"
                  style={{
                    backgroundColor: `${task.projectColor}15`,
                    color: task.projectColor,
                  }}
                >
                  <Hash size={10} />
                  {task.project}
                </span>
              )}

              {/* Priority */}
              <span
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium"
                style={{
                  backgroundColor: priorityInfo.bgColor,
                  color: priorityInfo.color,
                }}
              >
                <Flag size={10} />
                {priorityInfo.name}
              </span>

              {/* Due Date */}
              {task.dueDate && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-medium",
                    overdue && "bg-destructive text-destructive",
                    dueToday && !overdue && "bg-warning text-warning",
                    !overdue && !dueToday && "bg-subtle text-muted-foreground"
                  )}
                >
                  <CalendarIcon size={10} />
                  {overdue ? "Overdue" : dueToday ? "Today" : formatShortDate(task.dueDate)}
                </span>
              )}

              {/* Subtasks */}
              {task.subtasks && task.subtasks.length > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <ListChecks size={12} />
                  {task.subtasks.filter((st) => st.completed).length}/{task.subtasks.length}
                </span>
              )}

              {/* Attachments */}
              {task.attachments && task.attachments > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <Paperclip size={12} />
                  {task.attachments}
                </span>
              )}

              {/* Comments */}
              {task.comments && task.comments > 0 && (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  <MessageSquare size={12} />
                  {task.comments}
                </span>
              )}
            </div>

            {/* AI Insight Badges */}
            {(() => {
              const insights = getTaskInsights(task);
              return insights.length > 0 ? (
                <div className="flex flex-wrap gap-1 mt-2">
                  {insights.map((type) => (
                    <AiInsightBadge key={type} type={type} size="sm" />
                  ))}
                </div>
              ) : null;
            })()}

            {/* Subtask Progress */}
            {task.subtasks && task.subtasks.length > 0 && (
              <div className="mt-2 max-w-[200px]">
                <Progress value={subtaskProgress} className="h-1.5" />
              </div>
            )}
          </div>

          {/* Right Side */}
          <div className="flex items-center gap-3">
            {/* Assignees */}
            {task.assignees && task.assignees.length > 0 && (
              <div className="flex -space-x-2">
                {task.assignees.slice(0, 3).map((assignee) => (
                  <Avatar key={assignee.id} className="h-7 w-7 border-2 border-card">
                    <AvatarImage src={assignee.avatar} />
                    <AvatarFallback className="text-xs bg-border">
                      {getInitials(assignee.name)}
                    </AvatarFallback>
                  </Avatar>
                ))}
                {task.assignees.length > 3 && (
                  <div className="h-7 w-7 rounded-full bg-subtle border-2 border-card flex items-center justify-center text-xs font-medium text-muted-foreground">
                    +{task.assignees.length - 3}
                  </div>
                )}
              </div>
            )}

            {/* Actions */}
            <div
              className="opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={(e) => e.stopPropagation()}
            >
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md">
                    <MoreHorizontal size={16} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48 rounded-md">
                  <DropdownMenuItem onClick={onClick} className="rounded-md">
                    <Eye size={14} className="mr-2" /> View Details
                  </DropdownMenuItem>
                  {canUpdate ? (
                    <DropdownMenuItem onClick={onEdit} className="rounded-md">
                      <Pencil size={14} className="mr-2" /> Edit Task
                    </DropdownMenuItem>
                  ) : null}
                  {canUpdate ? (
                    <DropdownMenuItem onClick={onToggleStar} className="rounded-md">
                      <Star size={14} className="mr-2" />
                      {task.isStarred ? "Remove Star" : "Add Star"}
                    </DropdownMenuItem>
                  ) : null}
                  {canUpdate || canCreate || canDelete ? <DropdownMenuSeparator /> : null}
                  {canCreate ? (
                    <DropdownMenuItem onClick={onDuplicate} className="rounded-md">
                      <Copy size={14} className="mr-2" /> Duplicate
                    </DropdownMenuItem>
                  ) : null}
                  {canUpdate ? (
                    <DropdownMenuItem onClick={onArchive} className="rounded-md">
                      <Archive size={14} className="mr-2" /> Archive
                    </DropdownMenuItem>
                  ) : null}
                  {(canDelete && (canUpdate || canCreate)) ? <DropdownMenuSeparator /> : null}
                  {canDelete ? (
                    <DropdownMenuItem onClick={onDelete} className="rounded-md text-destructive">
                      <Trash2 size={14} className="mr-2" /> Delete
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

// ============================================
// TASK CARD COMPONENT (GRID VIEW)
// ============================================

const TaskCard = ({
  task,
  onToggleComplete,
  onToggleStar,
  onClick,
  onEdit,
  onDelete,
  canUpdate = true,
  canDelete = true,
  delay = 0,
}: {
  task: Task;
  onToggleComplete: () => void;
  onToggleStar: () => void;
  onClick: () => void;
  onEdit: () => void;
  onDelete: () => void;
  canUpdate?: boolean;
  canDelete?: boolean;
  delay?: number;
}) => {
  const statusInfo = getStatusInfo(task.status);
  const priorityInfo = getPriorityInfo(task.priority);
  const categoryInfo = getCategoryInfo(task.category);
  const CategoryIcon = categoryInfo.icon;
  const subtaskProgress = getSubtaskProgress(task.subtasks);
  const overdue = isOverdue(task);
  const dueToday = isDueToday(task);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay }}
      whileHover={{ y: -4 }}
      className={cn(
        "relative bg-card rounded-md border overflow-hidden transition-all group cursor-pointer",
        task.status === "completed"
          ? "border-border opacity-70"
          : "border-border hover:border-primary/30 hover:shadow-lg "
      )}
      onClick={onClick}
    >
      {/* Priority Indicator */}
      <div
        className="absolute top-0 left-0 right-0 h-1"
        style={{ backgroundColor: priorityInfo.color }}
      />

      {/* Actions */}
      <div
        className="absolute top-3 right-3 z-10 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1"
        onClick={(e) => e.stopPropagation()}
      >
        {canUpdate ? (
          <button
            onClick={onToggleStar}
            className="p-1.5 rounded-md bg-card backdrop-blur-sm hover:bg-card"
          >
            {task.isStarred ? (
              <Star size={14} className="text-warning fill-warning" />
            ) : (
              <Star size={14} className="text-muted-foreground" />
            )}
          </button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7 rounded-md bg-card backdrop-blur-sm hover:bg-card">
              <MoreHorizontal size={14} />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44 rounded-md">
            <DropdownMenuItem onClick={onClick} className="rounded-md text-sm">
              <Eye size={14} className="mr-2" /> View
            </DropdownMenuItem>
            {canUpdate ? (
              <DropdownMenuItem onClick={onEdit} className="rounded-md text-sm">
                <Pencil size={14} className="mr-2" /> Edit
              </DropdownMenuItem>
            ) : null}
            {canDelete ? <DropdownMenuSeparator /> : null}
            {canDelete ? (
              <DropdownMenuItem onClick={onDelete} className="rounded-md text-sm text-destructive">
                <Trash2 size={14} className="mr-2" /> Delete
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="p-4 pt-5">
        {/* Deal & Category */}
        <div className="flex items-center gap-2 mb-3">
          {task.project && (
            <span
              className="text-xs font-medium px-2 py-0.5 rounded-md"
              style={{
                backgroundColor: `${task.projectColor}15`,
                color: task.projectColor,
              }}
            >
              {task.project}
            </span>
          )}
          <span
            className="text-xs font-medium px-2 py-0.5 rounded-md"
            style={{
              backgroundColor: `${categoryInfo.color}15`,
              color: categoryInfo.color,
            }}
          >
            <CategoryIcon size={10} className="inline mr-1" />
            {categoryInfo.name}
          </span>
        </div>

        {/* Title */}
        <div className="flex items-start gap-3 mb-3">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleComplete();
            }}
            className={cn(
              "w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all flex-shrink-0 mt-0.5",
              task.status === "completed"
                ? "bg-success border-success text-foreground"
                : "border-border hover:border-primary"
            )}
          >
            {task.status === "completed" && <Check size={12} />}
          </button>
          <h3
            className={cn(
              "font-semibold text-foreground line-clamp-2",
              task.status === "completed" && "line-through text-muted-foreground"
            )}
          >
            {task.title}
          </h3>
        </div>

        {/* Description */}
        {task.description && (
          <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
            {task.description}
          </p>
        )}

        {/* Subtasks Progress */}
        {task.subtasks && task.subtasks.length > 0 && (
          <div className="mb-3">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-muted-foreground">Subtasks</span>
              <span className="font-medium text-foreground">
                {task.subtasks.filter((st) => st.completed).length}/{task.subtasks.length}
              </span>
            </div>
            <Progress value={subtaskProgress} className="h-1.5" />
          </div>
        )}

        {/* Due Date & Priority */}
        <div className="flex items-center gap-2 mb-3">
          {task.dueDate && (
            <span
              className={cn(
                "inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium",
                overdue && "bg-destructive text-destructive",
                dueToday && !overdue && "bg-warning text-warning",
                !overdue && !dueToday && "bg-subtle text-muted-foreground"
              )}
            >
              <CalendarIcon size={12} />
              {overdue ? "Overdue" : dueToday ? "Today" : formatShortDate(task.dueDate)}
            </span>
          )}
          <span
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium"
            style={{
              backgroundColor: priorityInfo.bgColor,
              color: priorityInfo.color,
            }}
          >
            <Flag size={12} />
            {priorityInfo.name}
          </span>
        </div>

        {/* AI Insight Badges */}
        {(() => {
          const insights = getTaskInsights(task);
          return insights.length > 0 ? (
            <div className="flex flex-wrap gap-1 mb-3">
              {insights.map((type) => (
                <AiInsightBadge key={type} type={type} />
              ))}
            </div>
          ) : null;
        })()}

        {/* Footer */}
        <div className="flex items-center justify-between pt-3 border-t border-border">
          {/* Assignees */}
          <div className="flex -space-x-2">
            {task.assignees?.slice(0, 4).map((assignee) => (
              <Avatar key={assignee.id} className="h-6 w-6 border-2 border-card">
                <AvatarImage src={assignee.avatar} />
                <AvatarFallback className="text-[10px] bg-border">
                  {getInitials(assignee.name)}
                </AvatarFallback>
              </Avatar>
            ))}
            {task.assignees && task.assignees.length > 4 && (
              <div className="h-6 w-6 rounded-full bg-subtle border-2 border-card flex items-center justify-center text-[10px] font-medium text-muted-foreground">
                +{task.assignees.length - 4}
              </div>
            )}
          </div>

          {/* Meta */}
          <div className="flex items-center gap-3 text-muted-foreground">
            {task.attachments && task.attachments > 0 && (
              <span className="flex items-center gap-1 text-xs">
                <Paperclip size={12} />
                {task.attachments}
              </span>
            )}
            {task.comments && task.comments > 0 && (
              <span className="flex items-center gap-1 text-xs">
                <MessageSquare size={12} />
                {task.comments}
              </span>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};

// ============================================
// KANBAN COLUMN COMPONENT
// ============================================

const KanbanColumn = ({
  status,
  tasks,
  onTaskClick,
  onToggleComplete,
  onToggleStar,
  onEdit,
  onDelete,
  onStatusChange,
  canUpdate = true,
  canDelete = true,
}: {
  status: typeof taskStatuses[0];
  tasks: Task[];
  onTaskClick: (task: Task) => void;
  onToggleComplete: (task: Task) => void;
  onToggleStar: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
  onStatusChange: (taskId: string, newStatus: string) => void;
  canUpdate?: boolean;
  canDelete?: boolean;
}) => {
  const StatusIcon = status.icon;
  const [isDragOver, setIsDragOver] = useState(false);

  return (
    <div className="flex-shrink-0 w-[320px]">
      {/* Column Header */}
      <div
        className="rounded-t-xl p-4 border border-b-0"
        style={{ backgroundColor: status.bgColor, borderColor: `${status.color}30` }}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div
              className="w-8 h-8 rounded-md flex items-center justify-center"
              style={{ backgroundColor: `${status.color}20` }}
            >
              <StatusIcon size={16} style={{ color: status.color }} />
            </div>
            <div>
              <h3 className="font-semibold text-foreground text-sm">{status.name}</h3>
              <p className="text-xs text-muted-foreground">{tasks.length} tasks</p>
            </div>
          </div>
          <span
            className="px-2 py-1 rounded-md text-xs font-bold"
            style={{ backgroundColor: `${status.color}20`, color: status.color }}
          >
            {tasks.length}
          </span>
        </div>
      </div>

      {/* Column Body */}
      <div
        className={cn(
          "min-h-[400px] max-h-[calc(100vh-350px)] overflow-y-auto p-3 space-y-3 rounded-b-xl border border-t-0 transition-all duration-200",
          isDragOver ? "bg-primary/5 ring-2 ring-primary ring-inset" : "bg-background/50"
        )}
        style={{ borderColor: `${status.color}20` }}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setIsDragOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false); }}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragOver(false);
          const taskId = e.dataTransfer.getData("text/plain");
          if (taskId) onStatusChange(taskId, status.id);
        }}
      >
        <AnimatePresence>
          {tasks.map((task, index) => {
            const priorityInfo = getPriorityInfo(task.priority);
            const overdue = isOverdue(task);
            const dueToday = isDueToday(task);

            return (
              <div
                key={task.id}
                draggable={canUpdate}
                onDragStart={(e) => {
                  if (!canUpdate) return;
                  e.dataTransfer.setData("text/plain", task.id);
                  e.dataTransfer.effectAllowed = "move";
                }}
                className="cursor-grab active:cursor-grabbing"
              >
                <motion.div
                  layout
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  transition={{ delay: index * 0.05 }}
                  whileHover={{ y: -2 }}
                  onClick={() => onTaskClick(task)}
                  className="bg-card rounded-card border border-border p-3 hover:shadow-md hover:border-border transition-all group"
                >
                  {/* Priority Bar */}
                  <div
                    className="w-full h-1 rounded-full mb-3"
                    style={{ backgroundColor: priorityInfo.color }}
                  />

                  {/* Title */}
                  <div className="flex items-start gap-2 mb-2">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleComplete(task);
                      }}
                      className={cn(
                        "w-4 h-4 rounded-full border-2 flex items-center justify-center transition-all flex-shrink-0 mt-0.5",
                        task.status === "completed"
                          ? "bg-success border-success text-foreground"
                          : canUpdate
                            ? "border-border hover:border-primary"
                            : "border-border cursor-default"
                      )}
                    >
                      {task.status === "completed" && <Check size={10} />}
                    </button>
                    <h4
                      className={cn(
                        "font-medium text-foreground text-sm line-clamp-2",
                        task.status === "completed" && "line-through text-muted-foreground"
                      )}
                    >
                      {task.title}
                    </h4>
                  </div>
                  {/* Deal */}
                  {task.project && (
                    <span
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium mb-2"
                      style={{
                        backgroundColor: `${task.projectColor}15`,
                        color: task.projectColor,
                      }}
                    >
                      <Hash size={10} />
                      {task.project}
                    </span>
                  )}

                  {/* Due Date */}
                  {task.dueDate && (
                    <div className="mb-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium",
                          overdue && "bg-destructive text-destructive",
                          dueToday && !overdue && "bg-warning text-warning",
                          !overdue && !dueToday && "bg-subtle text-muted-foreground"
                        )}
                      >
                        <CalendarIcon size={10} />
                        {overdue ? "Overdue" : dueToday ? "Today" : formatShortDate(task.dueDate)}
                      </span>
                    </div>
                  )}

                  {/* Subtasks */}
                  {task.subtasks && task.subtasks.length > 0 && (
                    <div className="mb-2">
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <ListChecks size={12} />
                        <span>
                          {task.subtasks.filter((st) => st.completed).length}/{task.subtasks.length}
                        </span>
                        <Progress
                          value={getSubtaskProgress(task.subtasks)}
                          className="h-1 flex-1"
                        />
                      </div>
                    </div>
                  )}

                  {/* Footer */}
                  <div className="flex items-center justify-between pt-2 border-t border-border">
                    {/* Assignees */}
                    <div className="flex -space-x-1">
                      {task.assignees?.slice(0, 3).map((assignee) => (
                        <Avatar key={assignee.id} className="h-5 w-5 border border-card">
                          <AvatarImage src={assignee.avatar} />
                          <AvatarFallback className="text-[8px] bg-border">
                            {getInitials(assignee.name)}
                          </AvatarFallback>
                        </Avatar>
                      ))}
                    </div>

                    {/* Actions */}
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      {canUpdate ? (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleStar(task);
                          }}
                          className="p-1 rounded hover:bg-brand-hover"
                        >
                          {task.isStarred ? (
                            <Star size={12} className="text-warning fill-warning" />
                          ) : (
                            <Star size={12} className="text-muted-foreground" />
                          )}
                        </button>
                      ) : null}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                          <button className="p-1 rounded hover:bg-brand-hover">
                            <MoreHorizontal size={12} className="text-muted-foreground" />
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-40 rounded-md">
                          {canUpdate ? (
                            <DropdownMenuItem onClick={() => onEdit(task)} className="rounded-md text-sm">
                              <Pencil size={12} className="mr-2" /> Edit
                            </DropdownMenuItem>
                          ) : null}
                          {canDelete ? (
                            <DropdownMenuItem onClick={() => onDelete(task)} className="rounded-md text-sm text-destructive">
                              <Trash2 size={12} className="mr-2" /> Delete
                            </DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                </motion.div>
              </div>
            );
          })}
        </AnimatePresence>

        {tasks.length === 0 && (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <StatusIcon size={24} className="text-muted-foreground mb-2" />
            <p className="text-sm text-muted-foreground">No tasks</p>
            <p className="text-xs text-muted-foreground mt-0.5">Drag tasks here</p>
          </div>
        )}

        {/* Drop indicator */}
        {isDragOver && (
          <div className="border-2 border-dashed border-primary rounded-lg p-3 flex items-center justify-center">
            <p className="text-xs text-primary font-medium">Drop to move to {status.name}</p>
          </div>
        )}
      </div>
    </div>
  );
};

// ============================================
// TASK FORM DIALOG
// ============================================

const TaskFormDialog = ({
  isOpen,
  onClose,
  task,
  onSubmit,
  projects = [],
  initialReference,
  canAssign = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
  onSubmit: (data: Partial<Task>) => boolean | Promise<boolean>;
  projects?: Project[];
  initialReference?: TaskReferenceContext | null;
  canAssign?: boolean;
}) => {
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    status: "todo" as Task["status"],
    priority: "medium" as Task["priority"],
    category: DEFAULT_TASK_CATEGORY,
    project: "none",
    referenceDoctype: "" as Task["referenceDoctype"],
    referenceDocname: "",
    dueDate: undefined as Date | undefined,
    estimatedTime: "",
    tags: "",
    isRecurring: false,
  });
  const [selectedAssignees, setSelectedAssignees] = useState<Assignee[]>([]);
  const [subtasks, setSubtasks] = useState<SubTask[]>([]);
  const [newSubtask, setNewSubtask] = useState("");
  const [availableUsers, setAvailableUsers] = useState<Assignee[]>([]);
  const [assigneeSearch, setAssigneeSearch] = useState("");
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Fetch team members from API
  useEffect(() => {
    if (!isOpen || !canAssign) {
      setAvailableUsers([]);
      return;
    }
    let cancelled = false;
    const fetchUsers = async () => {
      setLoadingUsers(true);
      try {
        const data = await getUsers();
        if (!cancelled) {
          setAvailableUsers(
            data
              .map((u: any) => ({
              id: String(u.employeeId || ""),
              name: u.fullName || `${u.firstName || ""} ${u.lastName || ""}`.trim() || "Unknown",
              email: u.email || "",
              avatar: u.avatar || "",
            }))
              .filter((user) => user.id)
          );
        }
      } catch {
        // silently fail — just no users to pick from
      } finally {
        if (!cancelled) setLoadingUsers(false);
      }
    };
    fetchUsers();
    return () => { cancelled = true; };
  }, [canAssign, isOpen]);

  useEffect(() => {
    if (task) {
      setFormData({
        title: task.title,
        description: task.description || "",
        status: task.status,
        priority: task.priority,
        category: task.category,
        project: task.projectId || "none",
        referenceDoctype: task.referenceDoctype || "",
        referenceDocname: task.referenceDocname || "",
        dueDate: task.dueDate,
        estimatedTime: task.estimatedTime?.toString() || "",
        tags: task.tags?.join(", ") || "",
        isRecurring: task.isRecurring,
      });
      setSelectedAssignees(task.assignees || []);
      setSubtasks(task.subtasks || []);
    } else {
      setFormData({
        title: "",
        description: "",
        status: "todo",
        priority: "medium",
        category: DEFAULT_TASK_CATEGORY,
        project: "none",
        referenceDoctype: initialReference?.type || "",
        referenceDocname: initialReference?.id || "",
        dueDate: undefined,
        estimatedTime: "",
        tags: "",
        isRecurring: false,
      });
      setSelectedAssignees([]);
      setSubtasks([]);
    }
  }, [initialReference, task, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim()) return;

    const selectedProject = formData.project !== "none" ? projects.find((p) => p.id === formData.project) : undefined;

    const didSave = await onSubmit({
      title: formData.title,
      description: formData.description,
      status: formData.status,
      priority: formData.priority,
      category: formData.category,
      projectId: selectedProject?.id,
      project: selectedProject?.name,
      projectColor: selectedProject?.color,
      referenceDoctype: formData.referenceDoctype,
      referenceDocname: formData.referenceDocname.trim(),
      dueDate: formData.dueDate,
      estimatedTime: formData.estimatedTime ? parseInt(formData.estimatedTime) : undefined,
      tags: formData.tags.split(",").map((t) => t.trim()).filter((t) => t),
      assignees: selectedAssignees,
      subtasks,
      isRecurring: formData.isRecurring,
    });

    if (didSave) {
      onClose();
    }
  };

  const addSubtask = () => {
    if (!newSubtask.trim()) return;
    setSubtasks([...subtasks, { id: `st_${Date.now()}`, title: newSubtask, completed: false }]);
    setNewSubtask("");
  };

  const removeSubtask = (id: string) => {
    setSubtasks(subtasks.filter((st) => st.id !== id));
  };

  const toggleSubtask = (id: string) => {
    setSubtasks(subtasks.map((st) => st.id === id ? { ...st, completed: !st.completed } : st));
  };

  const toggleAssignee = (assignee: Assignee) => {
    setSelectedAssignees((prev) =>
      prev.find((a) => a.id === assignee.id)
        ? prev.filter((a) => a.id !== assignee.id)
        : [assignee]
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        <div className="p-6 border-b border-border bg-brand-surface sticky top-0 bg-card z-10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {task ? "Edit Task" : "Create Task"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {task ? "Update task details" : "Add a new task to your list"}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Title */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">
              Task Title <span className="text-destructive">*</span>
            </Label>
            <Input
              value={formData.title}
              onChange={(e) => setFormData({ ...formData, title: e.target.value })}
              placeholder="Enter task title"
              required
              className="h-11 rounded-md"
            />
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Description</Label>
            <Textarea
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              placeholder="Add task description..."
              rows={3}
              className="rounded-md resize-none"
            />
          </div>

          {/* Status & Priority */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Status</Label>
              <Select
                value={formData.status}
                onValueChange={(val) => setFormData({ ...formData, status: val as Task["status"] })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {taskStatuses.map((status) => (
                    <SelectItem key={status.id} value={status.id} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <status.icon size={14} style={{ color: status.color }} />
                        {status.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Priority</Label>
              <Select
                value={formData.priority}
                onValueChange={(val) => setFormData({ ...formData, priority: val as Task["priority"] })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {taskPriorities.map((priority) => (
                    <SelectItem key={priority.id} value={priority.id} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <Flag size={14} style={{ color: priority.color }} />
                        {priority.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Deal & Category */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Deal</Label>
              <Select
                value={formData.project}
                onValueChange={(val) => setFormData({ ...formData, project: val })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue placeholder="Select deal" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="none" className="rounded-md">No Deal</SelectItem>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <div
                          className="w-3 h-3 rounded-full"
                          style={{ backgroundColor: project.color }}
                        />
                        {project.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Category</Label>
              <Select
                value={formData.category}
                onValueChange={(val) => setFormData({ ...formData, category: val })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  {taskCategories.map((category) => (
                    <SelectItem key={category.id} value={category.id} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <category.icon size={14} style={{ color: category.color }} />
                        {category.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* CRM Reference */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Reference Type</Label>
              <Select
                value={formData.referenceDoctype || "none"}
                onValueChange={(val) => setFormData({ ...formData, referenceDoctype: val === "none" ? "" : val as Task["referenceDoctype"] })}
              >
                <SelectTrigger className="h-11 rounded-md">
                  <SelectValue placeholder="Select reference" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="none" className="rounded-md">No Reference</SelectItem>
                  <SelectItem value="Lead" className="rounded-md">Lead</SelectItem>
                  <SelectItem value="Deal" className="rounded-md">Deal</SelectItem>
                  <SelectItem value="Organization" className="rounded-md">Organization</SelectItem>
                  <SelectItem value="Contact" className="rounded-md">Contact</SelectItem>
                  <SelectItem value="Proposal" className="rounded-md">Proposal</SelectItem>
                  <SelectItem value="Contract" className="rounded-md">Contract</SelectItem>
                  <SelectItem value="Invoice" className="rounded-md">Invoice</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Reference ID</Label>
              <Input
                value={formData.referenceDocname}
                onChange={(e) => setFormData({ ...formData, referenceDocname: e.target.value })}
                placeholder="Linked record ID"
                className="h-11 rounded-md"
              />
            </div>
          </div>

          {/* Due Date & Estimated Time */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Due Date</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      "h-11 w-full justify-start text-left font-normal rounded-md",
                      !formData.dueDate && "text-muted-foreground"
                    )}
                  >
                    <CalendarIcon size={16} className="mr-2" />
                    {formData.dueDate ? format(formData.dueDate, "PPP") : "Select date"}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0 rounded-md" align="start">
                  <Calendar
                    mode="single"
                    selected={formData.dueDate}
                    onSelect={(date) => setFormData({ ...formData, dueDate: date })}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            </div>
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Estimated Time (minutes)</Label>
              <div className="relative">
                <Clock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="number"
                  value={formData.estimatedTime}
                  onChange={(e) => setFormData({ ...formData, estimatedTime: e.target.value })}
                  placeholder="e.g., 120"
                  className="h-11 pl-10 rounded-md"
                />
              </div>
            </div>
          </div>

          {/* Assignees */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Assignees</Label>
            <div className="border border-border rounded-md p-3">
              {/* Selected Assignees */}
              {selectedAssignees.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-3">
                  {selectedAssignees.map((assignee) => (
                    <div
                      key={assignee.id}
                      className="flex items-center gap-2 px-2 py-1 bg-primary/10 rounded-md"
                    >
                      <Avatar className="h-5 w-5">
                        <AvatarImage src={assignee.avatar} />
                        <AvatarFallback className="text-xs">
                          {getInitials(assignee.name)}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-sm text-foreground">{assignee.name}</span>
                      {canAssign ? (
                        <button
                          type="button"
                          onClick={() => toggleAssignee(assignee)}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <X size={14} />
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}

              {canAssign ? <>
                {/* Search input */}
                <div className="relative mb-2">
                  <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={assigneeSearch}
                    onChange={(e) => setAssigneeSearch(e.target.value)}
                    placeholder="Search team members..."
                    className="w-full h-8 pl-8 pr-3 rounded-md bg-background border border-border text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary/30 transition-colors"
                  />
                </div>

                {/* Available Members List */}
                <div className="max-h-[160px] overflow-y-auto space-y-0.5">
                {loadingUsers ? (
                  <div className="flex items-center justify-center py-4">
                    <RefreshCw size={14} className="animate-spin text-muted-foreground mr-2" />
                    <span className="text-xs text-muted-foreground">Loading team members...</span>
                  </div>
                ) : (() => {
                  const filtered = availableUsers.filter(
                    (u) =>
                      u.name.toLowerCase().includes(assigneeSearch.toLowerCase()) ||
                      u.email.toLowerCase().includes(assigneeSearch.toLowerCase())
                  );
                  if (filtered.length === 0) {
                    return (
                      <div className="text-xs text-muted-foreground py-3 text-center">
                        {availableUsers.length === 0 ? "No team members found" : "No matching members"}
                      </div>
                    );
                  }
                  return filtered.map((user) => {
                    const isSelected = selectedAssignees.some((a) => a.id === user.id);
                    return (
                      <button
                        key={user.id}
                        type="button"
                        onClick={() => toggleAssignee(user)}
                        className={cn(
                          "flex items-center gap-3 w-full px-2.5 py-2 rounded-md text-left transition-colors",
                          isSelected
                            ? "bg-primary/8 border border-primary/20"
                            : "hover:bg-background border border-transparent"
                        )}
                      >
                        <Avatar className="h-7 w-7">
                          <AvatarImage src={user.avatar} />
                          <AvatarFallback className="text-[10px] bg-sunken">
                            {getInitials(user.name)}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{user.name}</p>
                          <p className="text-[10px] text-muted-foreground truncate">{user.email}</p>
                        </div>
                        {isSelected && (
                          <CheckCircle2 size={16} className="text-primary flex-shrink-0" />
                        )}
                      </button>
                    );
                  });
                })()}
                </div>
              </> : (
                <p className="text-xs text-muted-foreground">You can keep the existing assignee, but changing assignment requires task assignment permission.</p>
              )}
            </div>
          </div>

          {/* Subtasks */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Subtasks</Label>
            <div className="border border-border rounded-md p-3">
              {/* Existing Subtasks */}
              {subtasks.length > 0 && (
                <div className="space-y-2 mb-3">
                  {subtasks.map((subtask) => (
                    <div
                      key={subtask.id}
                      className="flex items-center gap-3 p-2 bg-background rounded-md"
                    >
                      <button
                        type="button"
                        onClick={() => toggleSubtask(subtask.id)}
                        className={cn(
                          "w-4 h-4 rounded border flex items-center justify-center transition-all",
                          subtask.completed
                            ? "bg-success border-success text-foreground"
                            : "border-border"
                        )}
                      >
                        {subtask.completed && <Check size={10} />}
                      </button>
                      <span
                        className={cn(
                          "flex-1 text-sm",
                          subtask.completed && "line-through text-muted-foreground"
                        )}
                      >
                        {subtask.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeSubtask(subtask.id)}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Add New Subtask */}
              <div className="flex items-center gap-2">
                <Input
                  value={newSubtask}
                  onChange={(e) => setNewSubtask(e.target.value)}
                  placeholder="Add a subtask..."
                  className="h-9 rounded-md"
                  onKeyPress={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addSubtask();
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={addSubtask}
                  className="rounded-md"
                >
                  <Plus size={14} />
                </Button>
              </div>
            </div>
          </div>

          {/* Tags */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">Tags</Label>
            <div className="relative">
              <Tag size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={formData.tags}
                onChange={(e) => setFormData({ ...formData, tags: e.target.value })}
                placeholder="Enter tags separated by commas"
                className="h-11 pl-10 rounded-md"
              />
            </div>
          </div>

          {/* Recurring Toggle */}
          <div className="flex items-center justify-between p-3 bg-background rounded-md">
            <div className="flex items-center gap-3">
              <Repeat size={18} className="text-muted-foreground" />
              <div>
                <span className="font-medium text-foreground">Recurring Task</span>
                <p className="text-xs text-muted-foreground">This task repeats on a schedule</p>
              </div>
            </div>
            <Switch
              checked={formData.isRecurring}
              onCheckedChange={(checked) => setFormData({ ...formData, isRecurring: checked })}
              className="data-[state=checked]:bg-primary"
            />
          </div>

          <DialogFooter className="pt-4 gap-3">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!formData.title.trim()}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              {task ? (
                <>
                  <Check size={16} className="mr-2" /> Update Task
                </>
              ) : (
                <>
                  <Plus size={16} className="mr-2" /> Create Task
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// TASK DETAILS DIALOG
// ============================================

const TaskDetailsDialog = ({
  isOpen,
  onClose,
  task,
  onEdit,
  onDelete,
  onOpenRelated,
  onToggleComplete,
  onToggleStar,
  onToggleSubtask,
  canUpdate = true,
  canDelete = true,
}: {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
  onEdit: () => void;
  onDelete: () => void;
  onOpenRelated: (task: Task) => void;
  onToggleComplete: () => void;
  onToggleStar: () => void;
  onToggleSubtask: (subtaskId: string) => void;
  canUpdate?: boolean;
  canDelete?: boolean;
}) => {
  if (!task) return null;

  const statusInfo = getStatusInfo(task.status);
  const priorityInfo = getPriorityInfo(task.priority);
  const categoryInfo = getCategoryInfo(task.category);
  const CategoryIcon = categoryInfo.icon;
  const StatusIcon = statusInfo.icon;
  const subtaskProgress = getSubtaskProgress(task.subtasks);
  const overdue = isOverdue(task);
  const hasRelatedRecord = Boolean(task.projectId || (task.referenceDoctype && task.referenceDocname));

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="p-6 border-b border-border bg-brand-surface">
          <div className="flex items-start justify-between">
            <div className="flex items-start gap-4">
              <button
                onClick={onToggleComplete}
                disabled={!canUpdate}
                className={cn(
                  "w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all mt-1",
                  task.status === "completed"
                    ? "bg-success border-success text-foreground"
                    : canUpdate
                      ? "border-border hover:border-primary"
                      : "border-border cursor-default"
                )}
              >
                {task.status === "completed" && <Check size={14} />}
              </button>
              <div>
                <h2
                  className={cn(
                    "text-xl font-bold text-foreground",
                    task.status === "completed" && "line-through text-muted-foreground"
                  )}
                >
                  {task.title}
                </h2>
                <div className="flex items-center gap-2 mt-2">
                  <span
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium"
                    style={{ backgroundColor: statusInfo.bgColor, color: statusInfo.color }}
                  >
                    <StatusIcon size={12} />
                    {statusInfo.name}
                  </span>
                  <span
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium"
                    style={{ backgroundColor: priorityInfo.bgColor, color: priorityInfo.color }}
                  >
                    <Flag size={12} />
                    {priorityInfo.name}
                  </span>
                </div>
              </div>
            </div>
            {canUpdate ? (
              <button
                onClick={onToggleStar}
                className="p-2 rounded-md hover:bg-brand-hover transition-colors"
              >
                {task.isStarred ? (
                  <Star size={20} className="text-warning fill-warning" />
                ) : (
                  <Star size={20} className="text-muted-foreground" />
                )}
              </button>
            ) : null}
          </div>
        </div>

          <div className="space-y-4 p-5">
          {/* Description */}
          {task.description && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-2">Description</h3>
              <p className="text-sm text-muted-foreground whitespace-pre-wrap">{task.description}</p>
            </div>
          )}

          {/* Details Grid */}
          <div className="grid grid-cols-2 gap-4">
            {/* Deal */}
            {task.project && (
              <div className="p-4 bg-background rounded-md">
                <p className="text-xs text-muted-foreground mb-1">Deal</p>
                <div className="flex items-center gap-2">
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: task.projectColor }}
                  />
                  <span className="font-medium text-foreground">{task.project}</span>
                </div>
              </div>
            )}

            {/* Category */}
            <div className="p-4 bg-background rounded-md">
              <p className="text-xs text-muted-foreground mb-1">Category</p>
              <div className="flex items-center gap-2">
                <CategoryIcon size={16} style={{ color: categoryInfo.color }} />
                <span className="font-medium text-foreground">{categoryInfo.name}</span>
              </div>
            </div>

            {/* Due Date */}
            {task.dueDate && (
              <div
                className={cn(
                  "p-4 rounded-md",
                  overdue ? "bg-destructive border border-destructive" : "bg-background"
                )}
              >
                <p className={cn("text-xs mb-1", overdue ? "text-destructive" : "text-muted-foreground")}>
                  Due Date
                </p>
                <div className="flex items-center gap-2">
                  <CalendarIcon size={16} className={overdue ? "text-destructive" : "text-muted-foreground"} />
                  <span className={cn("font-medium", overdue ? "text-destructive" : "text-foreground")}>
                    {formatDate(task.dueDate)}
                    {overdue && " (Overdue)"}
                  </span>
                </div>
              </div>
            )}

            {/* Estimated Time */}
            {task.estimatedTime && (
              <div className="p-4 bg-background rounded-md">
                <p className="text-xs text-muted-foreground mb-1">Estimated Time</p>
                <div className="flex items-center gap-2">
                  <Clock size={16} className="text-muted-foreground" />
                  <span className="font-medium text-foreground">
                    {formatTime(task.estimatedTime)}
                  </span>
                  {task.actualTime && (
                    <span className="text-sm text-muted-foreground">
                      ({formatTime(task.actualTime)} spent)
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>

          {hasRelatedRecord && (
            <Button
              type="button"
              variant="outline"
              className="w-full rounded-md"
              onClick={() => onOpenRelated(task)}
            >
              <ExternalLink size={16} className="mr-2" />
              Open related record
            </Button>
          )}

          {/* Assignees */}
          {task.assignees && task.assignees.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">
                Assignees ({task.assignees.length})
              </h3>
              <div className="flex flex-wrap gap-2">
                {task.assignees.map((assignee) => (
                  <div
                    key={assignee.id}
                    className="flex items-center gap-2 px-3 py-2 bg-background rounded-md"
                  >
                    <Avatar className="h-7 w-7">
                      <AvatarImage src={assignee.avatar} />
                      <AvatarFallback className="text-xs bg-border">
                        {getInitials(assignee.name)}
                      </AvatarFallback>
                    </Avatar>
                    <div>
                      <p className="text-sm font-medium text-foreground">{assignee.name}</p>
                      <p className="text-xs text-muted-foreground">{assignee.email}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Subtasks */}
          {task.subtasks && task.subtasks.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-foreground">
                  Subtasks ({task.subtasks.filter((st) => st.completed).length}/{task.subtasks.length})
                </h3>
                <span className="text-sm text-primary font-medium">{subtaskProgress}%</span>
              </div>
              <Progress value={subtaskProgress} className="h-2 mb-3" />
              <div className="space-y-2">
                {task.subtasks.map((subtask) => (
                  <div
                    key={subtask.id}
                    onClick={() => {
                      if (canUpdate) {
                        onToggleSubtask(subtask.id);
                      }
                    }}
                    className={cn(
                      "flex items-center gap-3 p-3 bg-background rounded-md transition-colors",
                      canUpdate ? "cursor-pointer hover:bg-brand-hover" : "cursor-default"
                    )}
                  >
                    <div
                      className={cn(
                        "w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all",
                        subtask.completed
                          ? "bg-success border-success text-foreground"
                          : "border-border"
                      )}
                    >
                      {subtask.completed && <Check size={12} />}
                    </div>
                    <span
                      className={cn(
                        "flex-1 text-sm",
                        subtask.completed && "line-through text-muted-foreground"
                      )}
                    >
                      {subtask.title}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tags */}
          {task.tags && task.tags.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-foreground mb-3">Tags</h3>
              <div className="flex flex-wrap gap-2">
                {task.tags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 bg-primary/10 text-primary rounded-md text-sm font-medium"
                  >
                    #{tag}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Activity Info */}
          <div className="pt-4 border-t border-border">
            <div className="flex items-center justify-between text-sm text-muted-foreground">
              <span>Created by {task.createdBy}</span>
              <span>{formatDate(task.createdAt)}</span>
            </div>
            {task.completedDate && (
              <p className="text-sm text-success mt-1">
                Completed on {formatDate(task.completedDate)}
              </p>
            )}
          </div>
        </div>

        <DialogFooter className="p-6 pt-0 gap-3 border-t border-border">
          {canDelete ? (
            <Button
              variant="outline"
              onClick={onDelete}
              className="rounded-md text-destructive border-destructive hover:bg-destructive"
            >
              <Trash2 size={16} className="mr-2" />
              Delete
            </Button>
          ) : null}
          {canUpdate ? (
            <Button
              onClick={onEdit}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              <Pencil size={16} className="mr-2" />
              Edit Task
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// SIDEBAR FILTERS COMPONENT
// ============================================

const TaskSidebar = ({
  selectedProject,
  onSelectProject,
  selectedCategory,
  onSelectCategory,
  showCompleted,
  onToggleShowCompleted,
  showStarredOnly,
  onToggleStarredOnly,
  taskCounts,
  quickFilter,
  onSelectQuickFilter,
  projects,
  onCreateProject,
}: {
  selectedProject: string;
  onSelectProject: (projectId: string) => void;
  selectedCategory: string;
  onSelectCategory: (categoryId: string) => void;
  showCompleted: boolean;
  onToggleShowCompleted: () => void;
  showStarredOnly: boolean;
  onToggleStarredOnly: () => void;
  taskCounts: {
    all: number;
    today: number;
    upcoming: number;
    overdue: number;
    starred: number;
    completed: number;
  };
  quickFilter: "" | "today" | "upcoming" | "overdue";
  onSelectQuickFilter: (filter: "" | "today" | "upcoming" | "overdue") => void;
  projects: Project[];
  onCreateProject: () => void;
}) => {
  return (
    <div className="space-y-6">
      {/* Quick Filters */}
      <div className="bg-card rounded-card border border-border p-4">
        <h3 className="font-semibold text-foreground mb-3">Quick Filters</h3>
        <div className="space-y-1">
          <button
            onClick={() => {
              onSelectProject("");
              onSelectCategory("");
              onSelectQuickFilter("");
            }}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2 rounded-md transition-colors",
              !selectedProject && !selectedCategory && !quickFilter && !showStarredOnly
                ? "bg-primary/10 text-primary"
                : "hover:bg-background text-muted-foreground"
            )}
          >
            <div className="flex items-center gap-2">
              <Inbox size={16} />
              <span className="font-medium">All Tasks</span>
            </div>
            <span className="text-sm">{taskCounts.all}</span>
          </button>
          <button
            onClick={onToggleStarredOnly}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2 rounded-md transition-colors",
              showStarredOnly
                ? "bg-warning text-warning"
                : "hover:bg-background text-muted-foreground"
            )}
          >
            <div className="flex items-center gap-2">
              <Star size={16} />
              <span className="font-medium">Starred</span>
            </div>
            <span className="text-sm">{taskCounts.starred}</span>
          </button>
          <button
            onClick={() => onSelectQuickFilter("today")}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2 rounded-md transition-colors",
              quickFilter === "today"
                ? "bg-primary/10 text-primary"
                : "hover:bg-background text-muted-foreground"
            )}
          >
            <div className="flex items-center gap-2">
              <CalendarIcon size={16} />
              <span className="font-medium">Today</span>
            </div>
            <span className="text-sm">{taskCounts.today}</span>
          </button>
          <button
            onClick={() => onSelectQuickFilter("upcoming")}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2 rounded-md transition-colors",
              quickFilter === "upcoming"
                ? "bg-primary/10 text-primary"
                : "hover:bg-background text-muted-foreground"
            )}
          >
            <div className="flex items-center gap-2">
              <CalendarDays size={16} />
              <span className="font-medium">Upcoming</span>
            </div>
            <span className="text-sm">{taskCounts.upcoming}</span>
          </button>
          <button
            onClick={() => onSelectQuickFilter("overdue")}
            className={cn(
              "w-full flex items-center justify-between px-3 py-2 rounded-md transition-colors",
              quickFilter === "overdue"
                ? "bg-destructive text-destructive"
                : "hover:bg-destructive text-destructive"
            )}
          >
            <div className="flex items-center gap-2">
              <AlertCircle size={16} />
              <span className="font-medium">Overdue</span>
            </div>
            <span className="text-sm">{taskCounts.overdue}</span>
          </button>
        </div>
      </div>

      {/* Deals */}
      <div className="bg-card rounded-card border border-border p-4">
        <div className="flex items-center justify-between mb-3">
          <h3 className="font-semibold text-foreground">Deals</h3>
          <Button variant="ghost" size="icon" className="h-7 w-7 rounded-md" onClick={onCreateProject}>
            <Plus size={14} />
          </Button>
        </div>
        <div className="space-y-1">
          {projects.map((project) => (
            <button
              key={project.id}
              onClick={() => onSelectProject(project.id === selectedProject ? "" : project.id)}
              className={cn(
                "w-full flex items-center justify-between px-3 py-2 rounded-md transition-colors",
                selectedProject === project.id
                  ? "bg-primary/10 text-primary"
                  : "hover:bg-background text-muted-foreground"
              )}
            >
              <div className="flex items-center gap-2">
                <div
                  className="w-3 h-3 rounded-full"
                  style={{ backgroundColor: project.color }}
                />
                <span className="font-medium text-sm truncate">{project.name}</span>
              </div>
              <span className="text-xs text-muted-foreground">{project.taskCount}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Categories */}
      <div className="bg-card rounded-card border border-border p-4">
        <h3 className="font-semibold text-foreground mb-3">Categories</h3>
        <div className="space-y-1">
          {taskCategories.map((category) => (
            <button
              key={category.id}
              onClick={() => onSelectCategory(category.id === selectedCategory ? "" : category.id)}
              className={cn(
                "w-full flex items-center gap-2 px-3 py-2 rounded-md transition-colors",
                selectedCategory === category.id
                  ? "bg-primary/10 text-primary"
                  : "hover:bg-background text-muted-foreground"
              )}
            >
              <category.icon size={16} style={{ color: category.color }} />
              <span className="font-medium text-sm">{category.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Options */}
      <div className="bg-card rounded-card border border-border p-4">
        <h3 className="font-semibold text-foreground mb-3">Options</h3>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm text-muted-foreground">Show Completed</span>
            <Switch
              checked={showCompleted}
              onCheckedChange={onToggleShowCompleted}
              className="data-[state=checked]:bg-primary"
            />
          </div>
        </div>
      </div>
    </div>
  );
};

// ============================================
// MAIN TASKS PAGE COMPONENT
// ============================================

const TasksPage = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedContactId = searchParams.get("contactId")?.trim() || "";
  const canCreateTasks = useCanPerformAction("tasks", "create");

  // Top header "Add Task" dispatches this event; the in-page button stays as
  // the mobile-only fallback (command bar is hidden below md).
  usePageCreateEvent("zodo:tasks-create", () => {
    if (canCreateTasks) {
      setCurrentTask(null);
      setIsFormOpen(true);
    }
  });
  const canUpdateTasks = useCanPerformAction("tasks", "update");
  const canDeleteTasks = useCanPerformAction("tasks", "delete");
  const canAssignTasks = useCanPerformAction("tasks", "assign");
  const canViewDeals = useCanPerformAction("projects", "view");

  // State
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Fetch deals from API for sidebar
  const [apiProjects, setApiProjects] = useState<Project[]>([]);
  useEffect(() => {
    if (!canViewDeals) {
      setApiProjects([]);
      return;
    }
    const fetchProjects = async () => {
      try {
        const res = await api.get("/projects/pipeline/deals", { params: { limit: 100 } });
        const raw = extractApiArray<any>(res.data);
        setApiProjects(raw.map((p: any, i: number) => ({
          id: p.id,
          name: p.name,
          color: PROJECT_COLORS[i % PROJECT_COLORS.length],
          taskCount: p._count?.tasks ?? 0,
        })));
      } catch { setApiProjects([]); }
    };
    fetchProjects();
  }, [canViewDeals]);
  const projects = apiProjects;
  const [viewMode, setViewMode] = useState<"list" | "grid" | "kanban">("list");
  const [activeTab, setActiveTab] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [showCompleted, setShowCompleted] = useState(true);
  const [showStarredOnly, setShowStarredOnly] = useState(false);
  const [quickFilter, setQuickFilter] = useState<"" | "today" | "upcoming" | "overdue">("");
  const [sortBy, setSortBy] = useState<"dueDate" | "priority" | "created" | "title">("dueDate");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [showMobileSidebar, setShowMobileSidebar] = useState(false);

  // Dialog states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [isDetailsOpen, setIsDetailsOpen] = useState(false);
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);
  const [currentTask, setCurrentTask] = useState<Task | null>(null);
  const [contactContext, setContactContext] = useState<TaskReferenceContext | null>(null);

  const loadTasks = useCallback(async (showLoader = false) => {
    if (showLoader) {
      setIsLoading(true);
    }

    try {
      const response = await fetchTasksApi() as any[];
      const apiTasks = (Array.isArray(response) ? response : []).map(mapApiTaskToTask);
      setTasks(apiTasks);
    } catch (error) {
      console.error('Failed to fetch tasks:', error);
      setTasks([]);
      toast({ title: 'Error', description: 'Failed to load tasks. Please login.', variant: 'destructive' });
    } finally {
      setIsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    if (!linkedContactId) void loadTasks(true);
  }, [linkedContactId, loadTasks]);

  useEffect(() => {
    if (!linkedContactId) {
      setContactContext(null);
      return;
    }

    if (!isUuid(linkedContactId)) {
      toast({ title: "Contact unavailable", description: "The linked contact ID is invalid.", variant: "destructive" });
      const next = new URLSearchParams(searchParams);
      next.delete("contactId");
      setSearchParams(next, { replace: true });
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    Promise.all([
      api.get(`/contacts/${encodeURIComponent(linkedContactId)}`),
      fetchTasksApi({ contactId: linkedContactId, limit: 100 }),
    ])
      .then(([contactResponse, contactTasks]) => {
        if (cancelled) return;
        const contact = contactResponse.data?.data || contactResponse.data;
        const label = contact.contactName
          || [contact.firstName, contact.lastName].filter(Boolean).join(" ")
          || contact.email
          || "Contact";
        setContactContext({ type: "Contact", id: linkedContactId, label });
        setTasks((Array.isArray(contactTasks) ? contactTasks : []).map(mapApiTaskToTask));
        setActiveTab("all");
        setSelectedProject("");
        setQuickFilter("");
      })
      .catch((error: any) => {
        if (cancelled) return;
        setContactContext(null);
        toast({
          title: "Contact unavailable",
          description: error?.response?.data?.message || "The linked contact was not found or is not available to your account.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("contactId");
        setSearchParams(next, { replace: true });
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => { cancelled = true; };
  }, [linkedContactId, searchParams, setSearchParams, toast]);

  const linkedTaskId = searchParams.get("taskId");
  useEffect(() => {
    if (!linkedTaskId || isLoading || (isDetailsOpen && currentTask?.id === linkedTaskId)) return;

    const loadedTask = tasks.find((task) => task.id === linkedTaskId);
    if (loadedTask) {
      setCurrentTask(loadedTask);
      setIsDetailsOpen(true);
      return;
    }

    let cancelled = false;
    getTaskById(linkedTaskId)
      .then((task) => {
        if (cancelled) return;
        const mapped = mapApiTaskToTask(task);
        setTasks((current) => [mapped, ...current.filter((item) => item.id !== mapped.id)]);
        setCurrentTask(mapped);
        setIsDetailsOpen(true);
      })
      .catch((error: any) => {
        if (cancelled) return;
        toast({
          title: "Task not found",
          description: error?.response?.data?.message || "The linked task is unavailable or you do not have access.",
          variant: "destructive",
        });
        const next = new URLSearchParams(searchParams);
        next.delete("taskId");
        setSearchParams(next, { replace: true });
      });

    return () => { cancelled = true; };
  }, [currentTask?.id, isDetailsOpen, isLoading, linkedTaskId, searchParams, setSearchParams, tasks, toast]);

  const syncTaskIntoState = useCallback((nextTask: Task) => {
    setTasks((prev) => prev.map((task) => (task.id === nextTask.id ? nextTask : task)));
    setCurrentTask((prev) => (prev?.id === nextTask.id ? nextTask : prev));
  }, []);

  const prependTaskIntoState = useCallback((nextTask: Task) => {
    setTasks((prev) => [nextTask, ...prev.filter((task) => task.id !== nextTask.id)]);
  }, []);

  // Calculate task counts
  const taskCounts = useMemo(() => {
    return {
      all: tasks.filter((t) => t.status !== "cancelled").length,
      today: tasks.filter((t) => t.dueDate && isDueToday(t) && t.status !== "completed").length,
      upcoming: tasks.filter((t) => t.dueDate && isDueSoon(t) && t.status !== "completed").length,
      overdue: tasks.filter((t) => isOverdue(t)).length,
      starred: tasks.filter((t) => t.isStarred && t.status !== "completed").length,
      completed: tasks.filter((t) => t.status === "completed").length,
    };
  }, [tasks]);

  // Filter and sort tasks
  const filteredTasks = useMemo(() => {
    let result = [...tasks];

    // Filter by tab
    if (activeTab === "todo") {
      result = result.filter((t) => t.status === "todo");
    } else if (activeTab === "in_progress") {
      result = result.filter((t) => t.status === "in_progress");
    } else if (activeTab === "backlog") {
      result = result.filter((t) => t.status === "backlog");
    } else if (activeTab === "completed") {
      result = result.filter((t) => t.status === "completed");
    }

    // Quick filter (sidebar)
    if (quickFilter === "today") {
      result = result.filter((t) => isDueToday(t) && t.status !== "completed");
    } else if (quickFilter === "upcoming") {
      result = result.filter((t) => isDueSoon(t) && t.status !== "completed");
    } else if (quickFilter === "overdue") {
      result = result.filter((t) => isOverdue(t));
    }

    // Filter by search
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      result = result.filter(
        (t) =>
          t.title.toLowerCase().includes(query) ||
          t.description?.toLowerCase().includes(query) ||
          t.project?.toLowerCase().includes(query) ||
          t.tags?.some((tag) => tag.toLowerCase().includes(query))
      );
    }

    // Filter by deal
    if (selectedProject) {
      result = result.filter((t) => t.projectId === selectedProject);
    }

    // Filter by category
    if (selectedCategory) {
      result = result.filter((t) => t.category === selectedCategory);
    }

    // Filter completed
    if (!showCompleted) {
      result = result.filter((t) => t.status !== "completed");
    }

    // Filter starred
    if (showStarredOnly) {
      result = result.filter((t) => t.isStarred);
    }

    // Sort
    result.sort((a, b) => {
      let comparison = 0;
      switch (sortBy) {
        case "dueDate":
          if (!a.dueDate && !b.dueDate) comparison = 0;
          else if (!a.dueDate) comparison = 1;
          else if (!b.dueDate) comparison = -1;
          else comparison = a.dueDate.getTime() - b.dueDate.getTime();
          break;
        case "priority": {
          const priorityOrder = { high: 0, medium: 1, low: 2 };
          comparison = priorityOrder[a.priority] - priorityOrder[b.priority];
          break;
        }
        case "created":
          comparison = a.createdAt.getTime() - b.createdAt.getTime();
          break;
        case "title":
          comparison = a.title.localeCompare(b.title);
          break;
      }
      return sortOrder === "asc" ? comparison : -comparison;
    });

    return result;
  }, [tasks, activeTab, searchQuery, selectedProject, selectedCategory, showCompleted, showStarredOnly, quickFilter, sortBy, sortOrder]);

  // Group tasks by status for Kanban view
  const tasksByStatus = useMemo(() => {
    return taskStatuses.reduce((acc, status) => {
      acc[status.id] = filteredTasks.filter((t) => t.status === status.id);
      return acc;
    }, {} as Record<string, Task[]>);
  }, [filteredTasks]);

  // Kanban drag-and-drop status change
  const handleKanbanStatusChange = async (taskId: string, newStatusId: string) => {
    if (!canUpdateTasks) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task || task.status === newStatusId) return;

    // Optimistic update
    const optimisticTask: Task = { ...task, status: newStatusId as Task["status"] };
    syncTaskIntoState(optimisticTask);

    try {
      const response = await updateTaskStatus(taskId, mapTaskStatusToApiStatus(newStatusId as Task["status"]));
      syncTaskIntoState(mapApiTaskToTask(response as any));
      toast({ title: "Status Updated", description: `Task moved to ${taskStatuses.find(s => s.id === newStatusId)?.name || newStatusId}.` });
    } catch (error) {
      console.error("Failed to update task status", error);
      syncTaskIntoState(task);
      void loadTasks();
      toast({ title: "Error", description: "Failed to update task status.", variant: "destructive" });
    }
  };

  // Handlers
  const handleAddTask = async (data: Partial<Task>) => {
    if (!canCreateTasks) return false;
    try {
      const responseData = await createTaskApi(buildTaskPayload(data, canAssignTasks));
      const newTask = mapApiTaskToTask(responseData as any);

      prependTaskIntoState(newTask);
      toast({
        title: 'Task Created',
        description: `"${newTask.title}" has been added to your tasks.`,
      });
      return true;
    } catch (error: any) {
      console.error('Failed to create task:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to create task',
        variant: 'destructive',
      });
      return false;
    }
  };

  const handleEditTask = async (data: Partial<Task>) => {
    if (!currentTask || !canUpdateTasks) return false;

    try {
      const responseData = await updateTaskApi(currentTask.id, buildTaskPayload({
        ...currentTask,
        ...data,
      }, canAssignTasks));
      const updatedTask = mapApiTaskToTask(responseData as any);
      syncTaskIntoState(updatedTask);
      toast({
        title: 'Task Updated',
        description: 'The task has been updated successfully.',
      });
      return true;
    } catch (error: any) {
      console.error('Failed to update task:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to update task',
        variant: 'destructive',
      });
      return false;
    }
  };

  const handleDeleteTask = async () => {
    if (!currentTask || !canDeleteTasks) return;

    try {
      await deleteTaskApi(currentTask.id);

      setTasks((prev) => prev.filter((t) => t.id !== currentTask.id));
      setIsDeleteAlertOpen(false);
      setIsDetailsOpen(false);
      setCurrentTask(null);
      toast({
        title: 'Task Deleted',
        description: 'The task has been removed.',
        variant: 'destructive',
      });
    } catch (error: any) {
      console.error('Failed to delete task:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to delete task',
        variant: 'destructive',
      });
    }
  };

  const handleToggleComplete = async (task: Task) => {
    if (!canUpdateTasks) return;
    const nextStatus: Task["status"] = task.status === "completed" ? "todo" : "completed";
    try {
      const responseData = await updateTaskStatus(task.id, mapTaskStatusToApiStatus(nextStatus));
      syncTaskIntoState(mapApiTaskToTask(responseData as any));
      toast({
        title: nextStatus === "completed" ? "Task Completed" : "Task Reopened",
        description: `"${task.title}" has been ${nextStatus === "completed" ? "marked as complete" : "reopened"}.`,
      });
    } catch (error: any) {
      console.error('Failed to toggle task:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to update task',
        variant: 'destructive',
      });
    }
  };

  const handleToggleStar = async (task: Task) => {
    if (!canUpdateTasks) return;
    try {
      const responseData = await updateTaskApi(task.id, { isStarred: !task.isStarred });
      syncTaskIntoState(mapApiTaskToTask(responseData as any));
    } catch (error: any) {
      console.error('Failed to update task star:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to update task star',
        variant: 'destructive',
      });
    }
  };

  const handleToggleSubtask = async (subtaskId: string) => {
    if (!currentTask || !canUpdateTasks) return;

    const nextSubtasks = (currentTask.subtasks || []).map((subtask) =>
      subtask.id === subtaskId ? { ...subtask, completed: !subtask.completed } : subtask,
    );

    try {
      const responseData = await updateTaskApi(currentTask.id, { subtasks: nextSubtasks });
      syncTaskIntoState(mapApiTaskToTask(responseData as any));
    } catch (error: any) {
      console.error('Failed to update subtask:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to update subtask',
        variant: 'destructive',
      });
    }
  };

  const handleArchiveTask = async (task: Task) => {
    if (!canUpdateTasks) return;
    try {
      const responseData = await updateTaskStatus(task.id, "CANCELLED");
      syncTaskIntoState(mapApiTaskToTask(responseData as any));
      if (currentTask?.id === task.id) {
        setIsDetailsOpen(false);
        setCurrentTask(null);
      }
      toast({
        title: 'Task Archived',
        description: `"${task.title}" has been moved out of the active task list.`,
      });
    } catch (error: any) {
      console.error('Failed to archive task:', error);
      toast({
        title: 'Error',
        description: error.response?.data?.message || 'Failed to archive task',
        variant: 'destructive',
      });
    }
  };

  const handleDuplicateTask = async (task: Task) => {
    if (!canCreateTasks) return;
    await handleAddTask({
      ...task,
      title: `${task.title} (Copy)`,
      status: task.status === "completed" || task.status === "cancelled" ? "todo" : task.status,
      completedDate: undefined,
      isStarred: false,
      subtasks: (task.subtasks || []).map((subtask, index) => ({
        id: `draft-copy-${index}`,
        title: subtask.title,
        completed: subtask.completed,
      })),
    });
  };

  const handleOpenRelatedRecord = (task: Task) => {
    if (task.projectId) {
      navigate(`/deals?dealId=${encodeURIComponent(task.projectId)}`);
      return;
    }

    const referenceType = task.referenceDoctype;
    const referenceId = task.referenceDocname;
    if (!referenceType || !referenceId) {
      toast({
        title: "No related record",
        description: "This task is not linked to a Sales CRM record.",
      });
      return;
    }

    const routeByType: Record<string, string> = {
      Lead: `/leads/${referenceId}`,
      "CRM Lead": `/leads/${referenceId}`,
      Contact: `/contacts?contactId=${encodeURIComponent(referenceId)}`,
      Organization: `/organizations?organizationId=${encodeURIComponent(referenceId)}`,
      "CRM Organization": `/organizations?organizationId=${encodeURIComponent(referenceId)}`,
      Deal: `/deals?dealId=${encodeURIComponent(referenceId)}`,
      "CRM Deal": `/deals?dealId=${encodeURIComponent(referenceId)}`,
      Proposal: `/proposals?proposalId=${encodeURIComponent(referenceId)}`,
      Contract: `/contracts?contractId=${encodeURIComponent(referenceId)}`,
      Invoice: `/invoice/${encodeURIComponent(referenceId)}`,
    };

    const route = routeByType[referenceType];
    if (route) {
      navigate(route);
      return;
    }

    toast({
      title: "Unsupported related record",
      description: "This task uses a system reference that cannot be opened from the task page.",
      variant: "destructive",
    });
  };

  // Stats
  const todoCount = tasks.filter((t) => t.status === "todo").length;
  const inProgressCount = tasks.filter((t) => t.status === "in_progress").length;
  const backlogCount = tasks.filter((t) => t.status === "backlog").length;
  const completedCount = tasks.filter((t) => t.status === "completed").length;

  const suggestedTask = tasks.filter(isOverdue).sort((a, b) => (a.dueDate?.getTime() || 0) - (b.dueDate?.getTime() || 0))[0];
  const weekStart = new Date();
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);
  const plannedFocusMinutes = tasks.filter((task) => task.status !== "completed" && task.status !== "cancelled" && task.dueDate && task.dueDate >= weekStart && task.dueDate < weekEnd)
    .reduce((minutes, task) => minutes + (task.estimatedTime || 0), 0);
  const availableFocusHours = Math.max(0, (600 - plannedFocusMinutes) / 60);
  const availableFocusPercent = Math.round(availableFocusHours * 10);

  return (
    <div className="tasks-reference min-h-full bg-[#f0f2f8]">

      <main className="tk-page">
        <div className="tk-page-content">
          <div className="tk-head">
            <div><h1 className="tk-title">Tasks</h1><p className="tk-subtitle">Manage and track your tasks efficiently</p></div>
            <div className="tk-head-actions">
              <div className="tk-view-switch" role="group" aria-label="View mode">
                <button type="button" className={cn("tk-view-btn", viewMode === "list" && "active")} aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}><List size={14}/> List</button>
                <button type="button" className={cn("tk-view-btn", viewMode === "grid" && "active")} aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}><LayoutGrid size={14}/> Grid</button>
                <button type="button" className={cn("tk-view-btn", viewMode === "kanban" && "active")} aria-pressed={viewMode === "kanban"} onClick={() => setViewMode("kanban")}><KanbanSquare size={14}/> Kanban</button>
              </div>
              <button type="button" className="tk-mobile-filter" onClick={() => setShowMobileSidebar(!showMobileSidebar)}><Filter size={15}/> Filters</button>
              <span className="tk-coachmark"><CoachMark label="About follow-up tasks">Choose an owner and a due date, then save the task. A click on Add Task alone does not create a record.</CoachMark></span>
              {canCreateTasks ? (
                <button type="button" data-testid="demo-add-task" className="tk-addtask-btn md:hidden" onClick={() => { setCurrentTask(null); setIsFormOpen(true); }}><Plus size={15}/> Add Task <ChevronDown size={12}/></button>
              ) : null}
            </div>
          </div>
          {contactContext ? (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-md border border-info/10 bg-brand-hover px-4 py-3 text-sm text-success">
              <span>Showing tasks linked to <strong>{contactContext.label}</strong>.</span>
              <div className="flex gap-2">
                {canCreateTasks ? <Button variant="outline" size="sm" onClick={() => { setCurrentTask(null); setIsFormOpen(true); }}>Add contact task</Button> : null}
                <Button variant="ghost" size="sm" onClick={() => { const next = new URLSearchParams(searchParams); next.delete("contactId"); setSearchParams(next, { replace: true }); }}>Clear filter</Button>
              </div>
            </div>
          ) : null}
          {/* Stats Cards */}
          <div className="tk-stats">
            <StatCard
              title="Total Tasks"
              value={taskCounts.all}
              subtitle={`${taskCounts.completed} completed`}
              icon={ListTodo}
              color="#6637F4"
            />
            <StatCard
              title="To Do"
              value={todoCount}
              icon={Circle}
              color="#28c76f"
              delay={0.1}
            />
            <StatCard
              title="In Progress"
              value={inProgressCount}
              icon={Play}
              color="#3B82F6"
              delay={0.2}
            />
            <StatCard
              title="Overdue"
              value={taskCounts.overdue}
              icon={AlertCircle}
              color="#EF4444"
              delay={0.3}
            />
            <StatCard
              title="Completed"
              value={completedCount}
              icon={CheckCircle2}
              color="#10B981"
              delay={0.4}
            />
          </div>

          <div className="tk-layout">
            {/* Sidebar — hidden on mobile unless toggled */}
            <div className={cn(
              "tk-left-col",
              showMobileSidebar && "tk-mobile-open"
            )}>
              <TaskSidebar
                selectedProject={selectedProject}
                onSelectProject={setSelectedProject}
                selectedCategory={selectedCategory}
                onSelectCategory={setSelectedCategory}
                showCompleted={showCompleted}
                onToggleShowCompleted={() => setShowCompleted(!showCompleted)}
                showStarredOnly={showStarredOnly}
                onToggleStarredOnly={() => setShowStarredOnly(!showStarredOnly)}
                taskCounts={taskCounts}
                quickFilter={quickFilter}
                onSelectQuickFilter={(f) => setQuickFilter(f === quickFilter ? "" : f)}
                projects={projects}
                onCreateProject={() => navigate("/deals?create=1")}
              />
            </div>

            {/* Main Content */}
            <div className="tk-center-col">
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                className={cn("tk-list-card", viewMode === "grid" && "tk-view-grid")}
              >
                {/* Tabs & Filters */}
                <div className="tk-list-header">
                  <Tabs value={activeTab} onValueChange={setActiveTab}>
                    <div className="tk-tabs-wrap">
                      <TabsList className="tk-tabs">
                        <TabsTrigger value="all" className="tk-tab">
                          All ({taskCounts.all})
                        </TabsTrigger>
                        <TabsTrigger value="backlog" className="tk-tab">
                          Backlog ({backlogCount})
                        </TabsTrigger>
                        <TabsTrigger value="todo" className="tk-tab">
                          To Do ({todoCount})
                        </TabsTrigger>
                        <TabsTrigger value="in_progress" className="tk-tab">
                          In Progress ({inProgressCount})
                        </TabsTrigger>
                        <TabsTrigger value="completed" className="tk-tab">
                          Completed ({completedCount})
                        </TabsTrigger>
                      </TabsList>
                    </div>

                    {/* Search & Sort */}
                    <div className="tk-list-tools">
                      <div className="tk-list-search">
                        <Search size={15} />
                        <Input
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search tasks..."
                          className="tk-list-search-input"
                        />
                      </div>

                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="outline" className="tk-sort-btn">
                            {sortOrder === "asc" ? <SortAsc size={16} /> : <SortDesc size={16} />}
                            Sort
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48 rounded-md">
                          <DropdownMenuLabel>Sort by</DropdownMenuLabel>
                          <DropdownMenuSeparator />
                          <DropdownMenuCheckboxItem
                            checked={sortBy === "dueDate"}
                            onCheckedChange={() => setSortBy("dueDate")}
                            className="rounded-md"
                          >
                            Due Date
                          </DropdownMenuCheckboxItem>
                          <DropdownMenuCheckboxItem
                            checked={sortBy === "priority"}
                            onCheckedChange={() => setSortBy("priority")}
                            className="rounded-md"
                          >
                            Priority
                          </DropdownMenuCheckboxItem>
                          <DropdownMenuCheckboxItem
                            checked={sortBy === "created"}
                            onCheckedChange={() => setSortBy("created")}
                            className="rounded-md"
                          >
                            Created Date
                          </DropdownMenuCheckboxItem>
                          <DropdownMenuCheckboxItem
                            checked={sortBy === "title"}
                            onCheckedChange={() => setSortBy("title")}
                            className="rounded-md"
                          >
                            Title
                          </DropdownMenuCheckboxItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => setSortOrder(sortOrder === "asc" ? "desc" : "asc")}
                            className="rounded-md"
                          >
                            {sortOrder === "asc" ? "Descending" : "Ascending"}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </Tabs>
                </div>

                {/* Content */}
                <AnimatePresence mode="wait">
                  {viewMode === "list" && (
                    <motion.div
                      key="list"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                    >
                      {isLoading ? (
                        <div className="p-12 text-center">
                          <RefreshCw size={32} className="text-muted-foreground mx-auto mb-3 animate-spin" />
                          <p className="text-muted-foreground font-medium">Loading tasks...</p>
                        </div>
                      ) : filteredTasks.length === 0 ? (
                        <div className="p-12 text-center">
                          <ListTodo size={48} className="text-muted-foreground mx-auto mb-3" />
                          <p className="text-muted-foreground font-medium">No tasks found</p>
                          <p className="text-muted-foreground text-sm">Try adjusting your filters or create a new task</p>
                        </div>
                      ) : (
                        <div>
                          {filteredTasks.map((task) => (
                            <TaskListItem
                              key={task.id}
                              task={task}
                              onToggleComplete={() => handleToggleComplete(task)}
                              onToggleStar={() => handleToggleStar(task)}
                              onDuplicate={() => handleDuplicateTask(task)}
                              onArchive={() => handleArchiveTask(task)}
                              onClick={() => {
                                setCurrentTask(task);
                                setIsDetailsOpen(true);
                              }}
                              onEdit={() => {
                                setCurrentTask(task);
                                setIsFormOpen(true);
                              }}
                              onDelete={() => {
                                setCurrentTask(task);
                                setIsDeleteAlertOpen(true);
                              }}
                              canCreate={canCreateTasks}
                              canUpdate={canUpdateTasks}
                              canDelete={canDeleteTasks}
                            />
                          ))}
                        </div>
                      )}
                    </motion.div>
                  )}

                  {viewMode === "grid" && (
                    <motion.div
                      key="grid"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="p-6"
                    >
                      {isLoading ? (
                        <div className="text-center py-12">
                          <RefreshCw size={32} className="text-muted-foreground mx-auto mb-3 animate-spin" />
                          <p className="text-muted-foreground font-medium">Loading tasks...</p>
                        </div>
                      ) : filteredTasks.length === 0 ? (
                        <div className="text-center py-12">
                          <ListTodo size={48} className="text-muted-foreground mx-auto mb-3" />
                          <p className="text-muted-foreground font-medium">No tasks found</p>
                          <p className="text-muted-foreground text-sm">Try adjusting your filters</p>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                          {filteredTasks.map((task, index) => (
                            <TaskCard
                              key={task.id}
                              task={task}
                              onToggleComplete={() => handleToggleComplete(task)}
                              onToggleStar={() => handleToggleStar(task)}
                              onClick={() => {
                                setCurrentTask(task);
                                setIsDetailsOpen(true);
                              }}
                              onEdit={() => {
                                setCurrentTask(task);
                                setIsFormOpen(true);
                              }}
                              onDelete={() => {
                                setCurrentTask(task);
                                setIsDeleteAlertOpen(true);
                              }}
                              canUpdate={canUpdateTasks}
                              canDelete={canDeleteTasks}
                              delay={index * 0.05}
                            />
                          ))}
                        </div>
                      )}
                    </motion.div>
                  )}

                  {viewMode === "kanban" && (
                    <motion.div
                      key="kanban"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="p-6 overflow-x-auto"
                    >
                      <div className="flex gap-6 min-w-max">
                        {taskStatuses.slice(0, -1).map((status) => (
                          <KanbanColumn
                            key={status.id}
                            status={status}
                            tasks={tasksByStatus[status.id] || []}
                            onTaskClick={(task) => {
                              setCurrentTask(task);
                              setIsDetailsOpen(true);
                            }}
                            onToggleComplete={handleToggleComplete}
                            onToggleStar={handleToggleStar}
                            onEdit={(task) => {
                              setCurrentTask(task);
                              setIsFormOpen(true);
                            }}
                            onDelete={(task) => {
                              setCurrentTask(task);
                              setIsDeleteAlertOpen(true);
                            }}
                            onStatusChange={handleKanbanStatusChange}
                            canUpdate={canUpdateTasks}
                            canDelete={canDeleteTasks}
                          />
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </div>

            <div className="tk-right-col">
              <TaskOverview
                tasks={tasks.filter((task) => task.status !== "cancelled")}
                total={taskCounts.all}
                todo={todoCount}
                inProgress={inProgressCount}
                overdue={taskCounts.overdue}
                completed={completedCount}
              />
              <section className="tk-ai-card">
                <div className="tk-ai-head"><Sparkles size={17}/> AI Suggestions <span className="tk-ai-badge">AI</span></div>
                <p>{suggestedTask ? `“${suggestedTask.title}” is overdue. Review it or choose a new due date.` : `You have ${availableFocusHours.toFixed(1)}h of focus time available this week. Schedule deep work sessions.`}</p>
                <div className="tk-ai-actions">
                  <button type="button" className="tk-ai-accept" onClick={() => { if (suggestedTask) { setCurrentTask(suggestedTask); setIsDetailsOpen(true); } else { setCurrentTask(null); setIsFormOpen(true); } }}>Accept</button>
                  <button type="button" className="tk-ai-resched" onClick={() => { if (suggestedTask) { setCurrentTask(suggestedTask); setIsFormOpen(true); } else navigate("/calendar"); }}>Reschedule</button>
                </div>
              </section>
              <section className="tk-side-card tk-focus-card">
                <h2 className="tk-side-head">Focus Time</h2>
                <div className="tk-focus-body">
                  <div><div className="tk-focus-value"><strong>{availableFocusHours.toFixed(1)}h</strong> / 10h</div><span className="tk-focus-sub">available this week</span></div>
                  <svg className="tk-ring big" viewBox="0 0 60 60" role="img" aria-label={`${availableFocusPercent}% focus time available`}><circle cx="30" cy="30" r="26" fill="none" stroke="#e9e9f2" strokeWidth="5"/><circle cx="30" cy="30" r="26" fill="none" stroke="#28c76f" strokeWidth="5" strokeLinecap="round" strokeDasharray={`${availableFocusPercent * 1.634} 163.4`} transform="rotate(-90 30 30)"/><text x="30" y="34" textAnchor="middle" fontFamily="Inter, sans-serif" fontSize="12" fontWeight="700" fill="#141428">{availableFocusPercent}%</text></svg>
                </div>
                <div className="tk-focus-bar"><span style={{ width: `${availableFocusPercent}%` }}/></div>
                <div className="tk-focus-quote"><span>“Focus on progress, not perfection.”</span></div>
              </section>
            </div>
          </div>
        </div>
      </main>

      {/* Dialogs */}
      <TaskFormDialog
        isOpen={isFormOpen && (currentTask ? canUpdateTasks : canCreateTasks)}
        onClose={() => {
          setIsFormOpen(false);
          setCurrentTask(null);
        }}
        task={currentTask}
        onSubmit={currentTask ? handleEditTask : handleAddTask}
        projects={projects}
        initialReference={contactContext}
        canAssign={canAssignTasks}
      />

      <TaskDetailsDialog
        isOpen={isDetailsOpen}
        onClose={() => {
          setIsDetailsOpen(false);
          setCurrentTask(null);
          if (searchParams.has("taskId")) {
            const next = new URLSearchParams(searchParams);
            next.delete("taskId");
            setSearchParams(next, { replace: true });
          }
        }}
        task={currentTask}
        onEdit={() => {
          setIsDetailsOpen(false);
          setIsFormOpen(true);
        }}
        onDelete={() => {
          setIsDeleteAlertOpen(true);
        }}
        onOpenRelated={handleOpenRelatedRecord}
        onToggleComplete={() => {
          if (currentTask) {
            handleToggleComplete(currentTask);
          }
        }}
        onToggleStar={() => {
          if (currentTask) {
            void handleToggleStar(currentTask);
          }
        }}
        onToggleSubtask={handleToggleSubtask}
        canUpdate={canUpdateTasks}
        canDelete={canDeleteTasks}
      />

      <AlertDialog open={isDeleteAlertOpen && canDeleteTasks} onOpenChange={setIsDeleteAlertOpen}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Task</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete "{currentTask?.title}"? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteTask}
              className="bg-destructive hover:bg-destructive rounded-md"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default TasksPage;
