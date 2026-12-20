import { useState, useEffect, useCallback, useRef } from "react";
import { cn } from "@/lib/utils";
import { Card, CardHead, Chip, Ring, Segmented } from "@/components/planora/tpl/ui";
import { Icon, TplEmpty, TplHead, TplLoading, TplPage } from "@/pages/workspace-tpl/parts";
import {
    AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
    AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useToast } from "@/hooks/use-toast";
import { useCanPerformAction, useHasPermission, usePermissionSnapshot } from "@/hooks/usePermissionAccess";
import { getStoredEmployee } from "@/features/auth/lib/auth-storage";
import { isPermissionModuleVisible } from "./permission-module-visibility";
import {
    Shield, Plus, Search, CheckCircle2, XCircle, Clock,
    Copy, Trash2, Lock, Users,
    Download, Check, Info, Loader2, RotateCcw,
} from "lucide-react";
import {
    rolesTabs,
    type RolesTab,
} from "./data";
import {
    fetchRoles, fetchRole, createRole, deleteRole,
    fetchAllPermissions, assignPermissionsToRole,
    fetchEmployees, updateUserRole, updateUserStatus,
    fetchAccessAuditLogs, exportAuditLogs,
    type ApiRole, type ApiPermission, type ApiEmployee, type ApiAuditLog,
} from "./roles-api";

// ============================================
// HELPERS
// ============================================

/** Group permissions by module */
function groupByModule(permissions: ApiPermission[]): Record<string, ApiPermission[]> {
    const map: Record<string, ApiPermission[]> = {};
    for (const p of permissions) {
        if (!map[p.module]) map[p.module] = [];
        map[p.module].push(p);
    }
    return map;
}

/** Get module icon color based on module name */
const MODULE_COLORS: Record<string, string> = {
    leads: "hsl(var(--primary))", clients: "hsl(var(--success))", projects: "hsl(var(--primary))", invoices: "hsl(var(--warning))",
    employees: "hsl(var(--destructive))", roles: "hsl(var(--primary))", calendar: "hsl(var(--success))", tasks: "hsl(var(--primary))",
    emails: "hsl(var(--warning))", analytics: "hsl(var(--primary))", settings: "hsl(var(--muted-foreground))", bookkeeping: "hsl(var(--success))",
    dashboard: "hsl(var(--primary))", quotes: "hsl(var(--primary))", contracts: "hsl(var(--warning))", files: "hsl(var(--success))",
    folders: "hsl(var(--success))", automation: "hsl(var(--primary))", notifications: "hsl(var(--warning))", support: "hsl(var(--muted-foreground))",
    chat: "hsl(var(--primary))", audit: "hsl(var(--muted-foreground))", tags: "hsl(var(--muted-foreground))", tenants: "hsl(var(--destructive))",
    task_pipeline: "hsl(var(--primary))", meetings: "hsl(var(--success))", calls: "hsl(var(--primary))", payments: "hsl(var(--warning))",
    email_templates: "hsl(var(--warning))", sequences: "hsl(var(--primary))", reports: "hsl(var(--primary))", forecast: "hsl(var(--success))",
    website_analytics: "hsl(var(--primary))", sales_assistant: "hsl(var(--primary))", email_generator: "hsl(var(--warning))",
    lead_scoring: "hsl(var(--success))", deal_insights: "hsl(var(--primary))", subscriptions: "hsl(var(--warning))", pricing_plans: "hsl(var(--warning))",
};

type PermissionMatrixRow = {
    id: string;
    label: string;
    modules: string[];
};

const MODULE_LABELS: Record<string, string> = {
    dashboard: "Dashboard",
    calendar: "Calendar",
    tasks: "Tasks",
    leads: "Leads",
    "lead-sources": "Lead Sources",
    forms: "Lead Forms",
    tags: "Lead Tags",
    clients: "Organizations",
    contacts: "Contacts",
    projects: "Deals",
    task_pipeline: "Task Pipeline",
    meetings: "Meetings",
    calls: "Calls",
    sequences: "Sequences",
    email_templates: "Email Templates",
    quotes: "Proposals",
    contracts: "Contracts",
    invoices: "Invoices",
    payments: "Payments",
    bookkeeping: "Bookkeeping",
    subscriptions: "Subscriptions",
    pricing_plans: "Pricing Plans",
    emails: "Zodo Mail",
    chat: "Chats",
    notifications: "Notifications",
    files: "Files",
    folders: "Folders",
    sales_assistant: "Sales Assistant",
    email_generator: "Email Generator",
    lead_scoring: "Lead Scoring",
    deal_insights: "Deal Insights",
    users: "Users",
    employees: "Employees",
    roles: "Roles",
    reports: "Reports",
    analytics: "Analytics",
    forecast: "Forecast",
    website_analytics: "Website Analytics",
    settings: "Settings & Integrations",
    automation: "Automation",
    support: "Help Center & Support",
    audit: "Audit Logs",
    groups: "Organization Groups",
    "time-tracking": "Time Tracking",
    services: "Services",
    tenants: "Workspace Administration",
    "roof-estimator": "Roof Estimator",
};

const MODULE_ORDER = [
    "dashboard", "calendar", "tasks", "leads", "lead-sources", "forms", "tags",
    "clients", "contacts", "projects", "task_pipeline", "meetings", "calls", "sequences",
    "email_templates", "quotes", "contracts", "invoices", "payments", "bookkeeping",
    "subscriptions", "pricing_plans", "emails", "chat", "notifications", "files", "folders",
    "sales_assistant", "email_generator", "lead_scoring", "deal_insights", "users", "employees",
    "roles", "reports", "analytics", "forecast", "website_analytics", "settings", "automation",
    "support", "audit", "roof-estimator",
];

const ACTION_LABELS: Record<string, string> = {
    view: "View",
    create: "Create",
    update: "Edit / Update",
    delete: "Delete",
    assign: "Assign",
    convert: "Convert",
    import: "Import",
    export: "Export",
    download: "Download",
    send: "Send",
    "mark-paid": "Mark Paid",
    "manage-status": "Manage Status",
    "assign-permissions": "Assign Permissions",
    "manage-permissions": "Manage Permissions",
    "manage-integrations": "Manage Integrations",
    "manage-members": "Manage Members",
    "manage-subscription": "Manage Subscription",
    approve: "Approve",
    reject: "Reject",
    reconcile: "Reconcile",
    reports: "Reports",
    publish: "Publish",
    run: "Run",
    process: "Process",
    refund: "Refund",
    reimburse: "Reimburse",
    cancel: "Cancel",
    confirm: "Confirm",
    ship: "Ship",
    settings: "Settings",
    manage: "Manage",
    "analytics.view": "View Analytics",
    "submissions.view": "View Submissions",
};

const ACTION_ORDER = [
    "view", "analytics.view", "submissions.view", "create", "update", "delete", "assign",
    "convert", "import", "export", "download", "send", "mark-paid", "manage-status",
    "assign-permissions", "manage-permissions", "manage-integrations", "manage-members",
    "manage-subscription", "manage", "approve", "reject", "reconcile", "reports", "publish",
    "run", "process", "refund", "reimburse", "cancel", "confirm", "ship", "settings",
];

const ROLE_COLORS: Record<string, string> = {
    Owner: "hsl(var(--destructive))", Admin: "hsl(var(--warning))", Manager: "hsl(var(--primary))", Staff: "hsl(var(--success))", Viewer: "hsl(var(--muted-foreground))",
};

function getRowPermissions(row: PermissionMatrixRow, moduleGroups: Record<string, ApiPermission[]>): ApiPermission[] {
    return row.modules.flatMap((moduleName) => moduleGroups[moduleName] || []);
}

function getPrimaryModule(row: PermissionMatrixRow, moduleGroups: Record<string, ApiPermission[]>): string {
    return row.modules.find((moduleName) => Boolean(moduleGroups[moduleName])) || row.modules[0] || row.id;
}

function humanizePermissionValue(value: string): string {
    return value
        .split(/[._-]+/)
        .filter(Boolean)
        .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
        .join(" ");
}

function getActionLabel(action: string): string {
    return ACTION_LABELS[action] || humanizePermissionValue(action);
}

function hasProtectedPermissions(role?: ApiRole): boolean {
    return Boolean(role?.isSystemRole);
}

function getVisibleRows(moduleGroups: Record<string, ApiPermission[]>): PermissionMatrixRow[] {
    return Object.keys(moduleGroups)
        .filter((moduleName) => isPermissionModuleVisible(moduleName))
        .sort((left, right) => {
            const leftIndex = MODULE_ORDER.indexOf(left);
            const rightIndex = MODULE_ORDER.indexOf(right);
            if (leftIndex !== -1 || rightIndex !== -1) {
                if (leftIndex === -1) return 1;
                if (rightIndex === -1) return -1;
                return leftIndex - rightIndex;
            }
            return left.localeCompare(right);
        })
        .map((moduleName) => ({
            id: moduleName,
            label: MODULE_LABELS[moduleName] || humanizePermissionValue(moduleName),
            modules: [moduleName],
        }));
}

function getVisibleActions(permissions: ApiPermission[]): string[] {
    return Array.from(new Set(permissions.map((permission) => permission.action)))
        .sort((left, right) => {
            const leftIndex = ACTION_ORDER.indexOf(left);
            const rightIndex = ACTION_ORDER.indexOf(right);
            if (leftIndex !== -1 || rightIndex !== -1) {
                if (leftIndex === -1) return 1;
                if (rightIndex === -1) return -1;
                return leftIndex - rightIndex;
            }
            return left.localeCompare(right);
        });
}

function csvCell(value: unknown): string {
    let normalized = String(value ?? "");
    if (/^[=+\-@]/.test(normalized)) normalized = `'${normalized}`;
    return `"${normalized.replace(/"/g, '""')}"`;
}

function downloadBlob(blob: Blob, filename: string): void {
    const url = window.URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(url);
}

function getApiErrorMessage(error: unknown, fallback: string): string {
    const response = error && typeof error === "object" && "response" in error
        ? (error as { response?: { data?: { message?: unknown } } }).response
        : undefined;
    return typeof response?.data?.message === "string" ? response.data.message : fallback;
}

function sameIds(left: Iterable<string>, right: Iterable<string>): boolean {
    const leftSet = new Set(left);
    const rightSet = new Set(right);
    return leftSet.size === rightSet.size && [...leftSet].every((id) => rightSet.has(id));
}

type PermissionDraft = { roleId: string; permissionIds: string[] };
type MatrixDestination = { tab: RolesTab; roleId: string; openRoleForm?: boolean };

function isSystemBypass(role?: ApiRole): boolean {
    return Boolean(role?.isSystemRole && (role.name === "Owner" || role.name === "Admin"));
}

// ============================================
// MAIN COMPONENT
// ============================================

type PendingUserChange =
    | { kind: "role"; employeeId: string; roleId: string }
    | { kind: "status"; employeeId: string };

export default function RolesPage() {
    const { toast } = useToast();
    const { isMobile } = useIsMobile();
    const canCreateRoles = useCanPerformAction("roles", "create");
    const canDeleteRoles = useCanPerformAction("roles", "delete");
    const canAssignRolePermissions = useHasPermission("roles.assign-permissions");
    const canUpdateUsers = useCanPerformAction("users", "update");
    const canAssignUserRoles = canUpdateUsers && canAssignRolePermissions;
    const canManageUserStatus = useHasPermission("users.manage-status");
    const canViewAudit = useHasPermission("audit.view");
    const canExportAudit = useHasPermission("audit.export");
    const { permissions: actorPermissions } = usePermissionSnapshot();
    const actorEmployee = getStoredEmployee();
    const isSystemOwner = Boolean(actorEmployee?.role?.isSystemRole && actorEmployee.role.name === "Owner");
    const actorPermissionCodes = new Set(actorPermissions || []);
    const canGrantCode = (code: string) => isSystemOwner || actorPermissionCodes.has(code);
    const [activeTab, setActiveTab] = useState<RolesTab>("roles");
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [employeesError, setEmployeesError] = useState<string | null>(null);

    // Data from backend
    const [roles, setRoles] = useState<ApiRole[]>([]);
    const [allPermissions, setAllPermissions] = useState<ApiPermission[]>([]);
    const [employees, setEmployees] = useState<ApiEmployee[]>([]);
    const [auditLogs, setAuditLogs] = useState<ApiAuditLog[]>([]);

    // UI state
    const [showRoleForm, setShowRoleForm] = useState(false);
    const [newRoleName, setNewRoleName] = useState("");
    const [newRoleDesc, setNewRoleDesc] = useState("");
    const [matrixRole, setMatrixRole] = useState("");
    const [savingMatrix, setSavingMatrix] = useState(false);
    const [refreshingRole, setRefreshingRole] = useState(false);
    const [matrixError, setMatrixError] = useState<string | null>(null);
    const [saveNeedsRefresh, setSaveNeedsRefresh] = useState(false);
    const [confirmMatrixSave, setConfirmMatrixSave] = useState(false);
    const [pendingMatrixDestination, setPendingMatrixDestination] = useState<MatrixDestination | null>(null);
    const [moduleSearch, setModuleSearch] = useState("");
    const [roleToDelete, setRoleToDelete] = useState<ApiRole | null>(null);
    const [deletingRole, setDeletingRole] = useState(false);
    const [creatingRole, setCreatingRole] = useState(false);
    const [duplicatingRoleId, setDuplicatingRoleId] = useState<string | null>(null);
    // Role and status changes affect a live account, so they are confirmed first and locked while in flight.
    const [pendingUserChange, setPendingUserChange] = useState<PendingUserChange | null>(null);
    const [busyEmployeeId, setBusyEmployeeId] = useState<string | null>(null);
    const [userSearch, setUserSearch] = useState("");
    const [userRoleFilter, setUserRoleFilter] = useState("all");
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditError, setAuditError] = useState<string | null>(null);
    const [exportingAudit, setExportingAudit] = useState(false);

    const [permissionDraft, setPermissionDraft] = useState<PermissionDraft | null>(null);

    // ============================================
    // DATA FETCHING
    // ============================================

    // A background reload (after a row action) keeps the page on screen instead of swapping in the full-page spinner.
    const loadData = useCallback(async ({ background = false }: { background?: boolean } = {}) => {
        if (!background) {
            setLoading(true);
            setLoadError(null);
        }
        setEmployeesError(null);
        try {
            const [rolesData, permsData, employeeResult] = await Promise.all([
                fetchRoles(),
                fetchAllPermissions(),
                fetchEmployees().then((data) => ({ data, error: false })).catch(() => ({ data: [] as ApiEmployee[], error: true })),
            ]);
            setRoles(rolesData);
            setAllPermissions(permsData);
            setEmployees(employeeResult.data);
            if (employeeResult.error) setEmployeesError("User assignments could not be loaded. Try again.");
            setMatrixRole((current) => (
                current && rolesData.some((role) => role.id === current)
                    ? current
                    : rolesData[0]?.id || ""
            ));
        } catch (err) {
            console.error("Failed to load roles data:", err);
            if (background) {
                toast({ title: "Refresh Failed", description: "The latest roles could not be loaded. Showing the last loaded data.", variant: "destructive" });
            } else {
                setLoadError("Roles or the permission catalog could not be loaded. Try again.");
            }
        } finally {
            if (!background) setLoading(false);
        }
    }, [toast]);

    useEffect(() => { loadData(); }, [loadData]);

    const loadAuditData = useCallback(async () => {
        if (!canViewAudit) {
            setAuditLogs([]);
            setAuditError(null);
            return;
        }

        setAuditLoading(true);
        setAuditError(null);
        try {
            setAuditLogs(await fetchAccessAuditLogs());
        } catch (err) {
            console.error("Failed to load access audit logs:", err);
            setAuditError("Access history could not be loaded. Please try again.");
        } finally {
            setAuditLoading(false);
        }
    }, [canViewAudit]);

    useEffect(() => {
        if (activeTab === "audit") void loadAuditData();
    }, [activeTab, loadAuditData]);

    // ============================================
    // HANDLERS
    // ============================================

    const handleCreateRole = async () => {
        if (!canCreateRoles) {
            toast({ title: "Permission Required", description: "You do not have permission to create roles.", variant: "destructive" });
            return;
        }
        if (!newRoleName.trim()) {
            toast({ title: "Error", description: "Role name is required.", variant: "destructive" });
            return;
        }
        if (creatingRole) return;
        setCreatingRole(true);
        try {
            const dashboardViewPermission = allPermissions.find((permission) => (
                permission.module === "dashboard" && permission.action === "view"
            ));
            const permissionIds = canAssignRolePermissions && dashboardViewPermission && canGrantCode(dashboardViewPermission.code)
                ? [dashboardViewPermission.id]
                : undefined;
            const created = await createRole({
                name: newRoleName.trim(),
                description: newRoleDesc.trim() || undefined,
                permissionIds,
            });
            setRoles((current) => [...current, created].sort((left, right) => left.name.localeCompare(right.name)));
            setMatrixRole(created.id);
            setPermissionDraft(null);
            setActiveTab("permissions");
            setNewRoleName("");
            setNewRoleDesc("");
            setShowRoleForm(false);
            toast({ title: "Role Created", description: `"${created.name}" has been created. Review its permissions before assigning users.` });
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to create role."), variant: "destructive" });
        } finally {
            setCreatingRole(false);
        }
    };

    const handleDeleteRole = async (role: ApiRole) => {
        if (!canDeleteRoles) {
            toast({ title: "Permission Required", description: "You do not have permission to delete roles.", variant: "destructive" });
            return;
        }
        if (role.isSystemRole) {
            toast({ title: "Cannot Delete", description: "System roles cannot be deleted.", variant: "destructive" });
            return;
        }
        if (role.isDefault || role.employeesCount > 0) {
            toast({ title: "Cannot Delete", description: "Reassign users and choose another default role before deleting this role.", variant: "destructive" });
            return;
        }
        if (role.id === matrixRole && hasUnsavedChanges) {
            setRoleToDelete(null);
            toast({ title: "Unsaved Changes", description: "Save or discard this role's permission changes before deleting it.", variant: "destructive" });
            return;
        }
        setDeletingRole(true);
        try {
            await deleteRole(role.id);
            const remaining = roles.filter((item) => item.id !== role.id);
            setRoles(remaining);
            if (matrixRole === role.id) {
                setMatrixRole(remaining[0]?.id || "");
                setPermissionDraft(null);
            }
            setRoleToDelete(null);
            toast({ title: "Role Deleted", description: `"${role.name}" has been removed.` });
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to delete role."), variant: "destructive" });
        } finally {
            setDeletingRole(false);
        }
    };

    const handleDuplicateRole = async (role: ApiRole) => {
        if (!canCreateRoles || !canAssignRolePermissions || role.permissions.some((permission) => !catalogPermissionIds.has(permission.id) || !canGrantCode(permission.code))) {
            toast({ title: "Permission Required", description: "Copying a role requires role creation access and every permission in the copy to be available and grantable by you.", variant: "destructive" });
            return;
        }
        if (duplicatingRoleId) return;
        setDuplicatingRoleId(role.id);
        try {
            const permIds = (role.permissions || []).map((p) => p.id);
            const created = await createRole({ name: `${role.name} (Copy)`, description: role.description || undefined, permissionIds: permIds });
            setRoles((current) => [...current, created].sort((left, right) => left.name.localeCompare(right.name)));
            toast({ title: "Role Duplicated", description: `Copy of "${role.name}" created.` });
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to duplicate role."), variant: "destructive" });
        } finally {
            setDuplicatingRoleId(null);
        }
    };

    const handleTogglePermission = (permission: ApiPermission) => {
        if (!currentMatrixRole || matrixReadOnly || savingMatrix || saveNeedsRefresh) return;
        if (!selectedPermissionIds.has(permission.id) && !canGrantCode(permission.code)) return;
        setMatrixError(null);
        setPermissionDraft((current) => {
            const ids = new Set(current?.roleId === currentMatrixRole.id
                ? current.permissionIds
                : currentMatrixRole.permissions.map((permission) => permission.id));
            if (ids.has(permission.id)) ids.delete(permission.id);
            else ids.add(permission.id);
            return { roleId: currentMatrixRole.id, permissionIds: [...ids] };
        });
    };

    const handleSaveMatrix = async () => {
        if (!currentMatrixRole || matrixReadOnly || !hasUnsavedChanges || saveNeedsRefresh || savingMatrix) return;
        const roleId = currentMatrixRole.id;
        const requestedIds = [...selectedPermissionIds];
        setSavingMatrix(true);
        setMatrixError(null);
        try {
            const latestRole = await fetchRole(roleId);
            if (latestRole?.id !== roleId || !Array.isArray(latestRole.permissions)) {
                throw new Error("The role could not be verified before saving.");
            }
            if (latestRole.isSystemRole || !sameIds(savedPermissionIds, latestRole.permissions.map((permission) => permission.id))) {
                setRoles((current) => current.map((role) => role.id === roleId ? latestRole : role));
                setConfirmMatrixSave(false);
                setMatrixError("This role changed on the server. Review the updated saved permissions before retrying.");
                return;
            }
            const savedPermissions = await assignPermissionsToRole(roleId, requestedIds);
            if (!savedPermissions.every((permission) => permission?.id && permission?.code && permission?.name)) {
                throw new Error("The server returned an incomplete permission list.");
            }
            setRoles((current) => current.map((role) => role.id === roleId
                ? { ...role, permissions: savedPermissions.map(({ id, code, name }) => ({ id, code, name })) }
                : role));
            if (!sameIds(requestedIds, savedPermissions.map((permission) => permission.id))) {
                setMatrixError("The server saved a different permission set. Review the remaining changes before trying again.");
                setConfirmMatrixSave(false);
                return;
            }
            setPermissionDraft(null);
            setConfirmMatrixSave(false);
            toast({ title: "Permissions Saved", description: `${currentMatrixRole.name} now has the confirmed permission set.` });
        } catch (err) {
            setSaveNeedsRefresh(true);
            setMatrixError(`${getApiErrorMessage(err, "The save could not be confirmed.")} Refresh the saved role before retrying.`);
            setConfirmMatrixSave(false);
        } finally {
            setSavingMatrix(false);
        }
    };

    const handleRefreshRole = async () => {
        if (!currentMatrixRole) return;
        setRefreshingRole(true);
        try {
            const refreshed = await fetchRole(currentMatrixRole.id);
            if (refreshed?.id !== currentMatrixRole.id || !Array.isArray(refreshed.permissions)) throw new Error("Incomplete role response");
            setRoles((current) => current.map((role) => role.id === refreshed.id ? refreshed : role));
            setPermissionDraft((current) => current?.roleId === refreshed.id
                && sameIds(current.permissionIds, refreshed.permissions.map((permission) => permission.id))
                ? null : current);
            setSaveNeedsRefresh(false);
            setMatrixError(null);
        } catch (err) {
            setMatrixError(getApiErrorMessage(err, "The saved role could not be reloaded. Try again."));
        } finally {
            setRefreshingRole(false);
        }
    };

    const handleChangeUserRole = async (employeeId: string, roleId: string) => {
        if (!canAssignUserRoles) {
            toast({ title: "Permission Required", description: "You do not have permission to assign user roles.", variant: "destructive" });
            return;
        }
        const employee = employees.find((item) => item.id === employeeId);
        const currentRole = roles.find((role) => role.id === employee?.role?.id);
        const targetRole = roles.find((role) => role.id === roleId);
        if (!isSystemOwner && (isSystemBypass(currentRole) || isSystemBypass(targetRole))) {
            toast({ title: "Owner Access Required", description: "Only the workspace Owner can assign or change Owner and Admin accounts.", variant: "destructive" });
            return;
        }
        if (!employee?.user?.id) {
            toast({ title: "User Not Linked", description: "This employee does not have a linked user account.", variant: "destructive" });
            return;
        }
        if (busyEmployeeId) return;
        setBusyEmployeeId(employeeId);
        try {
            await updateUserRole(employee.user.id, roleId);
            toast({ title: "Role Updated", description: "User role has been changed." });
            await loadData({ background: true });
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to update role."), variant: "destructive" });
        } finally {
            setBusyEmployeeId(null);
        }
    };

    const handleToggleUserStatus = async (employeeId: string) => {
        if (!canManageUserStatus) {
            toast({ title: "Permission Required", description: "You do not have permission to manage user status.", variant: "destructive" });
            return;
        }
        const emp = employees.find((e) => e.id === employeeId);
        if (!emp) return;
        if (!isSystemOwner && isSystemBypass(roles.find((role) => role.id === emp.role?.id))) {
            toast({ title: "Owner Access Required", description: "Only the workspace Owner can change an Owner or Admin account.", variant: "destructive" });
            return;
        }
        if (!emp.user?.id) {
            toast({ title: "User Not Linked", description: "This employee does not have a linked user account.", variant: "destructive" });
            return;
        }
        if (busyEmployeeId) return;
        setBusyEmployeeId(employeeId);
        try {
            await updateUserStatus(emp.user.id, emp.isActive ? "SUSPENDED" : "ACTIVE");
            const action = emp.isActive ? "suspended" : "activated";
            toast({ title: `User ${action.charAt(0).toUpperCase() + action.slice(1)}`, description: `${emp.user?.firstName} ${emp.user?.lastName} has been ${action}.` });
            await loadData({ background: true });
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to update status."), variant: "destructive" });
        } finally {
            setBusyEmployeeId(null);
        }
    };

    const confirmPendingUserChange = async () => {
        const change = pendingUserChange;
        if (!change) return;
        if (change.kind === "role") await handleChangeUserRole(change.employeeId, change.roleId);
        else await handleToggleUserStatus(change.employeeId);
        setPendingUserChange(null);
    };

    const describePendingUserChange = (change: PendingUserChange | null) => {
        if (!change) return { title: "", body: "" };
        const emp = employees.find((item) => item.id === change.employeeId);
        const name = `${emp?.user?.firstName || ""} ${emp?.user?.lastName || ""}`.trim() || emp?.user?.email || "this user";
        if (change.kind === "role") {
            const roleName = roles.find((role) => role.id === change.roleId)?.name || "the selected role";
            return {
                title: `Change ${name}'s role?`,
                body: `${name} will move from ${emp?.role?.name || "no role"} to ${roleName}. Their access changes right away.`,
            };
        }
        return emp?.isActive
            ? { title: `Suspend ${name}?`, body: `${name} will be signed out and cannot sign in until the account is activated again.` }
            : { title: `Activate ${name}?`, body: `${name} will be able to sign in again with their current role.` };
    };

    const handleExportRoles = () => {
        const permissionLookup = new Map(allPermissions.map((permission) => [permission.code, permission]));
        const rows: unknown[][] = [[
            "Role", "Description", "System Role", "Default Role", "Assigned Users",
            "Permission Code", "Permission Name", "Module", "Action",
        ]];

        for (const role of roles) {
            const rolePermissions = role.permissions || [];
            if (rolePermissions.length === 0) {
                rows.push([
                    role.name, role.description || "", role.isSystemRole ? "Yes" : "No",
                    role.isDefault ? "Yes" : "No", role.employeesCount || 0, "", "", "", "",
                ]);
                continue;
            }

            for (const rolePermission of rolePermissions) {
                const permission = permissionLookup.get(rolePermission.code);
                rows.push([
                    role.name, role.description || "", role.isSystemRole ? "Yes" : "No",
                    role.isDefault ? "Yes" : "No", role.employeesCount || 0,
                    rolePermission.code, rolePermission.name,
                    permission ? (MODULE_LABELS[permission.module] || humanizePermissionValue(permission.module)) : "",
                    permission ? getActionLabel(permission.action) : "",
                ]);
            }
        }

        const csv = rows.map((row) => row.map(csvCell).join(",")).join("\n");
        downloadBlob(new Blob([csv], { type: "text/csv;charset=utf-8" }), `roles-permissions-${new Date().toISOString().slice(0, 10)}.csv`);
        toast({ title: "Export Complete", description: "Roles and permissions were downloaded as CSV." });
    };

    const handleExportAudit = async () => {
        if (!canExportAudit) {
            toast({ title: "Permission Required", description: "You do not have permission to export audit logs.", variant: "destructive" });
            return;
        }

        setExportingAudit(true);
        try {
            const blob = await exportAuditLogs();
            downloadBlob(blob, `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`);
            toast({ title: "Export Complete", description: "The workspace audit log was downloaded." });
        } catch (err) {
            console.error("Failed to export audit logs:", err);
            toast({ title: "Export Failed", description: "The audit log could not be exported.", variant: "destructive" });
        } finally {
            setExportingAudit(false);
        }
    };

    // ============================================
    // DERIVED DATA
    // ============================================

    const moduleGroups = groupByModule(allPermissions);
    const catalogPermissionIds = new Set(allPermissions.map((permission) => permission.id));
    const permissionRows = getVisibleRows(moduleGroups);
    const currentMatrixRole = roles.find((r) => r.id === matrixRole);
    const savedPermissionIds = new Set(currentMatrixRole?.permissions.map((permission) => permission.id) || []);
    const selectedPermissionIds = new Set(permissionDraft?.roleId === matrixRole
        ? permissionDraft.permissionIds
        : savedPermissionIds);
    const hasUnsavedChanges = Boolean(currentMatrixRole && !sameIds(savedPermissionIds, selectedPermissionIds));
    const addedPermissions = allPermissions.filter((permission) => selectedPermissionIds.has(permission.id) && !savedPermissionIds.has(permission.id));
    const removedPermissions = allPermissions.filter((permission) => savedPermissionIds.has(permission.id) && !selectedPermissionIds.has(permission.id));
    const getPermissionState = (permission: ApiPermission): "assigned" | "system" | "none" => {
        if (selectedPermissionIds.has(permission.id)) return "assigned";
        return isSystemBypass(currentMatrixRole) ? "system" : "none";
    };
    const visiblePermissions = allPermissions.filter((permission) => isPermissionModuleVisible(permission.module));
    const directVisibleCount = visiblePermissions.filter((permission) => selectedPermissionIds.has(permission.id)).length;
    const effectiveVisibleCount = visiblePermissions.filter((permission) => getPermissionState(permission) !== "none").length;
    const hiddenAssignedCount = [...selectedPermissionIds].filter((id) => !visiblePermissions.some((permission) => permission.id === id)).length;
    const filteredPermissionRows = permissionRows.filter((row) => `${row.label} ${row.id}`.toLowerCase().includes(moduleSearch.trim().toLowerCase()));
    const matrixPermissionsProtected = hasProtectedPermissions(currentMatrixRole);
    const matrixReadOnly = !canAssignRolePermissions || matrixPermissionsProtected;

    const navigateMatrix = (destination: MatrixDestination) => {
        if (savingMatrix || refreshingRole) return;
        if (saveNeedsRefresh) {
            setMatrixError("Refresh the saved role before leaving or making another change.");
            return;
        }
        if (destination.tab === activeTab && destination.roleId === matrixRole && !destination.openRoleForm) return;
        if (hasUnsavedChanges) {
            setConfirmMatrixSave(false);
            setPendingMatrixDestination(destination);
            return;
        }
        setPermissionDraft(null);
        setMatrixError(null);
        setSaveNeedsRefresh(false);
        setMatrixRole(destination.roleId);
        setActiveTab(destination.tab);
        if (destination.openRoleForm) setShowRoleForm(true);
    };

    const discardMatrixChanges = (destination?: MatrixDestination) => {
        if (saveNeedsRefresh) return;
        setPermissionDraft(null);
        setMatrixError(null);
        setSaveNeedsRefresh(false);
        setConfirmMatrixSave(false);
        setPendingMatrixDestination(null);
        if (destination) {
            setMatrixRole(destination.roleId);
            setActiveTab(destination.tab);
            if (destination.openRoleForm) setShowRoleForm(true);
        }
    };

    useEffect(() => {
        if (!hasUnsavedChanges) return;
        const warnBeforeLeave = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warnBeforeLeave);
        return () => window.removeEventListener("beforeunload", warnBeforeLeave);
    }, [hasUnsavedChanges]);

    // Top bar "New Role" / "Export" (shell dispatches these events). A ref keeps
    // the listeners pointed at the latest handlers without re-subscribing.
    const topBarActionsRef = useRef({ create: () => {}, exportRoles: () => {} });
    topBarActionsRef.current = {
        create: () => {
            if (!canCreateRoles) {
                toast({ title: "Access denied", description: "You do not have permission to create roles.", variant: "destructive" });
                return;
            }
            navigateMatrix({ tab: "roles", roleId: matrixRole, openRoleForm: true });
        },
        exportRoles: handleExportRoles,
    };
    useEffect(() => {
        const onCreate = () => topBarActionsRef.current.create();
        const onExport = () => topBarActionsRef.current.exportRoles();
        window.addEventListener("zodo:roles-create", onCreate);
        window.addEventListener("zodo:roles-export", onExport);
        return () => {
            window.removeEventListener("zodo:roles-create", onCreate);
            window.removeEventListener("zodo:roles-export", onExport);
        };
    }, []);

    const filteredEmployees = employees.filter((e) => {
        if (userRoleFilter !== "all" && e.role?.name !== userRoleFilter) return false;
        if (userSearch) {
            const q = userSearch.toLowerCase();
            const name = `${e.user?.firstName || ""} ${e.user?.lastName || ""}`.toLowerCase();
            const email = (e.user?.email || "").toLowerCase();
            if (!name.includes(q) && !email.includes(q)) return false;
        }
        return true;
    });

    // ============================================
    // RENDER
    // ============================================

    if (loading) {
        return (
            <TplPage rootClass="wtp-roles">
                <TplHead page="/roles" />
                <TplLoading label="Loading roles…" />
            </TplPage>
        );
    }

    if (loadError) {
        return (
            <TplPage rootClass="wtp-roles">
                <TplHead page="/roles" />
                <TplEmpty
                    icon="shield"
                    title="Roles unavailable"
                    body={loadError}
                    action={
                        <button type="button" onClick={() => void loadData()} className="btn accent">
                            <Icon name="refresh" size={16} /> Try again
                        </button>
                    }
                />
            </TplPage>
        );
    }

    return (
        <TplPage rootClass="wtp-roles">
            <TplHead page="/roles">
                <button type="button" onClick={handleExportRoles} className="btn outline" title="Download the current roles and permission catalog as CSV">
                    <Icon name="download" size={16} /> Export
                </button>
                <button
                    type="button"
                    onClick={() => navigateMatrix({ tab: "roles", roleId: matrixRole, openRoleForm: true })}
                    disabled={!canCreateRoles}
                    title={canCreateRoles ? "Create a custom role" : "Requires roles.create permission"}
                    className="btn accent"
                >
                    <Icon name="plus" size={16} stroke={2.2} /> New Role
                </button>
            </TplHead>

            <div className="toolbar">
                <Segmented
                    items={rolesTabs.map((tab) => ({ value: tab.id, label: tab.label }))}
                    value={activeTab}
                    onChange={(id: typeof activeTab) => navigateMatrix({ tab: id, roleId: matrixRole })}
                    label="Roles sections"
                />
            </div>

                    <div className="wtp-stack">

                        {/* ====================== ROLES ====================== */}
                        {activeTab === "roles" && (
                            <>
                                {/* Create Role Form */}
                                {showRoleForm && (
                                    <Card d={120}>
                                        <CardHead title="Create New Role" sub="Name the role, then configure it in Permission Matrix." />
                                        <form onSubmit={(event) => { event.preventDefault(); void handleCreateRole(); }}>
                                        <div className="wtp-form">
                                            <div>
                                                <label htmlFor="create-role-name" className="text-xs font-medium text-muted-foreground mb-1 block">Role Name <span className="text-destructive">*</span></label>
                                                <input id="create-role-name" className="input" placeholder="e.g. Account Executive" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} required aria-required="true" maxLength={100} />
                                            </div>
                                            <div>
                                                <label htmlFor="create-role-description" className="text-xs font-medium text-muted-foreground mb-1 block">Description</label>
                                                <input id="create-role-description" className="input" placeholder="Brief role description" value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} />
                                            </div>
                                        </div>
                                        <div className="flex gap-2 mt-4">
                                            <button type="submit" disabled={!canCreateRoles || creatingRole || !newRoleName.trim()} title={!newRoleName.trim() ? "Enter a role name first" : undefined} className="btn accent">
                                                {creatingRole ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} {creatingRole ? "Creating…" : "Create Role"}
                                            </button>
                                            <button type="button" onClick={() => setShowRoleForm(false)} disabled={creatingRole} className="btn outline">
                                                Cancel
                                            </button>
                                        </div>
                                        </form>
                                        <p className="mt-3 flex items-center gap-1.5 text-[10px] text-muted-foreground">
                                            <Info size={11} />
                                            {canAssignRolePermissions && allPermissions.some((permission) => permission.module === "dashboard" && permission.action === "view" && canGrantCode(permission.code))
                                                ? "New roles start with dashboard access; configure the rest in Permission Matrix."
                                                : "New roles start without access until an authorized administrator configures them."}
                                        </p>
                                    </Card>
                                )}

                                {/* Role Cards (template company card) */}
                                <div className="co-grid">
                                    {roles.map((role, index) => {
                                        const permCount = (role.permissions || []).filter((permission) => catalogPermissionIds.has(permission.id)).length;
                                        const outsideCatalogCount = (role.permissions || []).length - permCount;
                                        const maxPerms = allPermissions.length;
                                        const color = ROLE_COLORS[role.name] || "var(--accent)";
                                        const usersCount = role.employeesCount || 0;
                                        const canDuplicate = canCreateRoles && canAssignRolePermissions && role.permissions.every((permission) => catalogPermissionIds.has(permission.id) && canGrantCode(permission.code));
                                        return (
                                            <Card key={role.id} as="article" className="co-card" d={200 + index * 50} style={{ "--i": index, "--lc": color }}>
                                                <span className="co-band" aria-hidden="true" />
                                                <div className="co-top rv" style={{ "--i": 0 }}>
                                                    <span className="logo" style={{ width: 46, height: 46, "--lc": color }}><Icon name="crown" size={20} /></span>
                                                    <div className="co-name">
                                                        <h4>{role.name}</h4>
                                                        <small>{role.description || "No description"}</small>
                                                    </div>
                                                    <Ring value={maxPerms > 0 ? permCount / maxPerms : 0} size={50} stroke={5} color={color} delay={index * 50}>
                                                        <b className="co-health">{permCount}</b>
                                                    </Ring>
                                                </div>
                                                <div className="wtp-row rv" style={{ "--i": 1 }}>
                                                    {role.isSystemRole && <Chip tone="accent" title="Built-in roles are read-only">System</Chip>}
                                                    {role.isDefault && <Chip tone="muted">Default</Chip>}
                                                    {role.isSystemRole && <span className="wtp-muted"><Icon name="lock" size={12} /> Built-in role; permissions and deletion are read-only.</span>}
                                                </div>
                                                <dl className="co-stats co-stats-3 rv" style={{ "--i": 2 }}>
                                                    <div title={`${permCount} of ${maxPerms} permissions in the current catalog`}><dt>Access</dt><dd>{maxPerms > 0 ? Math.round((permCount / maxPerms) * 100) : 0}%</dd></div>
                                                    <div title={`${usersCount} user${usersCount !== 1 ? "s" : ""} assigned`}><dt>Users</dt><dd>{usersCount}</dd></div>
                                                    <div><dt>Created</dt><dd>{new Date(role.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}</dd></div>
                                                </dl>
                                                {outsideCatalogCount > 0 && <p className="wtp-muted rv" style={{ "--i": 3, margin: 0 }}>{outsideCatalogCount} assignments outside the current catalog</p>}
                                                <div className="co-foot rv wtp-row" style={{ "--i": 4 }}>
                                                    <button type="button" onClick={() => navigateMatrix({ tab: "permissions", roleId: role.id })} className="btn sm accent">
                                                        <Icon name="lock" size={13} /> {hasProtectedPermissions(role) || !canAssignRolePermissions ? "View Access" : "Permissions"}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDuplicateRole(role)}
                                                        disabled={!canDuplicate || Boolean(duplicatingRoleId)}
                                                        title={canDuplicate ? "Duplicate this role and its permissions" : "Copy requires available permissions you hold"}
                                                        className="btn sm outline"
                                                    >
                                                        <Icon name="copy" size={13} /> Duplicate
                                                    </button>
                                                    <span className="grow" />
                                                    {/* System roles say they are read-only above; only custom roles get Delete. */}
                                                    {role.isSystemRole ? null : (
                                                        <button
                                                            type="button"
                                                            onClick={() => setRoleToDelete(role)}
                                                            disabled={!canDeleteRoles || role.isDefault || usersCount > 0}
                                                            title={!canDeleteRoles ? "Requires roles.delete permission" : role.isDefault ? "Choose another default role before deleting" : usersCount > 0 ? "Reassign this role's users before deleting" : "Delete this custom role"}
                                                            className="btn sm danger"
                                                        >
                                                            <Icon name="trash" size={13} /> Delete
                                                        </button>
                                                    )}
                                                </div>
                                            </Card>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        {/* ====================== PERMISSION MATRIX ====================== */}
                        {activeTab === "permissions" && (
                            <>
                                <div className="flex flex-col gap-4 border-b border-border pb-4 md:flex-row md:items-end md:justify-between">
                                    <div>
                                        <h2 className="font-semibold text-foreground">Role Permissions</h2>
                                        <p className="mt-1 text-xs text-muted-foreground">Direct assignments from the workspace permission catalog</p>
                                    </div>
                                    <div className="w-full md:w-72">
                                        <label htmlFor="matrix-role" className="mb-1 block text-xs font-medium text-muted-foreground">Selected role</label>
                                        <select id="matrix-role" className="h-10 w-full rounded-card border border-border bg-card px-3 text-sm font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20" value={matrixRole} disabled={savingMatrix || refreshingRole} onChange={(event) => navigateMatrix({ tab: "permissions", roleId: event.target.value })}>
                                            {roles.map((role) => <option key={role.id} value={role.id}>{role.name}{role.isSystemRole ? " (System)" : ""}</option>)}
                                        </select>
                                    </div>
                                </div>

                                {roles.length === 0 && <p className="py-10 text-center text-sm text-muted-foreground">No roles are available in this workspace.</p>}

                                {currentMatrixRole && (
                                    <>
                                        <div className="flex flex-col gap-2 border-b border-border bg-card px-4 py-4 sm:px-5">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h3 className="text-sm font-semibold text-foreground">{currentMatrixRole.name}</h3>
                                                {currentMatrixRole.isSystemRole && <span className="rounded bg-info/10 px-1.5 py-0.5 text-[10px] font-semibold text-info">System</span>}
                                                {currentMatrixRole.isDefault && <span className="rounded bg-subtle px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">Default</span>}
                                            </div>
                                            {currentMatrixRole.description && <p className="text-xs text-muted-foreground">{currentMatrixRole.description}</p>}
                                            <p className="text-xs text-muted-foreground">
                                                {currentMatrixRole.employeesCount} assigned users · {directVisibleCount} directly assigned · {effectiveVisibleCount} effective in {permissionRows.length} visible modules
                                            </p>
                                            {hiddenAssignedCount > 0 && <p className="text-xs text-muted-foreground">{hiddenAssignedCount} additional assigned permissions are outside the visible module list and will be preserved on save.</p>}
                                            {isSystemBypass(currentMatrixRole) && <p className="text-xs text-warning">This system role passes backend permission checks even where no direct assignment appears. Other role-specific checks may still apply.</p>}
                                            {matrixReadOnly && <p className="flex items-center gap-1.5 text-xs text-warning"><Lock size={13} />{matrixPermissionsProtected ? "System role assignments are managed by the backend and cannot be edited." : "Editing requires Assign Permissions access."}</p>}
                                        </div>

                                        <div className="sticky top-0 z-20 flex flex-col gap-3 border-b border-border bg-card px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
                                            <div role="status" aria-live="polite" className={cn("text-xs font-medium", hasUnsavedChanges ? "text-warning" : "text-muted-foreground")}>
                                                {savingMatrix ? "Saving permission changes…" : hasUnsavedChanges ? (
                                                    <>{addedPermissions.length} grants and {removedPermissions.length} revocations not saved</>
                                                ) : "No unsaved changes"}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {hasUnsavedChanges && <button onClick={() => discardMatrixChanges()} disabled={savingMatrix || saveNeedsRefresh} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-background disabled:opacity-50"><RotateCcw size={13} /> Discard Changes</button>}
                                                {saveNeedsRefresh && <button onClick={() => void handleRefreshRole()} disabled={refreshingRole} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-background disabled:opacity-50">{refreshingRole ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Refresh Saved Role</button>}
                                                <button onClick={() => setConfirmMatrixSave(true)} disabled={!hasUnsavedChanges || matrixReadOnly || savingMatrix || saveNeedsRefresh} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-brand-active disabled:cursor-not-allowed disabled:opacity-50"><Check size={14} /> Review & Save</button>
                                            </div>
                                        </div>

                                        {matrixError && <div role="alert" className="flex items-start gap-2 border-b border-destructive/20 bg-destructive/10 px-4 py-3 text-xs text-destructive sm:px-5"><Info size={14} className="shrink-0" /><span>{matrixError}</span></div>}

                                        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-end sm:justify-between">
                                            <div className="w-full sm:max-w-xs">
                                                <label htmlFor="module-search" className="mb-1 block text-xs font-medium text-muted-foreground">Find module</label>
                                                <div className="relative">
                                                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                                    <input id="module-search" value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)} placeholder="Search modules" className="h-9 w-full rounded-card border border-border bg-card pl-9 pr-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20" />
                                                </div>
                                            </div>
                                            <p className="text-xs leading-5 text-muted-foreground">Directly assigned · System access · Not granted</p>
                                        </div>

                                        <div className="card wtp-flush">
                                            {filteredPermissionRows.length === 0 ? (
                                                <p className="px-4 py-8 text-center text-sm text-muted-foreground">{permissionRows.length === 0 ? "No permissions are available in the catalog." : "No modules match your search."}</p>
                                            ) : filteredPermissionRows.map((row) => {
                                                const rowPermissions = getRowPermissions(row, moduleGroups);
                                                const orderedPermissions = getVisibleActions(rowPermissions).flatMap((action) => rowPermissions.filter((permission) => permission.action === action));
                                                const moduleAssignedCount = rowPermissions.filter((permission) => selectedPermissionIds.has(permission.id)).length;
                                                const primaryModule = getPrimaryModule(row, moduleGroups);
                                                return (
                                                    <div key={row.id} className="grid gap-3 border-b border-border p-4 last:border-b-0 lg:grid-cols-[minmax(12rem,15rem)_minmax(0,1fr)] lg:gap-5">
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: MODULE_COLORS[primaryModule] || "hsl(var(--muted-foreground))" }} />
                                                                <h4 className="min-w-0 break-words text-sm font-semibold text-foreground">{row.label}</h4>
                                                            </div>
                                                            <p className="mt-1 pl-4 text-xs text-muted-foreground">{moduleAssignedCount} of {rowPermissions.length} directly assigned</p>
                                                        </div>
                                                        <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
                                                            {orderedPermissions.map((permission) => {
                                                                const state = getPermissionState(permission);
                                                                const directlyAssigned = selectedPermissionIds.has(permission.id);
                                                                const grantAllowed = canGrantCode(permission.code);
                                                                const pendingGrant = directlyAssigned && !savedPermissionIds.has(permission.id);
                                                                const pendingRevoke = !directlyAssigned && savedPermissionIds.has(permission.id);
                                                                const stateLabel = pendingGrant ? "Pending grant" : pendingRevoke ? "Pending revoke"
                                                                    : state === "assigned" ? "Directly assigned"
                                                                    : state === "system" ? "System access"
                                                                    : grantAllowed ? "Not granted" : "Cannot grant from your access";
                                                                return (
                                                                    <div key={permission.id} className="min-w-0">
                                                                        <button
                                                                            type="button"
                                                                            disabled={matrixReadOnly || savingMatrix || saveNeedsRefresh || (!directlyAssigned && !grantAllowed)}
                                                                            onClick={() => handleTogglePermission(permission)}
                                                                            aria-pressed={directlyAssigned}
                                                                            aria-label={(directlyAssigned ? "Revoke direct " : "Grant direct ") + getActionLabel(permission.action) + " for " + row.label}
                                                                            title={!directlyAssigned && !grantAllowed ? "You can only grant permissions you hold" : permission.description || permission.name}
                                                                            className={cn(
                                                                                "flex min-h-10 w-full min-w-0 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
                                                                                directlyAssigned ? "border-primary bg-info/10 text-info" : state === "system" ? "border-warning/40 bg-warning/10 text-warning" : "border-border bg-card text-muted-foreground",
                                                                                !matrixReadOnly && !saveNeedsRefresh && "hover:border-primary",
                                                                                (matrixReadOnly || savingMatrix || saveNeedsRefresh || (!directlyAssigned && !grantAllowed)) && "cursor-not-allowed opacity-75"
                                                                            )}
                                                                        >
                                                                            {directlyAssigned || state === "system" ? <Check size={14} className="shrink-0" /> : <Plus size={14} className="shrink-0" />}
                                                                            <span className="min-w-0 break-words">{getActionLabel(permission.action)}</span>
                                                                        </button>
                                                                        <p className={cn("mt-1 min-h-4 break-words text-[10px] leading-4", pendingGrant || pendingRevoke ? "font-semibold text-warning" : "text-muted-foreground")}>{stateLabel}</p>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <p className="pb-2 text-xs text-muted-foreground">{directVisibleCount} of {visiblePermissions.length} visible permissions directly assigned. Saving replaces the role's full assignment set, including permissions outside this list.</p>
                                    </>
                                )}
                            </>
                        )}

                        {/* ====================== USER ASSIGNMENTS ====================== */}
                        {activeTab === "users" && (
                            <>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h3 className="font-semibold text-foreground">User Assignments</h3>
                                        <p className="text-xs text-muted-foreground mt-0.5">Manage role assignments and user access</p>
                                    </div>
                                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                                        <div className="relative w-full sm:w-auto">
                                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                            <input className="h-9 w-full pl-9 pr-3 rounded-lg border border-border bg-background text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 sm:w-52" placeholder="Search users…" aria-label="Search users" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} />
                                        </div>
                                        <select className="h-9 w-full px-3 rounded-lg border border-border bg-background text-xs text-muted-foreground focus:outline-none sm:w-auto" value={userRoleFilter} onChange={(e) => setUserRoleFilter(e.target.value)} aria-label="Filter by role">
                                            <option value="all">All Roles</option>
                                            {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                                        </select>
                                    </div>
                                </div>

                                {(!canAssignUserRoles || !canManageUserStatus) && (
                                    <div className="flex items-start gap-2 rounded-lg border border-warning/20 bg-warning/5 px-4 py-3 text-xs text-warning">
                                        <Info size={14} className="mt-0.5 shrink-0" />
                                        <span>
                                            {!canAssignUserRoles && !canManageUserStatus
                                                ? "User access is read-only. Role assignment requires Users Edit and Assign Permissions access, and activation or suspension requires Manage User Status access."
                                                : !canAssignUserRoles
                                                    ? "Role assignments are read-only because Users Edit and Assign Permissions access are both required."
                                                    : "User status is read-only because you do not have Manage User Status access."}
                                        </span>
                                    </div>
                                )}
                                {!isSystemOwner && <p className="text-xs text-muted-foreground">Only the workspace Owner can assign or modify Owner and Admin accounts.</p>}

                                {employeesError && (
                                    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-destructive/20 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                                        <span>{employeesError}</span>
                                        <button onClick={() => void loadData()} className="inline-flex items-center gap-1.5 font-semibold"><RotateCcw size={13} /> Try Again</button>
                                    </div>
                                )}

                                <div className="card wtp-flush">
                                    {isMobile ? (
                                        <div className="space-y-3 p-4">
                                            {filteredEmployees.map((emp) => {
                                                const initials = `${(emp.user?.firstName || "?")[0]}${(emp.user?.lastName || "?")[0]}`.toUpperCase();
                                                const status = emp.isActive ? "active" : "suspended";
                                                const ownerOnlyAccount = !isSystemOwner && isSystemBypass(roles.find((role) => role.id === emp.role?.id));
                                                return (
                                                    <div key={emp.id} className="rounded-2xl border border-border p-4">
                                                        <div className="flex items-start justify-between gap-3">
                                                            <div className="flex items-center gap-3">
                                                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-[10px] font-bold text-primary">{initials}</div>
                                                                <div>
                                                                    <p className="font-medium text-foreground">{emp.user?.firstName} {emp.user?.lastName}</p>
                                                                    <p className="text-xs text-muted-foreground">{emp.user?.email}</p>
                                                                </div>
                                                            </div>
                                                            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-xs font-semibold",
                                                                status === "active" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
                                                            )}>
                                                                {status === "active" ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                                                                {status.charAt(0).toUpperCase() + status.slice(1)}
                                                            </span>
                                                        </div>
                                                        <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                                                            <div className="rounded-xl bg-background p-3">
                                                                <p className="text-muted-foreground">Department</p>
                                                                <p className="mt-1 font-medium text-foreground">{emp.department || emp.position || "—"}</p>
                                                            </div>
                                                            <div className="rounded-xl bg-background p-3">
                                                                <p className="text-muted-foreground">Last Login</p>
                                                                <p className="mt-1 font-medium text-foreground">{emp.user?.lastLoginAt ? new Date(emp.user.lastLoginAt).toLocaleDateString() : "Never"}</p>
                                                            </div>
                                                        </div>
                                                        <div className="mt-3 space-y-2">
                                                            <select
                                                                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                                                value={emp.role?.id || ""}
                                                                aria-label={`Role for ${emp.user?.firstName || ""} ${emp.user?.lastName || ""}`.trim()}
                                                                disabled={!canAssignUserRoles || !emp.user?.id || ownerOnlyAccount || busyEmployeeId === emp.id}
                                                                title={ownerOnlyAccount ? "Only the Owner can change this account" : canAssignUserRoles ? "Assign a role to this user" : "Requires users.update and roles.assign-permissions permissions"}
                                                                onChange={(e) => { if (e.target.value) setPendingUserChange({ kind: "role", employeeId: emp.id, roleId: e.target.value }); }}
                                                            >
                                                                {!emp.role?.id && <option value="" disabled>No role assigned</option>}
                                                                {roles.map((r) => <option key={r.id} value={r.id} disabled={!isSystemOwner && isSystemBypass(r)}>{r.name}</option>)}
                                                            </select>
                                                            <button type="button" disabled={!canManageUserStatus || !emp.user?.id || ownerOnlyAccount || busyEmployeeId === emp.id} title={ownerOnlyAccount ? "Only the Owner can change this account" : canManageUserStatus ? `${emp.isActive ? "Suspend" : "Activate"} this user account` : "Requires users.manage-status permission"} onClick={() => setPendingUserChange({ kind: "status", employeeId: emp.id })} className={cn("w-full rounded-xl px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
                                                                emp.isActive ? "text-destructive border border-destructive/20 hover:bg-destructive/5" : "text-success border border-success/20 hover:bg-success/5"
                                                            )}>
                                                                {busyEmployeeId === emp.id ? "Saving…" : emp.isActive ? "Suspend" : "Activate"}
                                                            </button>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                    <div className="responsive-table overflow-x-auto">
                                        <table className="w-full text-xs">
                                            <thead>
                                                <tr className="bg-background border-b border-border">
                                                    <th className="text-left py-3 px-4 text-muted-foreground font-medium">User</th>
                                                    <th className="text-left py-3 px-4 text-muted-foreground font-medium">Department</th>
                                                    <th className="text-center py-3 px-4 text-muted-foreground font-medium">Role</th>
                                                    <th className="text-center py-3 px-4 text-muted-foreground font-medium">Status</th>
                                                    <th className="text-left py-3 px-4 text-muted-foreground font-medium">Last Login</th>
                                                    <th className="text-center py-3 px-4 text-muted-foreground font-medium">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredEmployees.map((emp) => {
                                                    const initials = `${(emp.user?.firstName || "?")[0]}${(emp.user?.lastName || "?")[0]}`.toUpperCase();
                                                    const status = emp.isActive ? "active" : "suspended";
                                                    const ownerOnlyAccount = !isSystemOwner && isSystemBypass(roles.find((role) => role.id === emp.role?.id));
                                                    return (
                                                        <tr key={emp.id} className="border-b border-border hover:bg-background">
                                                            <td className="py-3 px-4">
                                                                <div className="flex items-center gap-2">
                                                                    <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center text-[10px] font-bold text-primary">{initials}</div>
                                                                    <div>
                                                                        <p className="font-medium text-foreground">{emp.user?.firstName} {emp.user?.lastName}</p>
                                                                        <p className="text-xs text-muted-foreground">{emp.user?.email}</p>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                            <td className="py-3 px-4 text-muted-foreground">{emp.department || emp.position || "—"}</td>
                                                            <td className="py-3 px-4 text-center">
                                                                <select
                                                                    className="h-8 px-2 rounded border border-border bg-background text-xs text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                                                    value={emp.role?.id || ""}
                                                                    aria-label={`Role for ${emp.user?.firstName || ""} ${emp.user?.lastName || ""}`.trim()}
                                                                    disabled={!canAssignUserRoles || !emp.user?.id || ownerOnlyAccount || busyEmployeeId === emp.id}
                                                                    title={ownerOnlyAccount ? "Only the Owner can change this account" : canAssignUserRoles ? "Assign a role to this user" : "Requires users.update and roles.assign-permissions permissions"}
                                                                    onChange={(e) => { if (e.target.value) setPendingUserChange({ kind: "role", employeeId: emp.id, roleId: e.target.value }); }}
                                                                >
                                                                    {!emp.role?.id && <option value="" disabled>No role assigned</option>}
                                                                    {roles.map((r) => <option key={r.id} value={r.id} disabled={!isSystemOwner && isSystemBypass(r)}>{r.name}</option>)}
                                                                </select>
                                                            </td>
                                                            <td className="py-3 px-4 text-center">
                                                                <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold",
                                                                    status === "active" ? "bg-success/10 text-success" : "bg-destructive/10 text-destructive"
                                                                )}>
                                                                    {status === "active" ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                                                                    {status.charAt(0).toUpperCase() + status.slice(1)}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-4 text-muted-foreground">
                                                                {emp.user?.lastLoginAt ? new Date(emp.user.lastLoginAt).toLocaleDateString() : "Never"}
                                                            </td>
                                                            <td className="py-3 px-4 text-center">
                                                                <button type="button" disabled={!canManageUserStatus || !emp.user?.id || ownerOnlyAccount || busyEmployeeId === emp.id} title={ownerOnlyAccount ? "Only the Owner can change this account" : canManageUserStatus ? `${emp.isActive ? "Suspend" : "Activate"} this user account` : "Requires users.manage-status permission"} onClick={() => setPendingUserChange({ kind: "status", employeeId: emp.id })} className={cn("px-2.5 py-1 rounded-lg text-xs font-medium disabled:cursor-not-allowed disabled:opacity-50",
                                                                    emp.isActive ? "text-destructive border border-destructive/20 hover:bg-destructive/5" : "text-success border border-success/20 hover:bg-success/5"
                                                                )}>
                                                                    {busyEmployeeId === emp.id ? "Saving…" : emp.isActive ? "Suspend" : "Activate"}
                                                                </button>
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                    )}
                                    {!employeesError && filteredEmployees.length === 0 && (
                                        <p className="text-center text-sm text-muted-foreground py-8">No users match your search criteria.</p>
                                    )}
                                </div>
                            </>
                        )}

                        {/* ====================== AUDIT LOG ====================== */}
                        {activeTab === "audit" && (
                            <>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h3 className="font-semibold text-foreground">Permission Audit Log</h3>
                                        <p className="text-xs text-muted-foreground mt-0.5">Recent role, permission, employee, and user-access events</p>
                                    </div>
                                    <button
                                        onClick={handleExportAudit}
                                        disabled={!canExportAudit || exportingAudit}
                                        title={canExportAudit ? "Download the complete workspace audit log" : "Requires audit.export permission"}
                                        className="btn outline"
                                    >
                                        {exportingAudit ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export Workspace Audit
                                    </button>
                                </div>

                                {!canViewAudit ? (
                                    <div className="card wtp-center">
                                        <Lock size={32} className="mx-auto text-muted-foreground mb-3" />
                                        <h4 className="text-sm font-semibold text-foreground mb-1">Audit access required</h4>
                                        <p className="text-xs text-muted-foreground">You need the Audit View permission to review access history.</p>
                                    </div>
                                ) : auditLoading ? (
                                    <div className="card wtp-center wtp-row" style={{ justifyContent: "center" }}>
                                        <Loader2 size={18} className="animate-spin" /> Loading access history…
                                    </div>
                                ) : auditError ? (
                                    <div className="card wtp-center">
                                        <Info size={32} className="mx-auto text-destructive mb-3" />
                                        <h4 className="text-sm font-semibold text-foreground mb-1">Audit log unavailable</h4>
                                        <p className="mb-4 text-xs text-muted-foreground">{auditError}</p>
                                        <button onClick={() => void loadAuditData()} className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground hover:bg-brand-active">Try Again</button>
                                    </div>
                                ) : auditLogs.length === 0 ? (
                                    <div className="card wtp-center">
                                        <Clock size={32} className="mx-auto text-muted-foreground mb-3" />
                                        <h4 className="text-sm font-semibold text-foreground mb-1">No access events recorded</h4>
                                        <p className="text-xs text-muted-foreground">Role and user-access events will appear here when the backend records them.</p>
                                    </div>
                                ) : isMobile ? (
                                    <div className="space-y-3">
                                        {auditLogs.map((log) => {
                                            const actor = log.user ? `${log.user.firstName} ${log.user.lastName}`.trim() || log.user.email : "System";
                                            return (
                                                <div key={log.id} className="card wtp-card-sm">
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0">
                                                            <p className="truncate text-sm font-medium text-foreground">{log.description}</p>
                                                            <p className="mt-1 text-xs text-muted-foreground">{actor}</p>
                                                        </div>
                                                        <span className="shrink-0 rounded-full bg-primary/10 px-2 py-1 text-[10px] font-semibold text-primary">
                                                            {humanizePermissionValue(log.action)}
                                                        </span>
                                                    </div>
                                                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3 text-[10px] text-muted-foreground">
                                                        <span>{MODULE_LABELS[log.module] || humanizePermissionValue(log.module)}</span>
                                                        <span>{new Date(log.createdAt).toLocaleString()}</span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="card wtp-table-card">
                                        <div className="table-wrap"><table className="table">
                                            <thead>
                                                <tr>
                                                    <th>Time</th>
                                                    <th>Actor</th>
                                                    <th>Action</th>
                                                    <th>Area</th>
                                                    <th>Details</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {auditLogs.map((log) => {
                                                    const actor = log.user ? `${log.user.firstName} ${log.user.lastName}`.trim() || log.user.email : "System";
                                                    return (
                                                        <tr key={log.id}>
                                                            <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{new Date(log.createdAt).toLocaleString()}</td>
                                                            <td className="px-4 py-3">
                                                                <p className="font-medium text-foreground">{actor}</p>
                                                                {log.user?.email && <p className="text-[10px] text-muted-foreground">{log.user.email}</p>}
                                                            </td>
                                                            <td className="px-4 py-3">
                                                                <Chip tone="accent">{humanizePermissionValue(log.action)}</Chip>
                                                            </td>
                                                            <td className="px-4 py-3 text-muted-foreground">{MODULE_LABELS[log.module] || humanizePermissionValue(log.module)}</td>
                                                            <td className="max-w-sm px-4 py-3 text-muted-foreground">{log.description}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table></div>
                                    </div>
                                )}
                            </>
                        )}

                    </div>

            <AlertDialog open={Boolean(pendingMatrixDestination)} onOpenChange={(open) => { if (!open) setPendingMatrixDestination(null); }}>
                <AlertDialogContent className="mx-4 w-[calc(100%-2rem)] rounded-md sm:mx-0">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Discard permission changes?</AlertDialogTitle>
                        <AlertDialogDescription>
                            {currentMatrixRole?.name} has {addedPermissions.length} unsaved grants and {removedPermissions.length} unsaved revocations. Leaving this role will discard them.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Keep Editing</AlertDialogCancel>
                        <AlertDialogAction onClick={() => discardMatrixChanges(pendingMatrixDestination || undefined)} className="bg-destructive text-destructive-foreground hover:bg-destructive">Discard & Continue</AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={confirmMatrixSave} onOpenChange={(open) => { if (!savingMatrix) setConfirmMatrixSave(open); }}>
                <AlertDialogContent className="mx-4 w-[calc(100%-2rem)] rounded-md sm:mx-0">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Save {currentMatrixRole?.name} permissions?</AlertDialogTitle>
                        <AlertDialogDescription>
                            This replaces the role's direct permission assignments. {currentMatrixRole?.employeesCount || 0} assigned users may be affected.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <div className="max-h-52 space-y-1 overflow-y-auto border-y border-border py-3 text-xs">
                        {addedPermissions.map((permission) => <p key={permission.id} className="text-info">+ Grant {MODULE_LABELS[permission.module] || humanizePermissionValue(permission.module)} · {getActionLabel(permission.action)}</p>)}
                        {removedPermissions.map((permission) => <p key={permission.id} className="text-destructive">− Revoke {MODULE_LABELS[permission.module] || humanizePermissionValue(permission.module)} · {getActionLabel(permission.action)}</p>)}
                    </div>
                    {hiddenAssignedCount > 0 && <p className="text-xs text-muted-foreground">{hiddenAssignedCount} assignments outside the visible module list will be preserved.</p>}
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={savingMatrix}>Cancel</AlertDialogCancel>
                        <button onClick={() => void handleSaveMatrix()} disabled={savingMatrix} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-brand-active disabled:opacity-50">
                            {savingMatrix ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Confirm Save
                        </button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={Boolean(pendingUserChange)} onOpenChange={(open) => { if (!open && !busyEmployeeId) setPendingUserChange(null); }}>
                <AlertDialogContent className="mx-4 w-[calc(100%-2rem)] rounded-md sm:mx-0">
                    <AlertDialogHeader>
                        <AlertDialogTitle>{describePendingUserChange(pendingUserChange).title}</AlertDialogTitle>
                        <AlertDialogDescription>{describePendingUserChange(pendingUserChange).body}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={Boolean(busyEmployeeId)}>Cancel</AlertDialogCancel>
                        <button
                            type="button"
                            onClick={() => void confirmPendingUserChange()}
                            disabled={Boolean(busyEmployeeId)}
                            className={cn(
                                "inline-flex h-10 items-center justify-center gap-2 rounded-md px-4 text-sm font-medium disabled:opacity-50",
                                pendingUserChange?.kind === "status" && employees.find((item) => item.id === pendingUserChange.employeeId)?.isActive
                                    ? "bg-destructive text-destructive-foreground hover:bg-destructive"
                                    : "bg-primary text-primary-foreground hover:bg-brand-active",
                            )}
                        >
                            {busyEmployeeId ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Confirm
                        </button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>

            <AlertDialog open={Boolean(roleToDelete)} onOpenChange={(open) => { if (!open && !deletingRole) setRoleToDelete(null); }}>
                <AlertDialogContent className="mx-4 w-[calc(100%-2rem)] rounded-md sm:mx-0">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Delete {roleToDelete?.name}?</AlertDialogTitle>
                        <AlertDialogDescription>This custom role will be removed. This action cannot be undone.</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deletingRole}>Cancel</AlertDialogCancel>
                        <button onClick={() => { if (roleToDelete) void handleDeleteRole(roleToDelete); }} disabled={deletingRole} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-destructive px-4 text-sm font-medium text-destructive-foreground hover:bg-destructive disabled:opacity-50">
                            {deletingRole ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete Role
                        </button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </TplPage>
    );
}
