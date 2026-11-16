// src/pages/AddProject.tsx
import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
// import { Sidebar } from "@/components/Sidebar"; // Removed: global sidebar in App.tsx
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/components/ui/use-toast";
import { NotificationBell } from "@/components/NotificationBell";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import {
  Bell,
  ArrowLeft,
  Loader2,
  FolderPlus,
  FileText,
  User,
  Users,
  Calendar,
  Clock,
  Target,
  Briefcase,
  Building2,
  DollarSign,
  Tag,
  Flag,
  Paperclip,
  Plus,
  X,
  Check,
  CheckCircle2,
  AlertCircle,
  Info,
  Sparkles,
  ChevronRight,
  Save,
  Send,
  Eye,
  Layers,
  BarChart3,
  Milestone,
  ListTodo,
  Upload,
  Image,
  FileSpreadsheet,
  Link2,
  AtSign,
  Hash,
  Zap,
  TrendingUp,
  CircleDot,
  Timer,
  CalendarDays,
  Shield,
  UserPlus,
  Settings,
  HelpCircle,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { createProject, updateProject, getProjectById } from "@/features/projects";
import type { ProjectEntity } from "@/features/projects";
import { getClients } from "@/features/clients/services/clients-service";
import { getEmployees } from "@/features/users/services/users-service";

// ============================================
// TYPES
// ============================================

interface TeamMember {
  id: string | number;
  name: string;
  role: string;
  avatar?: string;
}

interface Milestone {
  id: number;
  title: string;
  dueDate: string;
  completed: boolean;
}

interface User {
  firstName: string;
  lastName: string;
}

const toIdString = (value: unknown): string => {
  if (typeof value === "string" || typeof value === "number") {
    return String(value);
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const candidate = record.id ?? record.value ?? record.uuid;
    if (typeof candidate === "string" || typeof candidate === "number") {
      return String(candidate);
    }
  }
  return "";
};

const toDisplayString = (value: unknown, fallback = ""): string => {
  if (typeof value === "string" || typeof value === "number") {
    return String(value).trim() || fallback;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    const direct =
      (typeof record.name === "string" && record.name)
      || (typeof record.clientName === "string" && record.clientName)
      || (typeof record.companyName === "string" && record.companyName)
      || (typeof record.label === "string" && record.label);
    if (direct && direct.trim()) return direct.trim();

    const firstName = typeof record.firstName === "string" ? record.firstName : "";
    const lastName = typeof record.lastName === "string" ? record.lastName : "";
    const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();
    if (fullName) return fullName;
  }
  return fallback;
};

// ============================================
// CONSTANTS
// ============================================

const statusOptions = [
  { value: "DRAFT", label: "Draft", color: "slate", icon: CircleDot },
  { value: "PENDING", label: "Pending", color: "blue", icon: Target },
  { value: "APPROVED", label: "Approved", color: "teal", icon: CheckCircle2 },
  { value: "SCHEDULED", label: "Scheduled", color: "blue", icon: CalendarDays },
  { value: "IN_PROGRESS", label: "In Progress", color: "teal", icon: Timer },
  { value: "ON_HOLD", label: "On Hold", color: "amber", icon: AlertCircle },
  { value: "COMPLETED", label: "Completed", color: "green", icon: CheckCircle2 },
  { value: "CANCELLED", label: "Cancelled", color: "red", icon: X },
  { value: "WARRANTY_WORK", label: "Warranty Work", color: "blue", icon: Shield },
];

const priorityOptions = [
  { value: "LOW", label: "Low", color: "bg-subtle text-muted-foreground border-border" },
  { value: "NORMAL", label: "Normal", color: "bg-info text-primary border-info" },
  { value: "HIGH", label: "High", color: "bg-warning text-warning border-warning" },
  { value: "URGENT", label: "Urgent", color: "bg-destructive text-destructive border-destructive" },
  { value: "EMERGENCY", label: "Emergency", color: "bg-destructive text-destructive border-destructive" },
];

const categoryOptions = [
  "Web Development",
  "Mobile App",
  "UI/UX Design",
  "Marketing",
  "Consulting",
  "Integration",
  "Maintenance",
  "Other",
];



// ============================================
// UTILITY FUNCTIONS
// ============================================

const getInitials = (name: string) => {
  if (!name) return "??";
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

const getStatusColor = (status: string) => {
  const colors: Record<string, { bg: string; text: string; dot: string }> = {
    DRAFT: { bg: "bg-subtle", text: "text-muted-foreground", dot: "bg-muted-foreground" },
    PENDING: { bg: "bg-info", text: "text-primary", dot: "bg-primary" },
    APPROVED: { bg: "bg-primary/10", text: "text-primary", dot: "bg-primary" },
    SCHEDULED: { bg: "bg-info", text: "text-info", dot: "bg-info" },
    IN_PROGRESS: { bg: "bg-primary/10", text: "text-primary", dot: "bg-primary" },
    ON_HOLD: { bg: "bg-warning", text: "text-warning", dot: "bg-warning" },
    COMPLETED: { bg: "bg-success", text: "text-success", dot: "bg-success" },
    CANCELLED: { bg: "bg-destructive", text: "text-destructive", dot: "bg-destructive" },
    WARRANTY_WORK: { bg: "bg-primary", text: "text-primary", dot: "bg-primary" },
  };
  return colors[status] || colors.PENDING;
};

// ============================================
// SECTION CARD COMPONENT
// ============================================

const SectionCard = ({
  title,
  icon: Icon,
  children,
  className,
  collapsible = false,
  defaultOpen = true,
  badge,
}: {
  title: string;
  icon: React.ElementType;
  children: React.ReactNode;
  className?: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
  badge?: string;
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      className={cn(
        "bg-card rounded-card border border-border overflow-hidden",
        "hover:border-primary/30 hover:shadow-lg  transition-all",
        className
      )}
    >
      <div
        className={cn(
          "flex items-center justify-between p-5 border-b border-border",
          collapsible && "cursor-pointer hover:bg-background/50"
        )}
        onClick={() => collapsible && setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center">
            <Icon size={20} className="text-primary" />
          </div>
          <div>
            <h3 className="font-semibold text-foreground">{title}</h3>
            {badge && (
              <span className="text-xs text-muted-foreground">{badge}</span>
            )}
          </div>
        </div>
        {collapsible && (
          <motion.div
            animate={{ rotate: isOpen ? 90 : 0 }}
            transition={{ duration: 0.2 }}
          >
            <ChevronRight size={20} className="text-muted-foreground" />
          </motion.div>
        )}
      </div>
      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div className="p-5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

// ============================================
// TEAM MEMBER SELECTOR COMPONENT
// ============================================

const TeamMemberSelector = ({
  selectedMembers,
  onToggle,
  members,
}: {
  selectedMembers: (string | number)[];
  onToggle: (id: string | number) => void;
  members: TeamMember[];
}) => {
  return (
    <div className="space-y-3">
      {members.map((member, index) => {
        const isSelected = selectedMembers.includes(member.id);
        return (
          <motion.div
            key={String(member.id)}
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: index * 0.05 }}
            role="button"
            tabIndex={0}
            onClick={() => onToggle(member.id)}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onToggle(member.id); }}
            className={cn(
              "flex items-center gap-3 p-3 rounded-md border cursor-pointer transition-all select-none",
              isSelected
                ? "border-primary bg-primary/5"
                : "border-border hover:border-border hover:bg-background"
            )}
          >
            <div className="relative">
              <div className="w-10 h-10 rounded-md bg-subtle flex items-center justify-center text-foreground font-semibold text-sm">
                {getInitials(member.name)}
              </div>
              {isSelected && (
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  className="absolute -top-1 -right-1 w-5 h-5 bg-primary rounded-full flex items-center justify-center"
                >
                  <CheckCircle2 size={12} className="text-primary-foreground" />
                </motion.div>
              )}
            </div>
            <div className="flex-1">
              <p className="font-medium text-foreground text-sm">{member.name}</p>
              <p className="text-xs text-muted-foreground">{member.role}</p>
            </div>
            {/* Simple visual checkbox — no Radix component to swallow click events */}
            <div
              className={cn(
                "w-5 h-5 rounded border-2 flex items-center justify-center shrink-0 transition-colors",
                isSelected
                  ? "bg-primary border-primary"
                  : "border-border bg-card"
              )}
            >
              {isSelected && <Check size={14} className="text-primary-foreground" />}
            </div>
          </motion.div>
        );
      })}
    </div>
  );
};

// ============================================
// MILESTONE EDITOR COMPONENT
// ============================================

const MilestoneEditor = ({
  milestones,
  onAdd,
  onRemove,
  onUpdate,
}: {
  milestones: Milestone[];
  onAdd: () => void;
  onRemove: (id: number) => void;
  onUpdate: (id: number, field: string, value: any) => void;
}) => {
  return (
    <div className="space-y-4">
      <AnimatePresence>
        {milestones.map((milestone, index) => (
          <motion.div
            key={milestone.id}
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, x: -20 }}
            className="flex items-center gap-3 p-4 bg-background rounded-md group"
          >
            <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center text-primary font-semibold text-sm">
              {index + 1}
            </div>
            <div className="flex-1 grid grid-cols-2 gap-3">
              <Input
                value={milestone.title}
                onChange={(e) => onUpdate(milestone.id, "title", e.target.value)}
                placeholder="Milestone title"
                className="h-10 rounded-md border-border bg-card focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
              <Input
                type="date"
                value={milestone.dueDate}
                onChange={(e) => onUpdate(milestone.id, "dueDate", e.target.value)}
                className="h-10 rounded-md border-border bg-card focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <motion.button
              whileHover={{ scale: 1.1 }}
              whileTap={{ scale: 0.9 }}
              onClick={() => onRemove(milestone.id)}
              className="p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive opacity-0 group-hover:opacity-100 transition-all"
            >
              <X size={16} />
            </motion.button>
          </motion.div>
        ))}
      </AnimatePresence>

      <motion.button
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        onClick={onAdd}
        className="w-full flex items-center justify-center gap-2 p-3 rounded-md border-2 border-dashed border-border text-muted-foreground hover:border-primary hover:text-primary hover:bg-primary/5 transition-all"
      >
        <Plus size={18} />
        <span className="font-medium">Add Milestone</span>
      </motion.button>
    </div>
  );
};

// ============================================
// TAG INPUT COMPONENT
// ============================================

const TagInput = ({
  tags,
  onAdd,
  onRemove,
}: {
  tags: string[];
  onAdd: (tag: string) => void;
  onRemove: (tag: string) => void;
}) => {
  const [input, setInput] = useState("");

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && input.trim()) {
      e.preventDefault();
      if (!tags.includes(input.trim())) {
        onAdd(input.trim());
      }
      setInput("");
    }
  };

  return (
    <div className="space-y-3">
      <div className="relative">
        <Hash size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="Type and press Enter to add tags"
          className="h-11 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </div>
      {tags.length > 0 && (
        <div className="flex flex-wrap gap-2">
          <AnimatePresence>
            {tags.map((tag) => (
              <motion.span
                key={tag}
                initial={{ opacity: 0, scale: 0.8 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.8 }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary/10 text-primary text-sm font-medium"
              >
                <Hash size={12} />
                {tag}
                <button
                  onClick={() => onRemove(tag)}
                  className="ml-1 hover:bg-primary/20 rounded p-0.5 transition-colors"
                >
                  <X size={12} />
                </button>
              </motion.span>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};

// ============================================
// FILE UPLOAD COMPONENT
// ============================================

const FileUploadZone = ({
  files,
  onAdd,
  onRemove,
}: {
  files: File[];
  onAdd: (files: FileList) => void;
  onRemove: (index: number) => void;
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files.length) {
      onAdd(e.dataTransfer.files);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  return (
    <div className="space-y-4">
      <motion.div
        onDrop={handleDrop}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        animate={{
          borderColor: isDragging ? "hsl(var(--primary))" : "hsl(var(--border))",
          backgroundColor: isDragging ? "hsl(var(--primary) / 0.05)" : "transparent",
        }}
        className="border-2 border-dashed rounded-md p-8 text-center transition-all"
      >
        <input
          type="file"
          multiple
          onChange={(e) => e.target.files && onAdd(e.target.files)}
          className="hidden"
          id="file-upload"
        />
        <label htmlFor="file-upload" className="cursor-pointer">
          <motion.div
            animate={{ scale: isDragging ? 1.05 : 1 }}
            className="flex flex-col items-center gap-3"
          >
            <div className="w-14 h-14 rounded-md bg-subtle flex items-center justify-center">
              <Upload size={24} className="text-primary" />
            </div>
            <div>
              <p className="font-medium text-foreground">
                Drop files here or <span className="text-primary">browse</span>
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                Support for PDF, DOC, images, and more
              </p>
            </div>
          </motion.div>
        </label>
      </motion.div>

      {files.length > 0 && (
        <div className="space-y-2">
          <AnimatePresence>
            {files.map((file, index) => (
              <motion.div
                key={`${file.name}-${index}`}
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, x: -20 }}
                className="flex items-center gap-3 p-3 bg-background rounded-md group"
              >
                <div className="w-10 h-10 rounded-md bg-primary/10 flex items-center justify-center">
                  {file.type.includes("image") ? (
                    <Image size={18} className="text-primary" />
                  ) : file.type.includes("spreadsheet") || file.name.endsWith(".xlsx") ? (
                    <FileSpreadsheet size={18} className="text-success" />
                  ) : (
                    <FileText size={18} className="text-primary" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-medium text-sm text-foreground truncate">
                    {file.name}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {(file.size / 1024).toFixed(1)} KB
                  </p>
                </div>
                <motion.button
                  whileHover={{ scale: 1.1 }}
                  whileTap={{ scale: 0.9 }}
                  onClick={() => onRemove(index)}
                  className="p-2 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive opacity-0 group-hover:opacity-100 transition-all"
                >
                  <X size={16} />
                </motion.button>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
};

// ============================================
// PROGRESS INDICATOR COMPONENT
// ============================================

const ProgressIndicator = ({
  value,
  onChange,
}: {
  value: number;
  onChange: (value: number) => void;
}) => {
  const getProgressColor = () => {
    if (value < 25) return "from-muted-foreground to-muted-foreground";
    if (value < 50) return "from-warning to-warning";
    if (value < 75) return "from-info to-info";
    return "from-primary to-success";
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">Project Progress</span>
        <motion.span
          key={value}
          initial={{ scale: 0.8 }}
          animate={{ scale: 1 }}
          className={cn(
            "px-3 py-1 rounded-md font-bold text-lg",
            value >= 75 ? "bg-primary/10 text-primary" : "bg-subtle text-muted-foreground"
          )}
        >
          {value}%
        </motion.span>
      </div>
      <div className="relative">
        <div className="h-3 bg-subtle rounded-full overflow-hidden">
          <motion.div
            className={cn("h-full rounded-full ", getProgressColor())}
            initial={{ width: 0 }}
            animate={{ width: `${value}%` }}
            transition={{ duration: 0.5, ease: "easeOut" }}
          />
        </div>
        <Slider
          value={[value]}
          onValueChange={(v) => onChange(v[0])}
          max={100}
          step={5}
          className="absolute inset-0 opacity-0"
        />
      </div>
      <div className="flex justify-between text-xs text-muted-foreground">
        <span>Not Started</span>
        <span>In Progress</span>
        <span>Completed</span>
      </div>
    </div>
  );
};

// ============================================
// MAIN COMPONENT
// ============================================

const AddProjectPage = () => {
  const navigate = useNavigate();
  const { id: editId } = useParams<{ id: string }>();
  const isEditMode = Boolean(editId);
  const { toast } = useToast();

  // Edit loading
  const [editLoading, setEditLoading] = useState(false);

  // Sidebar
    const [user, setUser] = useState<User | null>(null);

  // Form State
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [clientId, setClientId] = useState("");
  const [projectManager, setProjectManager] = useState("");
  const [status, setStatus] = useState("PENDING");
  const [priority, setPriority] = useState("NORMAL");
  const [progress, setProgress] = useState(0);
  const [startDate, setStartDate] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [budget, setBudget] = useState("");
  const [estimatedHours, setEstimatedHours] = useState("");
  const [category, setCategory] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [selectedTeamMembers, setSelectedTeamMembers] = useState<(string | number)[]>([]);
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [sendNotification, setSendNotification] = useState(true);

  // UI State
  const [submitting, setSubmitting] = useState(false);
  const [saveAsDraft, setSaveAsDraft] = useState(false);

  // ============================================
  // EFFECTS
  // ============================================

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

  // Data from API
  const [apiClients, setApiClients] = useState<{ id: string; name: string }[]>([]);
  const [apiTeamMembers, setApiTeamMembers] = useState<TeamMember[]>([]);

  useEffect(() => {
    const fetchDropdownData = async () => {
      try {
        const clientsData = await getClients();
        setApiClients(
          (clientsData || [])
            .map((c: any) => ({
              id: toIdString(c?.id ?? c?.Id),
              name: toDisplayString(c?.clientName ?? c?.companyName ?? c?.name ?? c?.Name, "Unnamed Client"),
            }))
            .filter((c) => c.id.length > 0)
        );
      } catch {
        console.error("Failed to load clients");
      }
      try {
        const employeesData = await getEmployees();
        setApiTeamMembers(
          (employeesData || [])
            .map((emp: any) => {
              const firstName = toDisplayString(emp?.user?.firstName ?? emp?.firstName);
              const lastName = toDisplayString(emp?.user?.lastName ?? emp?.lastName);
              const fullName = [firstName, lastName].filter(Boolean).join(" ").trim();

              return {
                id: toIdString(emp?.id ?? emp?.Id),
                name: fullName || toDisplayString(emp?.email, "Employee"),
                role: toDisplayString(emp?.position ?? emp?.jobTitle ?? emp?.role, "Team Member"),
              };
            })
            .filter((member) => member.id.length > 0)
        );
      } catch {
        console.error("Failed to load team members");
      }
    };
    fetchDropdownData();
  }, []);

  // ============================================
  // EDIT: FETCH EXISTING PROJECT DATA
  // ============================================

  useEffect(() => {
    if (!editId) return;
    const fetchProject = async () => {
      setEditLoading(true);
      try {
        const p = await getProjectById(editId);
        if (p) {
          setName(p.name || "");
          setDescription(p.description || "");
          setClientId(p.client?.id || "");
          setStatus((p.status as string) || "PENDING");
          setPriority((p.priority as string) || "NORMAL");
          setProgress(p.completionPercentage || p.progress || 0);
          if (p.estimatedStartDate || p.startDate || p.actualStartDate) {
            const d = p.estimatedStartDate || p.startDate || p.actualStartDate;
            setStartDate(d ? d.split("T")[0] : "");
          }
          if (p.estimatedEndDate || p.dueDate || p.endDate) {
            const d = p.estimatedEndDate || p.dueDate || p.endDate;
            setDueDate(d ? d.split("T")[0] : "");
          }
          if (p.budget) setBudget(String(p.budget));
          if (p.projectType) setCategory(p.projectType);
        }
      } catch (err) {
        console.error("Failed to load project for editing", err);
        toast({ title: "Error", description: "Could not load project data", variant: "destructive" });
      } finally {
        setEditLoading(false);
      }
    };
    fetchProject();
  }, [editId, toast]);

  // ============================================
  // HANDLERS
  // ============================================

  const handleTeamMemberToggle = (id: string | number) => {
    setSelectedTeamMembers((prev) =>
      prev.includes(id) ? prev.filter((m) => m !== id) : [...prev, id]
    );
  };

  const handleAddMilestone = () => {
    setMilestones((prev) => [
      ...prev,
      { id: Date.now(), title: "", dueDate: "", completed: false },
    ]);
  };

  const handleRemoveMilestone = (id: number) => {
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  };

  const handleUpdateMilestone = (id: number, field: string, value: any) => {
    setMilestones((prev) =>
      prev.map((m) => (m.id === id ? { ...m, [field]: value } : m))
    );
  };

  const handleAddTag = (tag: string) => {
    setTags((prev) => [...prev, tag]);
  };

  const handleRemoveTag = (tag: string) => {
    setTags((prev) => prev.filter((t) => t !== tag));
  };

  const handleAddFiles = (fileList: FileList) => {
    setFiles((prev) => [...prev, ...Array.from(fileList)]);
  };

  const handleRemoveFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const validateForm = () => {
    if (!name.trim()) {
      toast({
        title: "Validation Error",
        description: "Please enter a project title",
        variant: "destructive",
      });
      return false;
    }
    if (!clientId) {
      toast({
        title: "Validation Error",
        description: "Please select a client",
        variant: "destructive",
      });
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent, isDraft = false) => {
    e.preventDefault();

    if (!isDraft && !validateForm()) return;

    setSubmitting(true);
    setSaveAsDraft(isDraft);

    try {
      const projectData = {
        projectTitle: name,
        description: description || null,
        clientId: clientId || null,
        projectManagerId: projectManager || null,
        status: isDraft ? "DRAFT" : status,
        priority,
        progressPercentage: Number(progress),
        startDate: startDate ? new Date(startDate).toISOString() : null,
        dueDate: dueDate ? new Date(dueDate).toISOString() : null,
        budget: budget ? parseFloat(budget) : null,
        estimatedHours: estimatedHours ? parseInt(estimatedHours) : null,
        category: category || null,
        tags,
        teamMembers: selectedTeamMembers.map(String),
        milestones: milestones
          .filter(m => m.title && m.title.trim().length > 0)
          .map(m => ({
            title: m.title.trim(),
            dueDate: m.dueDate ? new Date(m.dueDate).toISOString() : null,
            isCompleted: m.completed || false,
          })),
        notifyTeamMembers: sendNotification,
      };

      if (isEditMode && editId) {
        await updateProject(editId, projectData as Record<string, unknown>);
      } else {
        await createProject(projectData as Record<string, unknown>);
      }

      toast({
        title: isEditMode ? "Project Updated" : isDraft ? "Draft Saved" : "Project Created",
        description: isEditMode
          ? "Your project has been updated successfully"
          : isDraft
            ? "Your project has been saved as a draft"
            : "Your project has been created successfully",
      });

      navigate("/projects");
    } catch (err: any) {
      console.error("Failed to save project", err);
      toast({
        title: "Error",
        description: `Failed to ${isEditMode ? "update" : "create"} project: ` + (err?.message || err),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
      setSaveAsDraft(false);
    }
  };

  // ============================================
  // RENDER
  // ============================================

  const selectedStatusOption = statusOptions.find((s) => s.value === status);
  const StatusIcon = selectedStatusOption?.icon || CircleDot;

  return (
    <div className="min-h-full">
<main
        className={cn(
          "flex-1 transition-all duration-300"
        )}
      >
        {/* ============================================ */}
        {/* HEADER */}
        {/* ============================================ */}
        <header className="crm-module-header sticky top-0 z-30 backdrop-blur-xl bg-card border-b border-border/50">
          <div className="flex h-16 items-center justify-between px-6">
            <div className="flex items-center gap-4">
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => navigate("/projects")}
                className="p-2 rounded-md hover:bg-brand-hover text-muted-foreground transition-colors"
              >
                <ArrowLeft size={20} />
              </motion.button>

              <div className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">Projects</span>
                <ChevronRight size={16} className="text-muted-foreground" />
                <span className="font-medium text-foreground">{isEditMode ? "Edit Project" : "New Project"}</span>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <NotificationBell
                buttonClassName="border-0 bg-transparent p-2 text-muted-foreground hover:bg-brand-hover"
                iconClassName="text-muted-foreground"
                iconSize={20}
              />

              <div className="flex items-center gap-3 pl-3 border-l border-border">
                <div className="w-9 h-9 rounded-md bg-subtle flex items-center justify-center text-foreground font-semibold text-sm">
                  {user ? getInitials(`${user.firstName} ${user.lastName}`) : "?"}
                </div>
              </div>
            </div>
          </div>
        </header>

        {/* ============================================ */}
        {/* CONTENT */}
        {/* ============================================ */}
        <div className="p-6 max-w-6xl mx-auto">
          {/* Page Title */}
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-8"
          >
            <div className="flex items-center gap-4 mb-2">
              <div className="w-12 h-12 rounded-md bg-subtle flex items-center justify-center ">
                <FolderPlus size={24} className="text-foreground" />
              </div>
              <div>
                <h1 className="crm-toolbar-title">{isEditMode ? "Edit Project" : "Create New Project"}</h1>
                <p className="text-muted-foreground">Fill in the details to start a new project</p>
              </div>
            </div>
          </motion.div>

          <form onSubmit={(e) => handleSubmit(e, false)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 lg:gap-6">
              {/* ============================================ */}
              {/* LEFT COLUMN - Main Details */}
              {/* ============================================ */}
              <div className="col-span-2 space-y-6">
                {/* Basic Information */}
                <SectionCard title="Basic Information" icon={FileText}>
                  <div className="space-y-5">
                    {/* Project Name */}
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">
                        Project Title <span className="text-destructive">*</span>
                      </Label>
                      <div className="relative">
                        <Briefcase
                          size={18}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          placeholder="Enter project title"
                          required
                          className="h-12 pl-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20 text-base"
                        />
                      </div>
                    </div>

                    {/* Description */}
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">Description</Label>
                      <Textarea
                        value={description}
                        onChange={(e) => setDescription(e.target.value)}
                        placeholder="Describe the project scope, objectives, and key deliverables..."
                        rows={4}
                        className="rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20 resize-none"
                      />
                    </div>

                    {/* Client & Category */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-muted-foreground">
                          Client <span className="text-destructive">*</span>
                        </Label>
                        <Select value={clientId} onValueChange={setClientId}>
                          <SelectTrigger className="h-12 rounded-md border-border">
                            <div className="flex items-center gap-2">
                              <Building2 size={16} className="text-muted-foreground" />
                              <SelectValue placeholder="Select client" />
                            </div>
                          </SelectTrigger>
                          <SelectContent className="rounded-md">
                            {apiClients.map((client) => (
                              <SelectItem
                                key={client.id}
                                value={String(client.id)}
                                className="rounded-md"
                              >
                                {client.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-muted-foreground">Category</Label>
                        <Select value={category} onValueChange={setCategory}>
                          <SelectTrigger className="h-12 rounded-md border-border">
                            <div className="flex items-center gap-2">
                              <Layers size={16} className="text-muted-foreground" />
                              <SelectValue placeholder="Select category" />
                            </div>
                          </SelectTrigger>
                          <SelectContent className="rounded-md">
                            {categoryOptions.map((cat) => (
                              <SelectItem key={cat} value={cat} className="rounded-md">
                                {cat}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    {/* Project Manager */}
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">Project Manager</Label>
                      <Select value={projectManager} onValueChange={setProjectManager}>
                        <SelectTrigger className="h-12 rounded-md border-border">
                          <div className="flex items-center gap-2">
                            <User size={16} className="text-muted-foreground" />
                            <SelectValue placeholder="Assign project manager" />
                          </div>
                        </SelectTrigger>
                        <SelectContent className="rounded-md">
                          {apiTeamMembers.map((member) => (
                            <SelectItem
                              key={member.id}
                              value={String(member.id)}
                              className="rounded-md"
                            >
                              <div className="flex items-center gap-2">
                                <div className="w-6 h-6 rounded-md bg-subtle flex items-center justify-center text-foreground text-xs font-semibold">
                                  {getInitials(member.name)}
                                </div>
                                {member.name}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </SectionCard>

                {/* Timeline & Progress */}
                <SectionCard title="Timeline & Progress" icon={Calendar}>
                  <div className="space-y-6">
                    {/* Dates */}
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-muted-foreground">Start Date</Label>
                        <div className="relative">
                          <CalendarDays
                            size={16}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                          />
                          <Input
                            type="date"
                            value={startDate}
                            onChange={(e) => setStartDate(e.target.value)}
                            className="h-12 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <Label className="text-sm font-medium text-muted-foreground">Due Date</Label>
                        <div className="relative">
                          <CalendarDays
                            size={16}
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                          />
                          <Input
                            type="date"
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            className="h-12 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Progress */}
                    <ProgressIndicator value={progress} onChange={setProgress} />
                  </div>
                </SectionCard>

                {/* Milestones */}
                <SectionCard
                  title="Milestones"
                  icon={Milestone}
                  collapsible
                  badge={`${milestones.length} milestones`}
                >
                  <MilestoneEditor
                    milestones={milestones}
                    onAdd={handleAddMilestone}
                    onRemove={handleRemoveMilestone}
                    onUpdate={handleUpdateMilestone}
                  />
                </SectionCard>

                {/* Team Members */}
                <SectionCard
                  title="Team Members"
                  icon={Users}
                  collapsible
                  badge={`${selectedTeamMembers.length} selected`}
                >
                  <TeamMemberSelector
                    selectedMembers={selectedTeamMembers}
                    onToggle={handleTeamMemberToggle}
                    members={apiTeamMembers}
                  />
                </SectionCard>

                {/* Attachments */}
                <SectionCard
                  title="Attachments"
                  icon={Paperclip}
                  collapsible
                  defaultOpen={false}
                  badge={files.length > 0 ? `${files.length} files` : undefined}
                >
                  <FileUploadZone
                    files={files}
                    onAdd={handleAddFiles}
                    onRemove={handleRemoveFile}
                  />
                </SectionCard>
              </div>

              {/* ============================================ */}
              {/* RIGHT COLUMN - Settings & Actions */}
              {/* ============================================ */}
              <div className="space-y-6">
                {/* Status & Priority */}
                <SectionCard title="Status & Priority" icon={Flag}>
                  <div className="space-y-5">
                    {/* Status */}
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">Status</Label>
                      <Select value={status} onValueChange={setStatus}>
                        <SelectTrigger className="h-12 rounded-md border-border">
                          <div className="flex items-center gap-2">
                            <StatusIcon size={16} className="text-muted-foreground" />
                            <SelectValue />
                          </div>
                        </SelectTrigger>
                        <SelectContent className="rounded-md">
                          {statusOptions.map((opt) => {
                            const Icon = opt.icon;
                            const colors = getStatusColor(opt.value);
                            return (
                              <SelectItem
                                key={opt.value}
                                value={opt.value}
                                className="rounded-md"
                              >
                                <div className="flex items-center gap-2">
                                  <span
                                    className={cn(
                                      "w-2 h-2 rounded-full",
                                      colors.dot
                                    )}
                                  />
                                  {opt.label}
                                </div>
                              </SelectItem>
                            );
                          })}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Priority */}
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">Priority</Label>
                      <div className="grid grid-cols-2 gap-2">
                        {priorityOptions.map((opt) => (
                          <motion.button
                            key={opt.value}
                            type="button"
                            whileHover={{ scale: 1.02 }}
                            whileTap={{ scale: 0.98 }}
                            onClick={() => setPriority(opt.value)}
                            className={cn(
                              "p-3 rounded-md border text-sm font-medium transition-all",
                              priority === opt.value
                                ? opt.color
                                : "border-border text-muted-foreground hover:border-border"
                            )}
                          >
                            {opt.label}
                          </motion.button>
                        ))}
                      </div>
                    </div>
                  </div>
                </SectionCard>

                {/* Budget & Hours */}
                <SectionCard title="Budget & Time" icon={DollarSign}>
                  <div className="space-y-5">
                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">Budget</Label>
                      <div className="relative">
                        <DollarSign
                          size={16}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          type="number"
                          value={budget}
                          onChange={(e) => setBudget(e.target.value)}
                          placeholder="0.00"
                          className="h-12 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <Label className="text-sm font-medium text-muted-foreground">
                        Estimated Hours
                      </Label>
                      <div className="relative">
                        <Clock
                          size={16}
                          className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          type="number"
                          value={estimatedHours}
                          onChange={(e) => setEstimatedHours(e.target.value)}
                          placeholder="0"
                          className="h-12 pl-10 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
                        />
                      </div>
                    </div>
                  </div>
                </SectionCard>

                {/* Tags */}
                <SectionCard title="Tags" icon={Tag}>
                  <TagInput tags={tags} onAdd={handleAddTag} onRemove={handleRemoveTag} />
                </SectionCard>

                {/* Notifications */}
                <SectionCard title="Notifications" icon={Bell}>
                  <div className="flex items-center justify-between p-3 bg-background rounded-md">
                    <div>
                      <p className="font-medium text-foreground text-sm">
                        Notify Team Members
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {isEditMode ? "Send email notifications when updated" : "Send email notifications when created"}
                      </p>
                    </div>
                    <Checkbox
                      checked={sendNotification}
                      onCheckedChange={(checked) =>
                        setSendNotification(checked as boolean)
                      }
                      className="border-border data-[state=checked]:bg-primary data-[state=checked]:border-primary"
                    />
                  </div>
                </SectionCard>

                {/* Actions */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="sticky top-24 space-y-3"
                >
                  <Button
                    type="submit"
                    disabled={submitting && !saveAsDraft}
                    className="w-full h-12 bg-subtle/90 hover:from-primary/90 hover:to-primary text-foreground rounded-md text-base font-semibold"
                  >
                    {submitting && !saveAsDraft ? (
                      <>
                        <Loader2 size={18} className="animate-spin mr-2" />
                        Creating...
                      </>
                    ) : (
                      <>
                        <Sparkles size={18} className="mr-2" />
                        {submitting ? (isEditMode ? "Updating..." : "Creating...") : (isEditMode ? "Update Project" : "Create Project")}
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="outline"
                    disabled={submitting && saveAsDraft}
                    onClick={(e) => handleSubmit(e, true)}
                    className="w-full h-11 rounded-md border-border hover:bg-background"
                  >
                    {submitting && saveAsDraft ? (
                      <>
                        <Loader2 size={16} className="animate-spin mr-2" />
                        Saving...
                      </>
                    ) : (
                      <>
                        <Save size={16} className="mr-2" />
                        Save as Draft
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => navigate("/projects")}
                    className="w-full h-11 rounded-md text-muted-foreground hover:text-border"
                  >
                    Cancel
                  </Button>
                </motion.div>

                {/* Help Card */}
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  transition={{ delay: 0.3 }}
                  className="p-4 bg-subtle rounded-md border border-primary/20"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-md bg-primary/10 flex items-center justify-center flex-shrink-0">
                      <HelpCircle size={16} className="text-primary" />
                    </div>
                    <div>
                      <p className="font-medium text-foreground text-sm mb-1">
                        Need Help?
                      </p>
                      <p className="text-xs text-muted-foreground leading-relaxed">
                        Check our project management guide or contact support for
                        assistance.
                      </p>
                      <button className="mt-2 text-xs font-medium text-primary hover:underline">
                        View Documentation →
                      </button>
                    </div>
                  </div>
                </motion.div>
              </div>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};

export default AddProjectPage;
