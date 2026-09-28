import { useState, useEffect, useCallback } from "react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/useIsMobile";
import { useToast } from "@/hooks/use-toast";
import { useCanPerformAction, useHasPermission } from "@/hooks/usePermissionAccess";
import { isPermissionModuleVisible } from "./permission-module-visibility";
import {
    Shield, Plus, Search, CheckCircle2, XCircle, Clock,
    Copy, Trash2, Lock, Users,
    Download, Check, X, Info, Loader2,
} from "lucide-react";
import {
    rolesTabs,
    type RolesTab,
} from "./data";
import {
    fetchRoles, createRole, deleteRole,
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

/** Build permission map from role's permissions array: { module: [action1, action2] } */
function buildPermMap(role: ApiRole, allPerms: ApiPermission[]): Record<string, string[]> {
    const result: Record<string, string[]> = {};
    const rolePermCodes = new Set((role.permissions || []).map((p) => p.code));
    for (const p of allPerms) {
        if (!result[p.module]) result[p.module] = [];
        if (rolePermCodes.has(p.code)) {
            result[p.module].push(p.action);
        }
    }
    return result;
}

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

function rowSupportsAction(row: PermissionMatrixRow, action: string, moduleGroups: Record<string, ApiPermission[]>): boolean {
    return getRowPermissions(row, moduleGroups).some((permission) => permission.action === action);
}

function rowHasAction(row: PermissionMatrixRow, action: string, editedPerms: Record<string, string[]>, moduleGroups: Record<string, ApiPermission[]>): boolean {
    const actionPermissions = getRowPermissions(row, moduleGroups).filter((permission) => permission.action === action);
    if (actionPermissions.length === 0) return false;
    return actionPermissions.every((permission) => (editedPerms[permission.module] || []).includes(action));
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
    const [activeTab, setActiveTab] = useState<RolesTab>("roles");
    const [loading, setLoading] = useState(true);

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
    const [userSearch, setUserSearch] = useState("");
    const [userRoleFilter, setUserRoleFilter] = useState("all");
    const [auditLoading, setAuditLoading] = useState(false);
    const [auditError, setAuditError] = useState<string | null>(null);
    const [exportingAudit, setExportingAudit] = useState(false);

    // Permission state for matrix editing
    const [editedPerms, setEditedPerms] = useState<Record<string, string[]>>({});

    // ============================================
    // DATA FETCHING
    // ============================================

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [rolesData, permsData, empsData] = await Promise.all([
                fetchRoles(),
                fetchAllPermissions(),
                fetchEmployees().catch(() => []),
            ]);
            setRoles(rolesData);
            setAllPermissions(permsData);
            setEmployees(empsData);
            setMatrixRole((current) => (
                current && rolesData.some((role) => role.id === current)
                    ? current
                    : rolesData[0]?.id || ""
            ));
        } catch (err) {
            console.error("Failed to load roles data:", err);
            toast({ title: "Error", description: "Failed to load roles data.", variant: "destructive" });
        } finally {
            setLoading(false);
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

    // When matrixRole changes, rebuild editedPerms
    useEffect(() => {
        const role = roles.find((r) => r.id === matrixRole);
        if (role && allPermissions.length > 0) {
            setEditedPerms(buildPermMap(role, allPermissions));
        }
    }, [matrixRole, roles, allPermissions]);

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
            const permissionIds = canAssignRolePermissions && dashboardViewPermission
                ? [dashboardViewPermission.id]
                : undefined;
            await createRole({
                name: newRoleName.trim(),
                description: newRoleDesc.trim() || undefined,
                permissionIds,
            });
            setNewRoleName("");
            setNewRoleDesc("");
            setShowRoleForm(false);
            toast({ title: "Role Created", description: `"${newRoleName}" has been created.` });
            await loadData();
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
        try {
            await deleteRole(role.id);
            toast({ title: "Role Deleted", description: `"${role.name}" has been removed.` });
            await loadData();
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to delete role."), variant: "destructive" });
        }
    };

    const handleDuplicateRole = async (role: ApiRole) => {
        if (!canCreateRoles || !canAssignRolePermissions) {
            toast({ title: "Permission Required", description: "Creating a permission-preserving role copy requires role creation and permission assignment access.", variant: "destructive" });
            return;
        }
        try {
            const permIds = (role.permissions || []).map((p) => p.id);
            await createRole({ name: `${role.name} (Copy)`, description: role.description || undefined, permissionIds: permIds });
            toast({ title: "Role Duplicated", description: `Copy of "${role.name}" created.` });
            await loadData();
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to duplicate role."), variant: "destructive" });
        }
    };

    const handleToggleRowPermission = (row: PermissionMatrixRow, action: string) => {
        if (!canAssignRolePermissions || hasProtectedPermissions(currentMatrixRole)) return;
        const permissions = getRowPermissions(row, moduleGroups).filter((permission) => permission.action === action);
        if (permissions.length === 0) return;

        setEditedPerms((prev) => {
            const shouldRemove = permissions.every((permission) => (prev[permission.module] || []).includes(action));
            const next = { ...prev };

            for (const permission of permissions) {
                const current = next[permission.module] || [];
                next[permission.module] = shouldRemove
                    ? current.filter((item) => item !== action)
                    : Array.from(new Set([...current, action]));
            }

            return next;
        });
    };

    const handleSaveMatrix = async () => {
        if (!currentMatrixRole || hasProtectedPermissions(currentMatrixRole) || !canAssignRolePermissions) {
            toast({ title: "Read-only Permissions", description: hasProtectedPermissions(currentMatrixRole) ? "System role permissions are managed by ZODO and cannot be edited." : "You do not have permission to edit role permissions.", variant: "destructive" });
            return;
        }
        setSavingMatrix(true);
        try {
            const permIds = allPermissions
                .filter((permission) => (editedPerms[permission.module] || []).includes(permission.action))
                .map((permission) => permission.id);
            await assignPermissionsToRole(matrixRole, permIds);
            toast({ title: "Permissions Saved", description: "Permission matrix updated successfully." });
            await loadData();
        } catch (err) {
            toast({ title: "Error", description: getApiErrorMessage(err, "Failed to save permissions."), variant: "destructive" });
        } finally {
            setSavingMatrix(false);
        }
    };

    const handleChangeUserRole = async (employeeId: string, roleId: string) => {
        if (!canAssignUserRoles) {
            toast({ title: "Permission Required", description: "You do not have permission to assign user roles.", variant: "destructive" });
            return;
        }
        const employee = employees.find((item) => item.id === employeeId);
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
    const permissionRows = getVisibleRows(moduleGroups);
    const permissionActions = getVisibleActions(allPermissions);
    const visiblePermissionCount = allPermissions.filter((permission) => (
        (editedPerms[permission.module] || []).includes(permission.action)
    )).length;
    const currentMatrixRole = roles.find((r) => r.id === matrixRole);
    const matrixPermissionsProtected = hasProtectedPermissions(currentMatrixRole);
    const matrixReadOnly = !canAssignRolePermissions || matrixPermissionsProtected;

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
                                onClick={() => { setShowRoleForm(true); setActiveTab("roles"); }}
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
                                onClick={() => setActiveTab(tab.id)}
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
                <main className="flex-1 p-6 overflow-auto">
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
                                            {canAssignRolePermissions
                                                ? "New roles start with dashboard access; configure the rest in Permission Matrix."
                                                : "New roles start without access until an authorized administrator configures them."}
                                        </p>
                                    </div>
                                )}

                                {/* Role Cards */}
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                    {roles.map((role) => {
                                        const permCount = (role.permissions || []).length;
                                        const maxPerms = allPermissions.length;
                                        const color = ROLE_COLORS[role.name] || "#0891B2";
                                        const usersCount = role.employeesCount || 0;
                                        return (
                                            <div key={role.id} className="bg-white rounded-lg card-shadow p-5 hover:shadow-md transition-shadow">
                                                <div className="flex items-start justify-between mb-3">
                                                    <div className="flex items-center gap-2">
                                                        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: color }} />
                                                        <h4 className="font-semibold text-sm text-[#0F172A]">{role.name}</h4>
                                                        {role.isSystemRole && <span title="Built-in roles are read-only" className="px-1.5 py-0.5 rounded bg-[#0891B2]/10 text-[#0891B2] text-[9px] font-bold uppercase">System</span>}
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
                                                        <span className="text-[#94A3B8]">Permissions</span>
                                                        <span className="text-[#0F172A] font-medium">{permCount}/{maxPerms}</span>
                                                    </div>
                                                    <div className="w-full h-1.5 bg-[#F1F5F9] rounded-full overflow-hidden">
                                                        <div className="h-full rounded-full" style={{ width: `${maxPerms > 0 ? (permCount / maxPerms) * 100 : 0}%`, backgroundColor: color }} />
                                                    </div>
                                                </div>

                                                <div className="flex items-center justify-between text-[10px] text-[#94A3B8] mb-3">
                                                    <span>{usersCount} user{usersCount !== 1 ? "s" : ""} assigned</span>
                                                    <span>Created {new Date(role.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                                                </div>

                                                <div className="flex items-center gap-1.5 pt-3 border-t border-[rgba(15,23,42,0.06)]">
                                                    <button onClick={() => { setMatrixRole(role.id); setActiveTab("permissions"); }} className="flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium text-[#0891B2] bg-[#0891B2]/10 rounded-lg hover:bg-[#0891B2]/20">
                                                        <Lock size={11} /> {hasProtectedPermissions(role) || !canAssignRolePermissions ? "View Access" : "Permissions"}
                                                    </button>
                                                    <button
                                                        onClick={() => handleDuplicateRole(role)}
                                                        disabled={!canCreateRoles || !canAssignRolePermissions}
                                                        title={canCreateRoles && canAssignRolePermissions ? "Duplicate this role and its permissions" : "Requires role creation and permission assignment access"}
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
                                                            onClick={() => handleDeleteRole(role)}
                                                            disabled={!canDeleteRoles}
                                                            title={canDeleteRoles ? "Delete this custom role" : "Requires roles.delete permission"}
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
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                    <div>
                                        <h3 className="font-semibold text-[#0F172A]">Permission Matrix</h3>
                                        <p className="text-xs text-[#94A3B8] mt-0.5">Configure every permission exposed by the backend access catalog</p>
                                    </div>
                                    <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
                                        <select className="h-9 w-full px-3 rounded-lg border border-[rgba(15,23,42,0.12)] bg-[#F8FAFC] text-sm text-[#475569] focus:outline-none sm:w-auto" value={matrixRole} onChange={(e) => setMatrixRole(e.target.value)}>
                                            {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                                        </select>
                                        <button
                                            onClick={handleSaveMatrix}
                                            disabled={savingMatrix || matrixReadOnly || !currentMatrixRole}
                                            title={matrixPermissionsProtected ? "System role permissions are read-only" : canAssignRolePermissions ? "Save permission changes" : "Requires roles.assign-permissions permission"}
                                            className="flex items-center justify-center gap-2 px-4 py-2 bg-[#0891B2] text-white rounded-lg text-sm font-medium hover:bg-[#0891B2]/90 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            {savingMatrix ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Save Changes
                                        </button>
                                    </div>
                                </div>

                                {currentMatrixRole && matrixReadOnly && (
                                    <div className="flex items-start gap-2 rounded-lg border border-[#D97706]/20 bg-[#D97706]/5 px-4 py-3 text-xs text-[#92400E]">
                                        <Lock size={14} className="mt-0.5 shrink-0" />
                                        <span>
                                            {matrixPermissionsProtected
                                                ? `${currentMatrixRole.name} is a protected system role. You can review its access, but its permissions cannot be changed.`
                                                : "You can review this role, but editing requires the Assign Permissions permission."}
                                        </span>
                                    </div>
                                )}

                                {currentMatrixRole && (
                                    <div className="bg-white rounded-lg card-shadow overflow-hidden">
                                        {isMobile ? (
                                            <div className="space-y-3 p-4">
                                                {permissionRows.map((row) => {
                                                    const primaryModule = getPrimaryModule(row, moduleGroups);
                                                    const rowActions = permissionActions.filter((action) => rowSupportsAction(row, action, moduleGroups));
                                                    return (
                                                        <div key={row.id} className="rounded-2xl border border-[rgba(15,23,42,0.06)] p-4">
                                                            <div className="mb-3 flex items-center gap-2">
                                                                <div className="h-2 w-2 rounded-full" style={{ backgroundColor: MODULE_COLORS[primaryModule] || "#94A3B8" }} />
                                                                <span className="font-medium text-[#0F172A]">{row.label}</span>
                                                            </div>
                                                            <div className="grid grid-cols-2 gap-2">
                                                                {rowActions.map((action) => {
                                                                    const isEnabled = rowHasAction(row, action, editedPerms, moduleGroups);
                                                                    const permission = getRowPermissions(row, moduleGroups).find((item) => item.action === action);
                                                                    return (
                                                                        <button
                                                                            key={action}
                                                                            disabled={matrixReadOnly}
                                                                            onClick={() => handleToggleRowPermission(row, action)}
                                                                            aria-pressed={isEnabled}
                                                                            title={permission?.description || permission?.name || getActionLabel(action)}
                                                                            className={cn(
                                                                                "flex min-h-10 items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium",
                                                                                matrixReadOnly && "cursor-not-allowed",
                                                                                isEnabled
                                                                                    ? "border-[#0891B2]/20 bg-[#0891B2] text-white"
                                                                                    : "border-[rgba(15,23,42,0.08)] bg-[#F8FAFC] text-[#475569]",
                                                                                !matrixReadOnly && !isEnabled && "hover:bg-[#F1F5F9]"
                                                                            )}
                                                                        >
                                                                            <span>{getActionLabel(action)}</span>
                                                                            {isEnabled ? <Check size={13} /> : <X size={13} />}
                                                                        </button>
                                                                    );
                                                                })}
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                        </div>
                                        ) : (
                                            <div className="responsive-table overflow-x-auto">
                                                <table className="w-full min-w-max text-xs">
                                                    <thead>
                                                        <tr className="bg-[#F8FAFC] border-b border-[rgba(15,23,42,0.08)]">
                                                            <th className="sticky left-0 z-10 w-52 min-w-52 bg-[#F8FAFC] px-4 py-3 text-left font-semibold text-[#475569]">Module</th>
                                                            {permissionActions.map((action) => (
                                                                <th key={action} className="min-w-28 whitespace-nowrap px-3 py-3 text-center font-semibold text-[#475569]">
                                                                    {getActionLabel(action)}
                                                                </th>
                                                            ))}
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {permissionRows.map((row) => {
                                                            const primaryModule = getPrimaryModule(row, moduleGroups);
                                                            return (
                                                                <tr key={row.id} className="border-b border-[rgba(15,23,42,0.04)] hover:bg-[#F8FAFC]">
                                                                    <td className="sticky left-0 z-[1] bg-white py-3 px-4">
                                                                        <div className="flex items-center gap-2">
                                                                            <div className="w-2 h-2 rounded-full" style={{ backgroundColor: MODULE_COLORS[primaryModule] || "#94A3B8" }} />
                                                                            <span className="font-medium text-[#0F172A]">{row.label}</span>
                                                                        </div>
                                                                    </td>
                                                                    {permissionActions.map((action) => {
                                                                        const isSupported = rowSupportsAction(row, action, moduleGroups);
                                                                        const isEnabled = rowHasAction(row, action, editedPerms, moduleGroups);
                                                                        const permission = getRowPermissions(row, moduleGroups).find((item) => item.action === action);
                                                                        return (
                                                                            <td key={action} className="px-3 py-3 text-center">
                                                                                {isSupported ? (
                                                                                    <button
                                                                                        disabled={matrixReadOnly}
                                                                                        onClick={() => handleToggleRowPermission(row, action)}
                                                                                        aria-pressed={isEnabled}
                                                                                        aria-label={`${isEnabled ? "Remove" : "Grant"} ${getActionLabel(action)} for ${row.label}`}
                                                                                        title={permission?.description || permission?.name || getActionLabel(action)}
                                                                                        className={cn(
                                                                                            "mx-auto flex h-7 w-7 items-center justify-center rounded-lg transition-all",
                                                                                            matrixReadOnly && "cursor-not-allowed",
                                                                                            isEnabled
                                                                                                ? "bg-[#0891B2] text-white"
                                                                                                : "bg-[#F1F5F9] text-[#CBD5E1]",
                                                                                            !matrixReadOnly && !isEnabled && "hover:bg-[#E2E8F0]"
                                                                                        )}
                                                                                    >
                                                                                        {isEnabled ? <Check size={14} /> : <X size={14} />}
                                                                                    </button>
                                                                                ) : (
                                                                                    <span className="text-[#CBD5E1]" aria-label="Not available">—</span>
                                                                                )}
                                                                            </td>
                                                                        );
                                                                    })}
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                        <div className="px-4 py-3 bg-[#F8FAFC] border-t border-[rgba(15,23,42,0.06)] flex flex-col gap-2 text-xs sm:flex-row sm:items-center sm:justify-between">
                                            <span className="text-[#94A3B8]">
                                                <strong className="text-[#0F172A]">{visiblePermissionCount}</strong> of <strong className="text-[#0F172A]">{allPermissions.length}</strong> permissions active across <strong className="text-[#0F172A]">{permissionRows.length}</strong> modules
                                            </span>
                                            {matrixPermissionsProtected && (
                                                <span className="flex items-center gap-1 text-[#D97706]">
                                                    <Lock size={12} /> Protected system role — view only
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Permission guidance */}
                                <div className="bg-white rounded-lg card-shadow p-5">
                                    <h4 className="font-semibold text-sm text-[#0F172A] mb-3">Permission Categories</h4>
                                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                                        {[
                                            { perm: "Read", desc: "View data, reports, analytics, and submissions", color: "#0891B2" },
                                            { perm: "Record Changes", desc: "Create, edit, import, export, download, and delete records", color: "#16A34A" },
                                            { perm: "Workflow", desc: "Assign, convert, send, approve, reject, publish, and run actions", color: "#D97706" },
                                            { perm: "Administration", desc: "Manage status, permissions, integrations, members, and settings", color: "#DC2626" },
                                        ].map((item) => (
                                            <div key={item.perm} className="p-3 rounded-lg border border-[rgba(15,23,42,0.06)]">
                                                <div className="flex items-center gap-2 mb-1">
                                                    <span className="w-2 h-2 rounded-full" style={{ backgroundColor: item.color }} />
                                                    <span className="text-xs font-semibold text-[#0F172A]">{item.perm}</span>
                                                </div>
                                                <p className="text-[10px] text-[#94A3B8]">{item.desc}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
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

                                <div className="bg-white rounded-lg card-shadow overflow-hidden">
                                    {isMobile ? (
                                        <div className="space-y-3 p-4">
                                            {filteredEmployees.map((emp) => {
                                                const initials = `${(emp.user?.firstName || "?")[0]}${(emp.user?.lastName || "?")[0]}`.toUpperCase();
                                                const status = emp.isActive ? "active" : "suspended";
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
                                                                disabled={!canAssignUserRoles || !emp.user?.id}
                                                                title={canAssignUserRoles ? "Assign a role to this user" : "Requires users.update and roles.assign-permissions permissions"}
                                                                onChange={(e) => handleChangeUserRole(emp.id, e.target.value)}
                                                            >
                                                                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                                                            </select>
                                                            <button disabled={!canManageUserStatus || !emp.user?.id} title={canManageUserStatus ? `${emp.isActive ? "Suspend" : "Activate"} this user account` : "Requires users.manage-status permission"} onClick={() => handleToggleUserStatus(emp.id)} className={cn("w-full rounded-xl px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50",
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
                                                                    disabled={!canAssignUserRoles || !emp.user?.id}
                                                                    title={canAssignUserRoles ? "Assign a role to this user" : "Requires users.update and roles.assign-permissions permissions"}
                                                                    onChange={(e) => handleChangeUserRole(emp.id, e.target.value)}
                                                                >
                                                                    {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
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
                                                                <button disabled={!canManageUserStatus || !emp.user?.id} title={canManageUserStatus ? `${emp.isActive ? "Suspend" : "Activate"} this user account` : "Requires users.manage-status permission"} onClick={() => handleToggleUserStatus(emp.id)} className={cn("px-2.5 py-1 rounded-lg text-[10px] font-medium disabled:cursor-not-allowed disabled:opacity-50",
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
                                    {filteredEmployees.length === 0 && (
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
        </div>
    );
}
