// src/components/time-tracking/ActiveTimer.tsx

import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Play, Pause, Square, Plus, DollarSign, Tag, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { TimerState, Project, Task } from "./types";
import { formatDuration, getProjectColor, timerElapsedSeconds } from "./utils";

interface ActiveTimerProps {
  timerState: TimerState;
  projects: Project[];
  tasks: Task[];
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onStop: () => void;
  onUpdateTimer: (updates: Partial<TimerState>) => void;
  /** When the current pause began (ms), so a paused timer shows its frozen time after a reload. */
  pauseStartedAt?: number | null;
}

export function ActiveTimer({
  timerState,
  projects,
  tasks,
  onStart,
  onPause,
  onResume,
  onStop,
  onUpdateTimer,
  pauseStartedAt = null,
}: ActiveTimerProps) {
  const [elapsedTime, setElapsedTime] = useState(0);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);

  // Calculate elapsed time
  useEffect(() => {
    // Show the right time straight away (paused or not), then tick while running.
    if (timerState.isRunning) setElapsedTime(timerElapsedSeconds(timerState, pauseStartedAt));
    if (timerState.isRunning && !timerState.isPaused && timerState.startTime) {
      intervalRef.current = setInterval(() => {
        setElapsedTime(timerElapsedSeconds(timerState, pauseStartedAt));
      }, 1000);
    } else {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    }

    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only the timing fields matter
  }, [timerState.isRunning, timerState.isPaused, timerState.startTime, timerState.pausedTime, pauseStartedAt]);

  // Reset elapsed time when timer stops
  useEffect(() => {
    if (!timerState.isRunning) {
      setElapsedTime(0);
    }
  }, [timerState.isRunning]);

  const selectedProject = projects.find((p) => p.id === timerState.projectId);
  const projectTasks = tasks.filter((t) => t.projectId === timerState.projectId);
  const selectedTask = tasks.find((t) => t.id === timerState.taskId);

  const handleStartStop = () => {
    if (timerState.isRunning) {
      if (timerState.isPaused) {
        onResume();
      } else {
        onPause();
      }
    } else {
      onStart();
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        // Sits inside a template card: no second frame; a soft accent wash while running.
        "rounded-[var(--pl-rz-tile)] transition-colors",
        timerState.isRunning && "bg-pl-accent-soft p-[calc(14px*var(--pl-z))]"
      )}
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-4">
        {/* Description Input */}
        <div className="flex-1">
          <Input
            type="text"
            placeholder="What are you working on?"
            value={timerState.description}
            onChange={(e) => onUpdateTimer({ description: e.target.value })}
            disabled={timerState.isRunning}
            className="text-[length:var(--pl-fs-md)] placeholder:text-pl-muted"
          />
        </div>

        {/* Project Selector */}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="outline"
              disabled={timerState.isRunning}
              className={cn(
                "min-w-[180px] justify-between",
                selectedProject && getProjectColor(selectedProject.color).bg
              )}
            >
              {selectedProject ? (
                <div className="flex items-center gap-2">
                  <div
                    className={cn("w-2 h-2 rounded-full")}
                    style={{ backgroundColor: selectedProject.color === "teal" ? "hsl(var(--primary))" : selectedProject.color }}
                  />
                  <span className="truncate">{selectedProject.name}</span>
                </div>
              ) : (
                <span className="text-muted-foreground">Select Deal</span>
              )}
              <ChevronDown size={16} className="ml-2 text-muted-foreground" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {projects.map((project) => {
              const colors = getProjectColor(project.color);
              return (
                <DropdownMenuItem
                  key={project.id}
                  onClick={() => onUpdateTimer({ projectId: project.id, taskId: null })}
                  className="flex items-center gap-2"
                >
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: project.color === "teal" ? "hsl(var(--primary))" : project.color }}
                  />
                  <span>{project.name}</span>
                </DropdownMenuItem>
              );
            })}
          </DropdownMenuContent>
        </DropdownMenu>

        {/* Task Selector */}
        {timerState.projectId && projectTasks.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={timerState.isRunning} className="min-w-[150px] justify-between">
                {selectedTask ? (
                  <span className="truncate">{selectedTask.name}</span>
                ) : (
                  <span className="text-muted-foreground">Select Task</span>
                )}
                <ChevronDown size={16} className="ml-2 text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              {projectTasks.map((task) => (
                <DropdownMenuItem
                  key={task.id}
                  onClick={() => onUpdateTimer({ taskId: task.id })}
                >
                  {task.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}

        {/* Billable Toggle */}
        <div className="flex h-[var(--pl-h-field)] items-center gap-2 rounded-[var(--pl-rz-btn)] bg-pl-soft px-3">
          <DollarSign
            size={16}
            className={timerState.isBillable ? "text-primary" : "text-muted-foreground"}
          />
            <Switch
              aria-label="Billable"
              title={timerState.isRunning ? "Stop the timer to change billable" : "Billable"}
              checked={timerState.isBillable}
              disabled={timerState.isRunning}
              onCheckedChange={(checked) => onUpdateTimer({ isBillable: checked })}
              className="data-[state=checked]:bg-primary"
          />
        </div>

        {/* Timer Display */}
        <div className="flex items-center gap-4">
          <motion.div
            animate={timerState.isRunning && !timerState.isPaused ? { scale: [1, 1.02, 1] } : {}}
            transition={{ repeat: Infinity, duration: 1 }}
            className={cn(
              "text-3xl font-mono font-bold min-w-[140px] text-center",
              timerState.isRunning ? "text-primary" : "text-muted-foreground"
            )}
          >
            {formatDuration(elapsedTime)}
          </motion.div>

          {/* Control Buttons */}
          <div className="flex items-center gap-2">
            <motion.button
              whileHover={{ scale: 1.05 }}
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={handleStartStop}
              aria-label={timerState.isRunning ? (timerState.isPaused ? "Resume timer" : "Pause timer") : "Start timer"}
              title={timerState.isRunning ? (timerState.isPaused ? "Resume timer" : "Pause timer") : "Start timer"}
              className={cn(
                "w-12 h-12 rounded-md flex items-center justify-center transition-all",
                timerState.isRunning
                  ? timerState.isPaused
                    ? "bg-primary text-primary-foreground "
                    : "bg-warning text-foreground shadow-warning/30"
                  : "bg-primary text-primary-foreground "
              )}
            >
              {timerState.isRunning ? (
                timerState.isPaused ? (
                  <Play size={20} className="ml-0.5" />
                ) : (
                  <Pause size={20} />
                )
              ) : (
                <Play size={20} className="ml-0.5" />
              )}
            </motion.button>

            {timerState.isRunning && (
              <motion.button
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={onStop}
                aria-label="Stop timer and save entry"
                title="Stop timer and save entry"
                className="w-12 h-12 rounded-md bg-destructive text-destructive-foreground flex items-center justify-center shadow-destructive/30"
              >
                <Square size={18} />
              </motion.button>
            )}
          </div>
        </div>
      </div>

      {/* Running Indicator */}
      <AnimatePresence>
        {timerState.isRunning && !timerState.isPaused && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="mt-4 pt-4 border-t border-border"
          >
            <div className="flex items-center gap-2">
              <motion.div
                animate={{ opacity: [1, 0.5, 1] }}
                transition={{ repeat: Infinity, duration: 1.5 }}
                className="w-2 h-2 bg-primary rounded-full"
              />
              <span className="text-sm text-muted-foreground">
                Timer is running
                {selectedProject && ` for ${selectedProject.name}`}
                {selectedTask && ` - ${selectedTask.name}`}
              </span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
