import { useState, useEffect, useCallback } from "react";
import { cn } from "@/lib/utils";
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
    leads: "#0891B2", clients: "#16A34A", projects: "#7C3AED", invoices: "#D97706",
    employees: "#DC2626", roles: "#0891B2", calendar: "#16A34A", tasks: "#7C3AED",
    emails: "#D97706", analytics: "#0891B2", settings: "#94A3B8", bookkeeping: "#16A34A",
    dashboard: "#0891B2", quotes: "#7C3AED", contracts: "#D97706", files: "#16A34A",
    folders: "#16A34A", automation: "#7C3AED", notifications: "#D97706", support: "#64748B",
    chat: "#0891B2", audit: "#64748B", tags: "#94A3B8", tenants: "#DC2626",
    task_pipeline: "#7C3AED", meetings: "#16A34A", calls: "#0891B2", payments: "#D97706",
    email_templates: "#D97706", sequences: "#7C3AED", reports: "#0891B2", forecast: "#16A34A",
    website_analytics: "#0891B2", sales_assistant: "#7C3AED", email_generator: "#D97706",
    lead_scoring: "#16A34A", deal_insights: "#7C3AED", subscriptions: "#D97706", pricing_plans: "#D97706",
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
    Owner: "#DC2626", Admin: "#D97706", Manager: "#0891B2", Staff: "#16A34A", Viewer: "#94A3B8",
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
    const [userSearch, setUserSearch] = useState("");
    const [userRoleFilter, setUserRoleFilter] = useState("all");
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditError, setAuditError] = useState<string | null>(null);
    const [exportingAudit, setExportingAudit] = useState(false);

    const [permissionDraft, setPermissionDraft] = useState<PermissionDraft | null>(null);

    // ============================================
    // DATA FETCHING
    // ============================================

    const loadData = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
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
            setLoadError("Roles or the permission catalog could not be loaded. Try again.");
        } finally {
            setLoading(false);
        }
    }, []);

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
        try {
            const permIds = (role.permissions || []).map((p) => p.id);
            const created = await createRole({ name: `${role.name} (Copy)`, description: role.description || undefined, permissionIds: permIds });
            setRoles((current) => [...current, created].sort((left, right) => left.name.localeCompare(right.name)));
            toast({ title: "Role Duplicated", description: `Copy of "${role.name}" created.` });
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to duplicate role."), variant: "destructive" });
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
        try {
            await updateUserRole(employee.user.id, roleId);
            toast({ title: "Role Updated", description: "User role has been changed." });
            await loadData();
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to update role."), variant: "destructive" });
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
        try {
            await updateUserStatus(emp.user.id, emp.isActive ? "SUSPENDED" : "ACTIVE");
            const action = emp.isActive ? "suspended" : "activated";
            toast({ title: `User ${action.charAt(0).toUpperCase() + action.slice(1)}`, description: `${emp.user?.firstName} ${emp.user?.lastName} has been ${action}.` });
            await loadData();
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to update status."), variant: "destructive" });
        }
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
            <div className="flex min-h-screen bg-[#F8FAFC] items-center justify-center">
                <div className="flex items-center gap-3 text-[#94A3B8]">
                    <Loader2 size={24} className="animate-spin" />
                    <span className="text-sm font-medium">Loading roles…</span>
                </div>
            </div>
        );
    }

    if (loadError) {
        return (
            <main className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6">
                <div className="max-w-sm text-center">
                    <Shield size={28} className="mx-auto mb-3 text-[#DC2626]" />
                    <h1 className="text-base font-semibold text-[#0F172A]">Roles unavailable</h1>
                    <p className="mt-2 text-sm text-[#475569]">{loadError}</p>
                    <button onClick={() => void loadData()} className="mt-4 inline-flex items-center gap-2 rounded-md bg-[#0891B2] px-4 py-2 text-sm font-medium text-white">
                        <RotateCcw size={14} /> Try Again
                    </button>
                </div>
            </main>
        );
    }

    return (
        <div className="flex min-h-screen bg-[#F8FAFC]">
            <div className="flex-1 flex flex-col min-h-screen overflow-hidden">
                {/* Header */}
                <header className="crm-module-header bg-white border-b border-[rgba(15,23,42,0.06)] px-6 py-4 flex-shrink-0">
                    <div className="crm-toolbar-row">
                        <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-lg bg-[#0891B2]/10 flex items-center justify-center">
                                <Shield size={20} className="text-[#0891B2]" />
                            </div>
                            <div className="crm-toolbar-meta">
                                <h1 className="crm-toolbar-title">Roles & Permissions</h1>
                                <p className="crm-toolbar-copy">Manage access control and team permissions</p>
                            </div>
                        </div>
                        <div className="crm-toolbar-actions">
                            <button onClick={handleExportRoles} className="crm-toolbar-button crm-toolbar-button-secondary" title="Download the current roles and permission catalog as CSV">
                                <Download size={14} /> Export
                            </button>
                            <button
                                onClick={() => navigateMatrix({ tab: "roles", roleId: matrixRole, openRoleForm: true })}
                                disabled={!canCreateRoles}
                                title={canCreateRoles ? "Create a custom role" : "Requires roles.create permission"}
                                className="crm-toolbar-button crm-toolbar-button-primary disabled:cursor-not-allowed disabled:opacity-50"
                            >
                                <Plus size={14} /> New Role
                            </button>
                        </div>
                    </div>

                    {/* Tabs */}
                    <div className="mt-4 flex items-center gap-1 overflow-x-auto border-b border-[rgba(15,23,42,0.06)] -mb-4 -mx-6 px-6">
                        {rolesTabs.map((tab) => (
                            <button
                                key={tab.id}
                                onClick={() => navigateMatrix({ tab: tab.id, roleId: matrixRole })}
                                className={cn(
                                    "flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors",
                                    activeTab === tab.id
                                        ? "border-[#0891B2] text-[#0891B2]"
                                        : "border-transparent text-[#475569] hover:text-[#0F172A]"
                                )}
                            >
                                <tab.icon size={16} />
                                {tab.label}
                            </button>
                        ))}
                    </div>
                </header>

                {/* Content */}
                <main className="min-w-0 flex-1 overflow-auto p-4 sm:p-6">
                    <div className="max-w-7xl mx-auto space-y-6 page-enter">

                        {/* ====================== ROLES ====================== */}
                        {activeTab === "roles" && (
                            <>
                                {/* Create Role Form */}
                                {showRoleForm && (
                                    <div className="bg-white rounded-lg card-shadow p-6">
                                        <h3 className="font-semibold text-[#0F172A] mb-4">Create New Role</h3>
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            <div>
                                                <label className="text-xs font-medium text-[#475569] mb-1 block">Role Name *</label>
                                                <input className="w-full h-9 px-3 rounded-lg border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0891B2]/20" placeholder="e.g. Account Executive" value={newRoleName} onChange={(e) => setNewRoleName(e.target.value)} />
                                            </div>
                                            <div>
                                                <label className="text-xs font-medium text-[#475569] mb-1 block">Description</label>
                                                <input className="w-full h-9 px-3 rounded-lg border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0891B2]/20" placeholder="Brief role description" value={newRoleDesc} onChange={(e) => setNewRoleDesc(e.target.value)} />
                                            </div>
                                        </div>
                                        <div className="flex gap-2 mt-4">
                                            <button onClick={handleCreateRole} disabled={!canCreateRoles} className="flex items-center gap-2 px-4 py-2 bg-[#0891B2] text-white rounded-lg text-sm font-medium hover:bg-[#0891B2]/90 disabled:cursor-not-allowed disabled:opacity-50">
                                                <Plus size={14} /> Create Role
                                            </button>
                                            <button onClick={() => setShowRoleForm(false)} className="px-4 py-2 border border-[rgba(15,23,42,0.12)] text-[#475569] rounded-lg text-sm font-medium hover:bg-[#F8FAFC]">
                                                Cancel
                                            </button>
                                        </div>
                                        <p className="mt-3 flex items-center gap-1.5 text-[10px] text-[#64748B]">
                                            <Info size={11} />
                                            {canAssignRolePermissions && allPermissions.some((permission) => permission.module === "dashboard" && permission.action === "view" && canGrantCode(permission.code))
                                                ? "New roles start with dashboard access; configure the rest in Permission Matrix."
                                                : "New roles start without access until an authorized administrator configures them."}
                                        </p>
                                    </div>
                                )}

                                {/* Role Cards */}
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {roles.map((role) => {
                                        const permCount = (role.permissions || []).filter((permission) => catalogPermissionIds.has(permission.id)).length;
                                        const outsideCatalogCount = (role.permissions || []).length - permCount;
                                        const maxPerms = allPermissions.length;
                                        const color = ROLE_COLORS[role.name] || "#0891B2";
                                        const usersCount = role.employeesCount || 0;
                                        const canDuplicate = canCreateRoles && canAssignRolePermissions && role.permissions.every((permission) => catalogPermissionIds.has(permission.id) && canGrantCode(permission.code));
                                        return (
                                            <div key={role.id} className="bg-white rounded-lg card-shadow p-5 hover:shadow-md transition-shadow">
                                                <div className="flex items-start justify-between mb-3">
                                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
                                                        <h4 className="min-w-0 break-words font-semibold text-sm text-[#0F172A]">{role.name}</h4>
                                                        {role.isSystemRole && <span title="Built-in roles are read-only" className="px-1.5 py-0.5 rounded bg-[#0891B2]/10 text-[#0891B2] text-[9px] font-bold uppercase">System</span>}
                                                        {role.isDefault && <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[#475569]">Default</span>}
                                                    </div>
                                                </div>
                                                <p className="text-xs text-[#94A3B8] mb-3">{role.description || "No description"}</p>
                                                {role.isSystemRole && (
                                                    <p className="mb-3 flex items-center gap-1.5 text-[10px] text-[#64748B]">
                                                        <Lock size={11} /> Built-in role; permissions and deletion are read-only.
                                                    </p>
                                                )}

                                                {/* Permission count bar */}
                                                <div className="mb-3">
                                                    <div className="flex justify-between text-[10px] mb-1">
                                                        <span className="text-[#94A3B8]">Catalog assignments</span>
                                                        <span className="text-[#0F172A] font-medium">{permCount}/{maxPerms}</span>
                                                    </div>
                                                    <div className="w-full h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden">
                                                        <div className="h-full rounded-full" style={{ width: `${maxPerms > 0 ? (permCount / maxPerms) * 100 : 0}%`, backgroundColor: color }} />
                                                    </div>
                                                </div>
                                                {outsideCatalogCount > 0 && <p className="mb-3 text-[10px] text-[#64748B]">{outsideCatalogCount} assignments outside the current catalog</p>}

                                                <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-3">
                                                    <span>{usersCount} user{usersCount !== 1 ? "s" : ""} assigned</span>
                                                    <span>Created {new Date(role.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                                                </div>

                                                <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[rgba(15,23,42,0.06)]">
                                                    <button onClick={() => navigateMatrix({ tab: "permissions", roleId: role.id })} className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#0891B2] bg-[#0891B2]/10 rounded-lg hover:bg-[#0891B2]/20">
                                                        <Lock size={11} /> {hasProtectedPermissions(role) || !canAssignRolePermissions ? "View Access" : "Permissions"}
                                                    </button>
                                                    <button
                                                        onClick={() => handleDuplicateRole(role)}
                                                        disabled={!canDuplicate}
                                                        title={canDuplicate ? "Duplicate this role and its permissions" : "Copy requires available permissions you hold"}
                                                        className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#475569] border border-[rgba(15,23,42,0.12)] rounded-lg hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-40"
                                                    >
                                                        <Copy size={11} /> Duplicate
                                                    </button>
                                                    {role.isSystemRole ? (
                                                        <span title="System roles cannot be deleted" className="ml-auto flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#94A3B8]">
                                                            <Lock size={11} /> Protected
                                                        </span>
                                                    ) : (
                                                        <button
                                                            onClick={() => setRoleToDelete(role)}
                                                            disabled={!canDeleteRoles || role.isDefault || usersCount > 0}
                                                            title={!canDeleteRoles ? "Requires roles.delete permission" : role.isDefault ? "Choose another default role before deleting" : usersCount > 0 ? "Reassign this role's users before deleting" : "Delete this custom role"}
                                                            className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#DC2626] border border-[#DC2626]/20 rounded-lg hover:bg-[#DC2626]/5 ml-auto disabled:cursor-not-allowed disabled:opacity-40"
                                                        >
                                                            <Trash2 size={11} /> Delete
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </>
                        )}

                        {/* ====================== PERMISSION MATRIX ====================== */}
                        {activeTab === "permissions" && (
                            <>
                                <div className="flex flex-col gap-4 border-b border-[rgba(15,23,42,0.08)] pb-4 md:flex-row md:items-end md:justify-between">
                                    <div>
                                        <h2 className="font-semibold text-[#0F172A]">Role Permissions</h2>
                                        <p className="mt-1 text-xs text-[#64748B]">Direct assignments from the workspace permission catalog</p>
                                    </div>
                                    <div className="w-full md:w-72">
                                        <label htmlFor="matrix-role" className="mb-1 block text-xs font-medium text-[#475569]">Selected role</label>
                                        <select id="matrix-role" className="h-10 w-full rounded-md border border-[rgba(15,23,42,0.16)] bg-white px-3 text-sm font-medium text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0891B2]/20" value={matrixRole} disabled={savingMatrix || refreshingRole} onChange={(event) => navigateMatrix({ tab: "permissions", roleId: event.target.value })}>
                                            {roles.map((role) => <option key={role.id} value={role.id}>{role.name}{role.isSystemRole ? " (System)" : ""}</option>)}
                                        </select>
                                    </div>
                                </div>

                                {roles.length === 0 && <p className="py-10 text-center text-sm text-[#64748B]">No roles are available in this workspace.</p>}

                                {currentMatrixRole && (
                                    <>
                                        <div className="flex flex-col gap-2 border-b border-[rgba(15,23,42,0.08)] bg-white px-4 py-4 sm:px-5">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <h3 className="text-sm font-semibold text-[#0F172A]">{currentMatrixRole.name}</h3>
                                                {currentMatrixRole.isSystemRole && <span className="rounded bg-[#E0F2FE] px-1.5 py-0.5 text-[10px] font-semibold text-[#0369A1]">System</span>}
                                                {currentMatrixRole.isDefault && <span className="rounded bg-[#F1F5F9] px-1.5 py-0.5 text-[10px] font-semibold text-[#475569]">Default</span>}
                                            </div>
                                            {currentMatrixRole.description && <p className="text-xs text-[#475569]">{currentMatrixRole.description}</p>}
                                            <p className="text-xs text-[#64748B]">
                                                {currentMatrixRole.employeesCount} assigned users · {directVisibleCount} directly assigned · {effectiveVisibleCount} effective in {permissionRows.length} visible modules
                                            </p>
                                            {hiddenAssignedCount > 0 && <p className="text-xs text-[#64748B]">{hiddenAssignedCount} additional assigned permissions are outside the visible module list and will be preserved on save.</p>}
                                            {isSystemBypass(currentMatrixRole) && <p className="text-xs text-[#92400E]">This system role passes backend permission checks even where no direct assignment appears. Other role-specific checks may still apply.</p>}
                                            {matrixReadOnly && <p className="flex items-center gap-1.5 text-xs text-[#92400E]"><Lock size={13} />{matrixPermissionsProtected ? "System role assignments are managed by the backend and cannot be edited." : "Editing requires Assign Permissions access."}</p>}
                                        </div>

                                        <div className="sticky top-0 z-20 flex flex-col gap-3 border-b border-[rgba(15,23,42,0.08)] bg-white px-4 py-3 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-5">
                                            <div role="status" aria-live="polite" className={cn("text-xs font-medium", hasUnsavedChanges ? "text-[#92400E]" : "text-[#475569]")}>
                                                {savingMatrix ? "Saving permission changes…" : hasUnsavedChanges ? (
                                                    <>{addedPermissions.length} grants and {removedPermissions.length} revocations not saved</>
                                                ) : "No unsaved changes"}
                                            </div>
                                            <div className="flex flex-wrap items-center gap-2">
                                                {hasUnsavedChanges && <button onClick={() => discardMatrixChanges()} disabled={savingMatrix || saveNeedsRefresh} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgba(15,23,42,0.16)] px-3 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50"><RotateCcw size={13} /> Discard Changes</button>}
                                                {saveNeedsRefresh && <button onClick={() => void handleRefreshRole()} disabled={refreshingRole} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[rgba(15,23,42,0.16)] px-3 text-xs font-medium text-[#475569] hover:bg-[#F8FAFC] disabled:opacity-50">{refreshingRole ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />} Refresh Saved Role</button>}
                                                <button onClick={() => setConfirmMatrixSave(true)} disabled={!hasUnsavedChanges || matrixReadOnly || savingMatrix || saveNeedsRefresh} className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#0891B2] px-3 text-xs font-medium text-white hover:bg-[#0E7490] disabled:cursor-not-allowed disabled:opacity-50"><Check size={14} /> Review & Save</button>
                                            </div>
                                        </div>

                                        {matrixError && <div role="alert" className="flex items-start gap-2 border-b border-[#DC2626]/20 bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B] sm:px-5"><Info size={14} className="shrink-0" /><span>{matrixError}</span></div>}

                                        <div className="flex flex-col gap-3 py-4 sm:flex-row sm:items-end sm:justify-between">
                                            <div className="w-full sm:max-w-xs">
                                                <label htmlFor="module-search" className="mb-1 block text-xs font-medium text-[#475569]">Find module</label>
                                                <div className="relative">
                                                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                                                    <input id="module-search" value={moduleSearch} onChange={(event) => setModuleSearch(event.target.value)} placeholder="Search modules" className="h-9 w-full rounded-md border border-[rgba(15,23,42,0.16)] bg-white pl-9 pr-3 text-sm text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0891B2]/20" />
                                                </div>
                                            </div>
                                            <p className="text-xs leading-5 text-[#64748B]">Directly assigned · System access · Not granted</p>
                                        </div>

                                        <div className="overflow-hidden rounded-md border border-[rgba(15,23,42,0.1)] bg-white">
                                            {filteredPermissionRows.length === 0 ? (
                                                <p className="px-4 py-8 text-center text-sm text-[#64748B]">{permissionRows.length === 0 ? "No permissions are available in the catalog." : "No modules match your search."}</p>
                                            ) : filteredPermissionRows.map((row) => {
                                                const rowPermissions = getRowPermissions(row, moduleGroups);
                                                const orderedPermissions = getVisibleActions(rowPermissions).flatMap((action) => rowPermissions.filter((permission) => permission.action === action));
                                                const moduleAssignedCount = rowPermissions.filter((permission) => selectedPermissionIds.has(permission.id)).length;
                                                const primaryModule = getPrimaryModule(row, moduleGroups);
                                                return (
                                                    <div key={row.id} className="grid gap-3 border-b border-[rgba(15,23,42,0.07)] p-4 last:border-b-0 lg:grid-cols-[minmax(12rem,15rem)_minmax(0,1fr)] lg:gap-5">
                                                        <div className="min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: MODULE_COLORS[primaryModule] || "#94A3B8" }} />
                                                                <h4 className="min-w-0 break-words text-sm font-semibold text-[#0F172A]">{row.label}</h4>
                                                            </div>
                                                            <p className="mt-1 pl-4 text-xs text-[#64748B]">{moduleAssignedCount} of {rowPermissions.length} directly assigned</p>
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
                                                                                "flex min-h-10 w-full min-w-0 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891B2]",
                                                                                directlyAssigned ? "border-[#0891B2] bg-[#E0F2FE] text-[#075985]" : state === "system" ? "border-[#D97706]/40 bg-[#FFFBEB] text-[#92400E]" : "border-[rgba(15,23,42,0.12)] bg-white text-[#475569]",
                                                                                !matrixReadOnly && !saveNeedsRefresh && "hover:border-[#0891B2]",
                                                                                (matrixReadOnly || savingMatrix || saveNeedsRefresh || (!directlyAssigned && !grantAllowed)) && "cursor-not-allowed opacity-75"
                                                                            )}
                                                                        >
                                                                            {directlyAssigned || state === "system" ? <Check size={14} className="shrink-0" /> : <Plus size={14} className="shrink-0" />}
                                                                            <span className="min-w-0 break-words">{getActionLabel(permission.action)}</span>
                                                                        </button>
                                                                        <p className={cn("mt-1 min-h-4 break-words text-[10px] leading-4", pendingGrant || pendingRevoke ? "font-semibold text-[#92400E]" : "text-[#64748B]")}>{stateLabel}</p>
                                                                    </div>
                                                                );
                                                            })}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                        <p className="pb-2 text-xs text-[#64748B]">{directVisibleCount} of {visiblePermissions.length} visible permissions directly assigned. Saving replaces the role's full assignment set, including permissions outside this list.</p>
                                    </>
                                )}
                            </>
                        )}

                        {/* ====================== USER ASSIGNMENTS ====================== */}
                        {activeTab === "users" && (
                            <>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h3 className="font-semibold text-[#0F172A]">User Assignments</h3>
                                        <p className="text-xs text-[#94A3B8] mt-0.5">Manage role assignments and user access</p>
                                    </div>
                                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                                        <div className="relative w-full sm:w-auto">
                                            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]" />
                                            <input className="h-9 w-full pl-9 pr-3 rounded-lg border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-xs text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#0891B2]/20 sm:w-52" placeholder="Search users…" value={userSearch} onChange={(e) => setUserSearch(e.target.value)} />
                                        </div>
                                        <select className="h-9 w-full px-3 rounded-lg border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-xs text-[#475569] focus:outline-none sm:w-auto" value={userRoleFilter} onChange={(e) => setUserRoleFilter(e.target.value)}>
                                            <option value="all">All Roles</option>
                                            {roles.map((r) => <option key={r.id} value={r.name}>{r.name}</option>)}
                                        </select>
                                    </div>
                                </div>

                                {(!canAssignUserRoles || !canManageUserStatus) && (
                                    <div className="flex items-start gap-2 rounded-lg border border-[#D97706]/20 bg-[#D97706]/5 px-4 py-3 text-xs text-[#92400E]">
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
                                {!isSystemOwner && <p className="text-xs text-[#64748B]">Only the workspace Owner can assign or modify Owner and Admin accounts.</p>}

                                {employeesError && (
                                    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#DC2626]/20 bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
                                        <span>{employeesError}</span>
                                        <button onClick={() => void loadData()} className="inline-flex items-center gap-1.5 font-semibold"><RotateCcw size={13} /> Try Again</button>
                                    </div>
                                )}

                                <div className="bg-white rounded-lg card-shadow overflow-hidden">
                                    {isMobile ? (
                                        <div className="space-y-3 p-4">
                                            {filteredEmployees.map((emp) => {
                                                const initials = `${(emp.user?.firstName || "?")[0]}${(emp.user?.lastName || "?")[0]}`.toUpperCase();
                                                const status = emp.isActive ? "active" : "suspended";
                                                const ownerOnlyAccount = !isSystemOwner && isSystemBypass(roles.find((role) => role.id === emp.role?.id));
                                                return (
                                                    <div key={emp.id} className="rounded-2xl border border-[rgba(15,23,42,0.06)] p-4">
                                                        <div className="flex items-start justify-between gap-3">
                                                            <div className="flex items-center gap-3">
                                                                <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#0891B2]/10 text-[10px] font-bold text-[#0891B2]">{initials}</div>
                                                                <div>
                                                                    <p className="font-medium text-[#0F172A]">{emp.user?.firstName} {emp.user?.lastName}</p>
                                                                    <p className="text-xs text-[#94A3B8]">{emp.user?.email}</p>
                                                                </div>
                                                            </div>
                                                            <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-semibold",
                                                                status === "active" ? "bg-[#16A34A]/10 text-[#16A34A]" : "bg-[#DC2626]/10 text-[#DC2626]"
                                                            )}>
                                                                {status === "active" ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                                                                {status.charAt(0).toUpperCase() + status.slice(1)}
                                                            </span>
                                                        </div>
                                                        <div className="mt-3 grid grid-cols-2 gap-3 text-xs">
                                                            <div className="rounded-xl bg-[#F8FAFC] p-3">
                                                                <p className="text-[#94A3B8]">Department</p>
                                                                <p className="mt-1 font-medium text-[#0F172A]">{emp.department || emp.position || "—"}</p>
                                                            </div>
                                                            <div className="rounded-xl bg-[#F8FAFC] p-3">
                                                                <p className="text-[#94A3B8]">Last Login</p>
                                                                <p className="mt-1 font-medium text-[#0F172A]">{emp.user?.lastLoginAt ? new Date(emp.user.lastLoginAt).toLocaleDateString() : "Never"}</p>
                                                            </div>
                                                        </div>
                                                        <div className="mt-3 space-y-2">
                                                            <select
                                                                className="h-10 w-full rounded-xl border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] px-3 text-sm text-[#475569] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                                                value={emp.role?.id || ""}
                                                                disabled={!canAssignUserRoles || !emp.user?.id || ownerOnlyAccount}
                                                                title={ownerOnlyAccount ? "Only the Owner can change this account" : canAssignUserRoles ? "Assign a role to this user" : "Requires users.update and roles.assign-permissions permissions"}
                                                                onChange={(e) => handleChangeUserRole(emp.id, e.target.value)}
                                                            >
                                                                {roles.map((r) => <option key={r.id} value={r.id} disabled={!isSystemOwner && isSystemBypass(r)}>{r.name}</option>)}
                                                            </select>
                                                            <button disabled={!canManageUserStatus || !emp.user?.id || ownerOnlyAccount} title={ownerOnlyAccount ? "Only the Owner can change this account" : canManageUserStatus ? `${emp.isActive ? "Suspend" : "Activate"} this user account` : "Requires users.manage-status permission"} onClick={() => handleToggleUserStatus(emp.id)} className={cn("w-full rounded-xl px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
                                                                emp.isActive ? "text-[#DC2626] border border-[#DC2626]/20 hover:bg-[#DC2626]/5" : "text-[#16A34A] border border-[#16A34A]/20 hover:bg-[#16A34A]/5"
                                                            )}>
                                                                {emp.isActive ? "Suspend" : "Activate"}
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
                                                <tr className="bg-[#F8FAFC] border-b border-[rgba(15,23,42,0.08)]">
                                                    <th className="text-left py-3 px-4 text-[#94A3B8] font-medium">User</th>
                                                    <th className="text-left py-3 px-4 text-[#94A3B8] font-medium">Department</th>
                                                    <th className="text-center py-3 px-4 text-[#94A3B8] font-medium">Role</th>
                                                    <th className="text-center py-3 px-4 text-[#94A3B8] font-medium">Status</th>
                                                    <th className="text-left py-3 px-4 text-[#94A3B8] font-medium">Last Login</th>
                                                    <th className="text-center py-3 px-4 text-[#94A3B8] font-medium">Actions</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {filteredEmployees.map((emp) => {
                                                    const initials = `${(emp.user?.firstName || "?")[0]}${(emp.user?.lastName || "?")[0]}`.toUpperCase();
                                                    const status = emp.isActive ? "active" : "suspended";
                                                    const ownerOnlyAccount = !isSystemOwner && isSystemBypass(roles.find((role) => role.id === emp.role?.id));
                                                    return (
                                                        <tr key={emp.id} className="border-b border-[rgba(15,23,42,0.04)] hover:bg-[#F8FAFC]">
                                                            <td className="py-3 px-4">
                                                                <div className="flex items-center gap-2">
                                                                    <div className="w-8 h-8 rounded-full bg-[#0891B2]/10 flex items-center justify-center text-[10px] font-bold text-[#0891B2]">{initials}</div>
                                                                    <div>
                                                                        <p className="font-medium text-[#0F172A]">{emp.user?.firstName} {emp.user?.lastName}</p>
                                                                        <p className="text-[10px] text-[#94A3B8]">{emp.user?.email}</p>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                            <td className="py-3 px-4 text-[#475569]">{emp.department || emp.position || "—"}</td>
                                                            <td className="py-3 px-4 text-center">
                                                                <select
                                                                    className="h-7 px-2 rounded border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-[10px] text-[#475569] focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                                                                    value={emp.role?.id || ""}
                                                                    disabled={!canAssignUserRoles || !emp.user?.id || ownerOnlyAccount}
                                                                    title={ownerOnlyAccount ? "Only the Owner can change this account" : canAssignUserRoles ? "Assign a role to this user" : "Requires users.update and roles.assign-permissions permissions"}
                                                                    onChange={(e) => handleChangeUserRole(emp.id, e.target.value)}
                                                                >
                                                                    {roles.map((r) => <option key={r.id} value={r.id} disabled={!isSystemOwner && isSystemBypass(r)}>{r.name}</option>)}
                                                                </select>
                                                            </td>
                                                            <td className="py-3 px-4 text-center">
                                                                <span className={cn("inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold",
                                                                    status === "active" ? "bg-[#16A34A]/10 text-[#16A34A]" : "bg-[#DC2626]/10 text-[#DC2626]"
                                                                )}>
                                                                    {status === "active" ? <CheckCircle2 size={10} /> : <XCircle size={10} />}
                                                                    {status.charAt(0).toUpperCase() + status.slice(1)}
                                                                </span>
                                                            </td>
                                                            <td className="py-3 px-4 text-[#94A3B8]">
                                                                {emp.user?.lastLoginAt ? new Date(emp.user.lastLoginAt).toLocaleDateString() : "Never"}
                                                            </td>
                                                            <td className="py-3 px-4 text-center">
                                                                <button disabled={!canManageUserStatus || !emp.user?.id || ownerOnlyAccount} title={ownerOnlyAccount ? "Only the Owner can change this account" : canManageUserStatus ? `${emp.isActive ? "Suspend" : "Activate"} this user account` : "Requires users.manage-status permission"} onClick={() => handleToggleUserStatus(emp.id)} className={cn("px-2.5 py-1 rounded-lg text-[10px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
                                                                    emp.isActive ? "text-[#DC2626] border border-[#DC2626]/20 hover:bg-[#DC2626]/5" : "text-[#16A34A] border border-[#16A34A]/20 hover:bg-[#16A34A]/5"
                                                                )}>
                                                                    {emp.isActive ? "Suspend" : "Activate"}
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
                                        <p className="text-center text-sm text-[#94A3B8] py-8">No users match your search criteria.</p>
                                    )}
                                </div>
                            </>
                        )}

                        {/* ====================== AUDIT LOG ====================== */}
                        {activeTab === "audit" && (
                            <>
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h3 className="font-semibold text-[#0F172A]">Permission Audit Log</h3>
                                        <p className="text-xs text-[#94A3B8] mt-0.5">Recent role, permission, employee, and user-access events</p>
                                    </div>
                                    <button
                                        onClick={handleExportAudit}
                                        disabled={!canExportAudit || exportingAudit}
                                        title={canExportAudit ? "Download the complete workspace audit log" : "Requires audit.export permission"}
                                        className="flex h-9 items-center justify-center gap-2 rounded-lg border border-[rgba(15,23,42,0.12)] bg-white px-4 text-sm font-medium text-[#475569] hover:bg-[#F8FAFC] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {exportingAudit ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />} Export Workspace Audit
                                    </button>
                                </div>

                                {!canViewAudit ? (
                                    <div className="bg-white rounded-lg card-shadow p-8 text-center">
                                        <Lock size={32} className="mx-auto text-[#94A3B8] mb-3" />
                                        <h4 className="text-sm font-semibold text-[#0F172A] mb-1">Audit access required</h4>
                                        <p className="text-xs text-[#94A3B8]">You need the Audit View permission to review access history.</p>
                                    </div>
                                ) : auditLoading ? (
                                    <div className="flex items-center justify-center gap-3 rounded-lg bg-white p-8 text-sm text-[#64748B] card-shadow">
                                        <Loader2 size={18} className="animate-spin" /> Loading access history…
                                    </div>
                                ) : auditError ? (
                                    <div className="bg-white rounded-lg card-shadow p-8 text-center">
                                        <Info size={32} className="mx-auto text-[#DC2626] mb-3" />
                                        <h4 className="text-sm font-semibold text-[#0F172A] mb-1">Audit log unavailable</h4>
                                        <p className="mb-4 text-xs text-[#94A3B8]">{auditError}</p>
                                        <button onClick={() => void loadAuditData()} className="rounded-lg bg-[#0891B2] px-4 py-2 text-xs font-medium text-white hover:bg-[#0891B2]/90">Try Again</button>
                                    </div>
                                ) : auditLogs.length === 0 ? (
                                    <div className="bg-white rounded-lg card-shadow p-8 text-center">
                                        <Clock size={32} className="mx-auto text-[#94A3B8] mb-3" />
                                        <h4 className="text-sm font-semibold text-[#0F172A] mb-1">No access events recorded</h4>
                                        <p className="text-xs text-[#94A3B8]">Role and user-access events will appear here when the backend records them.</p>
                                    </div>
                                ) : isMobile ? (
                                    <div className="space-y-3">
                                        {auditLogs.map((log) => {
                                            const actor = log.user ? `${log.user.firstName} ${log.user.lastName}`.trim() || log.user.email : "System";
                                            return (
                                                <div key={log.id} className="rounded-lg bg-white p-4 card-shadow">
                                                    <div className="flex items-start justify-between gap-3">
                                                        <div className="min-w-0">
                                                            <p className="truncate text-sm font-medium text-[#0F172A]">{log.description}</p>
                                                            <p className="mt-1 text-xs text-[#64748B]">{actor}</p>
                                                        </div>
                                                        <span className="shrink-0 rounded-full bg-[#0891B2]/10 px-2 py-1 text-[10px] font-semibold text-[#0891B2]">
                                                            {humanizePermissionValue(log.action)}
                                                        </span>
                                                    </div>
                                                    <div className="mt-3 flex items-center justify-between gap-3 border-t border-[rgba(15,23,42,0.06)] pt-3 text-[10px] text-[#94A3B8]">
                                                        <span>{MODULE_LABELS[log.module] || humanizePermissionValue(log.module)}</span>
                                                        <span>{new Date(log.createdAt).toLocaleString()}</span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="responsive-table overflow-x-auto rounded-lg bg-white card-shadow">
                                        <table className="w-full min-w-[780px] text-xs">
                                            <thead>
                                                <tr className="border-b border-[rgba(15,23,42,0.08)] bg-[#F8FAFC]">
                                                    <th className="px-4 py-3 text-left font-medium text-[#94A3B8]">Time</th>
                                                    <th className="px-4 py-3 text-left font-medium text-[#94A3B8]">Actor</th>
                                                    <th className="px-4 py-3 text-left font-medium text-[#94A3B8]">Action</th>
                                                    <th className="px-4 py-3 text-left font-medium text-[#94A3B8]">Area</th>
                                                    <th className="px-4 py-3 text-left font-medium text-[#94A3B8]">Details</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {auditLogs.map((log) => {
                                                    const actor = log.user ? `${log.user.firstName} ${log.user.lastName}`.trim() || log.user.email : "System";
                                                    return (
                                                        <tr key={log.id} className="border-b border-[rgba(15,23,42,0.04)] last:border-b-0 hover:bg-[#F8FAFC]">
                                                            <td className="whitespace-nowrap px-4 py-3 text-[#64748B]">{new Date(log.createdAt).toLocaleString()}</td>
                                                            <td className="px-4 py-3">
                                                                <p className="font-medium text-[#0F172A]">{actor}</p>
                                                                {log.user?.email && <p className="text-[10px] text-[#94A3B8]">{log.user.email}</p>}
                                                            </td>
                                                            <td className="px-4 py-3">
                                                                <span className="rounded-full bg-[#0891B2]/10 px-2 py-1 text-[10px] font-semibold text-[#0891B2]">{humanizePermissionValue(log.action)}</span>
                                                            </td>
                                                            <td className="px-4 py-3 text-[#475569]">{MODULE_LABELS[log.module] || humanizePermissionValue(log.module)}</td>
                                                            <td className="max-w-sm px-4 py-3 text-[#475569]">{log.description}</td>
                                                        </tr>
                                                    );
                                                })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </>
                        )}

                    </div>
                </main>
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
                        <AlertDialogAction onClick={() => discardMatrixChanges(pendingMatrixDestination || undefined)} className="bg-[#DC2626] text-white hover:bg-[#B91C1C]">Discard & Continue</AlertDialogAction>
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
                    <div className="max-h-52 space-y-1 overflow-y-auto border-y border-[rgba(15,23,42,0.08)] py-3 text-xs">
                        {addedPermissions.map((permission) => <p key={permission.id} className="text-[#075985]">+ Grant {MODULE_LABELS[permission.module] || humanizePermissionValue(permission.module)} · {getActionLabel(permission.action)}</p>)}
                        {removedPermissions.map((permission) => <p key={permission.id} className="text-[#991B1B]">− Revoke {MODULE_LABELS[permission.module] || humanizePermissionValue(permission.module)} · {getActionLabel(permission.action)}</p>)}
                    </div>
                    {hiddenAssignedCount > 0 && <p className="text-xs text-[#64748B]">{hiddenAssignedCount} assignments outside the visible module list will be preserved.</p>}
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={savingMatrix}>Cancel</AlertDialogCancel>
                        <button onClick={() => void handleSaveMatrix()} disabled={savingMatrix} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#0891B2] px-4 text-sm font-medium text-white hover:bg-[#0E7490] disabled:opacity-50">
                            {savingMatrix ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Confirm Save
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
                        <button onClick={() => { if (roleToDelete) void handleDeleteRole(roleToDelete); }} disabled={deletingRole} className="inline-flex h-10 items-center justify-center gap-2 rounded-md bg-[#DC2626] px-4 text-sm font-medium text-white hover:bg-[#B91C1C] disabled:opacity-50">
                            {deletingRole ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete Role
                        </button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}
