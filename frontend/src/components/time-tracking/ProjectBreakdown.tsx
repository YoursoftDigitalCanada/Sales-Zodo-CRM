    // src/components/time-tracking/ProjectBreakdown.tsx

import { useState } from "react";
import { motion } from "framer-motion";
import { MoreHorizontal, TrendingUp, Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Project } from "./types";
import { formatHoursMinutes, projectDotColor } from "./utils";

interface ProjectBreakdownProps {
  projects: Project[];
  /** Filters the time entries list to this deal. */
  onViewProject?: (projectId: string) => void;
  /** Opens the deal record the time was tracked against. */
  onOpenDeal?: (projectId: string) => void;
  /** Clears any deal filter and shows every time entry. */
  onViewAll?: () => void;
}

const PREVIEW_COUNT = 5;

export function ProjectBreakdown({ projects, onViewProject, onOpenDeal, onViewAll }: ProjectBreakdownProps) {
  const totalTracked = projects.reduce((acc, p) => acc + (p.tracked || 0), 0);

  // Sort by tracked time
  const sortedProjects = [...projects].sort((a, b) => (b.tracked || 0) - (a.tracked || 0));
  const [showAll, setShowAll] = useState(false);
  const visibleProjects = showAll ? sortedProjects : sortedProjects.slice(0, PREVIEW_COUNT);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className="bg-card rounded-card border border-border p-6"
    >
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-semibold text-foreground">Deal Breakdown</h3>
          <p className="text-sm text-muted-foreground">{formatHoursMinutes(totalTracked * 3600)} total</p>
        </div>
        {onViewAll && (
          <button type="button" onClick={onViewAll} className="text-sm text-primary font-medium hover:underline">
            View All
          </button>
        )}
      </div>

      <div className="space-y-4">
        {visibleProjects.map((project, index) => {
          const progress = project.budget
            ? Math.min(((project.tracked || 0) / project.budget) * 100, 100)
            : 0;
          const percentage = totalTracked > 0 ? ((project.tracked || 0) / totalTracked) * 100 : 0;

          return (
            <motion.div
              key={project.id}
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ delay: Math.min(index, PREVIEW_COUNT) * 0.1 }}
              className="group"
            >
              <div className="flex items-center justify-between gap-3 mb-2">
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={cn("w-3 h-3 shrink-0 rounded-full")}
                    style={{ backgroundColor: projectDotColor(project.color) }}
                  />
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground group-hover:text-primary transition-colors" title={project.name}>
                      {project.name}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{project.client}</p>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-4">
                  <div className="text-right">
                    <p className="font-semibold text-foreground">
                      {formatHoursMinutes((project.tracked || 0) * 3600)}
                    </p>
                    {project.budget && (
                      <p className="text-xs text-muted-foreground">of {project.budget}h budget</p>
                    )}
                  </div>
                  <span className="text-sm font-medium text-muted-foreground w-12 text-right">
                    {percentage.toFixed(0)}%
                  </span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" aria-label={`${project.name} actions`} className="p-1 opacity-100 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 hover:bg-brand-hover rounded transition-all">
                        <MoreHorizontal size={16} className="text-muted-foreground" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onViewProject?.(project.id)}>
                        <Clock size={14} className="mr-2" />
                        View Time Entries
                      </DropdownMenuItem>
                      {onOpenDeal && project.id !== "unassigned" && (
                        <DropdownMenuItem onClick={() => onOpenDeal(project.id)}>
                          <TrendingUp size={14} className="mr-2" />
                          Open Deal
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="ml-6">
                <div className="h-2 w-full overflow-hidden rounded-full bg-sunken">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${progress}%` }}
                    transition={{ duration: 0.5, delay: index * 0.1 }}
                    className={cn(
                      "h-full rounded-full",
                      progress >= 90
                        ? "bg-destructive"
                        : progress >= 70
                        ? "bg-warning"
                        : "bg-primary"
                    )}
                  />
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
      {sortedProjects.length > PREVIEW_COUNT && (
        <button
          type="button"
          onClick={() => setShowAll((value) => !value)}
          aria-expanded={showAll}
          className="mt-4 text-sm font-medium text-primary hover:underline"
        >
          {showAll ? "Show top 5 deals" : `Show all ${sortedProjects.length} deals`}
        </button>
      )}
    </motion.div>
  );
}
