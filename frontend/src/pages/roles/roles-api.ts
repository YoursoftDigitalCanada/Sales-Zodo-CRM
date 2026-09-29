import api from "@/lib/axios";

// ============================================
// ROLES API
// ============================================

export interface ApiRole {
    id: string;
    name: string;
    description: string | null;
    isSystemRole: boolean;
    isDefault: boolean;
    employeesCount: number;
    createdAt: string;
    updatedAt: string;
    permissions: Array<{ id: string; code: string; name: string }>;
}

export interface ApiPermission {
    id: string;
    code: string;
    name: string;
    description: string | null;
    module: string;
    action: string;
}

export interface ApiEmployee {
    id: string;
    employeeNumber: string | null;
    department: string | null;
    position: string | null;
    isActive: boolean;
    createdAt: string;
    user?: { id: string; email: string; firstName: string; lastName: string; status: ApiUserStatus; lastLoginAt: string | null };
    role?: { id: string; name: string } | null;
}

export type ApiUserStatus = "ACTIVE" | "INACTIVE" | "SUSPENDED" | "PENDING_VERIFICATION";

export interface ApiAuditLog {
    id: string;
    action: string;
    module: string;
    description: string;
    entityType?: string;
    entityId?: string;
    requestPath?: string;
    createdAt: string;
    user?: {
        id: string;
        email: string;
        firstName: string;
        lastName: string;
    };
}

// --- Roles ---

export async function fetchRoles(): Promise<ApiRole[]> {
    const roles: ApiRole[] = [];
    let page = 1;
    let hasNextPage = true;
    while (hasNextPage) {
        const res = await api.get("/roles", { params: { page, limit: 100 } });
        roles.push(...(res.data?.data || []));
        hasNextPage = res.data?.meta?.hasNextPage === true;
        page += 1;
    }
    return roles;
}

export async function fetchRole(id: string): Promise<ApiRole> {
    const res = await api.get(`/roles/${id}`);
    return res.data?.data;
}

export async function createRole(data: { name: string; description?: string; permissionIds?: string[] }): Promise<ApiRole> {
    const res = await api.post("/roles", data);
    return res.data?.data;
}

export async function updateRole(id: string, data: { name?: string; description?: string; permissionIds?: string[] }): Promise<ApiRole> {
    const res = await api.put(`/roles/${id}`, data);
    return res.data?.data;
}

export async function deleteRole(id: string): Promise<void> {
    await api.delete(`/roles/${id}`);
}

// --- Permissions ---

export async function fetchAllPermissions(): Promise<ApiPermission[]> {
    const res = await api.get("/permissions");
    return res.data?.data || [];
}

export async function fetchPermissionModules(): Promise<string[]> {
    const res = await api.get("/permissions/modules");
    return res.data?.data || [];
}

export async function assignPermissionsToRole(roleId: string, permissionIds: string[]): Promise<ApiPermission[]> {
    const res = await api.post(`/permissions/roles/${roleId}/assign`, { permissionIds });
    if (!Array.isArray(res.data?.data)) {
        throw new Error("The server did not confirm the saved permissions.");
    }
    return res.data.data;
}

// --- Employees (for Users tab) ---

export async function fetchEmployees(): Promise<ApiEmployee[]> {
    const employees: ApiEmployee[] = [];
    let page = 1;
    let hasNextPage = true;
    while (hasNextPage) {
        const res = await api.get("/employees", { params: { page, limit: 200 } });
        employees.push(...(res.data?.data || []));
        hasNextPage = res.data?.meta?.hasNextPage === true;
        page += 1;
    }
    return employees;
}

export async function updateEmployee(id: string, data: { roleId?: string; isActive?: boolean }): Promise<ApiEmployee> {
    const res = await api.put(`/employees/${id}`, data);
    return res.data?.data;
}

// --- Users (role and status changes must use the account-level APIs) ---

export async function updateUserRole(userId: string, roleId: string): Promise<void> {
    await api.put(`/users/${userId}/role`, { roleId });
}

export async function updateUserStatus(userId: string, status: ApiUserStatus): Promise<void> {
    await api.patch(`/users/${userId}/status`, { status });
}

// --- Audit logs ---

export async function fetchAccessAuditLogs(): Promise<ApiAuditLog[]> {
    const res = await api.get("/audit-logs", {
        params: { page: 1, limit: 250, sortBy: "createdAt", sortOrder: "desc" },
    });
    const logs = (res.data?.data || []) as ApiAuditLog[];

    return logs.filter((log) => (
        ["roles", "permissions", "users", "employees"].includes(log.module)
        || log.action === "PERMISSION_CHANGE"
    ));
}

export async function exportAuditLogs(): Promise<Blob> {
    const res = await api.get("/audit-logs/export", {
        params: { page: 1, limit: 5000, sortBy: "createdAt", sortOrder: "desc" },
        responseType: "blob",
    });
    return res.data as Blob;
}
