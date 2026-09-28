import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDealMeetings } from "./deal-meetings";

const { getCalendarEvents } = vi.hoisted(() => ({ getCalendarEvents: vi.fn() }));
vi.mock("@/features/calendar/services/calendar-service", () => ({ getCalendarEvents }));

describe("deal meetings", () => {
  beforeEach(() => getCalendarEvents.mockReset());

  it("loads manually linked and automated meetings through the Meetings API", async () => {
    getCalendarEvents
      .mockResolvedValueOnce([{ id: "manual", startTime: "2026-09-30T10:00:00Z" }])
      .mockResolvedValueOnce([{ id: "demo", startTime: "2026-09-29T10:00:00Z" }]);

    const meetings = await getDealMeetings("deal-1");

    expect(getCalendarEvents).toHaveBeenNthCalledWith(1, {
      referenceDoctype: "CRM Deal",
      referenceDocname: "deal-1",
    }, "meetings");
    expect(getCalendarEvents).toHaveBeenNthCalledWith(2, {
      referenceDoctype: "DealAutomation",
      referenceDocname: "deal-1:demo",
    }, "meetings");
    expect(meetings.map((meeting) => meeting.id)).toEqual(["demo", "manual"]);
  });

  it("deduplicates repeated meetings", async () => {
    getCalendarEvents
      .mockResolvedValueOnce([{ id: "same", startTime: "2026-09-30T10:00:00Z" }])
      .mockResolvedValueOnce([{ id: "same", startTime: "2026-09-30T10:00:00Z" }]);

    expect(await getDealMeetings("deal-1")).toHaveLength(1);
  });

  it("propagates a load failure instead of presenting an empty deal history", async () => {
    getCalendarEvents.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Meetings unavailable"));

    await expect(getDealMeetings("deal-1")).rejects.toThrow("Meetings unavailable");
  });
});
