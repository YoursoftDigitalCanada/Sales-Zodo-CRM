import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Avatar as TplAvatar, Card as TplCard, Checkbox as TplCheckbox, Chip, Menu as TplMenu, Segmented } from "@/components/planora/tpl/ui";
import { hueFrom } from "@/components/planora/utils";
import { Icon as TplIcon, TplEmpty, TplHead, TplLoading, TplPage } from "@/pages/workspace-tpl/parts";
import { formatUserDateTime } from "@/features/users/lib/format-user-date";
import { splitFullName } from "@/features/users/lib/split-full-name";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Crown,
  Download,
  Eye,
  LayoutGrid,
  List,
  LogIn,
  LogOut,
  Mail,
  MailPlus,
  MapPin,
  Monitor,
  MoreHorizontal,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings,
  Shield,
  ShieldCheck,
  ShieldOff,
  Smartphone,
  Trash2,
  User,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { NotificationBell } from "@/components/NotificationBell";
import { AddDepartmentDialog } from "@/components/employees/AddDepartmentDialog";
import { formatCurrency } from "@/components/employees/utils";
import type {
  Department as DepartmentDialogEntity,
  Employee as DepartmentDialogEmployee,
} from "@/components/employees/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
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
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { useIsMobile } from "@/hooks/useIsMobile";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import { cn } from "@/lib/utils";
import {
  createDepartment,
  deleteDepartment as deleteDepartmentApi,
  deleteUser as deleteUserApi,
  getDepartments,
  getEmployees,
  getAllUsers,
  inviteUser as inviteUserApi,
  updateDepartment as updateDepartmentApi,
  updateUser as updateUserApi,
  updateUserRole as updateUserRoleApi,
  updateUserStatus as updateUserStatusApi,
  type DepartmentEntity,
  type InviteWorkspaceUserResponse,
  type WorkspaceUserEntity,
  type WorkspaceUserStatus,
} from "@/features/users";
import {
  exportAuditLogs,
  getAuditLogs,
  type AuditLogItem,
} from "@/features/settings/services/settings-service";
import { UserRecentActivity } from "./UserRecentActivity";
import { getStoredEmployee, getStoredEmployeeRoleName } from "@/features/auth/lib/auth-storage";
import {
  createRole as createRoleApi,
  deleteRole as deleteRoleApi,
  fetchAllPermissions,
  fetchEmployees,
  fetchRoles,
  updateRole as updateRoleApi,
  type ApiEmployee,
  type ApiPermission,
  type ApiRole,
} from "@/pages/roles/roles-api";

type UserStatus = "active" | "inactive" | "pending" | "suspended";
type BulkAction = "delete" | "activate" | "deactivate" | "suspend";
type DeleteTarget =
  | { type: "user"; id: string; name: string }
  | { type: "role"; id: string; name: string }
  | { type: "department"; id: string; name: string }
  | null;

interface UserRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  roleId: string | null;
  roleName: string;
  department: string;
  position: string;
  avatarUrl: string | null;
  status: UserStatus;
  lastLogin: string | null;
  createdAt: string;
  updatedAt: string;
  isOnline: boolean;
  onlineSince: string | null;
  lastSeenAt: string | null;
  lastLogoutAt: string | null;
}

interface UserMetrics {
  loginCount: number;
  tasksCompleted: number;
  projectsCount: number;
}

interface RoleFormValues {
  name: string;
  description: string;
  permissionIds: string[];
}

interface UserFormValues {
  fullName: string;
  email: string;
  phone: string;
  roleId: string;
  department: string;
  position: string;
  status: UserStatus;
  sendInviteEmail: boolean;
}

const SELECT_NONE_VALUE = "__none__";

const STATUS_OPTIONS: Array<{ value: UserStatus; label: string }> = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
  { value: "pending", label: "Pending" },
  { value: "suspended", label: "Suspended" },
];

/**
 * PATCH /users/:id/status only accepts ACTIVE | INACTIVE | SUSPENDED.
 * "Pending" is a read-only state (invited / unverified) and can be filtered on, not set.
 */
const SETTABLE_STATUS_OPTIONS = STATUS_OPTIONS.filter((option) => option.value !== "pending");

function getInitials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

function formatDate(dateString: string): string {
  return new Date(dateString).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function getRelativeTime(dateString?: string | null): string {
  if (!dateString) {
    return "Never";
  }

  const date = new Date(dateString);
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) return "Just now";
  if (diffInSeconds < 3600) return `${Math.floor(diffInSeconds / 60)}m ago`;
  if (diffInSeconds < 86400) return `${Math.floor(diffInSeconds / 3600)}h ago`;
  if (diffInSeconds < 604800) return `${Math.floor(diffInSeconds / 86400)}d ago`;
  return date.toLocaleDateString();
}


function getStatusColor(status: UserStatus) {
  switch (status) {
    case "active":
      return { bg: "bg-success", text: "text-success", dot: "bg-success" };
    case "inactive":
      return { bg: "bg-subtle", text: "text-muted-foreground", dot: "bg-muted-foreground" };
    case "pending":
      return { bg: "bg-warning", text: "text-warning", dot: "bg-warning" };
    case "suspended":
      return { bg: "bg-destructive", text: "text-destructive", dot: "bg-destructive" };
    default:
      return { bg: "bg-subtle", text: "text-muted-foreground", dot: "bg-muted-foreground" };
  }
}

function PresenceBadge({ user }: { user: UserRecord }) {
  return <span className={cn(
    "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium",
    user.isOnline ? "bg-success/10 text-success" : "bg-sunken text-body-text",
  )}>
    <span className={cn("h-1.5 w-1.5 rounded-full", user.isOnline ? "bg-success" : "bg-muted-foreground")} />
    {user.isOnline ? "Online" : "Offline"}
  </span>;
}

function getRoleVisual(roleName?: string | null): {
  color: string;
  icon: LucideIcon;
} {
  const normalized = (roleName || "").toLowerCase();

  if (
    normalized.includes("admin")
    || normalized.includes("owner")
    || normalized.includes("super admin")
  ) {
    return { color: "hsl(var(--destructive))", icon: Crown };
  }

  if (
    normalized.includes("manager")
    || normalized.includes("lead")
    || normalized.includes("supervisor")
    || normalized.includes("head")
  ) {
    return { color: "hsl(var(--primary))", icon: ShieldCheck };
  }

  if (
    normalized.includes("viewer")
    || normalized.includes("read only")
    || normalized.includes("readonly")
  ) {
    return { color: "hsl(var(--muted-foreground))", icon: Eye };
  }

  return { color: "hsl(var(--primary))", icon: User };
}

function toUiStatus(user: WorkspaceUserEntity): UserStatus {
  if (user.membershipStatus === "invited" || user.status === "PENDING_VERIFICATION") {
    return "pending";
  }

  switch (user.status) {
    case "ACTIVE":
      return "active";
    case "INACTIVE":
      return "inactive";
    case "SUSPENDED":
      return "suspended";
    default:
      return "inactive";
  }
}

function toApiStatus(status: UserStatus): WorkspaceUserStatus {
  switch (status) {
    case "active":
      return "ACTIVE";
    case "inactive":
      return "INACTIVE";
    case "suspended":
      return "SUSPENDED";
    case "pending":
      return "PENDING_VERIFICATION";
    default:
      return "ACTIVE";
  }
}

function mapUserRecord(user: WorkspaceUserEntity): UserRecord {
  const lastLogin = user.lastLoginAt || null;

  return {
    id: user.id,
    fullName: user.fullName || `${user.firstName} ${user.lastName}`.trim(),
    email: user.email,
    phone: user.phone || "",
    roleId: user.role?.id || null,
    roleName: user.role?.name || "Staff",
    department: user.department || "",
    position: user.position || "",
    avatarUrl: user.avatar,
    status: toUiStatus(user),
    lastLogin,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
    isOnline: user.isOnline,
    onlineSince: user.onlineSince,
    lastSeenAt: user.lastSeenAt,
    lastLogoutAt: user.lastLogoutAt,
  };
}

// Per-user activity counts come from one page of tenant-wide audit logs, so say so wherever they are shown.
const AUDIT_SAMPLE_SIZE = 200;
const AUDIT_SAMPLE_NOTE = `Counted from the ${AUDIT_SAMPLE_SIZE} most recent workspace activity events, not the user's full history.`;

function getApiErrorMessage(error: any, fallback: string): string {
  const responseData = error?.response?.data;
  const validationErrors = responseData?.details?.errors;

  if (validationErrors && typeof validationErrors === "object") {
    const firstValidationMessage = Object.values(validationErrors)
      .flatMap((messages) => Array.isArray(messages) ? messages : [messages])
      .find((message) => typeof message === "string" && message.trim());

    if (typeof firstValidationMessage === "string") {
      return firstValidationMessage;
    }
  }

  return responseData?.message || error?.message || fallback;
}

function parseDevice(userAgent?: string): string {
  const agent = (userAgent || "").toLowerCase();
  if (!agent) {
    return "-";
  }
  return /iphone|ipad|android|mobile/.test(agent) ? "Mobile" : "Desktop";
}

function resolveAuditActorName(log: AuditLogItem, user?: UserRecord): string {
  if (user?.fullName) {
    return user.fullName;
  }

  if (log.user) {
    const fullName = `${log.user.firstName || ""} ${log.user.lastName || ""}`.trim();
    return fullName || log.user.email || "Unknown User";
  }

  const publicActorLabel = typeof log.newValues?.publicActorLabel === "string"
    ? log.newValues.publicActorLabel.trim()
    : typeof log.newValues?.signedByName === "string"
      ? log.newValues.signedByName.trim()
      : "";

  if (publicActorLabel) {
    return publicActorLabel;
  }

  if ((log.requestPath || "").includes("/public/") || log.description.toLowerCase().includes("public link")) {
    return "Public Visitor";
  }

  return "System";
}

function getAuditLocation(log: AuditLogItem): string | null {
  const location = log.newValues?.location;
  if (!location || typeof location !== "object") return null;
  const values = location as Record<string, unknown>;
  const city = typeof values.city === "string" ? values.city.trim() : "";
  const country = typeof values.country === "string" ? values.country.trim() : "";
  return [city, country].filter(Boolean).join(", ") || null;
}

function mapEmployeeForDepartmentDialog(employee: ApiEmployee): DepartmentDialogEmployee {
  return {
    id: employee.id,
    employeeId: employee.employeeNumber || employee.id.slice(0, 8).toUpperCase(),
    firstName: employee.user?.firstName || "",
    lastName: employee.user?.lastName || "",
    email: employee.user?.email || "",
    phone: "",
    avatar: undefined,
    position: employee.position || "Team Member",
    departmentId: employee.department || "",
    departmentName: employee.department || "",
    status: employee.isActive ? "active" : "inactive",
    employmentType: "full-time",
    joinDate: employee.createdAt ? new Date(employee.createdAt) : new Date(),
    salary: 0,
    skills: [],
    address: {
      street: "",
      city: "",
      state: "",
      zipCode: "",
      country: "",
    },
    emergencyContact: {
      name: "",
      relationship: "",
      phone: "",
    },
    documents: [],
    performance: {
      rating: 0,
      lastReviewDate: new Date(),
      nextReviewDate: new Date(),
    },
  };
}

function toDepartmentDialogEntity(
  department: DepartmentEntity | null,
): DepartmentDialogEntity | undefined {
  if (!department) {
    return undefined;
  }

  return {
    id: department.id,
    name: department.name,
    code: department.code,
    description: department.description,
    headId: department.headId || undefined,
    headName: department.headName,
    headAvatar: department.headAvatar || undefined,
    parentDepartmentId: undefined,
    employeeCount: department.employeeCount,
    budget: department.budget,
    color: department.color,
    createdAt: new Date(department.createdAt),
    isActive: department.isActive,
  };
}

const STAT_TONE = { teal: "var(--accent)", gold: "var(--amber)", green: "var(--green)", blue: "var(--blue)" } as const;

/** Template Contacts KPI tile (`.ct-kpi`). */
const StatCard = ({
  title,
  value,
  change,
  changeLabel,
  icon: Icon,
  color,
  delay = 0,
}: {
  title: string;
  value: string | number;
  change?: number;
  changeLabel?: string;
  icon: LucideIcon;
  color: "teal" | "gold" | "green" | "blue";
  delay?: number;
}) => (
  <TplCard className="ct-kpi" d={Math.round(delay * 1000) + 120} style={{ "--kc": STAT_TONE[color] }}>
    <span className="ct-kpi-ic"><Icon size={20} strokeWidth={2} /></span>
    <div>
      <small>{title}</small>
      <strong>{value}</strong>
      {change !== undefined ? (
        <em>
          <Chip tone={change >= 0 ? "green" : "red"}>{change >= 0 ? "+" : "-"}{Math.abs(change)}%</Chip>
          {changeLabel ? ` ${changeLabel}` : ""}
        </em>
      ) : null}
    </div>
  </TplCard>
);

const UserCard = ({
  user,
  metrics,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  onSendEmail,
  onStatusChange,
  canSelect,
  canEdit,
  canDelete,
  canSendEmail,
  canManageStatus,
  metricsAvailable,
  isMobile = false,
  delay = 0,
}: {
  user: UserRecord;
  metrics: UserMetrics;
  metricsAvailable: boolean;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSendEmail: () => void;
  onStatusChange: (status: UserStatus) => void;
  canSelect: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canSendEmail: boolean;
  canManageStatus: boolean;
  isMobile?: boolean;
  delay?: number;
}) => {
  const roleVisual = getRoleVisual(user.roleName);
  const items: any[] = [{ label: "View Profile", icon: "eye", run: onView }];
  if (canEdit) items.push({ label: "Edit User", icon: "pencil", run: onEdit });
  if (canSendEmail) items.push({ label: "Send Email", icon: "mail", run: onSendEmail });
  if (canManageStatus) {
    items.push("divider");
    SETTABLE_STATUS_OPTIONS.forEach((option) => items.push({ label: `Set ${option.label}`, icon: "refresh", run: () => onStatusChange(option.value) }));
  }
  if (canDelete) items.push("divider", { label: "Delete User", icon: "trash", tone: "danger", run: onDelete });

  // Template company card (Companies.jsx › `.co-card`).
  return (
    <TplCard
      as="article"
      className={cn("co-card", isSelected && "hl")}
      d={Math.round(delay * 1000) + 240}
      style={{ "--lc": roleVisual.color, cursor: "pointer" }}
      onClick={onView}
      aria-label={`${user.fullName}: open profile`}
    >
      <span className="co-band" aria-hidden="true" />
      <div className="co-top rv" style={{ "--i": 0 }}>
        {user.avatarUrl ? (
          <span className="avatar" style={{ width: 50, height: 50, overflow: "hidden" }}>
            <img src={user.avatarUrl} alt={user.fullName} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          </span>
        ) : (
          <TplAvatar name={user.fullName || "?"} hue={hueFrom(user.fullName || "?")} size={50} online={user.isOnline} />
        )}
        <div className="co-name">
          <h4>{user.fullName}</h4>
          <small>{[user.position || "Team Member", user.department].filter(Boolean).join(" · ")}</small>
        </div>
        <span onClick={(event) => event.stopPropagation()} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          {canSelect ? <TplCheckbox checked={isSelected} onChange={() => onSelect()} label={`Select ${user.fullName}`} /> : null}
          <TplMenu items={items} icon="dotsV" label={`${user.fullName} actions`} />
        </span>
      </div>
      <div className="wtp-row rv" style={{ "--i": 1 }}>
        <span className="co-tag" style={{ "--hc": roleVisual.color }}><i /> {user.roleName}</span>
        <PresenceBadge user={user} />
      </div>
      <dl className="co-stats rv wtp-dep-stats" style={{ "--i": 2 }} title={AUDIT_SAMPLE_NOTE}>
        <div><dt>Task events</dt><dd>{metricsAvailable ? metrics.tasksCompleted : "—"}</dd></div>
        <div><dt>Project events</dt><dd>{metricsAvailable ? metrics.projectsCount : "—"}</dd></div>
        <div><dt>Logins</dt><dd>{metricsAvailable ? metrics.loginCount : "—"}</dd></div>
      </dl>
      <div className="co-foot rv" style={{ "--i": 3 }}>
        <span className="co-owner wtp-muted wtp-ellipsis">{user.email}</span>
        <span className="co-go">
          View profile <TplIcon name="arrowRight" size={14} stroke={2.2} />
        </span>
      </div>
    </TplCard>
  );
};

const UserRow = ({
  user,
  metrics,
  isSelected,
  onSelect,
  onView,
  onEdit,
  onDelete,
  onSendEmail,
  onStatusChange,
  canSelect,
  canEdit,
  canDelete,
  canSendEmail,
  canManageStatus,
}: {
  user: UserRecord;
  metrics: UserMetrics;
  isSelected: boolean;
  onSelect: () => void;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onSendEmail: () => void;
  onStatusChange: (status: UserStatus) => void;
  canSelect: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canSendEmail: boolean;
  canManageStatus: boolean;
}) => {
  const roleVisual = getRoleVisual(user.roleName);

  return (
    <TableRow className="group hover:bg-background">
      {canSelect && (
        <TableCell>
          <Checkbox
            checked={isSelected}
            onCheckedChange={() => onSelect()}
            aria-label={`Select ${user.fullName}`}
            className="border-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary"
          />
        </TableCell>
      )}
      <TableCell>
        <div className="flex cursor-pointer items-center gap-3" onClick={onView}>
          <div className="relative">
            {user.avatarUrl ? (
              <img
                src={user.avatarUrl}
                alt={user.fullName}
                className="h-10 w-10 rounded-md object-cover"
              />
            ) : (
              <div className="flex h-10 w-10 items-center justify-center rounded-md bg-subtle text-sm font-bold text-foreground">
                {getInitials(user.fullName)}
              </div>
            )}
            {user.isOnline && (
              <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-card bg-success" />
            )}
          </div>
          <div>
            <p className="font-medium text-foreground transition-colors group-hover:text-primary">
              {user.fullName}
            </p>
            <p className="text-sm text-muted-foreground">{user.email}</p>
          </div>
        </div>
      </TableCell>
      <TableCell>
        <span
          className="inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium"
          style={{ backgroundColor: `${roleVisual.color}15`, color: roleVisual.color }}
        >
          <roleVisual.icon size={12} />
          {user.roleName}
        </span>
      </TableCell>
      <TableCell>
        <span className="text-sm text-muted-foreground">{user.department || "-"}</span>
      </TableCell>
      <TableCell>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={cn("inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium bg-background", getStatusColor(user.status).text)}>
            <span className={cn("h-1.5 w-1.5 rounded-full", getStatusColor(user.status).dot)} />
            {STATUS_OPTIONS.find((option) => option.value === user.status)?.label || user.status}
          </span>
          <PresenceBadge user={user} />
        </div>
      </TableCell>
      <TableCell>
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">{user.isOnline ? `Online since ${getRelativeTime(user.onlineSince)}` : `Last seen ${getRelativeTime(user.lastSeenAt)}`}</p>
          <p className="text-xs text-muted-foreground">Last login {getRelativeTime(user.lastLogin)}</p>
        </div>
      </TableCell>
      <TableCell className="text-right">
        {/* Hidden only on hover-capable pointers, and shown again on keyboard focus. */}
        <div className="flex items-center justify-end gap-1 transition-opacity [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:focus-within:opacity-100">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={onView} aria-label={`View ${user.fullName}`}>
                  <Eye size={16} className="text-muted-foreground" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>View Profile</TooltipContent>
            </Tooltip>
            {canEdit && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" onClick={onEdit} aria-label={`Edit ${user.fullName}`}>
                    <Pencil size={16} className="text-muted-foreground" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Edit User</TooltipContent>
              </Tooltip>
            )}
          </TooltipProvider>
          {(canSendEmail || canManageStatus || canDelete) && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8 rounded-md" aria-label={`More actions for ${user.fullName}`}>
                <MoreVertical size={16} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 rounded-md">
              {canSendEmail && (
                <DropdownMenuItem onClick={onSendEmail} className="rounded-md">
                  <Mail size={14} className="mr-2" />
                  Send Email
                </DropdownMenuItem>
              )}
              {canSendEmail && (canManageStatus || canDelete) && <DropdownMenuSeparator />}
              {canManageStatus && (
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger className="rounded-md">
                    <UserCog size={14} className="mr-2" />
                    Change Status
                  </DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="rounded-md">
                    {SETTABLE_STATUS_OPTIONS.map((option) => (
                      <DropdownMenuItem
                        key={option.value}
                        onClick={() => onStatusChange(option.value)}
                        className="rounded-md"
                      >
                        <div className={cn("mr-2 h-2 w-2 rounded-full", getStatusColor(option.value).dot)} />
                        {option.label}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
              )}
              {canManageStatus && canDelete && <DropdownMenuSeparator />}
              {canDelete && (
                <DropdownMenuItem onClick={onDelete} className="rounded-md text-destructive focus:text-destructive">
                  <Trash2 size={14} className="mr-2" />
                  Delete User
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </TableCell>
    </TableRow>
  );
};

const UserFormDialog = ({
  isOpen,
  onClose,
  user,
  roles,
  departments,
  canAssignRole,
  canManageStatus,
  rolesLoadFailed = false,
  onSubmit,
}: {
  isOpen: boolean;
  onClose: () => void;
  user: UserRecord | null;
  roles: ApiRole[];
  departments: DepartmentEntity[];
  canAssignRole: boolean;
  canManageStatus: boolean;
  rolesLoadFailed?: boolean;
  onSubmit: (values: UserFormValues) => Promise<void>;
}) => {
  const { isMobile } = useIsMobile();
  const [formData, setFormData] = useState<UserFormValues>({
    fullName: "",
    email: "",
    phone: "",
    roleId: "",
    department: "",
    position: "",
    status: "active",
    sendInviteEmail: true,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user) {
      setFormData({
        fullName: user.fullName,
        email: user.email,
        phone: user.phone || "",
        roleId: user.roleId || "",
        department: user.department || "",
        position: user.position || "",
        status: user.status,
        sendInviteEmail: true,
      });
      return;
    }

    setFormData({
      fullName: "",
      email: "",
      phone: "",
      roleId: roles.find((role) => role.isDefault)?.id || roles.find((role) => !role.isSystemRole)?.id || "",
      department: "",
      position: "",
      status: "active",
      sendInviteEmail: true,
    });
  }, [user, roles, isOpen]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    // A role is needed to invite someone; an existing user without a role can still be edited.
    if (!formData.fullName.trim() || !formData.email.trim() || (!user && !formData.roleId)) {
      return;
    }

    setSaving(true);
    try {
      await onSubmit(formData);
      onClose();
    } catch {
      // The parent displays the API error. Keep the form open so the user can fix it.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={isMobile ? "left-0 top-auto bottom-0 max-h-[92vh] max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-3xl p-0" : "max-h-[90vh] overflow-y-auto rounded-md p-0 sm:max-w-[600px]"}>
        <div className="sticky top-0 z-10 border-b border-border bg-card p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {user ? "Edit User" : "Add New User"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              {user ? "Update team member details" : "Create a new team member account"}
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          <div className="flex items-center gap-6">
            <div className="flex h-20 w-20 items-center justify-center rounded-md bg-subtle text-xl font-bold text-foreground">
              {formData.fullName ? getInitials(formData.fullName) : <User size={28} />}
            </div>
            <div>
              <p className="font-medium text-foreground">Profile Avatar</p>
              <p className="text-sm text-muted-foreground">
                Avatar initials are generated automatically for user accounts.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="user-form-full-name" className="text-sm font-medium text-muted-foreground">
                Full Name <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <User size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="user-form-full-name"
                  value={formData.fullName}
                  onChange={(event) => setFormData((current) => ({ ...current, fullName: event.target.value }))}
                  placeholder="Avery Thompson"
                  className="h-11 rounded-md border-border pl-10 focus:border-primary focus:ring-2 focus:ring-primary/20"
                  required
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-form-email" className="text-sm font-medium text-muted-foreground">
                Email Address <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="user-form-email"
                  type="email"
                  value={formData.email}
                  onChange={(event) => setFormData((current) => ({ ...current, email: event.target.value }))}
                  placeholder="avery@zodo.ca"
                  className="h-11 rounded-md border-border pl-10 focus:border-primary focus:ring-2 focus:ring-primary/20"
                  disabled={Boolean(user)}
                  required
                />
              </div>
              {user && <p className="text-xs text-muted-foreground">Email changes are handled from the employee profile record.</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="user-form-phone" className="text-sm font-medium text-muted-foreground">Phone Number</Label>
              <div className="relative">
                <Phone size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="user-form-phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(event) => setFormData((current) => ({ ...current, phone: event.target.value }))}
                  placeholder="+1 (555) 123-4567"
                  className="h-11 rounded-md border-border pl-10 focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-form-position" className="text-sm font-medium text-muted-foreground">Position / Title</Label>
              <div className="relative">
                <Briefcase size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="user-form-position"
                  value={formData.position}
                  onChange={(event) => setFormData((current) => ({ ...current, position: event.target.value }))}
                  placeholder="Production Manager"
                  className="h-11 rounded-md border-border pl-10 focus:border-primary focus:ring-2 focus:ring-primary/20"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="user-form-role" className="text-sm font-medium text-muted-foreground">
                Role {!user && <span className="text-destructive">*</span>}
              </Label>
              <Select
                value={formData.roleId || SELECT_NONE_VALUE}
                disabled={!canAssignRole}
                onValueChange={(value) =>
                  setFormData((current) => ({
                    ...current,
                    roleId: value === SELECT_NONE_VALUE ? "" : value,
                  }))
                }
              >
                <SelectTrigger id="user-form-role" className="h-11 rounded-md border-border">
                  <SelectValue placeholder="Select role" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value={SELECT_NONE_VALUE} className="rounded-md">
                    Select role
                  </SelectItem>
                  {roles.map((role) => {
                    const roleVisual = getRoleVisual(role.name);
                    return (
                      <SelectItem key={role.id} value={role.id} className="rounded-md">
                        <div className="flex items-center gap-2">
                          <roleVisual.icon size={14} style={{ color: roleVisual.color }} />
                          {role.name}
                        </div>
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
              {!user && roles.length === 0 && (
                <p role="alert" className="text-xs text-destructive">
                  {rolesLoadFailed
                    ? "Roles could not be loaded, so a new user can't be created yet. Refresh the page to try again."
                    : "No roles exist yet. Create a role first, then add the user."}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="user-form-department" className="text-sm font-medium text-muted-foreground">Department</Label>
              <Select
                value={formData.department || SELECT_NONE_VALUE}
                onValueChange={(value) =>
                  setFormData((current) => ({
                    ...current,
                    department: value === SELECT_NONE_VALUE ? "" : value,
                  }))
                }
              >
                <SelectTrigger id="user-form-department" className="h-11 rounded-md border-border">
                  <SelectValue placeholder="Select department" />
                </SelectTrigger>
                <SelectContent className="rounded-md">
                  <SelectItem value={SELECT_NONE_VALUE} className="rounded-md">
                    No department
                  </SelectItem>
                  {departments.map((department) => (
                    <SelectItem key={department.id} value={department.name} className="rounded-md">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: department.color }} />
                        {department.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {user && <div className="space-y-2">
            <Label htmlFor="user-form-status" className="text-sm font-medium text-muted-foreground">Status</Label>
            <Select
              value={formData.status}
              disabled={!canManageStatus}
              onValueChange={(value) => setFormData((current) => ({ ...current, status: value as UserStatus }))}
            >
              <SelectTrigger id="user-form-status" className="h-11 rounded-md border-border">
                <SelectValue />
              </SelectTrigger>
              <SelectContent className="rounded-md">
                {STATUS_OPTIONS.filter((option) => option.value !== "pending" || formData.status === "pending").map((option) => (
                  <SelectItem key={option.value} value={option.value} disabled={option.value === "pending"} className="rounded-md">
                    <div className="flex items-center gap-2">
                      <span className={cn("h-2 w-2 rounded-full", getStatusColor(option.value).dot)} />
                      {option.label}
                    </div>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {formData.status === "pending" && (
              <p className="text-xs text-muted-foreground">Pending is set automatically until the invitation is accepted; choose another status only to override it.</p>
            )}
          </div>}

          {!user && (
            <div className="flex items-center justify-between rounded-md bg-background p-4">
              <div>
                <p className="font-medium text-foreground">Send Invitation Email</p>
                <p className="text-sm text-muted-foreground">
                  Email the user a secure welcome link instead of manually sharing a password.
                </p>
              </div>
              <Switch
                checked={formData.sendInviteEmail}
                onCheckedChange={(checked) =>
                  setFormData((current) => ({ ...current, sendInviteEmail: checked }))
                }
              />
            </div>
          )}

          <DialogFooter className="gap-3 pt-2">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={saving || !formData.fullName.trim() || !formData.email.trim() || (!user && !formData.roleId)}
              className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active"
            >
              {saving ? (
                <>
                  <RefreshCw size={16} className="mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  {user ? <Check size={16} className="mr-2" /> : <UserPlus size={16} className="mr-2" />}
                  {user ? "Update User" : "Create User"}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const RoleFormDialog = ({
  open,
  role,
  permissions,
  onClose,
  onSubmit,
}: {
  open: boolean;
  role: ApiRole | null;
  permissions: ApiPermission[];
  onClose: () => void;
  onSubmit: (values: RoleFormValues) => Promise<void>;
}) => {
  const { isMobile } = useIsMobile();
  const permissionsLocked = Boolean(role?.isSystemRole);
  const [formValues, setFormValues] = useState<RoleFormValues>({
    name: "",
    description: "",
    permissionIds: [],
  });
  const [saving, setSaving] = useState(false);
  const [permissionSearch, setPermissionSearch] = useState("");

  useEffect(() => {
    if (!open) {
      return;
    }

    setPermissionSearch("");
    setFormValues({
      name: role?.name || "",
      description: role?.description || "",
      permissionIds: role?.permissions.map((permission) => permission.id) || [],
    });
  }, [role, open]);

  const permissionGroups = useMemo(() => {
    const groups = new Map<string, ApiPermission[]>();
    permissions.forEach((permission) => {
      const bucket = groups.get(permission.module) || [];
      bucket.push(permission);
      groups.set(permission.module, bucket);
    });
    return [...groups.entries()].sort(([left], [right]) => left.localeCompare(right));
  }, [permissions]);

  const visiblePermissionGroups = useMemo(() => {
    const query = permissionSearch.trim().toLowerCase();
    if (!query) return permissionGroups;
    return permissionGroups
      .map(([module, modulePermissions]) => [
        module,
        module.toLowerCase().includes(query)
          ? modulePermissions
          : modulePermissions.filter((permission) =>
            permission.name.toLowerCase().includes(query) || permission.code.toLowerCase().includes(query)),
      ] as [string, ApiPermission[]])
      .filter(([, modulePermissions]) => modulePermissions.length > 0);
  }, [permissionGroups, permissionSearch]);

  const setModulePermissions = (modulePermissions: ApiPermission[], checked: boolean) => {
    const moduleIds = new Set(modulePermissions.map((permission) => permission.id));
    setFormValues((current) => ({
      ...current,
      permissionIds: checked
        ? [...new Set([...current.permissionIds, ...moduleIds])]
        : current.permissionIds.filter((id) => !moduleIds.has(id)),
    }));
  };

  const togglePermission = (permissionId: string, checked: boolean) => {
    setFormValues((current) => ({
      ...current,
      permissionIds: checked
        ? [...current.permissionIds, permissionId]
        : current.permissionIds.filter((id) => id !== permissionId),
    }));
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!formValues.name.trim()) {
      return;
    }

    setSaving(true);
    try {
      await onSubmit({
        name: formValues.name.trim(),
        description: formValues.description.trim(),
        permissionIds: [...new Set(formValues.permissionIds)],
      });
      onClose();
    } catch {
      // The parent displays the API error. Keep the dialog open so changes are not lost.
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent className={isMobile ? "left-0 top-auto bottom-0 max-h-[92vh] max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-3xl p-0" : "max-h-[90vh] overflow-y-auto rounded-md p-0 sm:max-w-[760px]"}>
        <div className="sticky top-0 z-10 border-b border-border bg-card p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">
              {role ? "Edit Role" : "Create Role"}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Manage tenant-specific permissions for this role.
            </DialogDescription>
          </DialogHeader>
        </div>

        <form onSubmit={handleSubmit} className="space-y-6 p-6">
          <div className="space-y-2">
            <Label htmlFor="role-form-name" className="text-sm font-medium text-muted-foreground">
              Role Name <span className="text-destructive">*</span>
            </Label>
            <Input
              id="role-form-name"
              value={formValues.name}
              onChange={(event) => setFormValues((current) => ({ ...current, name: event.target.value }))}
              placeholder="Production Manager"
              className="h-11 rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="role-form-description" className="text-sm font-medium text-muted-foreground">Description</Label>
            <Textarea
              id="role-form-description"
              value={formValues.description}
              onChange={(event) => setFormValues((current) => ({ ...current, description: event.target.value }))}
              placeholder="Access level for estimating, production planning, and team coordination."
              className="resize-none rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
              rows={3}
            />
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-foreground">Permissions</h3>
                <p className="text-sm text-muted-foreground">
                  {permissionsLocked
                    ? "System role permissions are managed by the platform and cannot be changed here."
                    : "Choose the actions this role can perform."}
                </p>
              </div>
              <Badge variant="outline" className="rounded-md" aria-live="polite">
                {formValues.permissionIds.length} of {permissions.length} selected
              </Badge>
            </div>

            {permissions.length > 0 && (
              <div className="relative">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={permissionSearch}
                  onChange={(event) => setPermissionSearch(event.target.value)}
                  placeholder="Search permissions..."
                  aria-label="Search permissions"
                  className="h-10 rounded-md border-border pl-9"
                />
              </div>
            )}

            <div className="space-y-4">
              {permissionSearch.trim() && visiblePermissionGroups.length === 0 && (
                <p className="text-sm text-muted-foreground">No permissions match "{permissionSearch.trim()}".</p>
              )}
              {visiblePermissionGroups.map(([module, modulePermissions]) => {
                const allSelected = modulePermissions.every((permission) => formValues.permissionIds.includes(permission.id));
                return (
                <div key={module} className="rounded-md border border-border p-4">
                  <div className="mb-3 flex items-center justify-between gap-3">
                    <h4 className="font-medium text-foreground">{module}</h4>
                    {!permissionsLocked && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 rounded-md text-primary"
                        onClick={() => setModulePermissions(modulePermissions, !allSelected)}
                      >
                        {allSelected ? "Clear all" : "Select all"}
                        <span className="sr-only"> {module} permissions</span>
                      </Button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {modulePermissions.map((permission) => (
                      <label
                        key={permission.id}
                        className="flex items-start gap-3 rounded-md bg-background p-3"
                      >
                        <Checkbox
                          checked={formValues.permissionIds.includes(permission.id)}
                          disabled={permissionsLocked}
                          onCheckedChange={(checked) => togglePermission(permission.id, Boolean(checked))}
                          className="mt-0.5 border-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary"
                        />
                        <div>
                          <p className="text-sm font-medium text-foreground">{permission.name}</p>
                          <p className="text-xs text-muted-foreground">{permission.code}</p>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          <DialogFooter className="gap-3 pt-2">
            <Button type="button" variant="outline" onClick={onClose} className="rounded-md">
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active">
              {saving ? (
                <>
                  <RefreshCw size={16} className="mr-2 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Shield size={16} className="mr-2" />
                  {role ? "Update Role" : "Create Role"}
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

const UserProfileDialog = ({
  isOpen,
  onClose,
  user,
  metrics,
  role,
  canViewAudit,
  canViewSessionHistory,
  onEdit,
  onManagePermissions,
  onChangeRole,
  canEdit,
  canManagePermissions,
  canChangeRole,
}: {
  isOpen: boolean;
  onClose: () => void;
  user: UserRecord | null;
  metrics: UserMetrics;
  role: ApiRole | null;
  canViewAudit: boolean;
  canViewSessionHistory: boolean;
  onEdit: () => void;
  onManagePermissions: () => void;
  onChangeRole: () => void;
  canEdit: boolean;
  canManagePermissions: boolean;
  canChangeRole: boolean;
}) => {
  const { isMobile } = useIsMobile();
  if (!user) {
    return null;
  }

  const statusColors = getStatusColor(user.status);
  const roleVisual = getRoleVisual(user.roleName);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={isMobile ? "left-0 top-auto bottom-0 max-h-[92vh] max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-3xl p-0" : "max-h-[90vh] overflow-y-auto rounded-md p-0 sm:max-w-[760px]"}>
        {/* DialogContent already renders the close button; a second X used to sit on top of it. */}
        <div className="relative h-32 bg-subtle">
          <div className="absolute inset-0 opacity-10" />
        </div>

        <div className="px-6 pb-6">
          <div className="relative -mt-16 mb-6">
            <div className="flex items-end gap-6">
              <div className="relative">
                {user.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.fullName}
                    className="h-28 w-28 rounded-md border-4 border-card object-cover shadow-lg"
                  />
                ) : (
                  <div className="flex h-28 w-28 items-center justify-center rounded-md border-4 border-card bg-subtle text-3xl font-bold text-foreground shadow-lg">
                    {getInitials(user.fullName)}
                  </div>
                )}
                {user.isOnline && (
                  <span className="absolute bottom-1 right-1 h-5 w-5 rounded-full border-4 border-card bg-success" />
                )}
              </div>
              <div className="flex-1 pb-2">
                <div className="mb-1 flex flex-wrap items-center gap-3">
                  <h2 className="text-xl font-bold text-foreground">{user.fullName}</h2>
                  <span
                    className="inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium"
                    style={{ backgroundColor: `${roleVisual.color}15`, color: roleVisual.color }}
                  >
                    <roleVisual.icon size={12} />
                    {user.roleName}
                  </span>
                </div>
                <p className="text-muted-foreground">{user.position || "Team Member"}</p>
              </div>
              {canEdit && (
                <Button onClick={onEdit} className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active">
                  <Pencil size={16} className="mr-2" />
                  Edit Profile
                </Button>
              )}
            </div>
          </div>

          <div className="mb-6 flex flex-wrap items-center gap-4">
            <PresenceBadge user={user} />
            {user.department && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-background px-3 py-1.5 text-sm text-muted-foreground">
                <Building2 size={14} />
                {user.department}
              </span>
            )}
            <span className="inline-flex items-center gap-1.5 rounded-md bg-background px-3 py-1.5 text-sm text-muted-foreground">
              <MapPin size={14} />
              {user.position || "No title assigned"}
            </span>
          </div>

          <Tabs defaultValue="overview" className="w-full">
            <TabsList className="mb-6 w-full justify-start rounded-md bg-background p-1">
              <TabsTrigger value="overview" className="rounded-md data-[state=active]:bg-card">
                Overview
              </TabsTrigger>
              {canViewAudit && <TabsTrigger value="activity" className="rounded-md data-[state=active]:bg-card">
                Activity
              </TabsTrigger>}
              <TabsTrigger value="permissions" className="rounded-md data-[state=active]:bg-card">
                Permissions
              </TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-6">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-md bg-background p-4 text-center">
                  <p className="text-2xl font-bold text-foreground">{canViewAudit ? metrics.tasksCompleted : "—"}</p>
                  <p className="text-sm text-muted-foreground">Task events</p>
                </div>
                <div className="rounded-md bg-background p-4 text-center">
                  <p className="text-2xl font-bold text-primary">{canViewAudit ? metrics.projectsCount : "—"}</p>
                  <p className="text-sm text-muted-foreground">Project events</p>
                </div>
                <div className="rounded-md bg-background p-4 text-center">
                  <p className="text-2xl font-bold text-warning">{canViewAudit ? metrics.loginCount : "—"}</p>
                  <p className="text-sm text-muted-foreground">Logins</p>
                </div>
                <div className="rounded-md bg-background p-4 text-center">
                  <p className="text-2xl font-bold text-primary">{role ? role.permissions.length : "—"}</p>
                  <p className="text-sm text-muted-foreground">Permissions</p>
                </div>
              </div>
              {canViewAudit && <p className="text-xs text-muted-foreground">{AUDIT_SAMPLE_NOTE}</p>}

              <div className="space-y-4">
                <h3 className="font-semibold text-foreground">Contact Information</h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="flex items-center gap-3 rounded-md bg-background p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary/10">
                      <Mail size={18} className="text-primary" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Email</p>
                      <p className="text-sm font-medium text-foreground">{user.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 rounded-md bg-background p-4">
                    <div className="flex h-10 w-10 items-center justify-center rounded-md bg-warning/10">
                      <Phone size={18} className="text-warning" />
                    </div>
                    <div>
                      <p className="text-xs text-muted-foreground">Phone</p>
                      <p className="text-sm font-medium text-foreground">{user.phone || "Not provided"}</p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h3 className="font-semibold text-foreground">Account Details</h3>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-md bg-background p-4">
                    <p className="mb-1 text-xs text-muted-foreground">Member Since</p>
                    <p className="text-sm font-medium text-foreground">{formatDate(user.createdAt)}</p>
                  </div>
                  <div className="rounded-md bg-background p-4">
                    <p className="mb-1 text-xs text-muted-foreground">Account Status</p>
                    <p className={cn("text-sm font-medium", statusColors.text)}>{user.status.charAt(0).toUpperCase() + user.status.slice(1)}</p>
                  </div>
                  <div className="rounded-md bg-background p-4">
                    <p className="mb-1 text-xs text-muted-foreground">Last Login</p>
                    <p className="text-sm font-medium text-foreground">{getRelativeTime(user.lastLogin)}</p>
                  </div>
                  <div className="rounded-md bg-background p-4">
                    <p className="mb-1 text-xs text-muted-foreground">{user.isOnline ? "Online Since" : "Last Seen"}</p>
                    <p className="text-sm font-medium text-foreground">{formatUserDateTime(user.isOnline ? user.onlineSince : user.lastSeenAt)}</p>
                  </div>
                  {!user.isOnline && user.lastLogoutAt && <div className="rounded-md bg-background p-4">
                    <p className="mb-1 text-xs text-muted-foreground">Last Logout</p>
                    <p className="text-sm font-medium text-foreground">{formatUserDateTime(user.lastLogoutAt)}</p>
                  </div>}
                </div>
              </div>
            </TabsContent>

            {canViewAudit && <TabsContent value="activity" className="space-y-4">
              <UserRecentActivity key={user.id} userId={user.id} formatTime={getRelativeTime} canViewSessionHistory={canViewSessionHistory} />
            </TabsContent>}

            <TabsContent value="permissions" className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-foreground">Role & Permissions</h3>
                {canManagePermissions && (
                  <Button variant="outline" size="sm" className="rounded-md" onClick={onManagePermissions}>
                    <Settings size={14} className="mr-2" />
                    Manage Permissions
                  </Button>
                )}
              </div>

              <div className="rounded-md border border-border p-4">
                <div className="flex items-center gap-4">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-md"
                    style={{ backgroundColor: `${roleVisual.color}15` }}
                  >
                    <roleVisual.icon size={24} style={{ color: roleVisual.color }} />
                  </div>
                  <div className="flex-1">
                    <p className="font-semibold text-foreground">{user.roleName}</p>
                    <p className="text-sm text-muted-foreground">{role?.description || "Role details are managed per tenant."}</p>
                  </div>
                  {canChangeRole && (
                    <Button variant="outline" size="sm" className="rounded-md" onClick={onChangeRole}>
                      Change Role
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-medium text-muted-foreground">Granted Permissions</h4>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {role?.permissions.length ? (
                    role.permissions.map((permission) => (
                      <div key={permission.id} className="flex items-center gap-3 rounded-md border border-border bg-background p-3">
                        <CheckCircle2 size={16} className="shrink-0 text-success" />
                        <div>
                          <p className="text-sm text-foreground">{permission.name}</p>
                          <p className="text-xs text-muted-foreground">{permission.code}</p>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="rounded-md bg-background p-4 text-sm text-muted-foreground">
                      {role ? "No permissions are assigned to this role yet." : "Role details are unavailable with your current access."}
                    </div>
                  )}
                </div>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const InviteUsersDialog = ({
  isOpen,
  onClose,
  roles,
  onInvite,
}: {
  isOpen: boolean;
  onClose: () => void;
  roles: ApiRole[];
  /** Resolves with the addresses that could not be invited (empty when all succeeded). */
  onInvite: (emails: string[], roleId: string) => Promise<string[]>;
}) => {
  const [emails, setEmails] = useState("");
  const [roleId, setRoleId] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (isOpen && !roleId) {
      setRoleId(roles.find((role) => role.isDefault)?.id || roles.find((role) => !role.isSystemRole)?.id || "");
    }
  }, [isOpen, roleId, roles]);

  const handleInvite = async () => {
    const emailList = emails
      .split(/[,\n]/)
      .map((value) => value.trim())
      .filter(Boolean);

    if (!emailList.length || !roleId) {
      return;
    }

    setSending(true);
    try {
      const failedEmails = await onInvite([...new Set(emailList)], roleId);
      if (failedEmails.length) {
        // Keep the dialog open with only the failed addresses so they can be corrected and retried.
        setEmails(failedEmails.join("\n"));
        return;
      }
      onClose();
      setEmails("");
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rounded-md p-0 sm:max-w-[520px]">
        <div className="border-b border-border bg-card p-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold text-foreground">Invite Team Members</DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Send secure invitations to join this workspace.
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="space-y-5 p-6">
          <div className="space-y-2">
            <Label htmlFor="invite-users-emails" className="text-sm font-medium text-muted-foreground">
              Email Addresses <span className="text-destructive">*</span>
            </Label>
            <Textarea
              id="invite-users-emails"
              aria-describedby="invite-users-emails-hint"
              value={emails}
              onChange={(event) => setEmails(event.target.value)}
              placeholder={"one@company.com\ntwo@company.com"}
              rows={4}
              className="resize-none rounded-md border-border focus:border-primary focus:ring-2 focus:ring-primary/20"
            />
            <p id="invite-users-emails-hint" className="text-xs text-muted-foreground">Separate multiple email addresses with commas or new lines.</p>
          </div>

          <div className="space-y-2">
            <Label id="invite-users-role-label" className="text-sm font-medium text-muted-foreground">
              Assign Role <span className="text-destructive">*</span>
            </Label>
            <div role="group" aria-labelledby="invite-users-role-label" className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {roles.map((role) => {
                const roleVisual = getRoleVisual(role.name);
                return (
                  <motion.button
                    key={role.id}
                    type="button"
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setRoleId(role.id)}
                    aria-pressed={roleId === role.id}
                    className={cn(
                      "flex items-center gap-3 rounded-md border-2 p-4 text-left transition-all",
                      roleId === role.id
                        ? "border-primary bg-primary/5"
                        : "border-border hover:border-border",
                    )}
                  >
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-md"
                      style={{ backgroundColor: `${roleVisual.color}15` }}
                    >
                      <roleVisual.icon size={20} style={{ color: roleVisual.color }} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground">{role.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{role.description || "Tenant role"}</p>
                    </div>
                    {roleId === role.id && <CheckCircle2 size={18} className="text-primary" />}
                  </motion.button>
                );
              })}
            </div>
          </div>

          {emails.trim() && (
            <div className="rounded-md bg-background p-4">
              <p className="mb-2 text-sm font-medium text-foreground">Invitations will be sent to:</p>
              <div className="flex flex-wrap gap-2">
                {emails
                  .split(/[,\n]/)
                  .map((value) => value.trim())
                  .filter(Boolean)
                  .map((email) => (
                    <span
                      key={email}
                      className="inline-flex items-center gap-1 rounded-card border border-border bg-card px-2 py-1 text-sm"
                    >
                      <Mail size={12} className="text-muted-foreground" />
                      {email}
                    </span>
                  ))}
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-3 p-6 pt-0">
          <Button variant="outline" onClick={onClose} className="rounded-md">
            Cancel
          </Button>
          <Button
            onClick={handleInvite}
            disabled={sending || !emails.trim() || !roleId}
            className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active"
          >
            {sending ? (
              <>
                <RefreshCw size={16} className="mr-2 animate-spin" />
                Sending...
              </>
            ) : (
              <>
                <Send size={16} className="mr-2" />
                Send Invitations
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

const RolesSection = ({
  roles,
  onCreate,
  onEdit,
  onDuplicate,
  onDelete,
  canCreate,
  canEdit,
  canDuplicate,
  canDelete,
  isMobile = false,
}: {
  roles: ApiRole[];
  onCreate: () => void;
  onEdit: (role: ApiRole) => void;
  onDuplicate: (role: ApiRole) => void;
  onDelete: (role: ApiRole) => void;
  canCreate: boolean;
  canEdit: boolean;
  canDuplicate: boolean;
  canDelete: boolean;
  isMobile?: boolean;
}) => {
  const [expandedRoleIds, setExpandedRoleIds] = useState<string[]>([]);

  const toggleExpandedRole = (roleId: string) => {
    setExpandedRoleIds((current) =>
      current.includes(roleId)
        ? current.filter((id) => id !== roleId)
        : [...current, roleId],
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Roles & Permissions</h2>
          <p className="text-sm text-muted-foreground">Manage real tenant roles and permission sets</p>
        </div>
        {canCreate && (
          <Button onClick={onCreate} className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active sm:w-auto">
            <Plus size={16} className="mr-2" />
            Create Role
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((role, index) => {
          const roleVisual = getRoleVisual(role.name);
          const isExpanded = expandedRoleIds.includes(role.id);
          const visiblePermissions = isExpanded ? role.permissions : role.permissions.slice(0, 5);
          const hiddenCount = Math.max(role.permissions.length - 5, 0);

          return (
            <motion.div
              key={role.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.08 }}
              whileHover={{ y: -4 }}
              className="card"
            >
              <div className="mb-4 flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-md"
                    style={{ backgroundColor: `${roleVisual.color}15` }}
                  >
                    <roleVisual.icon size={24} style={{ color: roleVisual.color }} />
                  </div>
                  <div>
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <h3 className="font-semibold text-foreground">{role.name}</h3>
                      {role.isDefault && <Badge className="rounded-md bg-primary/10 text-primary">Default</Badge>}
                      {role.isSystemRole && <Badge variant="secondary" className="rounded-md">System</Badge>}
                    </div>
                    <p className="text-sm text-muted-foreground">{role.description || "Tenant role without a description"}</p>
                  </div>
                </div>
                {(canEdit || canDuplicate || canDelete) && <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className={cn("h-8 w-8 rounded-md", isMobile && "opacity-100")}>
                      <MoreVertical size={16} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44 rounded-md">
                    {canEdit && (
                      <DropdownMenuItem onClick={() => onEdit(role)} className="rounded-md">
                        <Pencil size={14} className="mr-2" />
                        Edit
                      </DropdownMenuItem>
                    )}
                    {canDuplicate && (
                      <DropdownMenuItem onClick={() => onDuplicate(role)} className="rounded-md">
                        <Copy size={14} className="mr-2" />
                        Duplicate
                      </DropdownMenuItem>
                    )}
                    {(canEdit || canDuplicate) && canDelete && <DropdownMenuSeparator />}
                    {canDelete && (
                      <DropdownMenuItem
                        onClick={() => onDelete(role)}
                        className="rounded-md text-destructive focus:text-destructive"
                        disabled={role.isSystemRole || role.isDefault || role.employeesCount > 0}
                      >
                        <Trash2 size={14} className="mr-2" />
                        Delete
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>}
              </div>

              <div className="space-y-3">
                <div
                  className={cn(
                    "flex flex-wrap gap-2",
                    isExpanded && role.permissions.length > 12 && "max-h-40 overflow-y-auto pr-1",
                  )}
                >
                  {visiblePermissions.map((permission) => (
                    <span
                      key={permission.id}
                      className="rounded-md bg-background px-2 py-1 text-xs text-muted-foreground"
                    >
                      {permission.name}
                    </span>
                  ))}
                </div>
                {role.permissions.length > 5 && (
                  <button
                    type="button"
                    onClick={() => toggleExpandedRole(role.id)}
                    className="inline-flex items-center gap-2 rounded-md bg-background px-2.5 py-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10"
                  >
                    <ChevronDown
                      size={12}
                      className={cn("transition-transform", isExpanded && "rotate-180")}
                    />
                    {isExpanded ? "Show less" : `+${hiddenCount} more`}
                  </button>
                )}
                <div className="flex items-center justify-between border-t border-border pt-4">
                  <div className="flex items-center gap-2">
                    <Users size={14} className="text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{role.employeesCount} users</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Shield size={14} className="text-muted-foreground" />
                    <span className="text-sm text-muted-foreground">{role.permissions.length} permissions</span>
                  </div>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
};

const DepartmentsSection = ({
  departments,
  onCreate,
  onEdit,
  onViewMembers,
  onDelete,
  canCreate,
  canEdit,
  canDelete,
  isMobile = false,
}: {
  departments: DepartmentEntity[];
  onCreate: () => void;
  onEdit: (department: DepartmentEntity) => void;
  onViewMembers: (department: DepartmentEntity) => void;
  onDelete: (department: DepartmentEntity) => void;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  isMobile?: boolean;
}) => {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Departments</h2>
          <p className="text-sm text-muted-foreground">Tenant department data shared with employee management</p>
        </div>
        {canCreate && (
          <Button onClick={onCreate} className="rounded-md bg-primary text-primary-foreground hover:bg-brand-active">
            <Plus size={16} className="mr-2" />
            Add Department
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {departments.map((department, index) => (
          <motion.div
            key={department.id}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: index * 0.08 }}
            whileHover={{ y: -4 }}
            className="card group cursor-pointer"
            onClick={() => onViewMembers(department)}
          >
            <div className="mb-4 flex items-start justify-between">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-md"
                style={{ backgroundColor: `${department.color}15` }}
              >
                <Building2 size={24} style={{ color: department.color }} />
              </div>
              {/* React events bubble out of the Radix portal, so menu clicks must not reach the card's onClick. */}
              {(canEdit || canDelete) && <div onClick={(event) => event.stopPropagation()}><DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${department.name} actions`}
                    className={cn(
                      "h-8 w-8 rounded-md transition-opacity",
                      isMobile ? "opacity-100" : "opacity-0 focus-visible:opacity-100 group-hover:opacity-100",
                    )}
                  >
                    <MoreVertical size={16} />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44 rounded-md">
                  {canEdit && (
                    <DropdownMenuItem
                      onClick={(event) => {
                        event.preventDefault();
                        onEdit(department);
                      }}
                      className="rounded-md"
                    >
                      <Pencil size={14} className="mr-2" />
                      Edit
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={(event) => {
                      event.preventDefault();
                      onViewMembers(department);
                    }}
                    className="rounded-md"
                  >
                    <Users size={14} className="mr-2" />
                    View Members
                  </DropdownMenuItem>
                  {canDelete && <DropdownMenuSeparator />}
                  {canDelete && (
                    <DropdownMenuItem
                      onClick={(event) => {
                        event.preventDefault();
                        onDelete(department);
                      }}
                      className="rounded-md text-destructive focus:text-destructive"
                    >
                      <Trash2 size={14} className="mr-2" />
                      Delete
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu></div>}
            </div>

            <h3 className="mb-1 font-semibold text-foreground transition-colors group-hover:text-primary">
              {department.name}
            </h3>
            {department.headName && (
              <p className="mb-3 text-sm text-muted-foreground">Head: {department.headName}</p>
            )}

            <div className="space-y-3">
              <p className="line-clamp-2 text-sm text-muted-foreground">{department.description}</p>
              <div className="flex items-center justify-between border-t border-border pt-3">
                <div className="flex items-center gap-2">
                  <Users size={14} className="text-muted-foreground" />
                  <span className="text-sm text-muted-foreground">{department.employeeCount} members</span>
                </div>
                <span className="text-sm text-muted-foreground">{formatCurrency(department.budget || 0)}</span>
              </div>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
};

const ActivityLogSection = ({
  logs,
  usersById,
  filterAction,
  onFilterChange,
  onExport,
  canExport,
  isMobile = false,
}: {
  logs: AuditLogItem[];
  usersById: Map<string, UserRecord>;
  filterAction: string;
  onFilterChange: (value: string) => void;
  onExport: () => void;
  canExport: boolean;
  isMobile?: boolean;
}) => {
  const filteredLogs = useMemo(() => {
    if (filterAction === "all") {
      return logs;
    }
    return logs.filter((log) => log.action === filterAction);
  }, [logs, filterAction]);

  const actionOptions = useMemo(() => {
    return ["all", ...new Set(logs.map((log) => log.action))];
  }, [logs]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Activity Log</h2>
          <p className="text-sm text-muted-foreground">Tenant-wide employee and user activity for this workspace</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Select value={filterAction} onValueChange={onFilterChange}>
            <SelectTrigger className="h-9 w-full rounded-md border-border sm:w-44">
              <SelectValue placeholder="Filter by action" />
            </SelectTrigger>
            <SelectContent className="rounded-md">
              {actionOptions.map((action) => (
                <SelectItem key={action} value={action} className="rounded-md">
                  {action === "all" ? "All Actions" : action.replace(/_/g, " ")}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {canExport && (
            <Button variant="outline" className="rounded-md" onClick={onExport}>
              <Download size={16} className="mr-2" />
              Export
            </Button>
          )}
        </div>
      </div>

      {isMobile ? (
        <div className="space-y-3">
          {filteredLogs.map((log) => {
            const user = log.user?.id ? usersById.get(log.user.id) : undefined;
            const device = parseDevice(log.userAgent);
            const actorName = resolveAuditActorName(log, user);
            return (
              <div key={log.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
                <div className="flex items-start gap-3">
                  {user?.avatarUrl ? (
                    <img
                      src={user.avatarUrl}
                      alt={user.fullName}
                      className="h-10 w-10 rounded-xl object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-subtle text-xs font-bold text-foreground">
                      {getInitials(actorName)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-medium text-foreground">{actorName}</p>
                      <span className="text-xs text-muted-foreground">{getRelativeTime(log.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">{log.description}</p>
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span className="rounded-full bg-background px-2.5 py-1 capitalize">
                        {log.action.replace(/_/g, " ").toLowerCase()}
                      </span>
                      <span className="rounded-full bg-background px-2.5 py-1">{log.module || "-"}</span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-background px-2.5 py-1">
                        {device === "Mobile" ? <Smartphone size={12} /> : <Monitor size={12} />}
                        {device}
                      </span>
                      <span className="rounded-full bg-background px-2.5 py-1 font-mono">{log.ipAddress || "-"}</span>
                      {getAuditLocation(log) && <span className="rounded-full bg-background px-2.5 py-1">{getAuditLocation(log)} (device-reported)</span>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {filteredLogs.length === 0 && (
            <div className="card wtp-center wtp-muted">
              No activity found for the selected filter.
            </div>
          )}
        </div>
      ) : (
        <div className="card wtp-table-card wtp-legacy-table">
          <Table>
            <TableHeader>
              <TableRow className="bg-background">
                <TableHead>User</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Module</TableHead>
                <TableHead>Description</TableHead>
                <TableHead>Device</TableHead>
                <TableHead>IP Address</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Time</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredLogs.map((log) => {
                const user = log.user?.id ? usersById.get(log.user.id) : undefined;
                const device = parseDevice(log.userAgent);
                const actorName = resolveAuditActorName(log, user);
                return (
                  <TableRow key={log.id} className="hover:bg-background">
                    <TableCell>
                      <div className="flex items-center gap-3">
                        {user?.avatarUrl ? (
                          <img
                            src={user.avatarUrl}
                            alt={user.fullName}
                            className="h-8 w-8 rounded-md object-cover"
                          />
                        ) : (
                          <div className="flex h-8 w-8 items-center justify-center rounded-md bg-subtle text-xs font-bold text-foreground">
                            {getInitials(actorName)}
                          </div>
                        )}
                        <span className="font-medium text-foreground">
                          {actorName}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        {log.action === "LOGIN" && <LogIn size={16} className="text-success" />}
                        {log.action === "LOGOUT" && <LogOut size={16} className="text-muted-foreground" />}
                        {!["LOGIN", "LOGOUT"].includes(log.action) && <Activity size={16} className="text-muted-foreground" />}
                        <span className="text-sm capitalize text-muted-foreground">{log.action.replace(/_/g, " ").toLowerCase()}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">{log.module || "-"}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">{log.description}</span>
                    </TableCell>
                    <TableCell>
                      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                        {device === "Mobile" ? <Smartphone size={14} /> : <Monitor size={14} />}
                        {device}
                      </span>
                    </TableCell>
                    <TableCell>
                      <span className="font-mono text-sm text-muted-foreground">{log.ipAddress || "-"}</span>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{getAuditLocation(log) || "-"}</TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">{getRelativeTime(log.createdAt)}</span>
                    </TableCell>
                  </TableRow>
                );
              })}
              {filteredLogs.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                    No activity found for the selected filter.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
};

export default function UsersPage() {
  const { toast } = useToast();
  const { isMobile } = useIsMobile();
  const canCreateUsers = useCanPerformAction("users", "create");
  const canUpdateUsers = useCanPerformAction("users", "update");
  const canDeleteUsers = useCanPerformAction("users", "delete");
  const canManageUserStatus = useHasPermission("users.manage-status");
  const canAssignRolePermissions = useHasPermission("roles.assign-permissions");
  const canViewRoles = useCanPerformAction("roles", "view");
  const canCreateRoles = useCanPerformAction("roles", "create") && canAssignRolePermissions;
  const canUpdateRoles = useCanPerformAction("roles", "update") && canAssignRolePermissions;
  const canDeleteRoles = useCanPerformAction("roles", "delete");
  const canInviteUsers = canCreateUsers && canAssignRolePermissions;
  const canChangeUserRole = canUpdateUsers && canAssignRolePermissions;
  const canSendUserEmail = useHasPermission("emails.send");
  const canViewEmployees = useCanPerformAction("employees", "view");
  const canCreateDepartments = useCanPerformAction("employees", "create");
  const canUpdateDepartments = useCanPerformAction("employees", "update");
  const canDeleteDepartments = useCanPerformAction("employees", "delete");
  const canViewAudit = useHasPermission("audit.view");
  const canExportAudit = useHasPermission("audit.export");
  const canBulkManageUsers = canManageUserStatus || canDeleteUsers;

  const [users, setUsers] = useState<UserRecord[]>([]);
  const [roles, setRoles] = useState<ApiRole[]>([]);
  const [permissions, setPermissions] = useState<ApiPermission[]>([]);
  const [departments, setDepartments] = useState<DepartmentEntity[]>([]);
  const [employees, setEmployees] = useState<ApiEmployee[]>([]);
  const [activityLogs, setActivityLogs] = useState<AuditLogItem[]>([]);

  const [loading, setLoading] = useState(true);
  const [rolesLoadFailed, setRolesLoadFailed] = useState(false);
  const [usersLoadFailed, setUsersLoadFailed] = useState(false);
  const [usersCapped, setUsersCapped] = useState(false);
  const [activeTab, setActiveTab] = useState("users");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<string[]>([]);
  const [filterRole, setFilterRole] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterDepartment, setFilterDepartment] = useState("all");
  const [activityFilter, setActivityFilter] = useState("all");

  const [showUserForm, setShowUserForm] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [showUserProfile, setShowUserProfile] = useState(false);
  const [viewingUser, setViewingUser] = useState<UserRecord | null>(null);
  const [showInviteDialog, setShowInviteDialog] = useState(false);
  const [showRoleForm, setShowRoleForm] = useState(false);
  const [editingRole, setEditingRole] = useState<ApiRole | null>(null);
  const [showDepartmentDialog, setShowDepartmentDialog] = useState(false);
  const [editingDepartment, setEditingDepartment] = useState<DepartmentEntity | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [pendingBulkDelete, setPendingBulkDelete] = useState(false);
  const [temporaryCredential, setTemporaryCredential] = useState<{ email: string; password: string } | null>(null);
  const [temporaryPasswordCopied, setTemporaryPasswordCopied] = useState(false);

  const loadPageData = useCallback(async () => {
    setLoading(true);

    const [
      usersResult,
      rolesResult,
      permissionsResult,
      departmentsResult,
      employeesResult,
      activityLogsResult,
    ] = await Promise.allSettled([
      getAllUsers({ sortBy: "createdAt", sortOrder: "desc" }),
      canViewRoles || canAssignRolePermissions ? fetchRoles() : Promise.resolve([]),
      canAssignRolePermissions ? fetchAllPermissions() : Promise.resolve([]),
      canViewEmployees ? getDepartments() : Promise.resolve([]),
      canViewEmployees ? fetchEmployees() : Promise.resolve([]),
      canViewAudit
        ? getAuditLogs({ limit: AUDIT_SAMPLE_SIZE, sortBy: "createdAt", sortOrder: "desc" })
        : Promise.resolve([]),
    ]);

    if (usersResult.status === "fulfilled") {
      setUsers(usersResult.value.items.map(mapUserRecord));
      setUsersCapped(usersResult.value.capped);
      setUsersLoadFailed(false);
    } else {
      setUsersLoadFailed(true);
      toast({
        title: "Users Unavailable",
        description: "The user list could not be loaded right now.",
        variant: "destructive",
      });
      setUsers([]);
    }

    // Only the users list used to report a failure; now every section that failed is named once.
    const failedSections: string[] = [];

    if (rolesResult.status === "fulfilled") {
      setRoles(rolesResult.value);
      setRolesLoadFailed(false);
    } else {
      setRoles([]);
      setRolesLoadFailed(true);
      failedSections.push("roles");
    }

    if (permissionsResult.status === "fulfilled") {
      setPermissions(permissionsResult.value);
    } else {
      setPermissions([]);
      failedSections.push("permissions");
    }

    if (departmentsResult.status === "fulfilled") {
      setDepartments(departmentsResult.value);
    } else {
      setDepartments([]);
      failedSections.push("departments");
    }

    if (employeesResult.status === "fulfilled") {
      setEmployees(employeesResult.value);
    } else {
      setEmployees([]);
      failedSections.push("employees");
    }

    if (activityLogsResult.status === "fulfilled") {
      setActivityLogs(activityLogsResult.value);
    } else {
      setActivityLogs([]);
      failedSections.push("activity");
    }

    if (failedSections.length) {
      toast({
        title: "Some data could not be loaded",
        description: `Could not load ${failedSections.join(", ")}. Refresh the page to try again.`,
        variant: "destructive",
      });
    }

    setLoading(false);
  }, [
    canAssignRolePermissions,
    canViewAudit,
    canViewEmployees,
    canViewRoles,
    toast,
  ]);

  useEffect(() => {
    void loadPageData();
  }, [loadPageData]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void getAllUsers({ sortBy: "createdAt", sortOrder: "desc" }).then((result) => {
        const nextUsers = result.items.map(mapUserRecord);
        setUsersCapped(result.capped);
        setUsers(nextUsers);
        setViewingUser((current) => current ? nextUsers.find((user) => user.id === current.id) || current : null);
      }).catch(() => undefined);
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if ((activeTab === "roles" && !canViewRoles)
      || (activeTab === "departments" && !canViewEmployees)
      || (activeTab === "activity" && !canViewAudit)) {
      setActiveTab("users");
    }
  }, [activeTab, canViewAudit, canViewEmployees, canViewRoles]);

  const userMetricsById = useMemo(() => {
    const metrics = new Map<string, UserMetrics>();

    activityLogs.forEach((log) => {
      const userId = log.user?.id;
      if (!userId) {
        return;
      }

      const current = metrics.get(userId) || {
        loginCount: 0,
        tasksCompleted: 0,
        projectsCount: 0,
      };

      if (log.action === "LOGIN") {
        current.loginCount += 1;
      }
      if (log.module === "tasks") {
        current.tasksCompleted += 1;
      }
      if (log.module === "projects") {
        current.projectsCount += 1;
      }

      metrics.set(userId, current);
    });

    return metrics;
  }, [activityLogs]);

  const usersWithMetrics = useMemo(() => {
    return users.map((user) => ({
      ...user,
      metrics: userMetricsById.get(user.id) || {
        loginCount: 0,
        tasksCompleted: 0,
        projectsCount: 0,
      },
    }));
  }, [userMetricsById, users]);

  const usersById = useMemo(() => {
    return new Map(users.map((user) => [user.id, user]));
  }, [users]);

  const filteredUsers = useMemo(() => {
    let result = [...usersWithMetrics];

    if (searchTerm) {
      const query = searchTerm.toLowerCase();
      result = result.filter((user) =>
        user.fullName.toLowerCase().includes(query)
        || user.email.toLowerCase().includes(query)
        || user.position.toLowerCase().includes(query)
        || user.department.toLowerCase().includes(query),
      );
    }

    if (filterRole !== "all") {
      result = result.filter((user) => user.roleId === filterRole);
    }

    if (filterStatus !== "all") {
      result = result.filter((user) => user.status === filterStatus);
    }

    if (filterDepartment !== "all") {
      result = result.filter((user) => user.department === filterDepartment);
    }

    return result;
  }, [filterDepartment, filterRole, filterStatus, searchTerm, usersWithMetrics]);

  const allVisibleSelected = filteredUsers.length > 0 && filteredUsers.every((user) => selectedUsers.includes(user.id));

  // Bulk actions only ever apply to what the user can see: drop selected users hidden by the current search/filters.
  useEffect(() => {
    const visibleIds = new Set(filteredUsers.map((user) => user.id));
    setSelectedUsers((current) => {
      const next = current.filter((id) => visibleIds.has(id));
      return next.length === current.length ? current : next;
    });
  }, [filteredUsers]);

  const stats = useMemo(() => {
    return {
      totalUsers: users.length,
      activeUsers: users.filter((user) => user.status === "active").length,
      pendingUsers: users.filter((user) => user.status === "pending").length,
      onlineUsers: users.filter((user) => user.isOnline).length,
    };
  }, [users]);

  const departmentDialogEmployees = useMemo(
    () => employees.map(mapEmployeeForDepartmentDialog),
    [employees],
  );

  const viewingUserRole = useMemo(() => {
    if (!viewingUser?.roleId) {
      return null;
    }
    return roles.find((role) => role.id === viewingUser.roleId) || null;
  }, [roles, viewingUser]);

  const handleSelectUser = (userId: string) => {
    setSelectedUsers((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId],
    );
  };

  const handleSelectAll = () => {
    setSelectedUsers(allVisibleSelected ? [] : filteredUsers.map((user) => user.id));
  };

  const handleCreateUser = () => {
    if (!canInviteUsers) {
      return;
    }
    setEditingUser(null);
    setShowUserForm(true);
  };

  // Top bar "Add User" / "Invite Users" (shell dispatches these events).
  useEffect(() => {
    const denied = () => toast({
      title: "Access denied",
      description: "Adding or inviting users requires user creation and role assignment permissions.",
      variant: "destructive",
    });
    const onCreate = () => {
      if (!canInviteUsers) return denied();
      setEditingUser(null);
      setShowUserForm(true);
    };
    const onInvite = () => {
      if (!canInviteUsers) return denied();
      setShowInviteDialog(true);
    };
    window.addEventListener("zodo:users-create", onCreate);
    window.addEventListener("zodo:users-invite", onInvite);
    return () => {
      window.removeEventListener("zodo:users-create", onCreate);
      window.removeEventListener("zodo:users-invite", onInvite);
    };
  }, [canInviteUsers, toast]);

  const handleEditUser = (user: UserRecord) => {
    if (!canUpdateUsers) {
      return;
    }
    setEditingUser(user);
    setShowUserForm(true);
  };

  const handleViewUser = (user: UserRecord) => {
    setViewingUser(user);
    setShowUserProfile(true);
  };

  const openDeleteDialog = (target: DeleteTarget) => {
    if ((target?.type === "user" && !canDeleteUsers)
      || (target?.type === "role" && !canDeleteRoles)
      || (target?.type === "department" && !canDeleteDepartments)) {
      return;
    }
    setDeleteTarget(target);
  };

  const handleSendEmail = (user: UserRecord) => {
    if (!canSendUserEmail) {
      return;
    }
    window.location.href = `mailto:${encodeURIComponent(user.email)}`;
  };

  const handleStatusChange = async (userId: string, status: UserStatus) => {
    if (!canManageUserStatus) {
      return;
    }
    try {
      await updateUserStatusApi(userId, toApiStatus(status));
      await loadPageData();
      toast({
        title: "Status Updated",
        description: `User status changed to ${status}.`,
      });
    } catch (error) {
      console.error("Failed to update user status", error);
      toast({
        title: "Update Failed",
        description: getApiErrorMessage(error, "The user status could not be updated."),
        variant: "destructive",
      });
    }
  };

  const handleSubmitUser = async (values: UserFormValues) => {
    if ((editingUser && !canUpdateUsers) || (!editingUser && !canInviteUsers)) {
      return;
    }
    const { firstName, lastName } = splitFullName(values.fullName);

    try {
      if (editingUser) {
        await updateUserApi(editingUser.id, {
          firstName,
          lastName,
          phone: values.phone || null,
          department: values.department || null,
          position: values.position || null,
        });

        if (canManageUserStatus && values.status !== editingUser.status) {
          await updateUserStatusApi(editingUser.id, toApiStatus(values.status));
        }

        if (canAssignRolePermissions && values.roleId && values.roleId !== editingUser.roleId) {
          await updateUserRoleApi(editingUser.id, values.roleId);
        }

        toast({
          title: "User Updated",
          description: `${values.fullName} was updated successfully.`,
        });
      } else {
        const response = await inviteUserApi({
          email: values.email.trim(),
          firstName,
          lastName,
          phone: values.phone || null,
          roleId: values.roleId,
          department: values.department || null,
          position: values.position || null,
          sendInviteEmail: values.sendInviteEmail,
        });

        const inviteDetails = response as InviteWorkspaceUserResponse;
        if (!inviteDetails.inviteEmailSent && inviteDetails.temporaryPassword) {
          // The one-time password must survive until the admin has copied it, so it goes in a dialog, not a toast.
          setTemporaryPasswordCopied(false);
          setTemporaryCredential({ email: values.email.trim(), password: inviteDetails.temporaryPassword });
        } else {
          toast({
            title: inviteDetails.inviteEmailSent ? "Invitation Sent" : "User Created Securely",
            description: inviteDetails.inviteEmailSent
              ? `${values.email} was invited successfully.`
              : `${values.email} was created successfully.`,
          });
        }
      }

      await loadPageData();
    } catch (error) {
      console.error("Failed to save user", error);
      toast({
        title: "Save Failed",
        description: getApiErrorMessage(error, "The user could not be saved."),
        variant: "destructive",
      });
      throw error;
    }
  };

  const handleInviteUsers = async (emails: string[], roleId: string): Promise<string[]> => {
    if (!canInviteUsers) {
      return emails;
    }
    const results = await Promise.allSettled(
      emails.map((email) => {
        const { firstName, lastName } = splitFullName(email.split("@")[0].replace(/[._-]/g, " "));
        return inviteUserApi({
          email,
          firstName,
          lastName,
          roleId,
        });
      }),
    );

    const successCount = results.filter((result) => result.status === "fulfilled").length;
    const failedCount = results.length - successCount;
    const failedEmails = emails.filter((_, index) => results[index].status === "rejected");
    const firstFailure = results.find((result): result is PromiseRejectedResult => result.status === "rejected");

    await loadPageData();

    toast({
      title: successCount ? "Invitations Processed" : "Invitations Failed",
      description: failedCount
        ? `${successCount} invitation(s) sent, ${failedCount} failed: ${getApiErrorMessage(firstFailure?.reason, "The invitation could not be sent.")}`
        : `${successCount} invitation(s) have been sent.`,
      variant: failedCount ? "destructive" : undefined,
    });

    return failedEmails;
  };

  const handleBulkAction = async (action: BulkAction, confirmed = false) => {
    const visibleIds = new Set(filteredUsers.map((user) => user.id));
    const targetUserIds = selectedUsers.filter((userId) => visibleIds.has(userId));
    if (!targetUserIds.length
      || (action === "delete" && !canDeleteUsers)
      || (action !== "delete" && !canManageUserStatus)) {
      return;
    }
    if (action === "delete" && !confirmed) {
      setPendingBulkDelete(true);
      return;
    }

    const tasks =
      action === "delete"
        ? targetUserIds.map((userId) => deleteUserApi(userId))
        : targetUserIds.map((userId) =>
            updateUserStatusApi(
              userId,
              action === "activate"
                ? "ACTIVE"
                : action === "deactivate"
                  ? "INACTIVE"
                  : "SUSPENDED",
            ),
          );

    const results = await Promise.allSettled(tasks);
    const successCount = results.filter((result) => result.status === "fulfilled").length;
    const failedCount = results.length - successCount;

    setSelectedUsers([]);
    await loadPageData();

    toast({
      title: failedCount ? "Bulk Action Completed with Errors" : "Bulk Action Completed",
      description: failedCount
        ? `${successCount} user(s) updated, ${failedCount} failed.`
        : `${successCount} user(s) updated successfully.`,
      variant: failedCount ? "destructive" : undefined,
    });
  };

  const handleRoleSubmit = async (values: RoleFormValues) => {
    if ((editingRole && !canUpdateRoles) || (!editingRole && !canCreateRoles)) {
      return;
    }
    try {
      if (editingRole) {
        await updateRoleApi(editingRole.id, {
          name: values.name,
          description: values.description || undefined,
          // System role permissions are managed by the backend; sending them is rejected.
          ...(editingRole.isSystemRole ? {} : { permissionIds: values.permissionIds }),
        });
        toast({
          title: "Role Updated",
          description: `${values.name} was updated successfully.`,
        });
      } else {
        await createRoleApi({
          name: values.name,
          description: values.description || undefined,
          permissionIds: values.permissionIds,
        });
        toast({
          title: "Role Created",
          description: `${values.name} was created successfully.`,
        });
      }

      await loadPageData();
    } catch (error) {
      console.error("Failed to save role", error);
      toast({
        title: "Role Save Failed",
        description: getApiErrorMessage(error, "The role could not be saved."),
        variant: "destructive",
      });
      throw error;
    }
  };

  const handleDuplicateRole = async (role: ApiRole) => {
    if (!canCreateRoles) {
      return;
    }
    try {
      await createRoleApi({
        name: `${role.name} Copy`,
        description: role.description || undefined,
        permissionIds: role.permissions.map((permission) => permission.id),
      });

      await loadPageData();
      toast({
        title: "Role Duplicated",
        description: `${role.name} was duplicated successfully.`,
      });
    } catch (error) {
      console.error("Failed to duplicate role", error);
      toast({
        title: "Duplicate Failed",
        description: getApiErrorMessage(error, "The role could not be duplicated."),
        variant: "destructive",
      });
    }
  };

  const handleDepartmentSubmit = async (values: {
    name: string;
    code: string;
    description: string;
    headId?: string;
    budget: string;
    color: string;
  }) => {
    if ((editingDepartment && !canUpdateDepartments)
      || (!editingDepartment && !canCreateDepartments)) {
      throw new Error(`You do not have permission to ${editingDepartment ? "update" : "create"} departments.`);
    }
    try {
      const payload = {
        name: values.name,
        code: values.code,
        description: values.description,
        headId: values.headId || null,
        budget: Number(values.budget),
        color: values.color,
      };

      if (editingDepartment) {
        await updateDepartmentApi(editingDepartment.id, payload);
        toast({
          title: "Department Updated",
          description: `${values.name} was updated successfully.`,
        });
      } else {
        await createDepartment(payload);
        toast({
          title: "Department Created",
          description: `${values.name} was added successfully.`,
        });
      }
    } catch (error) {
      console.error("Failed to save department", error);
      toast({
        title: "Department Save Failed",
        description: getApiErrorMessage(error, "The department could not be saved."),
        variant: "destructive",
      });
      // Keeps the dialog open with the user's input; it shows the same message inline.
      throw new Error(getApiErrorMessage(error, "The department could not be saved."));
    }
    // The save succeeded; a failed refresh must not keep the dialog open (a retry would duplicate it).
    await loadPageData().catch((error) => console.error("Failed to reload after saving department", error));
  };

  const handleViewMembers = (department: DepartmentEntity) => {
    setActiveTab("users");
    setFilterDepartment(department.name);
    toast({
      title: "Department Filter Applied",
      description: `Showing users in ${department.name}.`,
    });
  };

  const handleManagePermissions = () => {
    if (!canUpdateRoles || !viewingUser?.roleId) {
      return;
    }

    const matchingRole = roles.find((role) => role.id === viewingUser.roleId);
    setShowUserProfile(false);
    setActiveTab("roles");

    if (matchingRole) {
      setEditingRole(matchingRole);
      setShowRoleForm(true);
    }
  };

  const handleExportAuditLogs = async () => {
    if (!canExportAudit) {
      return;
    }
    try {
      const blob = await exportAuditLogs({ limit: 5000, sortBy: "createdAt", sortOrder: "desc" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      toast({
        title: "Export Complete",
        description: "The workspace audit log was downloaded as CSV.",
      });
    } catch (error) {
      console.error("Failed to export audit logs", error);
      toast({
        title: "Export Failed",
        description: getApiErrorMessage(error, "Audit logs could not be exported."),
        variant: "destructive",
      });
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget) {
      return;
    }

    if ((deleteTarget.type === "user" && !canDeleteUsers)
      || (deleteTarget.type === "role" && !canDeleteRoles)
      || (deleteTarget.type === "department" && !canDeleteDepartments)) {
      setDeleteTarget(null);
      return;
    }

    try {
      if (deleteTarget.type === "user") {
        await deleteUserApi(deleteTarget.id);
        toast({
          title: "User Deleted",
          description: `${deleteTarget.name} was removed from the workspace.`,
        });
      }

      if (deleteTarget.type === "role") {
        await deleteRoleApi(deleteTarget.id);
        toast({
          title: "Role Deleted",
          description: `${deleteTarget.name} was deleted successfully.`,
        });
      }

      if (deleteTarget.type === "department") {
        await deleteDepartmentApi(deleteTarget.id);
        toast({
          title: "Department Deleted",
          description: `${deleteTarget.name} was deleted successfully.`,
        });
      }

      await loadPageData();
    } catch (error) {
      console.error("Failed to delete item", error);
      toast({
        title: "Delete Failed",
        description: getApiErrorMessage(
          error,
          deleteTarget.type === "department"
            ? "Departments with active employees cannot be deleted."
            : deleteTarget.type === "role"
              ? "Roles assigned to active users cannot be deleted."
              : `The selected ${deleteTarget.type} could not be deleted.`,
        ),
        variant: "destructive",
      });
    } finally {
      setDeleteTarget(null);
    }
  };

  const teamTabs = [
    { value: "users", label: "All Users" },
    ...(canViewRoles ? [{ value: "roles", label: "Roles" }] : []),
    ...(canViewEmployees ? [{ value: "departments", label: "Departments" }] : []),
    ...(canViewAudit ? [{ value: "activity", label: "Activity Log" }] : []),
  ];

  return (
    <TplPage rootClass="wtp-users">
        <TplHead page="/users">
          {canInviteUsers && (
            <>
              {/* Invite stays visible on phones: the mobile add button only opens Add User. */}
              <button type="button" className="btn outline" onClick={() => setShowInviteDialog(true)}>
                <TplIcon name="mail" size={16} /> Invite Users
              </button>
              <button type="button" className="btn accent hide-sm" onClick={handleCreateUser}>
                <TplIcon name="userPlus" size={16} /> Add User
              </button>
            </>
          )}
          <NotificationBell
            buttonClassName="icon-btn"
            iconClassName="text-muted-foreground"
            iconSize={18}
          />
        </TplHead>

        <div className="toolbar">
          <Segmented items={teamTabs} value={activeTab} onChange={setActiveTab} label="Team sections" />
        </div>

        <div className="wtp-stack">
          {activeTab === "users" && (
            <div className="wtp-stack">
              <div className="ct-kpis wtp-kpis">
                <StatCard title="Total Users" value={stats.totalUsers} icon={Users} color="teal" delay={0} />
                <StatCard title="Active Users" value={stats.activeUsers} icon={UserCheck} color="green" delay={0.08} />
                <StatCard title="Online Now" value={stats.onlineUsers} icon={Activity} color="blue" delay={0.16} />
                <StatCard title="Pending Invites" value={stats.pendingUsers} icon={Clock} color="gold" delay={0.24} />
              </div>

              <div className="card toolbar wtp-users-bar">
                <div className="flex flex-wrap items-center gap-3">
                  {canBulkManageUsers && (
                    <Checkbox
                      checked={allVisibleSelected}
                      onCheckedChange={handleSelectAll}
                      aria-label="Select all visible users"
                      className="border-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary"
                    />
                  )}

                  <div className="relative w-full sm:w-auto">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchTerm}
                      onChange={(event) => setSearchTerm(event.target.value)}
                      placeholder="Search users..."
                      aria-label="Search users"
                      className="h-10 w-full rounded-md border-border pl-9 focus:border-primary focus:ring-2 focus:ring-primary/20 sm:w-64"
                    />
                  </div>

                  <AnimatePresence>
                    {canBulkManageUsers && selectedUsers.length > 0 && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        className="flex items-center gap-2 rounded-md bg-primary/10 px-3 py-1.5"
                      >
                        <span className="text-sm font-medium text-primary">{selectedUsers.length} selected</span>
                        <div className="h-4 w-px bg-primary/30" />
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-7 rounded-md text-primary">
                              Actions <ChevronDown size={14} className="ml-1" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" className="w-48 rounded-md">
                            {canManageUserStatus && (
                              <>
                                <DropdownMenuItem onClick={() => handleBulkAction("activate")} className="rounded-md">
                                  <UserCheck size={14} className="mr-2" />
                                  Activate
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleBulkAction("deactivate")} className="rounded-md">
                                  <UserX size={14} className="mr-2" />
                                  Deactivate
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => handleBulkAction("suspend")} className="rounded-md">
                                  <ShieldOff size={14} className="mr-2" />
                                  Suspend
                                </DropdownMenuItem>
                              </>
                            )}
                            {canManageUserStatus && canDeleteUsers && <DropdownMenuSeparator />}
                            {canDeleteUsers && (
                              <DropdownMenuItem onClick={() => handleBulkAction("delete")} className="rounded-md text-destructive focus:text-destructive">
                                <Trash2 size={14} className="mr-2" />
                                Delete
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <button type="button" onClick={() => setSelectedUsers([])} className="rounded-md p-1 hover:bg-primary/20" aria-label="Clear selection" title="Clear selection">
                          <X size={14} className="text-primary" />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Select value={filterRole} onValueChange={setFilterRole}>
                    <SelectTrigger aria-label="Filter by role" className="h-10 w-full rounded-md border-border sm:w-36">
                      <SelectValue placeholder="Role" />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="all" className="rounded-md">All Roles</SelectItem>
                      {roles.map((role) => (
                        <SelectItem key={role.id} value={role.id} className="rounded-md">
                          {role.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select value={filterStatus} onValueChange={setFilterStatus}>
                    <SelectTrigger aria-label="Filter by status" className="h-10 w-full rounded-md border-border sm:w-36">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="all" className="rounded-md">All Status</SelectItem>
                      {STATUS_OPTIONS.map((option) => (
                        <SelectItem key={option.value} value={option.value} className="rounded-md">
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select value={filterDepartment} onValueChange={setFilterDepartment}>
                    <SelectTrigger aria-label="Filter by department" className="h-10 w-full rounded-md border-border sm:w-44">
                      <SelectValue placeholder="Department" />
                    </SelectTrigger>
                    <SelectContent className="rounded-md">
                      <SelectItem value="all" className="rounded-md">All Departments</SelectItem>
                      {departments.map((department) => (
                        <SelectItem key={department.id} value={department.name} className="rounded-md">
                          {department.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <div className="hidden items-center rounded-md bg-background p-1 sm:flex">
                    <button
                      type="button"
                      onClick={() => setViewMode("grid")}
                      aria-label="Grid view"
                      aria-pressed={viewMode === "grid"}
                      title="Grid view"
                      className={cn(
                        "rounded-md p-2 transition-all",
                        viewMode === "grid" ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-muted-foreground",
                      )}
                    >
                      <LayoutGrid size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("list")}
                      aria-label="List view"
                      aria-pressed={viewMode === "list"}
                      title="List view"
                      className={cn(
                        "rounded-md p-2 transition-all",
                        viewMode === "list" ? "bg-card text-primary shadow-sm" : "text-muted-foreground hover:text-muted-foreground",
                      )}
                    >
                      <List size={18} />
                    </button>
                  </div>

                  <Button variant="outline" onClick={() => void loadPageData()} className="rounded-md border-border" aria-label="Refresh users" title="Refresh users">
                    <RefreshCw size={16} className={loading ? "animate-spin" : ""} />
                  </Button>
                </div>
              </div>

              {!loading && usersCapped && (
                <p role="status" className="text-sm text-muted-foreground">
                  Showing the first {users.length.toLocaleString()} users. Use search or filters to narrow the list.
                </p>
              )}

              {loading ? (
                <section className="card wtp-card-sm"><TplLoading label="Loading users…" /></section>
              ) : isMobile || viewMode === "grid" ? (
                <div className="co-grid">
                  <AnimatePresence>
                    {filteredUsers.map((user, index) => (
                      <UserCard
                        key={user.id}
                        user={user}
                        metrics={user.metrics}
                        isSelected={selectedUsers.includes(user.id)}
                        onSelect={() => handleSelectUser(user.id)}
                        onView={() => handleViewUser(user)}
                        onEdit={() => handleEditUser(user)}
                        onDelete={() => openDeleteDialog({ type: "user", id: user.id, name: user.fullName })}
                        onSendEmail={() => handleSendEmail(user)}
                        onStatusChange={(status) => void handleStatusChange(user.id, status)}
                        canSelect={canBulkManageUsers}
                        canEdit={canUpdateUsers}
                        canDelete={canDeleteUsers}
                        canSendEmail={canSendUserEmail}
                        canManageStatus={canManageUserStatus}
                        metricsAvailable={canViewAudit}
                        isMobile={isMobile}
                        delay={index * 0.04}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              ) : (
                <div className="card wtp-table-card wtp-legacy-table">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-background">
                        {canBulkManageUsers && (
                          <TableHead className="w-12">
                            <Checkbox
                              checked={allVisibleSelected}
                              onCheckedChange={handleSelectAll}
                              aria-label="Select all visible users"
                              className="border-primary data-[state=checked]:border-primary data-[state=checked]:bg-primary"
                            />
                          </TableHead>
                        )}
                        <TableHead>User</TableHead>
                        <TableHead>Role</TableHead>
                        <TableHead>Department</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Last Login</TableHead>
                        <TableHead className="text-right">Actions</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredUsers.map((user) => (
                        <UserRow
                          key={user.id}
                          user={user}
                          metrics={user.metrics}
                          isSelected={selectedUsers.includes(user.id)}
                          onSelect={() => handleSelectUser(user.id)}
                          onView={() => handleViewUser(user)}
                          onEdit={() => handleEditUser(user)}
                          onDelete={() => openDeleteDialog({ type: "user", id: user.id, name: user.fullName })}
                          onSendEmail={() => handleSendEmail(user)}
                          onStatusChange={(status) => void handleStatusChange(user.id, status)}
                          canSelect={canBulkManageUsers}
                          canEdit={canUpdateUsers}
                          canDelete={canDeleteUsers}
                          canSendEmail={canSendUserEmail}
                          canManageStatus={canManageUserStatus}
                        />
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}

              {!loading && filteredUsers.length === 0 && (
                <section className="card wtp-card-sm">
                  {usersLoadFailed ? (
                    <TplEmpty
                      icon="users"
                      title="Users could not be loaded"
                      body="Check your connection and try again."
                      action={(
                        <button type="button" className="btn outline" onClick={() => void loadPageData()}>
                          <TplIcon name="refresh" size={16} /> Try again
                        </button>
                      )}
                    />
                  ) : users.length > 0 ? (
                    <TplEmpty
                      icon="users"
                      title="No users match"
                      body={searchTerm ? `No users match "${searchTerm}" with the current filters.` : "No users match the current filters."}
                      action={(
                        <button
                          type="button"
                          className="btn outline"
                          onClick={() => {
                            setSearchTerm("");
                            setFilterRole("all");
                            setFilterStatus("all");
                            setFilterDepartment("all");
                          }}
                        >
                          Clear filters
                        </button>
                      )}
                    />
                  ) : (
                    <TplEmpty
                      icon="users"
                      title="No users yet"
                      body="Add your first user to get started"
                      action={canInviteUsers ? (
                        <button type="button" className="btn accent" onClick={handleCreateUser}>
                          <TplIcon name="userPlus" size={16} /> Add User
                        </button>
                      ) : undefined}
                    />
                  )}
                </section>
              )}
            </div>
          )}

          {activeTab === "roles" && (
            <RolesSection
              roles={roles}
              onCreate={() => {
                setEditingRole(null);
                setShowRoleForm(true);
              }}
              onEdit={(role) => {
                setEditingRole(role);
                setShowRoleForm(true);
              }}
              onDuplicate={(role) => void handleDuplicateRole(role)}
              onDelete={(role) => openDeleteDialog({ type: "role", id: role.id, name: role.name })}
              canCreate={canCreateRoles}
              canEdit={canUpdateRoles}
              canDuplicate={canCreateRoles}
              canDelete={canDeleteRoles}
              isMobile={isMobile}
            />
          )}

          {activeTab === "departments" && (
            <DepartmentsSection
              departments={departments}
              onCreate={() => {
                setEditingDepartment(null);
                setShowDepartmentDialog(true);
              }}
              onEdit={(department) => {
                setEditingDepartment(department);
                setShowDepartmentDialog(true);
              }}
              onViewMembers={handleViewMembers}
              onDelete={(department) => openDeleteDialog({ type: "department", id: department.id, name: department.name })}
              canCreate={canCreateDepartments}
              canEdit={canUpdateDepartments}
              canDelete={canDeleteDepartments}
              isMobile={isMobile}
            />
          )}

          {activeTab === "activity" && (
            <ActivityLogSection
              logs={activityLogs}
              usersById={usersById}
              filterAction={activityFilter}
              onFilterChange={setActivityFilter}
              onExport={() => void handleExportAuditLogs()}
              canExport={canExportAudit}
              isMobile={isMobile}
            />
          )}
        </div>

      {isMobile && (
        (activeTab === "users" && canInviteUsers)
        || (activeTab === "roles" && canCreateRoles)
        || (activeTab === "departments" && canCreateDepartments)
      ) && (
        <Button
          onClick={() => {
            if (activeTab === "users") {
              handleCreateUser();
              return;
            }
            if (activeTab === "roles") {
              setEditingRole(null);
              setShowRoleForm(true);
              return;
            }
            if (activeTab === "departments") {
              setEditingDepartment(null);
              setShowDepartmentDialog(true);
            }
          }}
          size="icon"
          className="wtp-fab"
          aria-label="Create Team Item"
        >
          <Plus size={20} />
        </Button>
      )}

      <UserFormDialog
        isOpen={showUserForm && (editingUser ? canUpdateUsers : canInviteUsers)}
        onClose={() => {
          setShowUserForm(false);
          setEditingUser(null);
        }}
        user={editingUser}
        roles={roles}
        departments={departments}
        canAssignRole={editingUser ? canChangeUserRole : canInviteUsers}
        canManageStatus={canManageUserStatus}
        rolesLoadFailed={rolesLoadFailed}
        onSubmit={handleSubmitUser}
      />

      <RoleFormDialog
        open={showRoleForm && (editingRole ? canUpdateRoles : canCreateRoles)}
        role={editingRole}
        permissions={permissions}
        onClose={() => {
          setShowRoleForm(false);
          setEditingRole(null);
        }}
        onSubmit={handleRoleSubmit}
      />

      <AddDepartmentDialog
        open={showDepartmentDialog && (editingDepartment ? canUpdateDepartments : canCreateDepartments)}
        onOpenChange={(open) => {
          setShowDepartmentDialog(open);
          if (!open) {
            setEditingDepartment(null);
          }
        }}
        employees={departmentDialogEmployees}
        editingDepartment={toDepartmentDialogEntity(editingDepartment)}
        onSubmit={handleDepartmentSubmit}
      />

      <UserProfileDialog
        isOpen={showUserProfile}
        onClose={() => {
          setShowUserProfile(false);
          setViewingUser(null);
        }}
        user={viewingUser}
        metrics={viewingUser ? userMetricsById.get(viewingUser.id) || { loginCount: 0, tasksCompleted: 0, projectsCount: 0 } : { loginCount: 0, tasksCompleted: 0, projectsCount: 0 }}
        role={viewingUserRole}
        canViewAudit={canViewAudit}
        canViewSessionHistory={["Owner", "Admin"].includes(getStoredEmployeeRoleName(getStoredEmployee()))}
        canEdit={canUpdateUsers}
        canManagePermissions={canUpdateRoles}
        canChangeRole={canChangeUserRole}
        onEdit={() => {
          setShowUserProfile(false);
          if (viewingUser) {
            handleEditUser(viewingUser);
          }
        }}
        onManagePermissions={handleManagePermissions}
        onChangeRole={() => {
          setShowUserProfile(false);
          if (viewingUser) {
            handleEditUser(viewingUser);
          }
        }}
      />

      {canInviteUsers && (
        <InviteUsersDialog
          isOpen={showInviteDialog}
          onClose={() => setShowInviteDialog(false)}
          roles={roles}
          onInvite={handleInviteUsers}
        />
      )}

      <AlertDialog open={pendingBulkDelete} onOpenChange={(open) => !open && setPendingBulkDelete(false)}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">
              Delete {selectedUsers.length} {selectedUsers.length === 1 ? "user" : "users"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete the <strong>{selectedUsers.length}</strong> selected {selectedUsers.length === 1 ? "user" : "users"}? They will be removed from the workspace. This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setPendingBulkDelete(false);
                void handleBulkAction("delete", true);
              }}
              className="rounded-md bg-destructive text-destructive-foreground hover:bg-destructive"
            >
              <Trash2 size={16} className="mr-2" />
              Delete {selectedUsers.length}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog
        open={Boolean(temporaryCredential)}
        onOpenChange={(open) => {
          if (!open) {
            setTemporaryCredential(null);
            setTemporaryPasswordCopied(false);
          }
        }}
      >
        <DialogContent className="rounded-md sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle className="text-foreground">User created: temporary password</DialogTitle>
            <DialogDescription>
              No invitation email was sent to <strong>{temporaryCredential?.email}</strong>. Share this one-time temporary password with them securely.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2">
            <Input
              readOnly
              value={temporaryCredential?.password || ""}
              aria-label="Temporary password"
              className="font-mono"
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button
              type="button"
              variant="outline"
              className="rounded-md"
              onClick={async () => {
                if (!temporaryCredential) return;
                try {
                  await navigator.clipboard.writeText(temporaryCredential.password);
                  setTemporaryPasswordCopied(true);
                } catch {
                  toast({
                    title: "Copy failed",
                    description: "Select the password and copy it manually.",
                    variant: "destructive",
                  });
                }
              }}
            >
              {temporaryPasswordCopied ? <Check size={16} className="mr-2" /> : <Copy size={16} className="mr-2" />}
              {temporaryPasswordCopied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="text-sm text-muted-foreground">
            This password is shown only once. It cannot be viewed again after you close this dialog.
          </p>
          <DialogFooter>
            <Button
              type="button"
              className="rounded-md"
              onClick={() => {
                setTemporaryCredential(null);
                setTemporaryPasswordCopied(false);
              }}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={Boolean(deleteTarget)} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="rounded-md">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">
              Delete {deleteTarget?.type ? `${deleteTarget.type.charAt(0).toUpperCase()}${deleteTarget.type.slice(1)}` : "Item"}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <strong>{deleteTarget?.name}</strong>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-md">Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void confirmDelete()} className="rounded-md bg-destructive text-destructive-foreground hover:bg-destructive">
              <Trash2 size={16} className="mr-2" />
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </TplPage>
  );
}
