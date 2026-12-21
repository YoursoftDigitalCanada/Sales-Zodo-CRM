// src/components/time-tracking/AddTimeEntryDialog.tsx

import { useState, useEffect } from "react";
import { Clock, Calendar, DollarSign, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Project, Task, TimeEntry } from "./types";
import { currencySymbol, formatCurrency, formatDuration, getTimeTrackingCurrency, localDateKey } from "./utils";

interface AddTimeEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: Project[];
  tasks: Task[];
  editingEntry?: TimeEntry | null;
  onSave: (entry: Partial<TimeEntry>) => void | Promise<void>;
}

export function AddTimeEntryDialog({
  open,
  onOpenChange,
  projects,
  tasks,
  editingEntry,
  onSave,
}: AddTimeEntryDialogProps) {
  const [formData, setFormData] = useState({
    projectId: "",
    taskId: "",
    description: "",
    date: localDateKey(new Date()),
    startTime: "09:00",
    endTime: "17:00",
    isBillable: true,
    hourlyRate: "",
  });
  const [isSaving, setIsSaving] = useState(false);
  // What the form held when it opened, so Escape / outside click / X can ask before discarding edits.
  const [baseline, setBaseline] = useState("");

  // Reset form when dialog opens with editing entry
  useEffect(() => {
    const next = editingEntry
      ? {
          projectId: editingEntry.projectId,
          taskId: editingEntry.taskId || "",
          description: editingEntry.description,
          date: localDateKey(editingEntry.startTime),
          startTime: editingEntry.startTime.toTimeString().slice(0, 5),
          endTime: editingEntry.endTime
            ? editingEntry.endTime.toTimeString().slice(0, 5)
            : "17:00",
          isBillable: editingEntry.isBillable,
          hourlyRate: editingEntry.hourlyRate?.toString() || "",
        }
      : {
          projectId: "",
          taskId: "",
          description: "",
          date: localDateKey(new Date()),
          startTime: "09:00",
          endTime: "17:00",
          isBillable: true,
          hourlyRate: "",
        };
    setFormData(next);
    setBaseline(JSON.stringify(next));
  }, [editingEntry, open]);
  const formChanged = baseline !== "" && JSON.stringify(formData) !== baseline;

  const projectTasks = tasks.filter((t) => t.projectId === formData.projectId);

  // An end time earlier than the start (e.g. 22:00–02:00) means the entry ends the next day.
  const startDateTime = new Date(`${formData.date}T${formData.startTime}`);
  const sameDayEnd = new Date(`${formData.date}T${formData.endTime}`);
  const endsNextDay = sameDayEnd.getTime() < startDateTime.getTime();
  const endDateTime = endsNextDay ? new Date(sameDayEnd.getTime() + 24 * 60 * 60 * 1000) : sameDayEnd;
  const durationMs = endDateTime.getTime() - startDateTime.getTime();
  const duration = Number.isFinite(durationMs) ? Math.max(0, Math.floor(durationMs / 1000)) : 0;

  const rateText = formData.hourlyRate.trim();
  const rate = rateText ? Number(rateText) : 0;
  const rateInvalid = formData.isBillable && Boolean(rateText) && (!Number.isFinite(rate) || rate < 0);
  const earnings = formData.isBillable && !rateInvalid ? (duration / 3600) * rate : 0;
  const currency = getTimeTrackingCurrency();

  const handleSubmit = async () => {
    if (!isValid || isSaving) return;

    setIsSaving(true);
    try {
      await onSave({
        id: editingEntry?.id || `entry-${Date.now()}`,
        projectId: formData.projectId,
        taskId: formData.taskId || undefined,
        description: formData.description,
        startTime: startDateTime,
        endTime: endDateTime,
        duration,
        isBillable: formData.isBillable,
        hourlyRate: formData.isBillable && rateText ? rate : undefined,
        createdAt: editingEntry?.createdAt || new Date(),
        updatedAt: new Date(),
      });
      onOpenChange(false);
    } catch {
      // The parent displays the API error and the dialog stays open for correction.
    } finally {
      setIsSaving(false);
    }
  };

  const isValid = Boolean(formData.projectId && formData.startTime && formData.endTime && duration > 0 && !rateInvalid);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]" dirty={formChanged && !isSaving}>
        <DialogHeader>
          <DialogTitle>{editingEntry ? "Edit Time Entry" : "Add Time Entry"}</DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {/* Description */}
          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Textarea
              id="description"
              placeholder="What did you work on?"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              className="resize-none"
              rows={2}
            />
          </div>

          {/* Project */}
          <div className="space-y-2">
            <Label>Deal *</Label>
            <Select
              value={formData.projectId}
              onValueChange={(value) => setFormData({ ...formData, projectId: value, taskId: "" })}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a deal" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => {
                  return (
                    <SelectItem key={project.id} value={project.id}>
                      <div className="flex items-center gap-2">
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{
                            backgroundColor:
                              project.color === "teal" ? "hsl(var(--primary))" : project.color,
                          }}
                        />
                        {project.name}
                      </div>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>

          {/* Task */}
          {formData.projectId && projectTasks.length > 0 && (
            <div className="space-y-2">
              <Label>Task (Optional)</Label>
              <Select
                value={formData.taskId}
                onValueChange={(value) => setFormData({ ...formData, taskId: value })}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select a task" />
                </SelectTrigger>
                <SelectContent>
                  {projectTasks.map((task) => (
                    <SelectItem key={task.id} value={task.id}>
                      {task.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Date */}
          <div className="space-y-2">
            <Label htmlFor="date">Date *</Label>
            <div className="relative">
              <Calendar size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <Input
                id="date"
                type="date"
                value={formData.date}
                onChange={(e) => setFormData({ ...formData, date: e.target.value })}
                className="pl-10"
              />
            </div>
          </div>

          {/* Time Range */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="startTime">Start Time *</Label>
              <div className="relative">
                <Clock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="startTime"
                  type="time"
                  value={formData.startTime}
                  onChange={(e) => setFormData({ ...formData, startTime: e.target.value })}
                  className="pl-10"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="endTime">End Time *</Label>
              <div className="relative">
                <Clock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="endTime"
                  type="time"
                  value={formData.endTime}
                  onChange={(e) => setFormData({ ...formData, endTime: e.target.value })}
                  className="pl-10"
                />
              </div>
            </div>
          </div>

          {/* Duration Preview */}
          <div className="rounded-md bg-background p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Duration</span>
              <span className="font-semibold text-foreground">
                {duration > 0 ? `${formatDuration(duration)}${endsNextDay ? " (ends next day)" : ""}` : "Invalid time range"}
              </span>
            </div>
            {endsNextDay && duration > 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">The end time is before the start, so this entry runs past midnight.</p>
            ) : null}
          </div>

          {/* Billable Toggle */}
          <div className="flex items-center justify-between rounded-md bg-background p-3">
            <div className="flex items-center gap-2">
              <DollarSign size={18} className={formData.isBillable ? "text-primary" : "text-muted-foreground"} />
              <div>
                <p className="text-sm font-medium text-foreground">Billable</p>
                <p className="text-xs text-muted-foreground">Track this time as billable</p>
              </div>
            </div>
            <Switch
              aria-label="Billable"
              checked={formData.isBillable}
              onCheckedChange={(checked) => setFormData({ ...formData, isBillable: checked })}
              className="data-[state=checked]:bg-primary"
            />
          </div>

          {/* Hourly Rate */}
          {formData.isBillable && (
            <div className="space-y-2">
              <Label htmlFor="hourlyRate">Hourly Rate ({currency})</Label>
              <div className="relative">
                <span aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
                  {currencySymbol()}
                </span>
                <Input
                  id="hourlyRate"
                  type="number"
                  min="0"
                  step="0.01"
                  value={formData.hourlyRate}
                  onChange={(e) => setFormData({ ...formData, hourlyRate: e.target.value })}
                  className="pl-10"
                  aria-invalid={rateInvalid || undefined}
                  aria-describedby={rateInvalid ? "hourlyRate-error" : undefined}
                />
              </div>
              {rateInvalid ? (
                <p id="hourlyRate-error" role="alert" className="text-sm text-destructive">
                  The hourly rate cannot be negative.
                </p>
              ) : earnings > 0 ? (
                <p className="text-sm text-primary">
                  Earnings: {formatCurrency(earnings)}
                </p>
              ) : null}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            onClick={() => void handleSubmit()}
            disabled={!isValid || isSaving}
            className="bg-primary hover:bg-brand-active"
          >
            {isSaving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {editingEntry ? "Update Entry" : "Add Entry"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
