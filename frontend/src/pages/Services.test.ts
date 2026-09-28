import { describe, expect, it } from "vitest";
import { parseServicesResponse } from "./Services";

describe("Services API list response", () => {
  it("reads paginated services from the backend response", () => {
    const payload = { success: true, data: [{ id: "service-1", name: "Implementation", isActive: true }], meta: { hasNextPage: true } };
    expect(parseServicesResponse(payload)).toEqual({
      services: [{ id: "service-1", name: "Implementation", isActive: true }],
      hasNextPage: true,
    });
  });

  it("treats a malformed successful response as an error instead of showing a false empty state", () => {
    expect(() => parseServicesResponse({ success: true, data: { data: null } })).toThrow("expected format");
  });
});
