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
import "./kanban-reference.css";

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
// TASK CARD COMPONENT
// ============================================

const TaskCard = ({
  task,
  onEdit,
  onDelete,
  onMove,
  columnColor,
  canEdit,
  canDelete,
  canMove,
}: {
  task: KanbanTask;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (newStatus: string) => void;
  columnColor: keyof typeof columnColors;
  canEdit: boolean;
  canDelete: boolean;
  canMove: boolean;
}) => {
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

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: isDragging ? 0.5 : 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.9 }}
      whileHover={{ y: -2 }}
    >
      <div
        draggable={canMove}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        className={cn(
          "kanban-reference-card group bg-card rounded-card border border-border p-4",
          canMove && "cursor-grab active:cursor-grabbing",
          "hover:border-primary/30 hover:shadow-lg  transition-all",
          isDragging && "shadow-lg rotate-2"
        )}
      >
      {/* Drag Handle */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <GripVertical
            size={14}
            className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity"
          />
          {task.priority && (
            <span
              className={cn(
                "px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase",
                priorityColors[task.priority].bg,
                priorityColors[task.priority].text
              )}
            >
              {priorityColors[task.priority].label}
            </span>
          )}
        </div>

        {(canEdit || canMove || canDelete) && <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="p-1 rounded-md hover:bg-brand-hover opacity-0 group-hover:opacity-100 transition-all">
              <MoreHorizontal size={14} className="text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-md">
            {canEdit && (
              <DropdownMenuItem onClick={onEdit} className="rounded-md">
                <Edit3 size={14} className="mr-2" />
                Edit Task
              </DropdownMenuItem>
            )}
            {canEdit && canMove && <DropdownMenuSeparator />}
            {canMove && <DropdownMenuItem
              onClick={() => onMove("todo")}
              className="rounded-md"
              disabled={task.status === "todo"}
            >
              <Circle size={14} className="mr-2 text-primary" />
              Move to To Do
            </DropdownMenuItem>}
            {canMove && <DropdownMenuItem
              onClick={() => onMove("in-progress")}
              className="rounded-md"
              disabled={task.status === "in-progress"}
            >
              <Timer size={14} className="mr-2 text-warning" />
              Move to In Progress
            </DropdownMenuItem>}
            {canMove && <DropdownMenuItem
              onClick={() => onMove("review")}
              className="rounded-md"
              disabled={task.status === "review"}
            >
              <AlertCircle size={14} className="mr-2 text-primary" />
              Move to Review
            </DropdownMenuItem>}
            {canMove && <DropdownMenuItem
              onClick={() => onMove("done")}
              className="rounded-md"
              disabled={task.status === "done"}
            >
              <CheckCircle2 size={14} className="mr-2 text-success" />
              Move to Done
            </DropdownMenuItem>}
            {canDelete && (canEdit || canMove) && <DropdownMenuSeparator />}
            {canDelete && <DropdownMenuItem
              onClick={onDelete}
              className="rounded-md text-destructive focus:text-destructive focus:bg-destructive"
            >
              <Trash2 size={14} className="mr-2" />
              Delete Task
            </DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>}
      </div>

      {/* Task Title */}
      <h4 className="font-semibold text-foreground mb-2 line-clamp-2">
        {task.title}
      </h4>

      {/* Description */}
      {task.description && (
        <p className="text-sm text-muted-foreground mb-3 line-clamp-2">
          {task.description}
        </p>
      )}

      {/* Tags */}
      {task.tags && task.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-3">
          {task.tags.slice(0, 3).map((tag) => (
            <span
              key={tag}
              className={cn(
                "px-2 py-0.5 rounded-full text-[10px] font-medium",
                columnColors[columnColor].bg,
                columnColors[columnColor].text
              )}
            >
              #{tag}
            </span>
          ))}
          {task.tags.length > 3 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-subtle text-muted-foreground">
              +{task.tags.length - 3}
            </span>
          )}
        </div>
      )}

      {/* Footer */}
      <div className="flex items-center justify-between pt-3 border-t border-border">
        {/* Assignee */}
        {task.assignee ? (
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-subtle flex items-center justify-center text-foreground text-[10px] font-bold">
              {task.assignee
                .split(" ")
                .map((n) => n[0])
                .join("")
                .toUpperCase()}
            </div>
            <span className="text-xs text-muted-foreground">{task.assignee}</span>
          </div>
        ) : (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <User size={12} />
            <span>Unassigned</span>
          </div>
        )}

        {/* Due Date */}
        {task.dueDate && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground">
            <Calendar size={12} />
            <span>
              {new Date(task.dueDate).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
              })}
            </span>
          </div>
        )}
      </div>
      </div>
    </motion.div>
  );
};

// ============================================
// KANBAN COLUMN COMPONENT
// ============================================

const KanbanColumnComponent = ({
  column,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onMoveTask,
  onDrop,
  canCreate,
  canUpdate,
  canDelete,
}: {
  column: KanbanColumn;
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
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const autoScrollRef = useRef<number | null>(null);
  const colors = columnColors[column.color];
  const Icon = column.icon;

  // Auto-scroll when dragging near edges
  const handleDragOver = (e: React.DragEvent) => {
    if (!canUpdate) return;
    e.preventDefault();
    setIsDragOver(true);

    const container = scrollContainerRef.current;
    if (!container) return;

    const rect = container.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const edgeThreshold = 60; // px from edge to trigger scroll
    const scrollSpeed = 8;

    if (autoScrollRef.current) cancelAnimationFrame(autoScrollRef.current);

    if (y < edgeThreshold) {
      // Near top — scroll up
      const doScroll = () => {
        if (container.scrollTop > 0) {
          container.scrollTop -= scrollSpeed;
          autoScrollRef.current = requestAnimationFrame(doScroll);
        }
      };
      autoScrollRef.current = requestAnimationFrame(doScroll);
    } else if (y > rect.height - edgeThreshold) {
      // Near bottom — scroll down
      const doScroll = () => {
        if (container.scrollTop < container.scrollHeight - container.clientHeight) {
          container.scrollTop += scrollSpeed;
          autoScrollRef.current = requestAnimationFrame(doScroll);
        }
      };
      autoScrollRef.current = requestAnimationFrame(doScroll);
    }
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
    if (autoScrollRef.current) {
      cancelAnimationFrame(autoScrollRef.current);
      autoScrollRef.current = null;
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    if (!canUpdate) return;
    e.preventDefault();
    setIsDragOver(false);
    if (autoScrollRef.current) {
      cancelAnimationFrame(autoScrollRef.current);
      autoScrollRef.current = null;
    }
    const taskId = e.dataTransfer.getData("taskId");
    const sourceColumn = e.dataTransfer.getData("sourceColumn");
    if (taskId && sourceColumn !== column.id) {
      onDrop(taskId, column.id);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "flex flex-col bg-background/50 rounded-md border-2 border-dashed transition-all h-full",
        isDragOver
          ? `${colors.border} ${colors.bg} scale-[1.01] shadow-lg`
          : "border-transparent"
      )}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Column Header — sticky so it stays visible while scrolling */}
      <div
        className={cn(
          "p-4 rounded-t-2xl sticky top-0 z-10 bg-background backdrop-blur-sm",
          colors.header
        )}
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className={cn(
                "w-10 h-10 rounded-md flex items-center justify-center",
                colors.bg
              )}
            >
              <Icon size={18} className={colors.text} />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">{column.title}</h3>
              <p className="text-xs text-muted-foreground">
                {column.tasks.length} {column.tasks.length === 1 ? "task" : "tasks"}
              </p>
            </div>
          </div>

          {canCreate && <motion.button
            whileHover={{ scale: 1.1 }}
            whileTap={{ scale: 0.9 }}
            onClick={onAddTask}
            className={cn(
              "p-2 rounded-md transition-colors",
              colors.bg,
              "hover:opacity-80"
            )}
          >
            <Plus size={16} className={colors.text} />
          </motion.button>}
        </div>
      </div>

      {/* Tasks Container — scrollable within fixed column height */}
      <div
        ref={scrollContainerRef}
        className="flex-1 p-3 space-y-3 overflow-y-auto custom-scrollbar"
      >
        <AnimatePresence mode="popLayout">
          {column.tasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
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

        {/* Drop zone hint when dragging */}
        {canUpdate && isDragOver && column.tasks.length > 0 && (
          <div className={cn(
            "border-2 border-dashed rounded-lg p-4 text-center text-sm font-medium transition-all",
            colors.border, colors.text
          )}>
            Drop here to move to {column.title}
          </div>
        )}

        {/* Empty State */}
        {column.tasks.length === 0 && !isDragOver && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="flex flex-col items-center justify-center py-12 text-center"
          >
            <div
              className={cn(
                "w-16 h-16 rounded-md flex items-center justify-center mb-4",
                colors.bg
              )}
            >
              <Icon size={24} className={cn(colors.text, "opacity-50")} />
            </div>
            <p className="text-muted-foreground text-sm mb-3">No tasks yet</p>
            {canCreate && (
              <button
                onClick={onAddTask}
                className={cn(
                  "text-sm font-medium flex items-center gap-1 transition-colors",
                  colors.text,
                  "hover:opacity-80"
                )}
              >
                <Plus size={14} />
                Add a task
              </button>
            )}
          </motion.div>
        )}

        {/* Empty drop zone */}
        {canUpdate && column.tasks.length === 0 && isDragOver && (
          <div className={cn(
            "border-2 border-dashed rounded-lg p-8 text-center text-sm font-medium",
            colors.border, colors.text
          )}>
            Drop here to add to {column.title}
          </div>
        )}
      </div>
    </motion.div>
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
        dueDate: task.dueDate || "",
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
    <Dialog open={isOpen} onOpenChange={onClose}>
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
              onClick={onClose}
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
      toast({
        title: "Task pipeline unavailable",
        description: "Tasks could not be loaded. Refresh the pipeline to try again.",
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
        dueDate: task.dueDate ? new Date(task.dueDate).toISOString() : undefined,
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
        description: "The server did not save this task. Review your access and try again.",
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
        dueDate: task.dueDate ? new Date(task.dueDate).toISOString() : undefined,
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
        description: "Your changes were not saved. The pipeline still shows the last saved version.",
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
        description: "The task is still in the pipeline because the server rejected the request.",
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
        description: "The move was rolled back because it could not be saved.",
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
      <div className="min-h-full">
        <main
          className={cn(
            "flex-1 transition-all duration-300 flex items-center justify-center"
          )}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            className="text-center"
          >
            <div className="w-16 h-16 rounded-md bg-primary/10 flex items-center justify-center mx-auto mb-4">
              <Loader2 className="w-8 h-8 text-primary animate-spin" />
            </div>
            <p className="text-muted-foreground font-medium">Loading Task Pipeline...</p>
          </motion.div>
        </main>
      </div>
    );
  }

  return (
    <div className="kanban-reference-page flex min-h-full flex-col">

      <main
        className={cn(
          "flex flex-1 flex-col transition-all duration-300"
        )}
      >
        {/* ============================================ */}
        {/* HEADER */}
        {/* ============================================ */}
        <header className="crm-module-header sticky top-0 z-30 bg-card backdrop-blur-xl border-b border-border/50">
          <div className="crm-toolbar-row flex-wrap gap-3 px-4 py-3 sm:px-6">
            {/* Left Section - Search */}
            <div className="crm-toolbar-actions gap-4">
              <div className="crm-toolbar-search w-full sm:w-auto">
                <Search className="crm-toolbar-search-icon" />
                <input
                  type="text"
                  placeholder="Search tasks..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className={cn(
                    "crm-toolbar-search-input pr-4",
                    isMobile ? "w-full" : "w-64"
                  )}
                />
              </div>

              {/* Priority Filter */}
              {isMobile ? (
                <Button variant="outline" className="crm-toolbar-button crm-toolbar-button-secondary" onClick={() => setFiltersOpen(true)}>
                  <Filter size={16} />
                </Button>
              ) : (
                <Select value={filterPriority} onValueChange={setFilterPriority}>
                  <SelectTrigger className="w-40 h-11 rounded-xl border-border bg-card text-foreground shadow-sm">
                    <div className="flex items-center gap-2">
                      <Filter size={14} className="text-muted-foreground" />
                      <SelectValue placeholder="All Priorities" />
                    </div>
                  </SelectTrigger>
                  <SelectContent className="rounded-md">
                    <SelectItem value="all" className="rounded-md">
                      All Priorities
                    </SelectItem>
                    <SelectItem value="urgent" className="rounded-md">
                      Urgent
                    </SelectItem>
                    <SelectItem value="high" className="rounded-md">
                      High
                    </SelectItem>
                    <SelectItem value="medium" className="rounded-md">
                      Medium
                    </SelectItem>
                    <SelectItem value="low" className="rounded-md">
                      Low
                    </SelectItem>
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Right Section */}
            <div className="crm-toolbar-actions">
              {canCreateTasks && <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => openAddDialog()}
                className={cn(
                  "crm-toolbar-button crm-toolbar-button-primary",
                  isMobile && "hidden"
                )}
              >
                <Plus size={16} />
                <span>Add Task</span>
              </motion.button>}

              <NotificationBell
                buttonClassName="border-0 bg-subtle p-2.5 text-muted-foreground hover:bg-border"
                iconSize={18}
              />

              {/* User Avatar */}
              <div className="flex items-center gap-3 pl-3 ml-3 border-l border-border">
                <div className="text-right hidden sm:block">
                  <p className="text-sm font-semibold text-foreground">
                    {user ? `${user.firstName} ${user.lastName}` : "Guest User"}
                  </p>
                  <p className="text-xs text-muted-foreground">Administrator</p>
                </div>
                <div className="h-11 w-11 rounded-md bg-primary flex items-center justify-center text-foreground font-bold shadow-card">
                  {user
                    ? (user.firstName[0] + user.lastName[0]).toUpperCase()
                    : "GU"}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* ============================================ */}
        {/* MAIN CONTENT */}
        {/* ============================================ */}
        <div className="page-shell flex-1">
          {/* Reference hero */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="kanban-reference-hero relative overflow-hidden rounded-3xl bg-[#F1F5F9] p-8"
          >
            <div className="absolute top-0 right-0 w-64 h-64 bg-violet-500/10 rounded-full blur-3xl" />
            <div className="absolute bottom-0 left-1/2 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl" />
            <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
              <div>
                <motion.div
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.2 }}
                  className="kanban-reference-eyebrow flex items-center gap-2 mb-3"
                >
                  <Sparkles size={20} className="text-violet-600" />
                  <span className="text-violet-600 text-sm font-medium">
                    Project Management
                  </span>
                </motion.div>
                <div className="kanban-reference-title-row">
                  <h1 className="text-3xl lg:text-4xl font-bold text-[#0F172A] mb-2">
                    <span className="text-violet-600">Kanban</span> Board
                  </h1>
                </div>
                <p className="text-[#475569] text-lg max-w-xl">Visualize, manage and move tasks effortlessly across your workflow. You have {totalTasks} {totalTasks === 1 ? "task" : "tasks"} across all columns.</p>
              </div>
            </div>
          </motion.div>

          {/* Reference stat grid */}
          <div className="kb-stat-grid kanban-reference-stats grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
            {[{ id: "total", title: "Total Tasks", tasks: columns.flatMap((column) => column.tasks), color: "purple", icon: Sparkles }, ...columns].map((item, index) => {
              const Icon = item.icon;
              const count = item.tasks.length;
              return <motion.div key={item.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * .04 }} className="kanban-reference-stat-card rounded-md border border-[rgba(15,23,42,0.06)] bg-white p-4">
                <div className="flex items-center justify-between gap-3"><div><p className="text-xs text-[#85859e]">{item.title}</p><strong className="mt-1 block text-2xl text-[#1a1a2e]">{count}</strong><span className="text-[10px] text-[#aaaabd]">{item.id === "total" ? "Across all columns" : `${totalTasks ? Math.round(count / totalTasks * 100) : 0}% of total`}</span></div><div className={cn("grid h-10 w-10 place-items-center rounded-full", columnColors[item.color as keyof typeof columnColors]?.bg || "bg-[#f1efff]")}><Icon size={17} className={columnColors[item.color as keyof typeof columnColors]?.text || "text-[#6c5ce7]"}/></div></div>
              </motion.div>;
            })}
          </div>

          {/* Kanban Columns — viewport-height constrained so all columns are equal */}
          {isMobile ? (
            <div className="flex gap-4 overflow-x-auto pb-4">
              {getFilteredColumns().map((column, index) => (
                <motion.div
                  key={column.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 * index }}
                  className="min-w-[300px] max-w-[300px] flex-shrink-0"
                >
                  <KanbanColumnComponent
                    column={column}
                    onAddTask={() => openAddDialog(column.id)}
                    onEditTask={openEditDialog}
                    onDeleteTask={handleDeleteTask}
                    onMoveTask={handleMoveTask}
                    onDrop={handleMoveTask}
                    canCreate={canCreateTasks}
                    canUpdate={canUpdateTasks}
                    canDelete={canDeleteTasks}
                  />
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-2 md:grid-cols-2 lg:grid-cols-4 gap-6" style={{ height: 'calc(100vh - 320px)', minHeight: '400px' }}>
              {getFilteredColumns().map((column, index) => (
                <motion.div
                  key={column.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.1 * index }}
                  className="h-full"
                >
                  <KanbanColumnComponent
                    column={column}
                    onAddTask={() => openAddDialog(column.id)}
                    onEditTask={openEditDialog}
                    onDeleteTask={handleDeleteTask}
                    onMoveTask={handleMoveTask}
                    onDrop={handleMoveTask}
                    canCreate={canCreateTasks}
                    canUpdate={canUpdateTasks}
                    canDelete={canDeleteTasks}
                  />
                </motion.div>
              ))}
            </div>
          )}
        </div>

      </main>

      <footer className="shrink-0 border-t border-border bg-card px-6 py-4">
        <div className="flex flex-col items-center justify-between gap-4 text-sm text-muted-foreground sm:flex-row">
          <div className="flex flex-wrap items-center justify-center gap-2 text-center sm:justify-start sm:text-left">
            <span>© {new Date().getFullYear()}</span>
            <span className="font-semibold text-foreground">Yoursoft</span>
            <span className="font-semibold text-primary">Digital</span>
            <span>• All rights reserved</span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 sm:justify-end">
            <a href="/privacy-policy" className="transition-colors hover:text-primary">
              Privacy
            </a>
            <a href="/terms-of-service" className="transition-colors hover:text-primary">
              Terms
            </a>
            <a href="/help" className="transition-colors hover:text-primary">
              Support
            </a>
          </div>
        </div>
      </footer>

      {isMobile && canCreateTasks && (
        <MobileCreateFab
          onClick={() => openAddDialog()}
          ariaLabel="Add Task"
          className="bg-primary shadow-[0_16px_36px_hsl(var(--primary) / 0.35)] hover:bg-brand-active"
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
    </div>
  );
};

export default KanbanPage;
