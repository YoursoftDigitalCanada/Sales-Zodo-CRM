import { beforeEach, describe, expect, it, vi } from "vitest";
import { loadOrganizationLinks, organizationRecordUrl } from "./organization-links";

const { get, getCalendarEvents } = vi.hoisted(() => ({ get: vi.fn(), getCalendarEvents: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { get } }));
vi.mock("@/features/calendar/services/calendar-service", () => ({ getCalendarEvents }));

describe("organization linked records", () => {
  beforeEach(() => {
    get.mockReset();
    getCalendarEvents.mockReset();
    get.mockResolvedValue({ data: { data: [] } });
    getCalendarEvents.mockResolvedValue([]);
  });

  it("queries tenant-scoped resource endpoints and the Meetings API for one organization", async () => {
    get.mockImplementation((path: string) => Promise.resolve({ data: { data: path === "/invoices" ? [{ id: "invoice-1" }] : [] } }));
    getCalendarEvents.mockResolvedValue([{ id: "meeting-1" }]);

    const result = await loadOrganizationLinks("org-1");

    expect(get).toHaveBeenCalledWith("/projects/pipeline/deals", { params: { clientId: "org-1", limit: 100 } });
    expect(get).toHaveBeenCalledWith("/invoices", { params: { clientId: "org-1", limit: 100 } });
    expect(getCalendarEvents).toHaveBeenCalledWith({ clientId: "org-1", limit: 100 }, "meetings");
    expect(result.data.invoices).toEqual([{ id: "invoice-1" }]);
    expect(result.data.meetings).toEqual([{ id: "meeting-1" }]);
    expect(result.errors).toEqual({});
  });

  it("marks only failed resources unavailable instead of treating them as empty", async () => {
    get.mockImplementation((path: string) => path === "/invoices"
      ? Promise.reject(new Error("Forbidden"))
      : Promise.resolve({ data: { data: path === "/contacts" ? [{ id: "contact-1" }] : [] } }));

    const result = await loadOrganizationLinks("org-1");

    expect(result.errors).toEqual({ invoices: true });
    expect(result.data.contacts).toEqual([{ id: "contact-1" }]);
    expect(result.data.invoices).toEqual([]);
  });

  it("opens linked sales records on their supported deep-link routes", () => {
    expect(organizationRecordUrl("leads", "lead-1")).toBe("/leads/lead-1");
    expect(organizationRecordUrl("deals", "deal-1")).toBe("/deals?dealId=deal-1");
    expect(organizationRecordUrl("contacts", "contact-1")).toBe("/contacts?contactId=contact-1");
    expect(organizationRecordUrl("tasks", "task-1")).toBe("/tasks?taskId=task-1");
    expect(organizationRecordUrl("meetings", "meeting-1")).toBe("/meetings?event=meeting-1");
    expect(organizationRecordUrl("proposals", "quote-1")).toBe("/proposals?quoteId=quote-1");
    expect(organizationRecordUrl("invoices", "invoice-1")).toBe("/invoice/invoice-1");
    expect(organizationRecordUrl("emails", "email-1")).toBeNull();
  });
});
