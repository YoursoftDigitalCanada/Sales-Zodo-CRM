// src/pages/KanbanPage.tsx
import React, { useCallback, useEffect, useState, useRef } from "react";
import { motion, AnimatePresence, Reorder } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
import { NotificationBell } from "@/components/NotificationBell";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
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
} from "@/components/ui/dropdown-menu";
import {
  Bell,
  Search,
  Plus,
  MoreHorizontal,
  Calendar,
  Clock,
  Tag,
  User,
  Trash2,
  Edit3,
  ArrowRight,
  CheckCircle2,
  Circle,
  Timer,
  AlertCircle,
  Sparkles,
  Filter,
  SlidersHorizontal,
  LayoutGrid,
  List,
  GripVertical,
  ChevronDown,
  X,
  Loader2,
  FolderKanban,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import {
  getKanbanTasks,
  createKanbanTask,
  updateKanbanTask,
  deleteKanbanTask,
} from "@/features/tasks";
import { MobileCreateFab } from "@/features/clients/components/responsive-helpers";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { getEmployees } from "@/features/users";
import { formatKanbanAssignee } from "./kanban-assignee";
import { dueDateToApi, parseDueDate, serverErrorMessage } from "./kanban-dates";
import TplIcon from "@/components/planora/tpl/Icon";
import { Avatar as TAvatar, Card, Chip, Menu, PageHead, Progress as TProgress, SearchInput, Select as TSelect } from "@/components/planora/tpl/ui";
import { hueOf } from "@/components/planora/tpl/format";
import { KpiRow, TplLoading, TplPage } from "./Leads/tpl-kit";
import { confirmDialog } from "@/components/ui/confirm-dialog";

// ============================================
// TYPES
// ============================================

interface KanbanTask {
  id: string;
  title: string;
  description?: string;
  status: string;
  priority?: "low" | "medium" | "high" | "urgent";
  tags: string[];
  assigneeId?: string;
  assignee?: string;
  dueDate?: string;
  createdAt?: string;
}

interface AssigneeOption {
  id: string;
  name: string;
}

interface KanbanColumn {
  id: string;
  title: string;
  tasks: KanbanTask[];
  color: "teal" | "gold" | "purple" | "green";
  icon: React.ElementType;
}

interface User {
  firstName: string;
  lastName: string;
}

// ============================================
// THEME COLORS
// ============================================

const columnColors = {
  teal: {
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
    dot: "bg-primary",
    header: "from-primary/20/5",
  },
  gold: {
    bg: "bg-warning/10",
    border: "border-warning/20",
    text: "text-warning",
    dot: "bg-warning",
    header: "from-warning/20/5",
  },
  purple: {
    bg: "bg-primary/10",
    border: "border-primary/20",
    text: "text-primary",
    dot: "bg-primary",
    header: "from-primary/20 to-primary/5",
  },
  green: {
    bg: "bg-success/10",
    border: "border-success/20",
    text: "text-success",
    dot: "bg-success",
    header: "from-success/20 to-success/5",
  },
};

const priorityColors = {
  low: { bg: "bg-subtle", text: "text-muted-foreground", label: "Low" },
  medium: { bg: "bg-info", text: "text-primary", label: "Medium" },
  high: { bg: "bg-warning", text: "text-warning", label: "High" },
  urgent: { bg: "bg-destructive", text: "text-destructive", label: "Urgent" },
};

const defaultColumns: KanbanColumn[] = [
  { id: "todo", title: "To Do", tasks: [], color: "teal", icon: Circle },
  { id: "in-progress", title: "In Progress", tasks: [], color: "gold", icon: Timer },
  { id: "review", title: "In Review", tasks: [], color: "purple", icon: AlertCircle },
  { id: "done", title: "Completed", tasks: [], color: "green", icon: CheckCircle2 },
];

const statusToColumnId: Record<string, string> = {
  PENDING: "todo",
  TODO: "todo",
  IN_PROGRESS: "in-progress",
  REVIEW: "review",
  BLOCKED: "review",
  COMPLETED: "done",
  DONE: "done",
  CANCELLED: "done",
};

const columnIdToStatus: Record<string, string> = {
  "todo": "TODO",
  "in-progress": "IN_PROGRESS",
  "review": "REVIEW",
  "done": "DONE",
};

// ============================================
// TASK CARD COMPONENT — Planora template Deals.jsx `.dcard`
// ============================================

const LANE_COLOR: Record<KanbanColumn["color"], string> = {
  teal: "var(--accent)",
  gold: "var(--amber)",
  purple: "var(--blue)",
  green: "var(--green)",
};
const PRIORITY_TONE: Record<string, string> = { low: "muted", medium: "blue", high: "amber", urgent: "red" };
const PRIORITY_PROGRESS: Record<string, number> = { low: 25, medium: 50, high: 75, urgent: 100 };

// forwardRef: AnimatePresence mode="popLayout" hands each child a ref to measure it on exit (NEW-057).
const TaskCard = React.forwardRef<HTMLDivElement, {
  task: KanbanTask;
  index?: number;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (newStatus: string) => void;
  columnColor: keyof typeof columnColors;
  canEdit: boolean;
  canDelete: boolean;
  canMove: boolean;
}>(function TaskCard({
  task,
  index = 0,
  onEdit,
  onDelete,
  onMove,
  columnColor,
  canEdit,
  canDelete,
  canMove,
}, ref) {
  const [isDragging, setIsDragging] = useState(false);

  const handleDragStart = (e: React.DragEvent) => {
    if (!canMove) {
      e.preventDefault();
      return;
    }
    setIsDragging(true);
    e.dataTransfer.setData("taskId", task.id);
    e.dataTransfer.setData("sourceColumn", task.status);
  };

  const handleDragEnd = () => {
    setIsDragging(false);
  };

  const moves = [
    { id: "todo", label: "Move to To Do", icon: "clock" },
    { id: "in-progress", label: "Move to In Progress", icon: "arrowRight" },
    { id: "review", label: "Move to Review", icon: "eye" },
    { id: "done", label: "Move to Done", icon: "checkCircle" },
  ];
  const menu = [
    canEdit ? { label: "Edit Task", icon: "edit", run: onEdit } : null,
    canEdit && canMove ? "divider" : null,
    ...(canMove ? moves.filter((m) => m.id !== task.status).map((m) => ({ label: m.label, icon: m.icon, run: () => onMove(m.id) })) : []),
    canDelete && (canEdit || canMove) ? "divider" : null,
    canDelete ? { label: "Delete Task", icon: "trash", tone: "danger", run: onDelete } : null,
  ].filter(Boolean);
  const due = parseDueDate(task.dueDate);
  const dueDays = due && !Number.isNaN(+due) ? Math.round((+new Date(due.toDateString()) - +new Date(new Date().toDateString())) / 86400000) : null;
  const isDone = task.status === "done";

  return (
    <motion.div
      ref={ref}
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
    >
      <article
        className={cn("dcard", isDragging && "is-drag")}
        style={{ "--i": index } as React.CSSProperties}
        draggable={canMove}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        tabIndex={canEdit ? 0 : undefined}
        role={canEdit ? "button" : undefined}
        aria-label={canEdit ? `Edit ${task.title}` : task.title}
        onClick={canEdit ? onEdit : undefined}
        onKeyDown={(event) => {
          if (!canEdit || event.target !== event.currentTarget || (event.key !== "Enter" && event.key !== " ")) return;
          event.preventDefault();
          onEdit();
        }}
      >
        <div className="dcard-top">
          <span className="dcard-title">
            <strong>{task.title}</strong>
            {task.description ? <small>{task.description}</small> : null}
          </span>
          {menu.length ? (
            <span onClick={(event) => event.stopPropagation()}>
              <Menu icon="dotsV" size={18} label={`Actions for ${task.title}`} items={menu} />
            </span>
          ) : null}
        </div>
        {task.priority || (task.tags && task.tags.length) ? (
          <div className="lp-chips" style={{ margin: 0 }}>
            {task.priority ? (
              <Chip tone={PRIORITY_TONE[task.priority]} dot>
                {priorityColors[task.priority].label}
              </Chip>
            ) : null}
            {(task.tags || []).slice(0, 3).map((tag) => (
              <Chip key={tag} tone="muted">
                #{tag}
              </Chip>
            ))}
            {task.tags && task.tags.length > 3 ? <Chip tone="muted">+{task.tags.length - 3}</Chip> : null}
          </div>
        ) : null}
        {task.priority ? <TProgress value={isDone ? 100 : PRIORITY_PROGRESS[task.priority]} color={LANE_COLOR[columnColor]} thin /> : null}
        <div className="dcard-foot">
          <span className={cn("dcard-close", !isDone && dueDays !== null && dueDays < 0 && "late", !isDone && dueDays !== null && dueDays >= 0 && dueDays <= 2 && "soon")}>
            <TplIcon name={isDone ? "checkCircle" : "calendar"} size={13} />
            {due && dueDays !== null
              ? due.toLocaleDateString("en-US", { month: "short", day: "numeric" })
              : "No due date"}
          </span>
          {task.assignee ? (
            <span data-tip={task.assignee}>
              <TAvatar name={task.assignee} hue={hueOf(task.assignee)} size={26} />
            </span>
          ) : (
            <span className="muted" style={{ fontSize: 12 }}>
              Unassigned
            </span>
          )}
        </div>
      </article>
    </motion.div>
  );
});

// ============================================
// KANBAN COLUMN COMPONENT — template `.lane`
// ============================================

const KanbanColumnComponent = ({
  column,
  index = 0,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onMoveTask,
  onDrop,
  canCreate,
  canUpdate,
  canDelete,
  totalCount,
  onClearFilters,
}: {
  totalCount?: number;
  onClearFilters?: () => void;
  column: KanbanColumn;
  index?: number;
  onAddTask: () => void;
  onEditTask: (task: KanbanTask) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveTask: (taskId: string, newStatus: string) => void;
  onDrop: (taskId: string, targetColumn: string) => void;
  canCreate: boolean;
  canUpdate: boolean;
  canDelete: boolean;
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const isFiltered = totalCount !== undefined && totalCount !== column.tasks.length;

  const handleDragOver = (e: React.DragEvent) => {
    if (!canUpdate) return;
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!canUpdate) return;
    e.preventDefault();
    setIsDragOver(false);
    const taskId = e.dataTransfer.getData("taskId");
    const sourceColumn = e.dataTransfer.getData("sourceColumn");
    if (taskId && sourceColumn !== column.id) {
      onDrop(taskId, column.id);
    }
  };

  return (
    <Card
      className={cn("lane", isDragOver && "over")}
      d={260 + index * 70}
      style={{ "--sc": LANE_COLOR[column.color] }}
      data-column-id={column.id}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <header className="lane-head rv" style={{ "--i": 0 } as React.CSSProperties}>
        <span className="lane-name">
          <i />
          {column.title}
          <em>{column.tasks.length}</em>
        </span>
        <b>
          {isFiltered ? `${column.tasks.length} of ${totalCount}` : column.tasks.length} {(isFiltered ? totalCount : column.tasks.length) === 1 ? "task" : "tasks"}
        </b>
      </header>
      <div className="lane-body">
        <AnimatePresence mode="popLayout">
          {column.tasks.map((task, i) => (
            <TaskCard
              key={task.id}
              task={task}
              index={i}
              columnColor={column.color}
              onEdit={() => onEditTask(task)}
              onDelete={() => onDeleteTask(task.id)}
              onMove={(newStatus) => onMoveTask(task.id, newStatus)}
              canEdit={canUpdate}
              canDelete={canDelete}
              canMove={canUpdate}
            />
          ))}
        </AnimatePresence>
        {column.tasks.length === 0 ? (
          <div className="lane-empty">
            <TplIcon name={column.id === "done" ? "trophy" : "board"} size={18} />
            {canUpdate && isDragOver
              ? `Drop here to add to ${column.title}`
              : isFiltered
                ? <span>No tasks match your filters. {onClearFilters ? <button type="button" className="link-btn" onClick={onClearFilters}>Clear filters</button> : null}</span>
                : "No tasks yet"}
          </div>
        ) : null}
        {canUpdate && isDragOver && column.tasks.length > 0 ? <div className="lane-drop">Drop here to move to {column.title}</div> : null}
      </div>
      {canCreate ? (
        <button type="button" className="lane-add" onClick={onAddTask}>
          <TplIcon name="plus" size={15} stroke={2.4} /> Add a task
        </button>
      ) : null}
    </Card>
  );
};

// ============================================
// ADD/EDIT TASK DIALOG
// ============================================

const TaskDialog = ({
  isOpen,
  onClose,
  onSubmit,
  task,
  defaultStatus,
  assignees,
  canAssign,
}: {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (task: Partial<KanbanTask>) => Promise<boolean>;
  task?: KanbanTask | null;
  defaultStatus?: string;
  assignees: AssigneeOption[];
  canAssign: boolean;
}) => {
  const [formData, setFormData] = useState({
    title: "",
    description: "",
    status: defaultStatus || "todo",
    priority: "medium" as KanbanTask["priority"],
    tags: "",
    assigneeId: "",
    assignee: "",
    dueDate: "",
  });
  const [isLoading, setIsLoading] = useState(false);
  const initialFormRef = useRef("");

  // Ask before closing with unsaved edits, and never close while a save is still running.
  const requestClose = async () => {
    if (isLoading) return;
    if (JSON.stringify(formData) !== initialFormRef.current
      && !(await confirmDialog("Discard your changes to this task?", { title: "Discard unsaved changes?", confirmLabel: "Discard", cancelLabel: "Keep editing" }))) return;
    onClose();
  };

  useEffect(() => {
    if (task) {
      setFormData({
        title: task.title || "",
        description: task.description || "",
        status: task.status || "todo",
        priority: task.priority || "medium",
        tags: task.tags?.join(", ") || "",
        assigneeId: task.assigneeId || "",
        assignee: task.assignee || "",
        // The date input needs YYYY-MM-DD; the API returns a full ISO timestamp.
        dueDate: task.dueDate ? String(task.dueDate).slice(0, 10) : "",
      });
    } else {
      setFormData({
        title: "",
        description: "",
        status: defaultStatus || "todo",
        priority: "medium",
        tags: "",
        assigneeId: "",
        assignee: "",
        dueDate: "",
      });
    }
  }, [task, defaultStatus, isOpen]);

  useEffect(() => {
    // Snapshot after the reset above so the dirty check compares against what the form opened with.
    if (isOpen) initialFormRef.current = JSON.stringify(task ? {
      title: task.title || "",
      description: task.description || "",
      status: task.status || "todo",
      priority: task.priority || "medium",
      tags: task.tags?.join(", ") || "",
      assigneeId: task.assigneeId || "",
      assignee: task.assignee || "",
      dueDate: task.dueDate ? String(task.dueDate).slice(0, 10) : "",
    } : {
      title: "",
      description: "",
      status: defaultStatus || "todo",
      priority: "medium",
      tags: "",
      assigneeId: "",
      assignee: "",
      dueDate: "",
    });
  }, [task, defaultStatus, isOpen]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);

    const taskData: Partial<KanbanTask> = {
      ...formData,
      tags: formData.tags
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    };

    if (task) {
      taskData.id = task.id;
    }

    try {
      const succeeded = await onSubmit(taskData);
      if (succeeded) onClose();
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => { if (!open) void requestClose(); }}>
      <DialogContent className="sm:max-w-[500px] rounded-md p-0 overflow-hidden">
        {/* Header */}
        <div className="p-6 border-b border-border bg-success/10">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {task ? "Edit Task" : "Create New Task"}
            </DialogTitle>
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
              onChange={(e) =>
                setFormData({ ...formData, title: e.target.value })
              }
              placeholder="Enter task title..."
              required
              className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Description */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">
              Description
            </Label>
            <Textarea
              value={formData.description}
              onChange={(e) =>
                setFormData({ ...formData, description: e.target.value })
              }
              placeholder="Add a description..."
              className="min-h-[100px] rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none"
            />
          </div>

          {/* Status & Priority */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Status</Label>
              <Select
                value={formData.status}
                onValueChange={(val) =>
                  setFormData({ ...formData, status: val })
                }
              >
                <SelectTrigger className="h-11 rounded-md border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="todo" className="rounded-md">
                    <div className="flex items-center gap-2">
                      <Circle size={12} className="text-primary" />
                      To Do
                    </div>
                  </SelectItem>
                  <SelectItem value="in-progress" className="rounded-md">
                    <div className="flex items-center gap-2">
                      <Timer size={12} className="text-warning" />
                      In Progress
                    </div>
                  </SelectItem>
                  <SelectItem value="review" className="rounded-md">
                    <div className="flex items-center gap-2">
                      <AlertCircle size={12} className="text-primary" />
                      Review
                    </div>
                  </SelectItem>
                  <SelectItem value="done" className="rounded-md">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 size={12} className="text-success" />
                      Done
                    </div>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Priority</Label>
              <Select
                value={formData.priority}
                onValueChange={(val) =>
                  setFormData({
                    ...formData,
                    priority: val as KanbanTask["priority"],
                  })
                }
              >
                <SelectTrigger className="h-11 rounded-md border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value="low" className="rounded-md">
                    <span className="text-muted-foreground">Low</span>
                  </SelectItem>
                  <SelectItem value="medium" className="rounded-md">
                    <span className="text-primary">Medium</span>
                  </SelectItem>
                  <SelectItem value="high" className="rounded-md">
                    <span className="text-warning">High</span>
                  </SelectItem>
                  <SelectItem value="urgent" className="rounded-md">
                    <span className="text-destructive">Urgent</span>
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Assignee & Due Date */}
          <div className={cn("grid gap-4", canAssign && "grid-cols-2")}>
            {canAssign && (
              <div className="space-y-2">
                <Label className="text-sm font-medium text-muted-foreground">Assignee</Label>
                <Select
                  value={formData.assigneeId || "__unassigned__"}
                  onValueChange={(value) => {
                    const assignee = assignees.find((entry) => entry.id === value);
                    setFormData({
                      ...formData,
                      assigneeId: value === "__unassigned__" ? "" : value,
                      assignee: assignee?.name || "",
                    });
                  }}
                >
                  <SelectTrigger className="h-11 rounded-md border-border">
                    <SelectValue placeholder="Select an assignee" />
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    <SelectItem value="__unassigned__">Unassigned</SelectItem>
                    {assignees.map((assignee) => (
                      <SelectItem key={assignee.id} value={assignee.id}>
                        {assignee.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-2">
              <Label className="text-sm font-medium text-muted-foreground">Due Date</Label>
              <Input
                type="date"
                value={formData.dueDate}
                onChange={(e) =>
                  setFormData({ ...formData, dueDate: e.target.value })
                }
                className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          {/* Tags */}
          <div className="space-y-2">
            <Label className="text-sm font-medium text-muted-foreground">
              Tags <span className="text-xs text-muted-foreground">(comma separated)</span>
            </Label>
            <Input
              value={formData.tags}
              onChange={(e) =>
                setFormData({ ...formData, tags: e.target.value })
              }
              placeholder="design, frontend, urgent..."
              className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
          </div>

          {/* Actions */}
          <DialogFooter className="gap-3 pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => void requestClose()}
              disabled={isLoading}
              className="rounded-md"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isLoading || !formData.title.trim()}
              className="bg-primary hover:bg-brand-active text-primary-foreground rounded-md "
            >
              {isLoading ? (
                <Loader2 size={16} className="animate-spin mr-2" />
              ) : null}
              {task ? "Update Task" : "Create Task"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

// ============================================
// MAIN COMPONENT
// ============================================

const KanbanPage: React.FC = () => {
  const { isMobile } = useIsMobile();
  const { toast } = useToast();
  const canCreateTasks = useCanPerformAction("task_pipeline", "create");
  const canUpdateTasks = useCanPerformAction("task_pipeline", "update");
  const canDeleteTasks = useCanPerformAction("task_pipeline", "delete");
  const canAssignTasks = useCanPerformAction("tasks", "assign");
  const canViewEmployees = useCanPerformAction("employees", "view");
  // State
  const [columns, setColumns] = useState<KanbanColumn[]>(defaultColumns);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterPriority, setFilterPriority] = useState<string>("all");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [assigneeOptions, setAssigneeOptions] = useState<AssigneeOption[]>([]);

  // Dialog State
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<KanbanTask | null>(null);
  const [defaultStatus, setDefaultStatus] = useState<string>("todo");
  const movingTaskIdsRef = useRef(new Set<string>());

  // Load user
  useEffect(() => {
    const storedUser = localStorage.getItem("user");
    if (storedUser) {
      try {
        setUser(JSON.parse(storedUser));
      } catch (e) {
        console.error("Failed to parse user data");
      }
    }
  }, []);

  useEffect(() => {
    if (!canAssignTasks || !canViewEmployees) {
      setAssigneeOptions([]);
      return;
    }

    let cancelled = false;
    getEmployees({ isActive: true })
      .then((records) => {
        if (cancelled) return;
        setAssigneeOptions(records.map((record) => {
          const employee = record as any;
          const name = `${employee.user?.firstName || employee.firstName || ""} ${employee.user?.lastName || employee.lastName || ""}`.trim();
          return {
            id: String(employee.id),
            name: name || employee.user?.email || employee.email || "Employee",
          };
        }));
      })
      .catch(() => {
        if (!cancelled) setAssigneeOptions([]);
      });

    return () => {
      cancelled = true;
    };
  }, [canAssignTasks, canViewEmployees]);

  // Load kanban data
  const loadKanban = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getKanbanTasks() as any[];

      const columnsMap = new Map<string, KanbanTask[]>();
      defaultColumns.forEach((col) => columnsMap.set(col.id, []));

      (data || []).forEach((col: any) => {
        const columnId = statusToColumnId[col.status] || "todo";
        const tasks = (col.tasks || []).map((task: any) => ({
          id: task.id,
          title: task.title || task.taskTitle || "",
          description: task.description || "",
          status: columnId,
          priority: (task.priority || "MEDIUM").toLowerCase(),
          tags: task.tags || [],
          assigneeId: task.assignedTo?.id ? String(task.assignedTo.id) : "",
          assignee: formatKanbanAssignee(task.assignedTo),
          dueDate: task.dueDate,
          createdAt: task.createdAt,
        }));
        columnsMap.set(columnId, [...(columnsMap.get(columnId) || []), ...tasks]);
      });

      const mergedColumns = defaultColumns.map((defaultCol) => ({
        ...defaultCol,
        tasks: columnsMap.get(defaultCol.id) || [],
      }));
      setColumns(mergedColumns);
    } catch (err) {
      console.error("Failed to load kanban", err);
      setColumns(defaultColumns);
      setLoadError(serverErrorMessage(err, "Tasks could not be loaded."));
      toast({
        title: "Task pipeline unavailable",
        description: "Tasks could not be loaded. Use Retry to try again.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadKanban();
  }, [loadKanban]);

  // Handlers
  const handleAddTask = async (task: Partial<KanbanTask>) => {
    if (!canCreateTasks) {
      toast({
        title: "Permission required",
        description: "You cannot create tasks from the task pipeline.",
        variant: "destructive",
      });
      return false;
    }

    try {
      const createdPayload = await createKanbanTask({
        title: task.title || "",
        description: task.description || "",
        status: columnIdToStatus[task.status || "todo"] || "TODO",
        priority: (task.priority || "medium").toUpperCase(),
        dueDate: dueDateToApi(task.dueDate) ?? undefined,
        tags: task.tags || [],
        ...(canAssignTasks ? { assignedToId: task.assigneeId || null } : {}),
      }) as any;
      const created: KanbanTask = {
        id: createdPayload.id,
        title: createdPayload.title || createdPayload.taskTitle || task.title || "",
        description: createdPayload.description || task.description || "",
        status: statusToColumnId[createdPayload.status] || task.status || "todo",
        priority: (createdPayload.priority || task.priority || "medium").toLowerCase(),
        tags: createdPayload.tags || task.tags || [],
        assigneeId: createdPayload.assignedTo?.id
          ? String(createdPayload.assignedTo.id)
          : task.assigneeId || "",
        assignee: createdPayload.assignedTo
          ? formatKanbanAssignee(createdPayload.assignedTo)
          : task.assignee || "",
        dueDate: createdPayload.dueDate || task.dueDate,
        createdAt: createdPayload.createdAt || new Date().toISOString(),
      };
      setColumns((prev) =>
        prev.map((col) =>
          col.id === created.status
            ? { ...col, tasks: [created, ...col.tasks] }
            : col
        )
      );
      toast({ title: "Task created", description: "The task was added to the pipeline." });
      return true;
    } catch (err) {
      console.error("Failed to create task", err);
      toast({
        title: "Task not created",
        description: serverErrorMessage(err, "The server did not save this task. Review your access and try again."),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleUpdateTask = async (task: Partial<KanbanTask>) => {
    if (!canUpdateTasks) {
      toast({
        title: "Permission required",
        description: "You cannot update tasks from the task pipeline.",
        variant: "destructive",
      });
      return false;
    }
    if (!task.id) return false;

    try {
      const updatedPayload = await updateKanbanTask(task.id, {
        title: task.title,
        description: task.description,
        status: task.status ? columnIdToStatus[task.status] : undefined,
        priority: task.priority ? task.priority.toUpperCase() : undefined,
        // null clears the date on the server; leaving it out would keep the old one.
        dueDate: dueDateToApi(task.dueDate),
        tags: task.tags,
        ...(canAssignTasks ? { assignedToId: task.assigneeId || null } : {}),
      }) as any;
      const updated: KanbanTask = {
        id: updatedPayload.id,
        title: updatedPayload.title || updatedPayload.taskTitle || task.title || "",
        description: updatedPayload.description || task.description || "",
        status: statusToColumnId[updatedPayload.status] || task.status || "todo",
        priority: (updatedPayload.priority || task.priority || "medium").toLowerCase(),
        tags: updatedPayload.tags || task.tags || [],
        assigneeId: updatedPayload.assignedTo?.id
          ? String(updatedPayload.assignedTo.id)
          : task.assigneeId || "",
        assignee: updatedPayload.assignedTo
          ? formatKanbanAssignee(updatedPayload.assignedTo)
          : task.assignee || "",
        dueDate: updatedPayload.dueDate || task.dueDate,
        createdAt: updatedPayload.createdAt || task.createdAt,
      };
      setColumns((prev) =>
        prev.map((col) => ({
          ...col,
          tasks:
            col.id === updated.status
              ? [updated, ...col.tasks.filter((t) => t.id !== updated.id)]
              : col.tasks.filter((t) => t.id !== updated.id),
        }))
      );
      toast({ title: "Task updated", description: "The task changes were saved." });
      return true;
    } catch (err) {
      console.error("Failed to update task", err);
      toast({
        title: "Task not updated",
        description: serverErrorMessage(err, "Your changes were not saved. The pipeline still shows the last saved version."),
        variant: "destructive",
      });
      return false;
    }
  };

  const handleDeleteTask = async (taskId: string) => {
    if (!canDeleteTasks) {
      toast({
        title: "Permission required",
        description: "You cannot delete tasks from the task pipeline.",
        variant: "destructive",
      });
      return;
    }
    if (!await confirmDialog("Delete this task? This cannot be undone.")) return;

    try {
      await deleteKanbanTask(taskId);
      setColumns((prev) =>
        prev.map((col) => ({
          ...col,
          tasks: col.tasks.filter((t) => t.id !== taskId),
        }))
      );
      toast({ title: "Task deleted" });
    } catch (err) {
      console.error("Failed to delete task", err);
      toast({
        title: "Task not deleted",
        description: serverErrorMessage(err, "The task is still in the pipeline because the server rejected the request."),
        variant: "destructive",
      });
    }
  };

  const handleMoveTask = async (taskId: string, newStatus: string) => {
    if (!canUpdateTasks) {
      toast({
        title: "Permission required",
        description: "You cannot move tasks in the task pipeline.",
        variant: "destructive",
      });
      return;
    }
    if (movingTaskIdsRef.current.has(taskId)) return;

    const sourceColumn = columns.find((column) => column.tasks.some((task) => task.id === taskId));
    const originalTask = sourceColumn?.tasks.find((task) => task.id === taskId);
    if (!sourceColumn || !originalTask || sourceColumn.id === newStatus) return;
    const originalIndex = sourceColumn.tasks.findIndex((task) => task.id === taskId);
    movingTaskIdsRef.current.add(taskId);

    setColumns((prev) => {
      let taskToMove: KanbanTask | undefined;

      const columnsWithoutTask = prev.map((col) => {
        const task = col.tasks.find((t) => t.id === taskId);
        if (task) {
          taskToMove = { ...task, status: newStatus };
        }
        return {
          ...col,
          tasks: col.tasks.filter((t) => t.id !== taskId),
        };
      });

      if (!taskToMove) return prev;

      return columnsWithoutTask.map((col) =>
        col.id === newStatus
          ? { ...col, tasks: [taskToMove!, ...col.tasks] }
          : col
      );
    });

    try {
      await updateKanbanTask(taskId, { status: columnIdToStatus[newStatus] });
    } catch (err) {
      console.error("Failed to move task", err);
      setColumns((current) => current.map((column) => {
        const withoutTask = column.tasks.filter((task) => task.id !== taskId);
        if (column.id !== sourceColumn.id) return { ...column, tasks: withoutTask };
        const restoredTasks = [...withoutTask];
        restoredTasks.splice(Math.min(originalIndex, restoredTasks.length), 0, originalTask);
        return { ...column, tasks: restoredTasks };
      }));
      toast({
        title: "Task not moved",
        description: serverErrorMessage(err, "The move was rolled back because it could not be saved."),
        variant: "destructive",
      });
    } finally {
      movingTaskIdsRef.current.delete(taskId);
    }
  };

  const openAddDialog = (status: string = "todo") => {
    if (!canCreateTasks) {
      toast({
        title: "Permission required",
        description: "You cannot create tasks from the task pipeline.",
        variant: "destructive",
      });
      return;
    }
    setEditingTask(null);
    setDefaultStatus(status);
    setIsDialogOpen(true);
  };

  const openEditDialog = (task: KanbanTask) => {
    if (!canUpdateTasks) {
      toast({
        title: "Permission required",
        description: "You cannot edit tasks from the task pipeline.",
        variant: "destructive",
      });
      return;
    }
    setEditingTask(task);
    setDefaultStatus(task.status);
    setIsDialogOpen(true);
  };

  /* The top bar's "Add Task" action and priority filter. */
  useEffect(() => {
    const onCreate = () => openAddDialog();
    const onPriority = (event: Event) => setFilterPriority((event as CustomEvent<string>).detail || "all");
    window.addEventListener("zodo:pipeline-create", onCreate);
    window.addEventListener("zodo:pipeline-priority", onPriority);
    return () => {
      window.removeEventListener("zodo:pipeline-create", onCreate);
      window.removeEventListener("zodo:pipeline-priority", onPriority);
    };
  });

  // Filter tasks
  const getFilteredColumns = () => {
    return columns.map((col) => ({
      ...col,
      tasks: col.tasks.filter((task) => {
        const matchesSearch =
          !searchQuery ||
          task.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          task.description?.toLowerCase().includes(searchQuery.toLowerCase());
        const matchesPriority =
          filterPriority === "all" || task.priority === filterPriority;
        return matchesSearch && matchesPriority;
      }),
    }));
  };

  const totalTasks = columns.reduce((acc, col) => acc + col.tasks.length, 0);

  // Loading State
  if (loading) {
    return (
      <TplPage root="lp-page kanban-page" testId="task-pipeline-page">
        <PageHead eyebrow="Project management" title="Task pipeline" sub="Loading Task Pipeline..." />
        <Card>
          <TplLoading rows={4} />
        </Card>
      </TplPage>
    );
  }

  const filteredColumns = getFilteredColumns();
  const doneCount = columns.find((column) => column.id === "done")?.tasks.length ?? 0;

  return (
    <TplPage root="lp-page kanban-page" testId="task-pipeline-page">
        <PageHead
          eyebrow="Project management"
          title="Task pipeline"
          sub={`Visualize, manage and move tasks effortlessly across your workflow. You have ${totalTasks} ${totalTasks === 1 ? "task" : "tasks"} across all columns.`}
        >
          <NotificationBell iconSize={18} />
          {canCreateTasks && !isMobile ? (
            <button type="button" className="btn accent" onClick={() => openAddDialog()}>
              <TplIcon name="plus" size={17} stroke={2.4} /> Add Task
            </button>
          ) : null}
        </PageHead>

        <KpiRow
          cards={[
            {
              id: "total",
              label: "Total Tasks",
              icon: "layers",
              value: totalTasks,
              note: "Across all columns",
              color: "var(--accent)",
              bars: columns.map((column) => column.tasks.length),
            },
            ...columns.map((column) => ({
              id: column.id,
              label: column.title,
              icon: column.id === "done" ? "checkCircle" : column.id === "review" ? "eye" : column.id === "in-progress" ? "clock" : "list",
              value: column.tasks.length,
              note: `${totalTasks ? Math.round((column.tasks.length / totalTasks) * 100) : 0}% of total`,
              color: LANE_COLOR[column.color],
              ring: totalTasks ? column.tasks.length / totalTasks : 0,
            })),
          ]}
        />

        <Card className="ct-table-card" d={200}>
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <SearchInput value={searchQuery} onChange={setSearchQuery} placeholder="Search tasks..." />
            <span className="grow" />
            {isMobile ? (
              <button type="button" className="btn outline" onClick={() => setFiltersOpen(true)} aria-label="Filter board">
                <TplIcon name="filter" size={16} />
                {filterPriority !== "all" ? <Chip tone="accent">1</Chip> : null}
              </button>
            ) : (
              <TSelect
                value={filterPriority}
                onChange={setFilterPriority}
                icon="filter"
                label="Priority"
                align="right"
                options={[
                  { value: "all", label: "All Priorities" },
                  { value: "urgent", label: "Urgent" },
                  { value: "high", label: "High" },
                  { value: "medium", label: "Medium" },
                  { value: "low", label: "Low" },
                ]}
              />
            )}
            <span className="muted" style={{ fontSize: 12.5 }}>
              {doneCount} of {totalTasks} done
            </span>
          </div>
        </Card>

        {loadError ? (
          <Card>
            <div role="alert" className="lane-empty" style={{ padding: 24, gap: 10, flexDirection: "column" }}>
              <TplIcon name="info" size={20} />
              <p>The task pipeline could not be loaded. {loadError}</p>
              <button type="button" className="btn outline sm" onClick={() => void loadKanban()}>
                <TplIcon name="refresh" size={14} /> Retry
              </button>
            </div>
          </Card>
        ) : (
        <div className="lanes">
          {filteredColumns.map((column, index) => (
            <KanbanColumnComponent
              key={column.id}
              column={column}
              index={index}
              onAddTask={() => openAddDialog(column.id)}
              onEditTask={openEditDialog}
              onDeleteTask={handleDeleteTask}
              onMoveTask={handleMoveTask}
              onDrop={handleMoveTask}
              canCreate={canCreateTasks}
              canUpdate={canUpdateTasks}
              canDelete={canDeleteTasks}
              totalCount={columns.find((c) => c.id === column.id)?.tasks.length ?? column.tasks.length}
              onClearFilters={() => { setSearchQuery(""); setFilterPriority("all"); }}
            />
          ))}
        </div>
        )}


      {isMobile && canCreateTasks && (
        <MobileCreateFab
          onClick={() => openAddDialog()}
          ariaLabel="Add Task"
          className="bg-primary shadow-[0_16px_36px_hsl(var(--primary)/0.35)] hover:bg-brand-active"
        >
          <Plus size={22} />
        </MobileCreateFab>
      )}

      {/* Task Dialog */}
      {(canCreateTasks || canUpdateTasks) && (
        <TaskDialog
          isOpen={isDialogOpen}
          onClose={() => {
            setIsDialogOpen(false);
            setEditingTask(null);
          }}
          onSubmit={editingTask ? handleUpdateTask : handleAddTask}
          task={editingTask}
          defaultStatus={defaultStatus}
          assignees={assigneeOptions}
          canAssign={canAssignTasks && canViewEmployees}
        />
      )}

      <Drawer open={isMobile && filtersOpen} onOpenChange={setFiltersOpen}>
        <DrawerContent className="max-h-[80dvh]">
          <DrawerHeader>
            <DrawerTitle>Filter Board</DrawerTitle>
            <DrawerDescription>Show only tasks for a selected priority.</DrawerDescription>
          </DrawerHeader>
          <div className="space-y-4 px-4 pb-4">
            <Label className="text-xs font-medium text-muted-foreground">Priority</Label>
            <Select value={filterPriority} onValueChange={setFilterPriority}>
              <SelectTrigger className="rounded-md">
                <SelectValue placeholder="All Priorities" />
              </SelectTrigger>
              <SelectContent className="rounded-md">
                <SelectItem value="all" className="rounded-md">All Priorities</SelectItem>
                <SelectItem value="urgent" className="rounded-md">Urgent</SelectItem>
                <SelectItem value="high" className="rounded-md">High</SelectItem>
                <SelectItem value="medium" className="rounded-md">Medium</SelectItem>
                <SelectItem value="low" className="rounded-md">Low</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DrawerFooter className="border-t bg-card">
            <Button variant="outline" className="rounded-md" onClick={() => setFilterPriority("all")}>
              Clear Filter
            </Button>
            <Button className="rounded-md bg-primary hover:bg-brand-active" onClick={() => setFiltersOpen(false)}>
              Apply Filter
            </Button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>

      {/* Custom Scrollbar Styles */}
      <style>{`
        .custom-scrollbar::-webkit-scrollbar {
          width: 4px;
        }
        .custom-scrollbar::-webkit-scrollbar-track {
          background: transparent;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb {
          background: hsl(var(--primary) / 0.3);
          border-radius: 10px;
        }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover {
          background: hsl(var(--primary) / 0.5);
        }
      `}</style>
    </TplPage>
  );
};

export default KanbanPage;
