// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RolesPage from "./RolesPage";
import type { ApiPermission, ApiRole } from "./roles-api";

const mocks = vi.hoisted(() => ({
    fetchRoles: vi.fn(), fetchRole: vi.fn(), fetchAllPermissions: vi.fn(), fetchEmployees: vi.fn(),
    assignPermissionsToRole: vi.fn(), createRole: vi.fn(), deleteRole: vi.fn(),
    fetchAccessAuditLogs: vi.fn(), exportAuditLogs: vi.fn(), updateUserRole: vi.fn(), updateUserStatus: vi.fn(),
    toast: vi.fn(), mobile: false, actorPermissions: [] as string[],
}));

vi.mock("./roles-api", () => mocks);
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => ({ isMobile: mocks.mobile }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({
    useCanPerformAction: () => true,
    useHasPermission: () => true,
    usePermissionSnapshot: () => ({ permissions: mocks.actorPermissions }),
}));
vi.mock("@/features/auth/lib/auth-storage", () => ({ getStoredEmployee: () => ({ role: { name: "Manager", isSystemRole: true } }) }));
vi.mock("@/lib/public-product-config", () => ({ isRoofingProductVariant: false }));

const permissions: ApiPermission[] = [
    { id: "tasks-view", code: "tasks.view", module: "tasks", action: "view", name: "View tasks", description: null },
    { id: "calls-view", code: "calls.view", module: "calls", action: "view", name: "View calls", description: null },
    { id: "leads-view", code: "leads.view", module: "leads", action: "view", name: "View leads", description: null },
    { id: "invoices-view", code: "invoices.view", module: "invoices", action: "view", name: "View invoices", description: null },
    { id: "legacy-view", code: "expenses.view", module: "expenses", action: "view", name: "View legacy expenses", description: null },
];

const role = (id: string, name: string, permissionIds: string[], isSystemRole = false): ApiRole => ({
    id, name, description: name + " access", isSystemRole, isDefault: false, employeesCount: 2,
    createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
    permissions: permissions.filter((permission) => permissionIds.includes(permission.id)).map(({ id: permissionId, code, name: permissionName }) => ({ id: permissionId, code, name: permissionName })),
});

const roles = [
    role("sales", "Sales", ["tasks-view", "leads-view", "legacy-view"]),
    role("finance", "Finance", ["invoices-view"]),
    role("owner", "Owner", [], true),
];

describe("role permission editing", () => {
    let container: HTMLDivElement;
    let root: Root;

    beforeEach(() => {
        vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
        mocks.mobile = false;
        mocks.actorPermissions = permissions.map((permission) => permission.code);
        for (const mock of Object.values(mocks)) if (typeof mock === "function") mock.mockReset();
        mocks.fetchRoles.mockResolvedValue(roles);
        mocks.fetchAllPermissions.mockResolvedValue(permissions);
        mocks.fetchEmployees.mockResolvedValue([]);
        mocks.fetchRole.mockResolvedValue(roles[0]);
        container = document.createElement("div");
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(async () => {
        await act(async () => root.unmount());
        container.remove();
        vi.unstubAllGlobals();
    });

    const button = (name: string) => [...document.querySelectorAll("button")].find((item) => item.textContent?.trim() === name || item.getAttribute("aria-label") === name) as HTMLButtonElement | undefined;
    const click = async (name: string) => {
        const target = button(name);
        expect(target, name).toBeDefined();
        await act(async () => target!.click());
    };
    const selectRole = async (id: string) => {
        const select = document.querySelector<HTMLSelectElement>("#matrix-role")!;
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(select, id);
            select.dispatchEvent(new Event("change", { bubbles: true }));
        });
    };
    const openMatrix = async () => {
        await act(async () => root.render(<RolesPage />));
        await click("Permission Matrix");
    };

    it("shows exact grants and guards role switching with unsaved changes", async () => {
        await openMatrix();
        expect(document.body.textContent).not.toContain("Effective via tasks.view");
        expect(document.body.textContent).toContain("Calls0 of 1 directly assignedViewNot granted");
        expect(button("Grant direct View for Calls")?.getAttribute("aria-pressed")).toBe("false");
        await click("Revoke direct View for Leads");
        expect(document.body.textContent).toContain("0 grants and 1 revocations not saved");
        await selectRole("finance");
        expect(document.querySelector<HTMLSelectElement>("#matrix-role")?.value).toBe("sales");
        expect(document.body.textContent).toContain("Discard permission changes?");
        await click("Keep Editing");
        expect(document.querySelector<HTMLSelectElement>("#matrix-role")?.value).toBe("sales");
        await selectRole("finance");
        await click("Discard & Continue");
        expect(document.querySelector<HTMLSelectElement>("#matrix-role")?.value).toBe("finance");
        expect(document.body.textContent).toContain("No unsaved changes");
    });

    it("reviews grants and revocations, preserves hidden assignments, and only reports confirmed success", async () => {
        await openMatrix();
        await click("Grant direct View for Calls");
        await click("Revoke direct View for Leads");
        await click("Review & Save");
        expect(document.body.textContent).toContain("Grant Calls");
        expect(document.body.textContent).toContain("Revoke Leads");
        mocks.assignPermissionsToRole.mockResolvedValue(permissions.filter((permission) => ["tasks-view", "calls-view", "legacy-view"].includes(permission.id)));
        await click("Confirm Save");
        expect(mocks.assignPermissionsToRole).toHaveBeenCalledWith("sales", expect.arrayContaining(["tasks-view", "calls-view", "legacy-view"]));
        expect(mocks.assignPermissionsToRole.mock.calls[0][1]).not.toContain("leads-view");
        expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Permissions Saved" }));
        expect(document.body.textContent).toContain("No unsaved changes");
    });

    it("keeps the draft and requires a refresh after an unconfirmed save", async () => {
        await openMatrix();
        await click("Revoke direct View for Leads");
        mocks.assignPermissionsToRole.mockRejectedValue(new Error("Connection lost"));
        await click("Review & Save");
        await click("Confirm Save");
        expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Permissions Saved" }));
        expect(document.querySelector('[role="alert"]')?.textContent).toContain("Refresh the saved role before retrying");
        expect(button("Review & Save")?.disabled).toBe(true);
        await click("Refresh Saved Role");
        expect(mocks.fetchRole).toHaveBeenCalledWith("sales");
        expect(button("Review & Save")?.disabled).toBe(false);
    });

    it("blocks a stale replace-all save when another admin changed the role", async () => {
        await openMatrix();
        await click("Revoke direct View for Leads");
        mocks.fetchRole.mockResolvedValueOnce(role("sales", "Sales", ["tasks-view", "leads-view", "calls-view", "legacy-view"]));
        await click("Review & Save");
        await click("Confirm Save");
        expect(mocks.assignPermissionsToRole).not.toHaveBeenCalled();
        expect(document.querySelector('[role="alert"]')?.textContent).toContain("changed on the server");
        expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Permissions Saved" }));
    });

    it("does not report success when the server returns a different permission set", async () => {
        await openMatrix();
        await click("Revoke direct View for Leads");
        mocks.assignPermissionsToRole.mockResolvedValue(permissions.filter((permission) => ["tasks-view", "leads-view", "legacy-view"].includes(permission.id)));
        await click("Review & Save");
        await click("Confirm Save");
        expect(document.querySelector('[role="alert"]')?.textContent).toContain("different permission set");
        expect(mocks.toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Permissions Saved" }));
    });

    it("shows system-role bypass access without offering edits", async () => {
        mocks.mobile = true;
        await openMatrix();
        await selectRole("owner");
        expect(document.body.textContent).toContain("System access");
        expect(button("Grant direct View for Tasks")?.disabled).toBe(true);
        expect(button("Review & Save")?.disabled).toBe(true);
    });

    it("does not offer grants the actor does not hold", async () => {
        mocks.actorPermissions = ["tasks.view", "leads.view"];
        await openMatrix();
        expect(button("Grant direct View for Calls")?.disabled).toBe(true);
        expect(document.body.textContent).toContain("Cannot grant from your access");
        await click("Revoke direct View for Leads");
        expect(document.body.textContent).toContain("Pending revoke");
    });

    it("confirms a suspend, locks the row while saving, and keeps the page on screen", async () => {
        mocks.fetchEmployees.mockResolvedValue([{
            id: "emp-1", employeeNumber: null, department: "Sales", position: null, isActive: true, createdAt: "2026-01-01T00:00:00.000Z",
            user: { id: "user-1", email: "jo@example.com", firstName: "Jo", lastName: "", status: "ACTIVE", lastLoginAt: null },
            role: null,
        }]);
        let resolveStatus: () => void = () => undefined;
        mocks.updateUserStatus.mockImplementation(() => new Promise<void>((resolve) => { resolveStatus = resolve; }));
        await act(async () => root.render(<RolesPage />));
        await click("User Assignments");

        const roleSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Role for Jo"]');
        expect(roleSelect?.value).toBe("");
        expect(roleSelect?.selectedOptions[0]?.textContent).toBe("No role assigned");

        await click("Suspend");
        expect(mocks.updateUserStatus).not.toHaveBeenCalled();
        expect(document.body.textContent).toContain("Suspend Jo?");

        await click("Confirm");
        expect(mocks.updateUserStatus).toHaveBeenCalledWith("user-1", "SUSPENDED");
        expect(button("Saving…")?.disabled).toBe(true);

        await act(async () => resolveStatus());
        expect(mocks.fetchEmployees).toHaveBeenCalledTimes(2);
        expect(document.body.textContent).not.toContain("Loading roles");
        expect(document.querySelector('select[aria-label="Role for Jo"]')).not.toBeNull();
    });

    it("creates a role only once when Create is clicked twice", async () => {
        let resolveCreate: (value: ApiRole) => void = () => undefined;
        mocks.createRole.mockImplementation(() => new Promise<ApiRole>((resolve) => { resolveCreate = resolve; }));
        await act(async () => root.render(<RolesPage />));
        await click("New Role");
        const nameInput = document.querySelector<HTMLInputElement>("#create-role-name")!;
        expect(document.querySelector('label[for="create-role-name"]')).not.toBeNull();
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(nameInput, "Estimator");
            nameInput.dispatchEvent(new Event("input", { bubbles: true }));
        });
        await click("Create Role");
        expect(button("Creating…")?.disabled).toBe(true);
        await act(async () => button("Creating…")?.click());
        expect(mocks.createRole).toHaveBeenCalledTimes(1);
        await act(async () => resolveCreate(role("estimator", "Estimator", [])));
    });
});
