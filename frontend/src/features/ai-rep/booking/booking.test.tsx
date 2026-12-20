// @vitest-environment jsdom
// AI Sales Rep Phase 4 A5: the booking screens. Availability form, meetings list (move, cancel), the AI switch, and the
// public booking page (book, taken time, move, cancel, bad link). Every state has a clear screen; every button works.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll, afterAll } from "vitest";

const booking = vi.hoisted(() => ({ availability: vi.fn(), saveAvailability: vi.fn(), regenerateLink: vi.fn(), meetings: vi.fn(), cancel: vi.fn(), slotsFor: vi.fn(), reschedule: vi.fn() }));
const pub = vi.hoisted(() => ({ page: vi.fn(), slots: vi.fn(), book: vi.fn(), meeting: vi.fn(), meetingSlots: vi.fn(), move: vi.fn(), cancel: vi.fn(), icsUrl: vi.fn((t: string) => `/api/v1/public/booking/manage/${t}/ics`) }));
const aiRep = vi.hoisted(() => ({ updateSettings: vi.fn() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
const perms = vi.hoisted(() => ({ view: true }));

vi.mock("./booking-service", async () => {
  const actual = await vi.importActual<typeof import("./booking-service")>("./booking-service");
  return { ...actual, bookingApi: booking, publicBookingApi: pub };
});
vi.mock("../services/ai-rep-service", () => ({ aiRepApi: aiRep }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: true, permissions: [] }),
  useCanPerformAction: () => perms.view,
}));

import { PublicBookingError, type Availability, type Meeting } from "./booking-service";
import { AvailabilityForm } from "./AvailabilityForm";
import { MeetingsPanel } from "./MeetingsPanel";
import { LeadMeetingsCard } from "./LeadMeetingsCard";
import { UpcomingMeetingsCard } from "./UpcomingMeetingsCard";
import { MeetingsSettings } from "../components/MeetingsSettings";
import PublicBookingPage from "@/pages/PublicBooking";
import { dateTimeLabel, dayKey, groupByDay, minutesLabel, sourceLabel, validZone, windowValid, zoneOptions } from "./booking-format";
import { eventLabel, outcomeLabel } from "../ai-rep-format";

// The fixtures use fixed December 2026 dates: hold the clock (Date only, timers stay real) so "upcoming" does not depend on the day the tests run.
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T12:00:00.000Z") }); });
afterAll(() => { vi.useRealTimers(); });

const availability = (over: Partial<Availability> = {}): Availability => ({
  enabled: true, timezone: "America/Toronto", workingDays: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00", meetingMinutes: 30, bufferMinutes: 15,
  minNoticeHours: 4, maxDaysAhead: 14, meetingTitle: "Intro call", link: "https://app.example/book/abcdefghijklmnopqrstuvwxyz012345", ...over,
});
const meeting = (over: Partial<Meeting> = {}): Meeting => ({
  id: "m1", startsAt: "2026-12-10T15:00:00.000Z", endsAt: "2026-12-10T15:30:00.000Z", status: "BOOKED", source: "LINK", channel: "EMAIL", guestName: "Ada Lovelace",
  guestEmail: "ada@x.example", guestPhone: null, note: null, leadId: "l1", leadName: "Ada L", ownerUserId: "u1", ownerName: "Sam", rescheduledCount: 0, cancelledBy: null,
  createdAt: "2026-12-09T10:00:00.000Z", ...over,
});
const slot = (iso: string) => ({ startsAt: iso, endsAt: new Date(new Date(iso).getTime() + 30 * 60_000).toISOString() });
const SLOTS = [slot("2026-12-10T15:00:00.000Z"), slot("2026-12-10T15:30:00.000Z"), slot("2026-12-11T14:00:00.000Z")];

let root: Root;
let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(ui: React.ReactNode, path = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(null)); // a fresh mount every time
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";
const button = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label) as HTMLButtonElement | undefined;
const buttonStarting = (label: string) => [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim().startsWith(label)) as HTMLButtonElement | undefined;
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("element not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
};
const byLabel = (l: string) => document.body.querySelector(`[aria-label="${l}"]`) as HTMLElement;
const byId = (id: string) => document.getElementById(id) as HTMLInputElement;

beforeEach(() => {
  [...Object.values(booking), ...Object.values(pub), ...Object.values(aiRep), toast].forEach((fn) => fn.mockReset());
  pub.icsUrl.mockImplementation((t: string) => `/api/v1/public/booking/manage/${t}/ics`);
  perms.view = true;
  booking.availability.mockResolvedValue({ availability: availability(), bookingEnabled: true, own: true, canManageTeam: true });
  booking.meetings.mockResolvedValue([meeting()]);
  booking.saveAvailability.mockResolvedValue({ availability: availability() });
  booking.slotsFor.mockResolvedValue({ timezone: "America/Toronto", slots: SLOTS });
  booking.cancel.mockResolvedValue({ meeting: meeting({ status: "CANCELLED" }) });
  booking.reschedule.mockResolvedValue({ meeting: meeting() });
  aiRep.updateSettings.mockResolvedValue({ settings: {}, knowledgeReady: true });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("format helpers", () => {
  it("groups free times by day in the chosen zone, not the browser's", () => {
    const late = [slot("2026-12-11T03:00:00.000Z"), slot("2026-12-11T15:00:00.000Z")];
    expect(groupByDay(late, "America/Toronto").map((d) => d.key)).toEqual(["2026-12-10", "2026-12-11"]);
    expect(groupByDay(late, "UTC").map((d) => d.key)).toEqual(["2026-12-11"]);
    expect(dayKey("2026-12-11T03:00:00.000Z", "Europe/Paris")).toBe("2026-12-11");
  });
  it("shows a time with a day and the zone it is in", () => {
    expect(dateTimeLabel("2026-12-10T15:00:00.000Z", "America/Toronto")).toBe("Thursday, December 10, 10:00 am");
    expect(dateTimeLabel("2026-12-10T15:00:00.000Z", "Europe/London")).toBe("Thursday, December 10, 3:00 pm");
    expect(dateTimeLabel("2026-12-10T15:00:00.000Z", "Not/AZone")).toMatch(/3:00 pm/); // falls back to UTC
  });
  it("small rules", () => {
    expect(windowValid("09:00", "17:00")).toBe(true);
    expect(windowValid("17:00", "09:00")).toBe(false);
    expect(windowValid("", "09:00")).toBe(false);
    expect(validZone("Mars/Base")).toBeNull();
    expect(validZone("Europe/Paris")).toBe("Europe/Paris");
    expect(zoneOptions(["Pacific/Auckland", "bad"])).toContain("Pacific/Auckland");
    expect(zoneOptions(["bad"])).not.toContain("bad");
    expect(minutesLabel(30)).toBe("30 minutes");
    expect(minutesLabel(60)).toBe("1 hour");
    expect(minutesLabel(120)).toBe("2 hours");
    expect(sourceLabel("WHATSAPP")).toMatch(/AI over WhatsApp/);
    expect(sourceLabel("toString")).toBe("Booked");
    expect(sourceLabel(null)).toBe("Booked");
  });
  it("names the new events and outcome in plain words", () => {
    expect(eventLabel("MEETING_OFFERED")).toBe("Meeting times offered");
    expect(eventLabel("MEETING_BOOKED")).toBe("Meeting booked");
    expect(eventLabel("MEETING_CANCELLED")).toBe("Meeting cancelled");
    expect(eventLabel("MEETING_RESCHEDULED")).toBe("Meeting moved");
    expect(eventLabel("MEETING_REMINDER")).toBe("Meeting reminder sent");
    expect(outcomeLabel("MEETING_BOOKED")).toBe("Meeting booked");
  });
});

describe("availability form", () => {
  it("shows the link and the hours, and saves only what is valid, without the link", async () => {
    await render(<AvailabilityForm />);
    expect(text()).toContain("Your booking link");
    expect((byLabel("Your booking link") as HTMLInputElement).value).toContain("/book/");
    expect(button("Save availability")?.disabled).toBe(true); // nothing changed
    await setValue(byId("") ?? (document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement), "45");
    expect(button("Save availability")?.disabled).toBe(false);
    await click(button("Save availability"));
    expect(booking.saveAvailability).toHaveBeenCalledTimes(1);
    const sent = booking.saveAvailability.mock.calls[0][0];
    expect(sent.meetingMinutes).toBe(45);
    expect(sent).not.toHaveProperty("link");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Availability saved" }));
  });
  it("blocks a window that ends before it starts and a length out of range", async () => {
    await render(<AvailabilityForm />);
    const times = [...document.body.querySelectorAll('input[type="time"]')] as HTMLInputElement[];
    await setValue(times[1], "08:00");
    expect(text()).toContain("Must be later than the start");
    expect(button("Save availability")?.disabled).toBe(true);
    await setValue(times[1], "17:00");
    await setValue(document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement, "5");
    expect(button("Save availability")?.disabled).toBe(true);
    expect(text()).toContain("10 to 180");
  });
  it("keeps an emptied number field empty while retyping, and waits to save", async () => {
    await render(<AvailabilityForm />);
    const length = document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement;
    await setValue(length, "");
    expect(length.value).toBe("");
    expect(button("Save availability")?.disabled).toBe(true);
    await setValue(length, "45");
    expect(length.value).toBe("45");
    expect(button("Save availability")?.disabled).toBe(false);
  });
  it("blocks a meeting longer than the booking window", async () => {
    await render(<AvailabilityForm />);
    const times = [...document.body.querySelectorAll('input[type="time"]')] as HTMLInputElement[];
    await setValue(times[1], "09:15");
    await setValue(document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement, "60");
    expect(text()).toContain("Longer than your hours");
    expect(button("Save availability")?.disabled).toBe(true);
  });
  it("needs at least one day, and a day can be switched off and on", async () => {
    await render(<AvailabilityForm />);
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await click(button(d));
    expect(button("Save availability")?.disabled).toBe(true);
    await click(button("Sat"));
    expect(button("Sat")?.getAttribute("aria-pressed")).toBe("true");
    expect(button("Save availability")?.disabled).toBe(false);
    await click(button("Undo changes"));
    expect(button("Mon")?.getAttribute("aria-pressed")).toBe("true");
  });
  it("copies the link, opens it, and makes a new one only after a second click", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    booking.regenerateLink.mockResolvedValue({ availability: availability({ link: "https://app.example/book/NEWTOKENNEWTOKENNEWTOKENNEWTOKEN12" }) });
    await render(<AvailabilityForm />);
    await click(button("Copy link"));
    expect(writeText).toHaveBeenCalledWith(availability().link);
    expect((document.body.querySelector('a[href^="https://app.example/book/"]') as HTMLAnchorElement).target).toBe("_blank");
    await click(button("Make a new link"));
    expect(booking.regenerateLink).not.toHaveBeenCalled();
    await click(button("Keep this one"));
    expect(button("Yes, make a new link")).toBeUndefined();
    await click(button("Make a new link"));
    await click(button("Yes, make a new link"));
    expect(booking.regenerateLink).toHaveBeenCalledTimes(1);
  });
  it("says so when it cannot load, and tries again", async () => {
    booking.availability.mockRejectedValueOnce({ response: { data: { message: "Boom" } } });
    await render(<AvailabilityForm />);
    expect(text()).toContain("Could not load your availability. Boom");
    await click(button("Try again"));
    expect(text()).toContain("Your booking link");
  });
  it("can switch the link off", async () => {
    await render(<AvailabilityForm />);
    await click(byLabel("Accept bookings on your link"));
    await click(button("Save availability"));
    expect(booking.saveAvailability.mock.calls[0][0].enabled).toBe(false);
  });
});

describe("meetings list", () => {
  it("shows when, who, where it came from and the lead, in the owner's zone", async () => {
    booking.meetings.mockResolvedValue([meeting(), meeting({ id: "m2", source: "WHATSAPP", guestName: "Bo", leadId: null, leadName: null, rescheduledCount: 2, note: "Call me" })]);
    await render(<MeetingsPanel scope="upcoming" title="Upcoming" emptyTitle="None" />);
    expect(booking.meetings).toHaveBeenCalledWith({ scope: "upcoming", leadId: undefined, limit: undefined });
    expect(text()).toContain("Thursday, December 10, 10:00 am");
    expect(text()).toContain("Ada Lovelace");
    expect(text()).toContain("Booked by link");
    expect(text()).toContain("Booked by AI over WhatsApp");
    expect(text()).toContain("moved 2×");
    expect(text()).toContain("Call me");
    expect(text()).toContain("AI booked");
    expect(document.body.querySelector('a[href="/leads/l1"]')).not.toBeNull();
  });
  it("has a loading, an empty and an error state", async () => {
    booking.meetings.mockResolvedValue([]);
    await render(<MeetingsPanel scope="upcoming" title="Upcoming" emptyTitle="No meetings booked" emptyBody="Share your link." />);
    expect(text()).toContain("No meetings booked");
    booking.meetings.mockRejectedValue({ response: { data: { message: "Down" } } });
    await render(<MeetingsPanel scope="past" title="Past" emptyTitle="None" />);
    expect(text()).toContain("Could not load meetings. Down");
    booking.meetings.mockResolvedValue([meeting()]);
    await click(button("Try again"));
    expect(text()).toContain("Ada Lovelace");
  });
  it("cancels only after a confirmation, and keeps it when told to", async () => {
    await render(<MeetingsPanel scope="upcoming" title="Upcoming" emptyTitle="None" />);
    await click(button("Cancel"));
    expect(text()).toContain("Cancel this meeting?");
    await click(button("Keep it"));
    expect(booking.cancel).not.toHaveBeenCalled();
    await click(button("Cancel"));
    await click(button("Cancel meeting"));
    expect(booking.cancel).toHaveBeenCalledWith("m1");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Meeting cancelled" }));
  });
  it("moves a meeting: lists free times by day, picks one, sends it", async () => {
    await render(<MeetingsPanel scope="upcoming" title="Upcoming" emptyTitle="None" />);
    await click(button("Move"));
    expect(text()).toContain("Move meeting");
    expect(text()).toContain("Friday, December 11");
    expect(button("Move meeting")?.disabled).toBe(true);
    await click(buttonStarting("9:00 am") ?? null);
    expect(button("Move meeting")?.disabled).toBe(false);
    await click(button("Move meeting"));
    expect(booking.reschedule).toHaveBeenCalledTimes(1);
    expect(booking.reschedule.mock.calls[0][1]).toMatch(/^2026-12-1[01]T/);
  });
  it("a time taken meanwhile shows the other times offered", async () => {
    booking.reschedule.mockRejectedValue({ response: { status: 409, data: { message: "taken", alternatives: [slot("2026-12-14T15:00:00.000Z")] } } });
    await render(<MeetingsPanel scope="upcoming" title="Upcoming" emptyTitle="None" />);
    await click(button("Move"));
    await click(buttonStarting("9:00 am") ?? null);
    await click(button("Move meeting"));
    expect(text()).toContain("That time was just taken. Pick another.");
    expect(text()).toContain("Monday, December 14");
    expect(button("Move meeting")?.disabled).toBe(true);
  });
  it("past and cancelled meetings have no buttons", async () => {
    booking.meetings.mockResolvedValue([meeting({ status: "CANCELLED" })]);
    await render(<MeetingsPanel scope="upcoming" title="Upcoming" emptyTitle="None" />);
    expect(text()).toContain("Cancelled");
    expect(button("Move")).toBeUndefined();
    await render(<MeetingsPanel scope="past" title="Past" emptyTitle="None" canEdit={false} />);
    expect(button("Cancel")).toBeUndefined();
  });
  it("a lead's card asks for that lead only and stays away from people without access", async () => {
    await render(<LeadMeetingsCard leadId="l9" canEdit />);
    expect(booking.meetings).toHaveBeenCalledWith({ scope: "all", leadId: "l9", limit: undefined });
    expect(text()).toContain("Booked with this lead");
    expect(document.body.querySelector('a[href="/leads/l1"]')).toBeNull();
    booking.meetings.mockClear();
    perms.view = false;
    await render(<LeadMeetingsCard leadId="l9" canEdit />);
    expect(text()).not.toContain("Meetings");
    expect(booking.meetings).not.toHaveBeenCalled();
  });
  it("the dashboard card shows the next meetings, nothing when there are none", async () => {
    await render(<UpcomingMeetingsCard allowed />);
    expect(text()).toContain("Booked meetings");
    expect(text()).toContain("Ada Lovelace");
    booking.meetings.mockResolvedValue([]);
    await render(<UpcomingMeetingsCard allowed />);
    expect(text()).not.toContain("Booked meetings");
    booking.meetings.mockClear();
    await render(<UpcomingMeetingsCard allowed={false} />);
    expect(booking.meetings).not.toHaveBeenCalled();
  });
});

describe("the AI booking switch", () => {
  const settings = (on: boolean) => ({ bookingEnabled: on } as never);
  it("is off by default, turns on with one click, and is read-only for people who cannot change settings", async () => {
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    expect(text()).toContain("Off. Interested leads are handed to you");
    await click(byLabel("Book meetings automatically"));
    expect(aiRep.updateSettings).toHaveBeenCalledWith({ bookingEnabled: true });
    aiRep.updateSettings.mockClear();
    await render(<MeetingsSettings settings={settings(true)} readOnly />);
    expect(text()).toContain("offers three free times");
    await click(byLabel("Book meetings automatically"));
    expect(aiRep.updateSettings).not.toHaveBeenCalled();
    expect(document.body.querySelector('a[href="/booking-pages?tab=availability"]')).not.toBeNull();
  });
  it("shows the server's reason when it cannot be turned on", async () => {
    aiRep.updateSettings.mockRejectedValue({ response: { data: { message: "Turn on your availability first" } } });
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    await click(byLabel("Book meetings automatically"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Turn on your availability first", variant: "destructive" }));
  });
});

describe("public booking page", () => {
  const page = { businessName: "Acme Ltd", hostName: "Sam", title: "Intro call", meetingMinutes: 30, timezone: "America/Toronto" };
  const open = (path = "/book/tok") => render(
    <Routes>
      <Route path="/book/manage/:token" element={<PublicBookingPage mode="manage" />} />
      <Route path="/book/:token" element={<PublicBookingPage mode="book" />} />
    </Routes>, path);
  beforeEach(() => {
    pub.page.mockResolvedValue(page);
    pub.slots.mockResolvedValue({ timezone: "America/Toronto", meetingMinutes: 30, slots: SLOTS });
  });

  it("shows the host, the length, the days and the times; only the names, no ids", async () => {
    await open();
    expect(text()).toContain("Acme Ltd");
    expect(text()).toContain("Intro call with Sam");
    expect(text()).toContain("30 minutes");
    expect(pub.page).toHaveBeenCalledWith("tok");
    expect(pub.slots).toHaveBeenCalledWith("tok", expect.objectContaining({ tz: expect.any(String) }));
    expect(document.body.querySelectorAll('[role="tab"]').length).toBe(2);
    expect(document.body.querySelector("form")).toBeNull();
  });
  it("books: pick a time, fill the form, confirm; shows the booked time, calendar and manage links", async () => {
    pub.book.mockResolvedValue({ ...page, guestName: "Ada", startsAt: SLOTS[0].startsAt, endsAt: SLOTS[0].endsAt, status: "BOOKED", canChange: true, bookingOpen: true, manageToken: "M".repeat(32) });
    await open("/book/tok?ref=signed.ref");
    const first = [...document.body.querySelectorAll("button[aria-pressed]")][0] as HTMLButtonElement;
    await click(first);
    expect(button("Confirm booking")?.disabled).toBe(true);
    await setValue(byId("bk-name"), "Ada Lovelace");
    await setValue(byId("bk-email"), "not-an-email");
    expect(button("Confirm booking")?.disabled).toBe(true);
    await setValue(byId("bk-email"), "ada@x.example");
    await setValue(byId("bk-phone"), "+1 416 555 0100");
    await setValue(byId("bk-note") as never, "Pricing please");
    await click(button("Confirm booking"));
    expect(pub.book).toHaveBeenCalledTimes(1);
    const [tok, body] = pub.book.mock.calls[0];
    expect(tok).toBe("tok");
    expect(body).toMatchObject({ startsAt: expect.any(String), name: "Ada Lovelace", email: "ada@x.example", phone: "+1 416 555 0100", note: "Pricing please", ref: "signed.ref" });
    expect(text()).toContain("You are booked");
    expect(text()).toContain("A confirmation is on its way to ada@x.example");
    expect(document.body.querySelector(`a[href="/book/manage/${"M".repeat(32)}"]`)).not.toBeNull();
    expect(document.body.querySelector(`a[href="/api/v1/public/booking/manage/${"M".repeat(32)}/ics"]`)).not.toBeNull();
  });
  it("a time taken at the last moment: says so, shows the new times, and nothing is booked", async () => {
    pub.book.mockRejectedValue(new PublicBookingError("taken", "SLOT_TAKEN", 409, [slot("2026-12-15T15:00:00.000Z")]));
    await open();
    await click([...document.body.querySelectorAll("button[aria-pressed]")][0] as HTMLElement);
    await setValue(byId("bk-name"), "Ada");
    await setValue(byId("bk-email"), "ada@x.example");
    await click(button("Confirm booking"));
    expect(text()).toContain("That time was just taken. Please pick another.");
    expect(text()).toContain("Tuesday, December 15");
    expect(document.body.querySelector("form")).toBeNull();
    expect(text()).not.toContain("You are booked");
  });
  it("other errors are shown and the form stays", async () => {
    pub.book.mockRejectedValue(new PublicBookingError("You already have 3 upcoming meetings", "REFUSED", 400));
    await open();
    await click([...document.body.querySelectorAll("button[aria-pressed]")][0] as HTMLElement);
    await setValue(byId("bk-name"), "Ada");
    await setValue(byId("bk-email"), "ada@x.example");
    await click(button("Confirm booking"));
    expect(text()).toContain("You already have 3 upcoming meetings");
    expect(document.body.querySelector("form")).not.toBeNull();
  });
  it("a wrong link, an empty calendar and a failed load each have a clear screen", async () => {
    pub.page.mockRejectedValue(new PublicBookingError("This booking link is not available.", "NOT_FOUND", 404));
    await open();
    expect(text()).toContain("This page is not available");
    expect(text()).toContain("Ask the person who sent it for a new one");
    pub.page.mockResolvedValue(page);
    pub.slots.mockResolvedValue({ timezone: "America/Toronto", slots: [] });
    await open();
    expect(text()).toContain("There are no free times right now");
    pub.slots.mockRejectedValueOnce(new PublicBookingError("Too many requests", "TOO_MANY_REQUESTS", 429));
    await open();
    expect(text()).toContain("Could not load the free times. Too many requests");
    pub.slots.mockResolvedValue({ timezone: "America/Toronto", slots: SLOTS });
    await click(button("Try again"));
    expect(document.body.querySelectorAll('[role="tab"]').length).toBe(2);
  });
  it("changing the time zone asks for the times again in that zone", async () => {
    await open();
    await setValue(document.getElementById("booking-zone") as unknown as HTMLInputElement, "Europe/Paris");
    expect(pub.slots).toHaveBeenLastCalledWith("tok", expect.objectContaining({ tz: "Europe/Paris" }));
  });

  describe("manage", () => {
    const mine = { ...page, guestName: "Ada", startsAt: SLOTS[0].startsAt, endsAt: SLOTS[0].endsAt, status: "BOOKED", canChange: true, bookingOpen: true };
    beforeEach(() => {
      pub.meeting.mockResolvedValue(mine);
      pub.meetingSlots.mockResolvedValue({ timezone: "America/Toronto", slots: SLOTS });
    });
    it("shows the meeting, with add to calendar", async () => {
      await open("/book/manage/mtok");
      expect(pub.meeting).toHaveBeenCalledWith("mtok");
      expect(text()).toContain("Your meeting");
      expect(document.body.querySelector('a[href="/api/v1/public/booking/manage/mtok/ics"]')).not.toBeNull();
    });
    it("moves to another time and says so", async () => {
      pub.move.mockResolvedValue({ ...mine, startsAt: SLOTS[2].startsAt, endsAt: SLOTS[2].endsAt });
      await open("/book/manage/mtok");
      await click(button("Pick another time"));
      await click([...document.body.querySelectorAll("button[aria-pressed]")][0] as HTMLElement);
      await click(buttonStarting("Move to"));
      expect(pub.move).toHaveBeenCalledWith("mtok", expect.any(String));
      expect(text()).toContain("Your meeting was moved");
    });
    it("a time taken meanwhile gives new options", async () => {
      pub.move.mockRejectedValue(new PublicBookingError("taken", "SLOT_TAKEN", 409, [slot("2026-12-16T15:00:00.000Z")]));
      await open("/book/manage/mtok");
      await click(button("Pick another time"));
      await click([...document.body.querySelectorAll("button[aria-pressed]")][0] as HTMLElement);
      await click(buttonStarting("Move to"));
      expect(text()).toContain("That time was just taken");
      expect(text()).toContain("Wednesday, December 16");
    });
    it("cancels only after a confirmation, then shows it cancelled", async () => {
      pub.cancel.mockResolvedValue({ ...mine, status: "CANCELLED", canChange: false });
      await open("/book/manage/mtok");
      await click(button("Cancel meeting"));
      expect(pub.cancel).not.toHaveBeenCalled();
      await click(button("Keep it"));
      await click(button("Cancel meeting"));
      await click(button("Yes, cancel it"));
      expect(pub.cancel).toHaveBeenCalledWith("mtok");
      expect(text()).toContain("Meeting cancelled");
      expect(button("Cancel meeting")).toBeUndefined();
      expect(text()).toContain("Download cancellation");
    });
    it("a started meeting cannot be changed; with booking switched off only cancelling is left", async () => {
      pub.meeting.mockResolvedValue({ ...mine, canChange: false });
      await open("/book/manage/mtok");
      expect(text()).toContain("already started");
      expect(button("Cancel meeting")).toBeUndefined();
      pub.meeting.mockResolvedValue({ ...mine, bookingOpen: false });
      await open("/book/manage/mtok");
      expect(button("Pick another time")).toBeUndefined();
      expect(button("Cancel meeting")).toBeDefined();
      expect(text()).toContain("You can still cancel");
    });
    it("a wrong manage link is a clear page", async () => {
      pub.meeting.mockRejectedValue(new PublicBookingError("nope", "NOT_FOUND", 404));
      await open("/book/manage/bad");
      expect(text()).toContain("This link is not valid");
    });
  });
});
