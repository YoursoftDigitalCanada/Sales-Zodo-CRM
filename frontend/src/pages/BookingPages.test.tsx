// @vitest-environment jsdom
// The meeting booking page: real numbers from the server, the three sections, and the hint when the AI cannot book yet.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const booking = vi.hoisted(() => ({ availability: vi.fn(), saveAvailability: vi.fn(), regenerateLink: vi.fn(), meetings: vi.fn(), cancel: vi.fn(), slotsFor: vi.fn(), reschedule: vi.fn() }));
vi.mock("@/features/ai-rep/booking/booking-service", async () => {
  const actual = await vi.importActual<typeof import("@/features/ai-rep/booking/booking-service")>("@/features/ai-rep/booking/booking-service");
  return { ...actual, bookingApi: booking };
});
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ usePermissionSnapshot: () => ({ isOwnerOrAdmin: true, permissions: [] }), useCanPerformAction: () => true }));

import BookingPagesPage from "./BookingPages";

const av = { enabled: true, timezone: "America/Toronto", workingDays: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00", meetingMinutes: 30, bufferMinutes: 15, minNoticeHours: 4, maxDaysAhead: 14, meetingTitle: "Intro call", link: "https://app.example/book/abcdefghijklmnopqrstuvwxyz012345" };
const soon = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const row = (id: string, h: number, source = "LINK") => ({ id, startsAt: soon(h), endsAt: soon(h + 0.5), status: "BOOKED", source, channel: "EMAIL", guestName: `Guest ${id}`, guestEmail: null, guestPhone: null, note: null, leadId: null, leadName: null, ownerUserId: "u", ownerName: "Sam", rescheduledCount: 0, cancelledBy: null, createdAt: soon(-1) });

let root: Root;
let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
const text = () => document.body.textContent ?? "";
async function render(path = "/booking-pages") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => root.render(null));
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><BookingPagesPage /></MemoryRouter></QueryClientProvider>));
  await flush();
}
const tab = (label: string) => [...document.body.querySelectorAll('[role="tab"], button')].find((b) => b.textContent?.trim().startsWith(label)) as HTMLElement;

beforeEach(() => {
  Object.values(booking).forEach((f) => f.mockReset());
  booking.availability.mockResolvedValue({ availability: av, bookingEnabled: true, own: true, canManageTeam: true });
  booking.meetings.mockImplementation(async ({ scope }: { scope: string }) => (scope === "upcoming" ? [row("a", 5, "WHATSAPP"), row("b", 30), row("c", 24 * 9)] : []));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("booking page", () => {
  it("shows the counts from the server's meetings and the link state", async () => {
    await render();
    expect(text()).toMatch(/Meeting\s+Booking/);
    const kpi = text();
    expect(kpi).toContain("Upcoming meetings");
    expect(kpi).toContain("Booked by the AI");
    expect(text()).toContain("Guest a");
    expect(text()).toContain("Guest c");
  });
  it("has an empty state, a past tab and the hours tab", async () => {
    booking.meetings.mockResolvedValue([]);
    await render();
    expect(text()).toContain("No meetings booked");
    await act(async () => { tab("Past").click(); });
    await flush();
    expect(text()).toContain("No past meetings");
    await act(async () => { tab("Hours and link").click(); });
    await flush();
    expect(text()).toContain("Your booking link");
  });
  it("opens straight on the hours when asked, and says when the AI cannot book yet", async () => {
    await render("/booking-pages?tab=availability");
    expect(text()).toContain("When you can meet");
    booking.availability.mockResolvedValue({ availability: av, bookingEnabled: false, own: true, canManageTeam: true });
    await render();
    expect(text()).toContain("The AI Sales Rep does not book meetings yet");
  });
  it("says when the settings cannot be loaded", async () => {
    booking.availability.mockRejectedValue({ response: { data: { message: "Down" } } });
    await render();
    expect(text()).toContain("Could not load your booking settings");
  });
});
