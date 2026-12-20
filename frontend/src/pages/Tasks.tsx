// src/pages/Tasks.tsx

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { getTasks as fetchTasksApi, getTaskById, createTask as createTaskApi, updateTask as updateTaskApi, deleteTask as deleteTaskApi, updateTaskStatus } from "@/features/tasks";
import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";
import { getUsers } from "@/features/users";
import { useNavigate, useSearchParams } from "react-router-dom";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
} from "@/components/ui/dialog";
import { FormSection } from "@/components/ui/form-section";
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
import { useToast } from "@/components/ui/use-toast";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { cn } from "@/lib/utils";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import {
  CheckCircle2,
  Circle,
  Clock,
  Calendar as CalendarIcon,
  CalendarClock,
  Plus,
  Search,
  Pencil,
  Trash2,
  Check,
  X,
  Flag,
  Tag,
  MessageSquare,
  Users,
  Star,
  Repeat,
  RefreshCw,
  Play,
  Target,
  Briefcase,
  FolderOpen,
  FileText,
  ExternalLink,
  Inbox,
  type LucideIcon,
} from "lucide-react";
import { format } from "date-fns";
import Icon from "@/components/planora/tpl/Icon";
import { AvatarStack, Card, Checkbox as TplCheckbox, Chip, CountUp, Empty, Menu, MenuItem, PageHead, Popover as TplPopover, Priority, Progress as TplProgress, Ring, SearchInput, Segmented, Select as TplSelect } from "@/components/planora/tpl/ui";
import { cx, dateShort, duration, hueOf, until } from "@/components/planora/tpl/format";
import { useNow } from "@/components/planora/tpl/hooks";
import "./Tasks.css";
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
  { id: "high", name: "High", color: "hsl(var(--destructive))", bgColor: "hsl(var(--destructive) / 0.1)", icon: Flag },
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

const taskFormSnapshot = (form: unknown, assignees: { id: string }[], subtasks: unknown[]) =>
  JSON.stringify({ form, assignees: assignees.map((a) => a.id), subtasks });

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
// TASK FORM DIALOG
// ============================================

const TaskFormDialog = ({
  isOpen,
  onClose,
  task,
  onSubmit,
  projects = [],
  initialReference,
  initialStatus,
  canAssign = false,
}: {
  isOpen: boolean;
  onClose: () => void;
  task: Task | null;
  onSubmit: (data: Partial<Task>) => boolean | Promise<boolean>;
  projects?: Project[];
  initialReference?: TaskReferenceContext | null;
  initialStatus?: Task["status"];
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
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState("");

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
    const nextForm: typeof formData = task
      ? {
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
        }
      : {
          title: "",
          description: "",
          status: initialStatus || "todo",
          priority: "medium" as Task["priority"],
          category: DEFAULT_TASK_CATEGORY,
          project: "none",
          referenceDoctype: (initialReference?.type || "") as Task["referenceDoctype"],
          referenceDocname: initialReference?.id || "",
          dueDate: undefined,
          estimatedTime: "",
          tags: "",
          isRecurring: false,
        };
    const nextAssignees = task?.assignees || [];
    const nextSubtasks = task?.subtasks || [];
    setFormData(nextForm);
    setSelectedAssignees(nextAssignees);
    setSubtasks(nextSubtasks);
    setNewSubtask("");
    // What the form held when it was filled, so Escape / outside click / X can ask before discarding edits.
    setBaseline(taskFormSnapshot(nextForm, nextAssignees, nextSubtasks));
  }, [initialReference, initialStatus, task, isOpen]);

  const formChanged = baseline !== "" && (taskFormSnapshot(formData, selectedAssignees, subtasks) !== baseline || newSubtask.trim() !== "");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.title.trim() || saving) return;

    const selectedProject = formData.project !== "none" ? projects.find((p) => p.id === formData.project) : undefined;

    setSaving(true);
    let didSave = false;
    try {
      didSave = await onSubmit({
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
    } finally {
      setSaving(false);
    }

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

  // A task has one assignee (the API stores a single assignedToId), so picking someone replaces the current one.
  const toggleAssignee = (assignee: Assignee) => {
    setSelectedAssignees((prev) =>
      prev.find((a) => a.id === assignee.id)
        ? prev.filter((a) => a.id !== assignee.id)
        : [assignee]
    );
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[600px] p-0 rounded-md overflow-hidden max-h-[90vh] overflow-y-auto" dirty={formChanged && !saving}>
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

        <form onSubmit={handleSubmit} className="p-6">
          <FormSection title="Details" columns={1}>
            <div className="space-y-[calc(16px*var(--pl-z))]">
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

            </div>
          </FormSection>

          <FormSection title="Planning" columns={1}>
            <div className="space-y-[calc(16px*var(--pl-z))]">
              {/* Status & Priority */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

              {/* Due Date & Estimated Time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

              {/* Recurring Toggle */}
              <div className="flex items-center justify-between p-3 bg-background rounded-md">
                <div className="flex items-center gap-3">
                  <Repeat size={18} className="text-muted-foreground" />
                  <div>
                    <span className="font-medium text-foreground">Recurring Task</span>
                    <p className="text-xs text-muted-foreground">Marks this task as recurring. Automatic repeat schedules are not available yet, so create the next one when it is due.</p>
                  </div>
                </div>
                <Switch
                  checked={formData.isRecurring}
                  onCheckedChange={(checked) => setFormData({ ...formData, isRecurring: checked })}
                  className="data-[state=checked]:bg-primary"
                />
              </div>

            </div>
          </FormSection>

          <FormSection title="Context" columns={1}>
            <div className="space-y-[calc(16px*var(--pl-z))]">
              {/* Deal & Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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

            </div>
          </FormSection>

          <FormSection title="People & checklist" columns={1}>
            <div className="space-y-[calc(16px*var(--pl-z))]">
              {/* Assignees */}
              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Assignee</Label>
                <p className="text-xs text-muted-foreground">A task has one assignee. Picking someone else replaces the current one.</p>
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
                              aria-label={`Remove ${assignee.name}`}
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
                            aria-label={subtask.completed ? `Mark "${subtask.title}" not done` : `Mark "${subtask.title}" done`}
                            aria-pressed={subtask.completed}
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
                            aria-label={`Remove subtask "${subtask.title}"`}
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
                      aria-label="Add subtask"
                    >
                      <Plus size={14} />
                    </Button>
                  </div>
                </div>
              </div>

            </div>
          </FormSection>

          <DialogFooter className="pt-4 gap-3">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!formData.title.trim() || saving}
              aria-busy={saving}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md"
            >
              {saving ? (
                <>
                  <RefreshCw size={16} className="mr-2 animate-spin" /> Saving…
                </>
              ) : task ? (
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
                type="button"
                onClick={onToggleStar}
                aria-label={task.isStarred ? "Unstar task" : "Star task"}
                className="mr-[calc(40px*var(--pl-z))] shrink-0 rounded-md p-2 transition-colors hover:bg-brand-hover"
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
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
                  overdue ? "bg-destructive/10 border border-destructive" : "bg-background"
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
              className="rounded-md text-destructive border-destructive/30 hover:bg-destructive/15"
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
// PLANORA TEMPLATE PARTS (copied from the template Tasks page)
// ============================================

type TplStatus = { id: Task["status"]; label: string; color: string; icon: string; tone: string };

/** Board columns, in template order. Canceled tasks are archived and only shown through the status filter. */
const BOARD_STATUSES: TplStatus[] = [
  { id: "backlog", label: "Backlog", color: "var(--muted)", icon: "inbox", tone: "muted" },
  { id: "todo", label: "To do", color: "var(--blue)", icon: "note", tone: "blue" },
  { id: "in_progress", label: "In progress", color: "var(--accent)", icon: "clock", tone: "accent" },
  { id: "completed", label: "Done", color: "var(--green)", icon: "checkCircle", tone: "green" },
];
const ARCHIVED_STATUS: TplStatus = { id: "cancelled", label: "Canceled", color: "var(--red)", icon: "archive", tone: "red" };
const ALL_STATUSES = [...BOARD_STATUSES, ARCHIVED_STATUS];
const tplStatusOf = (id: Task["status"]) => ALL_STATUSES.find((s) => s.id === id) ?? BOARD_STATUSES[1];

const PRI_RANK: Record<Task["priority"], number> = { high: 0, medium: 1, low: 2 };

const VIEWS = [
  { value: "board", label: "Board", icon: "board" },
  { value: "list", label: "List", icon: "list" },
  { value: "grid", label: "Grid", icon: "grid" },
];

const SORTS: { value: "dueDate" | "priority" | "created" | "title"; label: string; icon: string }[] = [
  { value: "priority", label: "Priority", icon: "flag" },
  { value: "dueDate", label: "Due date", icon: "calendar" },
  { value: "created", label: "Created date", icon: "clock" },
  { value: "title", label: "Title", icon: "sort" },
];

type TaskFilter = "all" | "today" | "upcoming" | "overdue" | "starred" | "done";

const taskProgress = (t: Task) =>
  t.subtasks && t.subtasks.length ? getSubtaskProgress(t.subtasks) : t.status === "completed" ? 100 : 0;
const isClosed = (t: Task) => t.status === "completed" || t.status === "cancelled";
const taskPeople = (t: Task) => (t.assignees || []).map((a) => ({ id: a.id, name: a.name, hue: hueOf(a.name) }));
const taskTag = (t: Task) => (t.tags && t.tags[0]) || getCategoryInfo(t.category).name.toLowerCase();

type TaskActions = {
  open: (t: Task) => void;
  complete: (t: Task) => void;
  menu: (t: Task) => (string | { label: string; icon: string; tone?: string; run: () => void })[];
};

/* ---------------- summary ---------------- */
function Summary({ tasks, overdue, today }: { tasks: Task[]; overdue: number; today: number }) {
  const total = tasks.length || 1;
  const done = tasks.filter((t) => t.status === "completed").length;
  const stats = [
    ...BOARD_STATUSES.filter((s) => s.id !== "completed").map((s) => ({ id: s.id as string, label: s.label, icon: s.icon, color: s.color, value: tasks.filter((t) => t.status === s.id).length })),
    { id: "overdue", label: "Overdue", icon: "flag", color: "var(--red)", value: overdue },
  ];
  return (
    <section className="tsum">
      <Card className="tsum-main" d={0}>
        <Ring className="" value={done / total} size={92} stroke={9} color="var(--green)">
          <strong className="tsum-pct">
            <CountUp value={Math.round((done / total) * 100)} format={(n: number) => `${Math.round(n)}%`} />
          </strong>
        </Ring>
        <div className="rv" style={{ "--i": 0 }}>
          <span className="eyebrow">Overall progress</span>
          <h3>
            {done} of {tasks.length} tasks done
          </h3>
          <p>
            {today ? `${today} due today` : "Nothing else due today"}
            {overdue ? ` · ${overdue} overdue` : ""}
          </p>
        </div>
      </Card>
      {stats.map((s, i) => (
        <Card key={s.id} className={cx("tstat", s.id === "overdue" && s.value && "alert")} d={70 + i * 70} style={{ "--tc": s.color }} data-testid={`task-stat-${s.id}`}>
          <span className="tstat-ic rv" style={{ "--i": 0 }}>
            <Icon name={s.icon} size={17} stroke={2} />
          </span>
          <strong className="rv" style={{ "--i": 1 }}>
            <CountUp value={s.value} delay={i * 80} />
          </strong>
          <small className="rv" style={{ "--i": 2 }}>
            {s.label}
          </small>
          <TplProgress value={(s.value / total) * 100} color={s.color} thin />
        </Card>
      ))}
    </section>
  );
}

/* ---------------- a task on the board ---------------- */
function TplTaskCard({ t, i, now, hl, isNew, dragging, draggable, onDragStart, onDragEnd, actions }: {
  t: Task; i: number; now: number; hl: boolean; isNew: boolean; dragging: boolean; draggable: boolean;
  onDragStart: (id: string) => void; onDragEnd: () => void; actions: TaskActions;
}) {
  const done = t.status === "completed";
  const due = t.dueDate ? t.dueDate.getTime() : null;
  const late = isOverdue(t);
  const progress = taskProgress(t);
  return (
    <article
      id={`task-${t.id}`}
      className={cx("tcard", done && "done", hl && "hl", isNew && "is-new", dragging && "is-drag")}
      style={{ "--i": i }}
      draggable={draggable}
      tabIndex={0}
      aria-label={t.title}
      onClick={() => actions.open(t)}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && e.key === "Enter") actions.open(t);
      }}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", t.id);
        onDragStart(t.id);
      }}
      onDragEnd={onDragEnd}
    >
      <div className="tcard-top">
        <Chip tone="muted" className="sm">
          #{taskTag(t)}
        </Chip>
        <Priority value={t.priority} />
        <span className="grow" />
        {t.isRecurring ? (
          <span className="tcard-flag" aria-label="Recurring" title="Recurring">
            <Icon name="replay" size={15} stroke={2} />
          </span>
        ) : null}
        {t.isStarred ? (
          <span className="tcard-star" aria-label="Starred" title="Starred">
            <Icon name="star" size={15} stroke={2} />
          </span>
        ) : null}
        <Menu icon="dotsV" size={18} label={`Actions for ${t.title}`} items={actions.menu(t)} />
      </div>
      <div className="tcard-title">
        <TplCheckbox checked={done} onChange={() => actions.complete(t)} label={done ? `Reopen ${t.title}` : `Complete ${t.title}`} />
        <strong>{t.title}</strong>
      </div>
      {t.project ? (
        <span className="tcard-deal">
          <Icon name="briefcase" size={13} /> {t.project}
        </span>
      ) : null}
      <div className={cx("tcard-due", late && "late")}>
        <Icon name={late ? "flag" : "calendar"} size={13} />
        {due == null ? "No due date" : done ? `Done · ${dateShort(due)}` : `${until(due, now)} · ${dateShort(due)}`}
        {typeof t.estimatedTime === "number" ? (
          <span className="tcard-est">
            <Icon name="clock" size={13} /> {duration(t.estimatedTime)}
          </span>
        ) : null}
      </div>
      <div className="tcard-prog">
        <TplProgress value={progress} color={done ? "var(--green)" : progress >= 60 ? "var(--accent)" : "var(--accent-2)"} thin />
        <span>{progress}%</span>
      </div>
      <div className="tcard-foot">
        <AvatarStack people={taskPeople(t)} size={26} max={3} />
        <span className="tcard-counts">
          {t.subtasks && t.subtasks.length ? (
            <span title="Subtasks">
              <Icon name="checkCircle" size={13} /> {t.subtasks.filter((st) => st.completed).length}/{t.subtasks.length}
            </span>
          ) : null}
          <span>
            <Icon name="comment" size={13} /> {t.comments ?? 0}
          </span>
          <span>
            <Icon name="paperclip" size={13} /> {t.attachments ?? 0}
          </span>
        </span>
      </div>
    </article>
  );
}

function TplBoard({ rows, statuses, now, hl, initial, actions, loading, canCreate, canMove, onAdd, onMove }: {
  rows: Task[]; statuses: TplStatus[]; now: number; hl: string | null; initial: Set<string> | null; actions: TaskActions; loading: boolean;
  canCreate: boolean; canMove: boolean; onAdd: (status: Task["status"]) => void; onMove: (id: string, status: Task["status"]) => void;
}) {
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const end = () => {
    setDrag(null);
    setOver(null);
  };
  return (
    <div className="tboard" data-testid="tasks-board">
      {statuses.map((s, ci) => {
        const items = rows.filter((t) => t.status === s.id);
        return (
          <Card
            key={s.id}
            className={cx("tcol", over === s.id && "over", drag && "armed")}
            d={300 + ci * 80}
            style={{ "--sc": s.color }}
            onDragOver={(e: React.DragEvent) => {
              if (!drag) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              if (over !== s.id) setOver(s.id);
            }}
            onDragLeave={(e: React.DragEvent<HTMLElement>) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === s.id ? null : o));
            }}
            onDrop={(e: React.DragEvent) => {
              e.preventDefault();
              const id = e.dataTransfer.getData("text/plain") || drag;
              end();
              if (id) onMove(id, s.id);
            }}
          >
            <header className="tcol-head rv" style={{ "--i": 0 }}>
              <span className="tcol-name">
                <i />
                {s.label}
                <em>{items.length}</em>
              </span>
              {canCreate ? (
                <button type="button" className="icon-btn sm" onClick={() => onAdd(s.id)} aria-label={`Add task to ${s.label}`} data-tip="Add task">
                  <Icon name="plus" size={16} stroke={2.4} />
                </button>
              ) : null}
            </header>
            <div className="tcol-body">
              {items.map((t, i) => (
                <TplTaskCard
                  key={t.id}
                  t={t}
                  i={i}
                  now={now}
                  hl={hl === t.id}
                  isNew={initial ? !initial.has(t.id) : false}
                  dragging={drag === t.id}
                  draggable={canMove}
                  onDragStart={setDrag}
                  onDragEnd={end}
                  actions={actions}
                />
              ))}
              {!items.length ? (
                <div className="tcol-empty">
                  <Icon name={loading ? "refresh" : s.icon} size={18} />
                  {loading ? "Loading tasks…" : drag ? "Drop here" : "No tasks here"}
                </div>
              ) : null}
              {drag && over === s.id && items.length ? <div className="tcol-drop">Drop to move to {s.label}</div> : null}
            </div>
            {canCreate ? (
              <button type="button" className="tcol-add" onClick={() => onAdd(s.id)}>
                <Icon name="plus" size={15} stroke={2.4} /> Add task
              </button>
            ) : null}
          </Card>
        );
      })}
    </div>
  );
}

function TplGrid({ rows, now, hl, initial, actions, loading }: {
  rows: Task[]; now: number; hl: string | null; initial: Set<string> | null; actions: TaskActions; loading: boolean;
}) {
  if (!rows.length) {
    return (
      <Card className="tlist" d={300}>
        {loading ? <Empty icon="refresh" title="Loading tasks…" /> : <Empty icon="checkCircle" title="No tasks match" body="Try another filter, or add a new task." />}
      </Card>
    );
  }
  return (
    <div className="tgrid" data-testid="tasks-grid">
      {rows.map((t, i) => (
        <TplTaskCard
          key={t.id}
          t={t}
          i={i}
          now={now}
          hl={hl === t.id}
          isNew={initial ? !initial.has(t.id) : false}
          dragging={false}
          draggable={false}
          onDragStart={() => undefined}
          onDragEnd={() => undefined}
          actions={actions}
        />
      ))}
    </div>
  );
}

function TplList({ rows, now, hl, actions, loading }: { rows: Task[]; now: number; hl: string | null; actions: TaskActions; loading: boolean }) {
  if (!rows.length) {
    return (
      <Card className="tlist" d={300}>
        {loading ? <Empty icon="refresh" title="Loading tasks…" /> : <Empty icon="checkCircle" title="No tasks match" body="Try another filter, or add a new task." />}
      </Card>
    );
  }
  return (
    <Card className="tlist" d={300}>
      <div className="table-wrap">
        <table className="table tasks-table" data-testid="tasks-table">
          <thead>
            <tr>
              <th className="col-check" />
              <th>Task</th>
              <th>Status</th>
              <th className="hide-sm">Priority</th>
              <th>Due</th>
              <th className="hide-md">Progress</th>
              <th className="hide-sm">Assignees</th>
              <th className="col-menu" />
            </tr>
          </thead>
          <tbody>
            {rows.map((t, i) => {
              const done = t.status === "completed";
              const late = isOverdue(t);
              const due = t.dueDate ? t.dueDate.getTime() : null;
              const status = tplStatusOf(t.status);
              const progress = taskProgress(t);
              return (
                <tr key={t.id} id={`task-${t.id}`} className={cx("tl-row", done && "is-done", hl === t.id && "hl")} style={{ "--i": i }} onClick={() => actions.open(t)}>
                  <td className="col-check">
                    <TplCheckbox checked={done} onChange={() => actions.complete(t)} label={done ? `Reopen ${t.title}` : `Complete ${t.title}`} />
                  </td>
                  <td>
                    <span className="tl-title">
                      <strong>
                        {t.isStarred ? <Icon name="star" size={13} stroke={2} className="tl-star" /> : null}
                        {t.title}
                      </strong>
                      <small>
                        #{taskTag(t)}
                        {typeof t.estimatedTime === "number" ? ` · ${duration(t.estimatedTime)}` : ""}
                        {t.project ? ` · ${t.project}` : ""}
                      </small>
                    </span>
                  </td>
                  <td>
                    <Chip tone={status.tone} dot>
                      {status.label}
                    </Chip>
                  </td>
                  <td className="hide-sm">
                    <Priority value={t.priority} />
                  </td>
                  <td className={cx("tl-due", late && "late")}>
                    {due == null ? "No due date" : done ? dateShort(due) : until(due, now)}
                    {due == null ? null : <small>{dateShort(due)}</small>}
                  </td>
                  <td className="hide-md">
                    <span className="tl-prog">
                      <TplProgress value={progress} color={done ? "var(--green)" : undefined} thin />
                      <b>{progress}%</b>
                    </span>
                  </td>
                  <td className="hide-sm">
                    <AvatarStack people={taskPeople(t)} size={26} max={3} />
                  </td>
                  <td className="col-menu" onClick={(e) => e.stopPropagation()}>
                    <Menu icon="dotsV" size={18} label={`Actions for ${t.title}`} items={actions.menu(t)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

/** "Filters" button: the CRM filters the template toolbar has no room for (status, category, deal, sort, completed). */
function FiltersPopover({
  status, onStatus, category, onCategory, project, onProject, projects, sortBy, onSortBy, sortOrder, onSortOrder, showCompleted, onShowCompleted,
}: {
  status: string; onStatus: (v: string) => void; category: string; onCategory: (v: string) => void; project: string; onProject: (v: string) => void;
  projects: Project[]; sortBy: string; onSortBy: (v: "dueDate" | "priority" | "created" | "title") => void; sortOrder: "asc" | "desc"; onSortOrder: (v: "asc" | "desc") => void;
  showCompleted: boolean; onShowCompleted: (v: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = React.useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const active = [status !== "all", category !== "", project !== "", !showCompleted].filter(Boolean).length;
  return (
    <>
      <button ref={anchor} type="button" className={cx("btn", "outline", open && "on")} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} data-testid="tasks-filters">
        <Icon name="sliders" size={16} /> Filters
        {active ? <span className="badge">{active}</span> : null}
      </button>
      <TplPopover open={open} onClose={close} anchor={anchor} width={290} className="tfilters-pop">
        <p className="pop-label">Status</p>
        <MenuItem icon="layers" active={status === "all"} onClick={() => onStatus("all")}>Any status</MenuItem>
        {ALL_STATUSES.map((s) => (
          <MenuItem key={s.id} icon={s.icon} active={status === s.id} onClick={() => onStatus(s.id)}>
            {s.label}
          </MenuItem>
        ))}
        <hr />
        <p className="pop-label">Category</p>
        <MenuItem icon="tag" active={category === ""} onClick={() => onCategory("")}>All categories</MenuItem>
        {taskCategories.map((c) => (
          <MenuItem key={c.id} icon="tag" active={category === c.id} onClick={() => onCategory(c.id)}>
            {c.name}
          </MenuItem>
        ))}
        {projects.length ? (
          <>
            <hr />
            <p className="pop-label">Deal</p>
            <MenuItem icon="briefcase" active={project === ""} onClick={() => onProject("")}>All deals</MenuItem>
            {projects.map((p) => (
              <MenuItem key={p.id} icon="briefcase" active={project === p.id} onClick={() => onProject(p.id)}>
                {p.name}
                {p.taskCount ? ` (${p.taskCount})` : ""}
              </MenuItem>
            ))}
          </>
        ) : null}
        <hr />
        <p className="pop-label">Sort by</p>
        {SORTS.map((s) => (
          <MenuItem key={s.value} icon={s.icon} active={sortBy === s.value} onClick={() => onSortBy(s.value)}>
            {s.label}
          </MenuItem>
        ))}
        <MenuItem icon={sortOrder === "asc" ? "arrowUp" : "arrowDown"} onClick={() => onSortOrder(sortOrder === "asc" ? "desc" : "asc")}>
          {sortOrder === "asc" ? "Ascending" : "Descending"}
        </MenuItem>
        <hr />
        <MenuItem icon="checkCircle" active={showCompleted} onClick={() => onShowCompleted(!showCompleted)}>
          Show completed tasks
        </MenuItem>
      </TplPopover>
    </>
  );
}

/** Weekly focus target the Insights ring measures against (a fixed planning target, not tracked time). */
const WEEKLY_FOCUS_TARGET_H = 10;

/** "Insights" button: the overdue suggestion and weekly focus time from the old side column. */
function InsightsPopover({ suggested, focusHours, focusPercent, onAccept, onReschedule }: {
  suggested?: Task; focusHours: number; focusPercent: number; onAccept: () => void; onReschedule: () => void;
}) {
  const [open, setOpen] = useState(false);
  const anchor = React.useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button ref={anchor} type="button" className={cx("btn", open && "on")} onClick={() => setOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={open}>
        <Icon name="sparkle" size={16} /> Insights
        {suggested ? <span className="badge">1</span> : null}
      </button>
      <TplPopover open={open} onClose={close} anchor={anchor} width={320} className="tins-pop">
        <div className="pop-head">
          <strong>Suggestions</strong>
          <Chip tone="accent" className="sm">AI</Chip>
        </div>
        <p className="tins-text">
          {suggested
            ? `“${suggested.title}” is overdue. Review it or choose a new due date.`
            : `You have ${focusHours.toFixed(1)}h of focus time available this week. Schedule deep work sessions.`}
        </p>
        <div className="tins-actions">
          <button type="button" className="btn accent sm" onClick={() => { close(); onAccept(); }}>Accept</button>
          <button type="button" className="btn sm" onClick={() => { close(); onReschedule(); }}>Reschedule</button>
        </div>
        <hr />
        <p className="pop-label">Focus time</p>
        <div className="tins-focus">
          <Ring className="" value={focusPercent / 100} size={58} stroke={6} color="var(--green)">
            <strong className="tins-pct">{focusPercent}%</strong>
          </Ring>
          <div>
            <strong>{focusHours.toFixed(1)}h</strong> / {WEEKLY_FOCUS_TARGET_H}h target
            <small>left after estimated time on tasks due this week</small>
          </div>
        </div>
      </TplPopover>
    </>
  );
}

// ============================================
// MAIN TASKS PAGE COMPONENT
// ============================================

const TasksPage = () => {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const linkedContactId = searchParams.get("contactId")?.trim() || "";
  const canCreateTasks = useCanPerformAction("tasks", "create");
  const canUpdateTasks = useCanPerformAction("tasks", "update");
  const canDeleteTasks = useCanPerformAction("tasks", "delete");
  const canAssignTasks = useCanPerformAction("tasks", "assign");
  const canViewDeals = useCanPerformAction("projects", "view");
  const now = useNow(60000);

  // State
  const [tasks, setTasks] = useState<Task[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Deals, for the deal filter and the task form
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
  const [view, setView] = useState<"board" | "list" | "grid">("board");
  const [filter, setFilter] = useState<TaskFilter>("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priority, setPriority] = useState("all");
  const [who, setWho] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedProject, setSelectedProject] = useState("");
  const [selectedCategory, setSelectedCategory] = useState("");
  const [showCompleted, setShowCompleted] = useState(true);
  const [sortBy, setSortBy] = useState<"dueDate" | "priority" | "created" | "title">("priority");
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("asc");
  const [initialIds, setInitialIds] = useState<Set<string> | null>(null);

  // Dialog states
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [formStatus, setFormStatus] = useState<Task["status"] | undefined>(undefined);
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
      setLoadError(null);
    } catch (error: any) {
      console.error('Failed to fetch tasks:', error);
      const status = error?.response?.status;
      const message = status === 401
        ? 'Your session has ended. Sign in again to see your tasks.'
        : status === 403
          ? 'You do not have permission to view tasks.'
          : 'Tasks could not be loaded. Check your connection and try again.';
      // Keep any tasks already on screen; a failed refresh should not empty the board.
      setLoadError(message);
      toast({ title: 'Could not load tasks', description: message, variant: 'destructive' });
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
        setFilter("all");
        setStatusFilter("all");
        setSelectedProject("");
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

  /* ?taskId=… scrolls to and highlights that task, as #/tasks/t4 does in the template */
  useEffect(() => {
    if (!linkedTaskId || isLoading) return undefined;
    const t = window.setTimeout(() => document.getElementById(`task-${linkedTaskId}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 900);
    return () => window.clearTimeout(t);
  }, [linkedTaskId, isLoading]);

  /* tasks present after the first load don't play the "new" entrance */
  useEffect(() => {
    if (!isLoading && !initialIds) setInitialIds(new Set(tasks.map((t) => t.id)));
  }, [isLoading, initialIds, tasks]);

  const syncTaskIntoState = useCallback((nextTask: Task) => {
    setTasks((prev) => prev.map((task) => (task.id === nextTask.id ? nextTask : task)));
    setCurrentTask((prev) => (prev?.id === nextTask.id ? nextTask : prev));
  }, []);

  const prependTaskIntoState = useCallback((nextTask: Task) => {
    setTasks((prev) => [nextTask, ...prev.filter((task) => task.id !== nextTask.id)]);
  }, []);

  const activeTasks = useMemo(() => tasks.filter((t) => t.status !== "cancelled"), [tasks]);
  const overdueCount = activeTasks.filter(isOverdue).length;
  const dueTodayCount = activeTasks.filter((t) => isDueToday(t) && !isClosed(t)).length;

  // Assignees that appear on tasks, for the assignee filter
  const assigneeOptions = useMemo(() => {
    const seen = new Map<string, string>();
    tasks.forEach((t) => (t.assignees || []).forEach((a) => { if (!seen.has(a.id)) seen.set(a.id, a.name); }));
    return [...seen.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [tasks]);

  // Everything but the quick filter, so its counts follow the other filters (template behaviour)
  const baseTasks = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return tasks
      .filter((t) => (statusFilter === "all" ? t.status !== "cancelled" : t.status === statusFilter))
      .filter((t) => priority === "all" || t.priority === priority)
      .filter((t) => who === "all" || (who === "none" ? !(t.assignees || []).length : (t.assignees || []).some((a) => a.id === who)))
      .filter((t) => !selectedProject || t.projectId === selectedProject)
      .filter((t) => !selectedCategory || t.category === selectedCategory)
      .filter((t) => showCompleted || t.status !== "completed")
      .filter((t) => !query
        || t.title.toLowerCase().includes(query)
        || t.description?.toLowerCase().includes(query)
        || t.project?.toLowerCase().includes(query)
        || t.tags?.some((tag) => tag.toLowerCase().includes(query)));
  }, [tasks, statusFilter, priority, who, selectedProject, selectedCategory, showCompleted, searchQuery]);

  const tests = useMemo<Record<TaskFilter, (t: Task) => boolean>>(() => ({
    all: () => true,
    today: (t) => isDueToday(t) && t.status !== "completed",
    upcoming: (t) => isDueSoon(t) && t.status !== "completed",
    overdue: (t) => isOverdue(t),
    starred: (t) => t.isStarred,
    done: (t) => t.status === "completed",
  }), []);

  const filteredTasks = useMemo(() => {
    const result = baseTasks.filter(tests[filter]);
    const dueOf = (t: Task) => (t.dueDate ? t.dueDate.getTime() : Number.POSITIVE_INFINITY);
    result.sort((a, b) => {
      let comparison = 0;
      switch (sortBy) {
        case "dueDate":
          comparison = dueOf(a) - dueOf(b);
          if (Number.isNaN(comparison)) comparison = 0;
          break;
        case "priority":
          comparison = PRI_RANK[a.priority] - PRI_RANK[b.priority] || (dueOf(a) === dueOf(b) ? 0 : dueOf(a) < dueOf(b) ? -1 : 1);
          break;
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
  }, [baseTasks, tests, filter, sortBy, sortOrder]);

  const count = (k: TaskFilter) => baseTasks.filter(tests[k]).length;
  const FILTERS = [
    { value: "all", label: "All", count: count("all") },
    { value: "today", label: "Today", count: count("today") },
    { value: "upcoming", label: "Upcoming", count: count("upcoming") },
    { value: "overdue", label: "Overdue", count: count("overdue") },
    { value: "starred", label: "Starred", count: count("starred") },
    { value: "done", label: "Done", count: count("done") },
  ];

  const boardStatuses = statusFilter === "all"
    ? BOARD_STATUSES.filter((s) => showCompleted || s.id !== "completed")
    : ALL_STATUSES.filter((s) => s.id === statusFilter);

  // Status change (drag on the board, "Move to" in a menu)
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
    const ok = await confirmDialog(
      `"${task.title}" will be marked Canceled and leave the active board. You can bring it back from the Canceled status filter.`,
      { title: "Archive this task?", confirmLabel: "Archive", destructive: false },
    );
    if (!ok) return;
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

  const openCreate = (status?: Task["status"]) => {
    setCurrentTask(null);
    setFormStatus(status);
    setIsFormOpen(true);
  };

  /* Shell top bar "Add Task" */
  useEffect(() => {
    const onCreate = () => {
      if (!canCreateTasks) {
        toast({ title: "Access denied", description: "You do not have permission to create tasks.", variant: "destructive" });
        return;
      }
      setCurrentTask(null);
      setFormStatus(undefined);
      setIsFormOpen(true);
    };
    window.addEventListener("zodo:tasks-create", onCreate);
    return () => window.removeEventListener("zodo:tasks-create", onCreate);
  }, [canCreateTasks, toast]);

  /* ?create=1 (e.g. "New task" on the dashboard) opens the create form once */
  const createRequested = searchParams.get("create") === "1";
  useEffect(() => {
    if (!createRequested) return;
    if (canCreateTasks) {
      setCurrentTask(null);
      setFormStatus(undefined);
      setIsFormOpen(true);
    }
    const next = new URLSearchParams(searchParams);
    next.delete("create");
    setSearchParams(next, { replace: true });
  }, [canCreateTasks, createRequested, searchParams, setSearchParams]);

  const actions: TaskActions = {
    open: (t) => {
      setCurrentTask(t);
      setIsDetailsOpen(true);
    },
    complete: (t) => { void handleToggleComplete(t); },
    menu: (t) => {
      const hasRelated = Boolean(t.projectId || (t.referenceDoctype && t.referenceDocname));
      return [
        { label: "Open task", icon: "eye", run: () => { setCurrentTask(t); setIsDetailsOpen(true); } },
        ...(canUpdateTasks ? [
          { label: "Edit", icon: "edit", run: () => { setCurrentTask(t); setIsFormOpen(true); } },
          { label: t.isStarred ? "Remove star" : "Star", icon: "star", run: () => { void handleToggleStar(t); } },
          ...BOARD_STATUSES.filter((s) => s.id !== t.status).map((s) => ({ label: `Move to ${s.label}`, icon: s.icon, run: () => { void handleKanbanStatusChange(t.id, s.id); } })),
        ] : []),
        ...(canCreateTasks ? [{ label: "Duplicate", icon: "copy", run: () => { void handleDuplicateTask(t); } }] : []),
        ...(hasRelated ? [{ label: "Open related record", icon: "external", run: () => handleOpenRelatedRecord(t) }] : []),
        ...((canUpdateTasks && t.status !== "cancelled") || canDeleteTasks ? ["divider"] : []),
        ...(canUpdateTasks && t.status !== "cancelled" ? [{ label: "Archive", icon: "archive", run: () => { void handleArchiveTask(t); } }] : []),
        ...(canDeleteTasks ? [{ label: "Delete", icon: "trash", tone: "danger", run: () => { setCurrentTask(t); setIsDeleteAlertOpen(true); } }] : []),
      ];
    },
  };

  // Insights
  const suggestedTask = tasks.filter(isOverdue).sort((a, b) => (a.dueDate?.getTime() || 0) - (b.dueDate?.getTime() || 0))[0];
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  weekStart.setHours(0, 0, 0, 0);
  const weekEnd = new Date(weekStart);
  weekEnd.setDate(weekStart.getDate() + 7);
  const plannedFocusMinutes = tasks.filter((task) => !isClosed(task) && task.dueDate && task.dueDate >= weekStart && task.dueDate < weekEnd)
    .reduce((minutes, task) => minutes + (task.estimatedTime || 0), 0);
  const availableFocusHours = Math.max(0, WEEKLY_FOCUS_TARGET_H - plannedFocusMinutes / 60);
  const availableFocusPercent = Math.round((availableFocusHours / WEEKLY_FOCUS_TARGET_H) * 100);

  const clearContact = () => {
    const next = new URLSearchParams(searchParams);
    next.delete("contactId");
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="pl-tpl">
      <div className="tasks-page">
        <PageHead title="Tasks" eyebrow="Follow-ups" sub="Plan the day, drag work across the board and never miss a follow-up.">
          <span className="tasks-coach">
            <CoachMark label="About follow-up tasks">Choose an owner and a due date, then save the task. A click on Add Task alone does not create a record.</CoachMark>
          </span>
          <InsightsPopover
            suggested={suggestedTask}
            focusHours={availableFocusHours}
            focusPercent={availableFocusPercent}
            onAccept={() => {
              if (suggestedTask) { setCurrentTask(suggestedTask); setIsDetailsOpen(true); } else openCreate();
            }}
            onReschedule={() => {
              if (suggestedTask) { setCurrentTask(suggestedTask); setIsFormOpen(true); } else navigate("/calendar?create=1");
            }}
          />
          <Segmented iconOnly items={VIEWS} value={view} onChange={setView} label="Task view" />
          {canCreateTasks ? (
            <button type="button" className="btn accent" data-testid="demo-add-task" onClick={() => openCreate()}>
              <Icon name="plus" size={17} stroke={2.4} /> New task
            </button>
          ) : null}
        </PageHead>

        {contactContext ? (
          <Card className="tctx" d={0}>
            <span className="tctx-ic">
              <Icon name="user" size={17} />
            </span>
            <p>
              Showing tasks linked to <strong>{contactContext.label}</strong>.
            </p>
            <span className="grow" />
            {canCreateTasks ? (
              <button type="button" className="btn sm" onClick={() => openCreate()}>
                <Icon name="plus" size={15} stroke={2.4} /> Add contact task
              </button>
            ) : null}
            <button type="button" className="btn ghost sm" onClick={clearContact}>
              Clear filter
            </button>
          </Card>
        ) : null}

        <Summary tasks={activeTasks} overdue={overdueCount} today={dueTodayCount} />

        <div className="toolbar tasks-toolbar rv" style={{ "--i": 6 }}>
          <Segmented items={FILTERS} value={filter} onChange={setFilter} label="Filter tasks" className="tfilter" />
          <span className="grow" />
          <TplSelect
            value={priority}
            onChange={setPriority}
            icon="flag"
            label="Filter by priority"
            options={[
              { value: "all", label: "Any priority", icon: "flag" },
              { value: "high", label: "High", icon: "flag" },
              { value: "medium", label: "Medium", icon: "flag" },
              { value: "low", label: "Low", icon: "flag" },
            ]}
          />
          <TplSelect
            value={who}
            onChange={setWho}
            icon="users"
            label="Filter by assignee"
            options={[
              { value: "all", label: "Everyone", icon: "users" },
              ...assigneeOptions.map(([id, name]) => ({ value: id, label: name, icon: "user" })),
              { value: "none", label: "Unassigned", icon: "user" },
            ]}
          />
          <FiltersPopover
            status={statusFilter}
            onStatus={setStatusFilter}
            category={selectedCategory}
            onCategory={setSelectedCategory}
            project={selectedProject}
            onProject={setSelectedProject}
            projects={projects}
            sortBy={sortBy}
            onSortBy={setSortBy}
            sortOrder={sortOrder}
            onSortOrder={setSortOrder}
            showCompleted={showCompleted}
            onShowCompleted={setShowCompleted}
          />
          <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search tasks…" />
        </div>

        {loadError && !isLoading ? (
          <div role="alert" className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive mb-4">
            <span className="flex-1 min-w-0">{loadError}</span>
            <button type="button" className="btn sm" onClick={() => { void loadTasks(true); }}>
              <Icon name="refresh" size={15} /> Try again
            </button>
          </div>
        ) : null}
        <div key={view} className="tasks-view">
          {view === "board" ? (
            <TplBoard
              rows={filteredTasks}
              statuses={boardStatuses}
              now={now}
              hl={linkedTaskId}
              initial={initialIds}
              actions={actions}
              loading={isLoading}
              canCreate={canCreateTasks}
              canMove={canUpdateTasks}
              onAdd={(status) => openCreate(status)}
              onMove={(id, status) => { void handleKanbanStatusChange(id, status); }}
            />
          ) : view === "grid" ? (
            <TplGrid rows={filteredTasks} now={now} hl={linkedTaskId} initial={initialIds} actions={actions} loading={isLoading} />
          ) : (
            <TplList rows={filteredTasks} now={now} hl={linkedTaskId} actions={actions} loading={isLoading} />
          )}
        </div>
      </div>

      {/* Dialogs */}
      <TaskFormDialog
        isOpen={isFormOpen && (currentTask ? canUpdateTasks : canCreateTasks)}
        onClose={() => {
          setIsFormOpen(false);
          setCurrentTask(null);
          setFormStatus(undefined);
        }}
        task={currentTask}
        onSubmit={currentTask ? handleEditTask : handleAddTask}
        projects={projects}
        initialReference={contactContext}
        initialStatus={formStatus}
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
