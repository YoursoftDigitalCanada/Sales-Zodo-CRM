import { useState, useEffect } from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { motion } from "framer-motion";
import { FolderKanban, MoreHorizontal, ArrowUpRight, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useNavigate } from "react-router-dom";
import api from "@/lib/axios";
import { extractApiArray } from "@/types/api";

// ── Types ──────────────────────────────────────────────────
interface ProjectApi {
  id: string;
  name: string;
  status: string;
  endDate?: string | null;
  members?: Array<{ employee?: { firstName: string; lastName: string } }>;
}

interface ProjectDisplay {
  id: string;
  name: string;
  team: string[];      // initials
  teamSize: number;
  dueDate: string;
  status: string;
  statusColor: string;
}

// ── Helpers ────────────────────────────────────────────────
function getInitials(firstName: string, lastName: string): string {
  return `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase();
}

function mapStatus(raw: string): { label: string; color: string } {
  switch (raw) {
    case "COMPLETED": return { label: "Completed", color: "green" };
    case "IN_PROGRESS": return { label: "In Progress", color: "teal" };
    case "ON_HOLD": return { label: "On Hold", color: "gold" };
    case "CANCELLED": return { label: "Cancelled", color: "navy" };
    case "NOT_STARTED":
    default: return { label: "Pending", color: "gold" };
  }
}

function toDisplay(p: ProjectApi): ProjectDisplay {
  const { label, color } = mapStatus(p.status);
  const teamInitials = (p.members || [])
    .filter(m => m.employee)
    .map(m => getInitials(m.employee!.firstName, m.employee!.lastName));

  return {
    id: p.id,
    name: p.name,
    team: teamInitials,
    teamSize: teamInitials.length,
    dueDate: p.endDate ? new Date(p.endDate).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric" }) : "—",
    status: label,
    statusColor: color,
  };
}

const statusStyles: Record<string, string> = {
  teal: "bg-primary/10 text-primary border border-primary/20",
  gold: "bg-warning/10 text-warning border border-warning/20",
  green: "bg-success/10 text-success border border-success/20",
  navy: "bg-accent/10 text-accent border border-accent/20",
};

const avatarGradients = [
  "bg-subtle/70",
  "bg-subtle/70",
  "bg-subtle/70",
  "from-primary to-primary",
];

export function ProjectsTable() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectDisplay[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      setIsLoading(true);
      try {
        const res = await api.get("/projects", { params: { limit: 5, sortBy: "createdAt", sortOrder: "desc" } });
        const raw = extractApiArray<ProjectApi>(res.data);
        setProjects(raw.map(toDisplay));
      } catch (err) {
        console.error("Failed to load projects table:", err);
      } finally {
        setIsLoading(false);
      }
    };
    load();
  }, []);

  return (
    <div className="bg-subtle rounded-2xl border border-border overflow-hidden">
      {/* Header */}
      <div className="p-6 border-b border-border">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
              <FolderKanban size={18} className="text-primary" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">Deal Status</h3>
              <p className="text-xs text-muted-foreground">Track active sales opportunities</p>
            </div>
          </div>
          <button onClick={() => navigate("/deals")} className="flex items-center gap-1 text-sm text-primary font-medium hover:underline group">
            View All
            <ArrowUpRight size={14} className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="bg-subtle/50">
              <th className="text-left py-3 px-6 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Deal</th>
              <th className="text-left py-3 px-6 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Team</th>
              <th className="text-left py-3 px-6 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Due Date</th>
              <th className="text-left py-3 px-6 text-xs font-semibold text-muted-foreground uppercase tracking-wider">Status</th>
              <th className="py-3 px-6"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-sunken">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="py-12 text-center">
                  <Loader2 size={24} className="animate-spin text-muted-foreground mx-auto" />
                </td>
              </tr>
            ) : projects.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-12 text-center text-sm text-muted-foreground">No deals yet</td>
              </tr>
            ) : (
              projects.map((project, index) => (
                <motion.tr
                  key={project.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 * index }}
                  className="hover:bg-subtle/50 transition-colors group cursor-pointer"
                  onClick={() => navigate(`/deals?dealId=${encodeURIComponent(project.id)}`)}
                >
                  <td className="py-4 px-6">
                    <span className="font-medium text-foreground group-hover:text-primary transition-colors">{project.name}</span>
                  </td>
                  <td className="py-4 px-6">
                    <div className="flex items-center">
                      {project.team.slice(0, 3).map((initial, i) => (
                        <Avatar key={i} className={cn("h-8 w-8 border-2 border-card shadow-sm", i !== 0 && "-ml-2")}>
                          <AvatarFallback className={cn("text-foreground text-xs font-semibold", avatarGradients[i % avatarGradients.length])}>{initial}</AvatarFallback>
                        </Avatar>
                      ))}
                      {project.teamSize > 3 && (
                        <div className="h-8 w-8 -ml-2 rounded-full bg-subtle border-2 border-card flex items-center justify-center text-xs font-semibold text-muted-foreground">
                          +{project.teamSize - 3}
                        </div>
                      )}
                      {project.teamSize === 0 && <span className="text-xs text-muted-foreground">—</span>}
                    </div>
                  </td>
                  <td className="py-4 px-6">
                    <span className="text-sm text-muted-foreground">{project.dueDate}</span>
                  </td>
                  <td className="py-4 px-6">
                    <Badge className={cn("font-medium", statusStyles[project.statusColor] || statusStyles.gold)}>{project.status}</Badge>
                  </td>
                  <td className="py-4 px-6">
                    <button className="p-1.5 rounded-md hover:bg-subtle text-muted-foreground hover:text-muted-foreground transition-colors opacity-0 group-hover:opacity-100">
                      <MoreHorizontal size={16} />
                    </button>
                  </td>
                </motion.tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
