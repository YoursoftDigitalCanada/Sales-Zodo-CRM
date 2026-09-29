import { beforeEach, describe, expect, it, vi } from "vitest";
import { assignPermissionsToRole, fetchEmployees, fetchRole, fetchRoles } from "./roles-api";

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: api }));

describe("roles page API contract", () => {
    beforeEach(() => {
        api.get.mockReset();
        api.post.mockReset();
    });

    it("loads every role page using the backend pagination metadata", async () => {
        api.get
            .mockResolvedValueOnce({ data: { data: [{ id: "first" }], meta: { hasNextPage: true } } })
            .mockResolvedValueOnce({ data: { data: [{ id: "second" }], meta: { hasNextPage: false } } });
        await expect(fetchRoles()).resolves.toEqual([{ id: "first" }, { id: "second" }]);
        expect(api.get).toHaveBeenNthCalledWith(1, "/roles", { params: { page: 1, limit: 100 } });
        expect(api.get).toHaveBeenNthCalledWith(2, "/roles", { params: { page: 2, limit: 100 } });
    });

    it("loads every employee page and reads a single role for save recovery", async () => {
        api.get
            .mockResolvedValueOnce({ data: { data: [{ id: "one" }], meta: { hasNextPage: true } } })
            .mockResolvedValueOnce({ data: { data: [{ id: "two" }], meta: { hasNextPage: false } } })
            .mockResolvedValueOnce({ data: { data: { id: "role-one", permissions: [] } } });
        await expect(fetchEmployees()).resolves.toEqual([{ id: "one" }, { id: "two" }]);
        expect(api.get).toHaveBeenNthCalledWith(1, "/employees", { params: { page: 1, limit: 200 } });
        expect(api.get).toHaveBeenNthCalledWith(2, "/employees", { params: { page: 2, limit: 200 } });
        await expect(fetchRole("role-one")).resolves.toEqual({ id: "role-one", permissions: [] });
        expect(api.get).toHaveBeenNthCalledWith(3, "/roles/role-one");
    });

    it("does not treat a response without saved permissions as success", async () => {
        api.post.mockResolvedValueOnce({ data: { success: true } });
        await expect(assignPermissionsToRole("role-one", ["permission-one"])).rejects.toThrow("did not confirm");
        expect(api.post).toHaveBeenCalledWith("/permissions/roles/role-one/assign", { permissionIds: ["permission-one"] });
    });
});
