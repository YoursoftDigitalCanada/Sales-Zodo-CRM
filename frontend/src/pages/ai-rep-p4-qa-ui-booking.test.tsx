// @vitest-environment jsdom
// QA Phase 4 A5: the booking screens as a person meets them: the Meeting Booking page, its hours and link tab, the lead and
// dashboard cards, the AI switch, the public booking page and the manage page. Only the network layer is mocked.
import fs from "node:fs";
import path from "node:path";
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi, beforeAll, afterAll } from "vitest";

const booking = vi.hoisted(() => ({ availability: vi.fn(), saveAvailability: vi.fn(), regenerateLink: vi.fn(), meetings: vi.fn(), cancel: vi.fn(), slotsFor: vi.fn(), reschedule: vi.fn() }));
const pub = vi.hoisted(() => ({ page: vi.fn(), slots: vi.fn(), book: vi.fn(), meeting: vi.fn(), meetingSlots: vi.fn(), move: vi.fn(), cancel: vi.fn(), icsUrl: vi.fn((t: string) => `/api/v1/public/booking/manage/${t}/ics`) }));
const aiRep = vi.hoisted(() => ({ updateSettings: vi.fn() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
const who = vi.hoisted(() => ({ admin: true, view: true }));

vi.mock("@/features/ai-rep/booking/booking-service", async () => {
  const actual = await vi.importActual<typeof import("@/features/ai-rep/booking/booking-service")>("@/features/ai-rep/booking/booking-service");
  return { ...actual, bookingApi: booking, publicBookingApi: pub };
});
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: aiRep }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({
  usePermissionSnapshot: () => ({ isOwnerOrAdmin: who.admin, permissions: [] }),
  useCanPerformAction: () => who.view,
}));

import { PublicBookingError } from "@/features/ai-rep/booking/booking-service";
import { AvailabilityForm } from "@/features/ai-rep/booking/AvailabilityForm";
import { LeadMeetingsCard } from "@/features/ai-rep/booking/LeadMeetingsCard";
import { UpcomingMeetingsCard } from "@/features/ai-rep/booking/UpcomingMeetingsCard";
import { MeetingsSettings } from "@/features/ai-rep/components/MeetingsSettings";
import { getVisibleNavGroups } from "@/components/shell/navigation";
import BookingPagesPage from "./BookingPages";
import PublicBookingPage from "./PublicBooking";

// The fixtures use fixed December 2026 dates: hold the clock (Date only, timers stay real) so "upcoming" does not depend on the day the tests run.
beforeAll(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-09T12:00:00.000Z") }); });
afterAll(() => { vi.useRealTimers(); });

const SRC = path.resolve(__dirname, "..");
const av = (over: Record<string, unknown> = {}) => ({ enabled: true, timezone: "America/Toronto", workingDays: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00", meetingMinutes: 30, bufferMinutes: 15, minNoticeHours: 4, maxDaysAhead: 14, meetingTitle: "Intro call", link: "https://app.example/book/abcdefghijklmnopqrstuvwxyz012345", ...over });
const hours = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const m = (id: string, h: number, over: Record<string, unknown> = {}) => ({ id, startsAt: hours(h), endsAt: hours(h + 0.5), status: "BOOKED", source: "LINK", channel: "EMAIL", guestName: `Guest ${id}`, guestEmail: null, guestPhone: null, note: null, leadId: null, leadName: null, ownerUserId: "u1", ownerName: "Sam", rescheduledCount: 0, cancelledBy: null, createdAt: hours(-1), ...over });
const slot = (iso: string) => ({ startsAt: iso, endsAt: new Date(new Date(iso).getTime() + 30 * 60_000).toISOString() });
const SLOTS = [slot("2026-12-10T15:00:00.000Z"), slot("2026-12-10T15:30:00.000Z"), slot("2026-12-11T14:00:00.000Z")];
const TOKEN = "abcdefghijklmnopqrstuvwxyz012345";

let root: Root;
let container: HTMLDivElement;
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const flush = async () => { for (let i = 0; i < 6; i++) await wait(0); };
const text = () => document.body.textContent ?? "";
async function render(ui: React.ReactNode, at = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(null));
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>));
  await flush();
}
const publicApp = (at: string) => render(<Routes><Route path="/book/manage/:token" element={<PublicBookingPage mode="manage" />} /><Route path="/book/:token" element={<PublicBookingPage mode="book" />} /></Routes>, at);
const buttons = () => [...document.body.querySelectorAll("button")] as HTMLButtonElement[];
const btn = (label: string) => buttons().find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label);
const btnStart = (label: string) => buttons().find((b) => b.textContent?.trim().startsWith(label));
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("element not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const setValue = async (el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
};
const byId = (id: string) => document.getElementById(id) as HTMLInputElement;
const alerts = () => [...document.body.querySelectorAll('[role="alert"]')].map((a) => a.textContent ?? "");

beforeEach(() => {
  [...Object.values(booking), ...Object.values(pub), ...Object.values(aiRep), toast].forEach((fn) => fn.mockReset());
  pub.icsUrl.mockImplementation((t: string) => `/api/v1/public/booking/manage/${t}/ics`);
  who.admin = true;
  who.view = true;
  booking.availability.mockResolvedValue({ availability: av(), bookingEnabled: true, own: true, canManageTeam: true });
  booking.meetings.mockResolvedValue([]);
  booking.saveAvailability.mockResolvedValue({ availability: av() });
  booking.slotsFor.mockResolvedValue({ timezone: "America/Toronto", slots: SLOTS });
  booking.cancel.mockResolvedValue({ meeting: m("x", 5, { status: "CANCELLED" }) });
  booking.reschedule.mockResolvedValue({ meeting: m("x", 5) });
  booking.regenerateLink.mockResolvedValue({ availability: av({ link: "https://app.example/book/NEWNEWNEWNEWNEWNEWNEWNEWNEWNEW12" }) });
  aiRep.updateSettings.mockResolvedValue({});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

// ───────────────────────────────────────────────────────── the Meeting Booking page
describe("Meeting Booking page", () => {
  it("KPI tiles are real numbers from the meetings, and a cancelled meeting is not counted as upcoming", async () => {
    // P4A-UI-BUG-1 (screen side): the server's upcoming list can hold a cancelled meeting.
    booking.meetings.mockResolvedValue([m("a", 5, { source: "WHATSAPP" }), m("b", 30), m("c", 24 * 9), m("d", 40, { status: "CANCELLED", cancelledBy: "GUEST" })]);
    await render(<BookingPagesPage />, "/booking-pages");
    await wait(1600); // the numbers count up
    const tile = (label: string) => {
      const el = [...document.body.querySelectorAll(".ct-kpi")].find((k) => k.textContent?.includes(label));
      return (el?.textContent ?? "").replace(label, "").trim();
    };
    expect(tile("Upcoming meetings")).toMatch(/^3/);
    expect(tile("In the next 7 days")).toMatch(/^2/);
    expect(tile("Booked by the AI")).toMatch(/^1/);
    expect(tile("Booking link")).toMatch(/^On/);
  });

  it("shows loading as dots (never a fake 0) and an error with a working Try again", async () => {
    booking.meetings.mockReturnValue(new Promise(() => undefined));
    booking.availability.mockReturnValue(new Promise(() => undefined));
    await render(<BookingPagesPage />, "/booking-pages");
    expect(text()).toContain("Loading meetings…");
    expect(text()).toContain("…");
    expect(text()).not.toContain("No meetings booked");
    booking.meetings.mockReset();
    booking.availability.mockReset();
    booking.availability.mockRejectedValue(new Error("boom"));
    booking.meetings.mockRejectedValueOnce(Object.assign(new Error("x"), { response: { data: { message: "Server is down" }, status: 500 } })).mockResolvedValue([m("a", 5)]);
    await render(<BookingPagesPage />, "/booking-pages");
    expect(text()).toContain("Could not load meetings");
    expect(text()).toContain("Could not load your booking settings");
    await click(btn("Try again")); // first Try again belongs to the settings alert or the list: press them all
    for (const b of buttons().filter((x) => x.textContent === "Try again")) await click(b);
    expect(text()).toContain("Guest a");
  });

  it("empty states for Upcoming and Past, and a tab it does not know falls back to Upcoming", async () => {
    await render(<BookingPagesPage />, "/booking-pages?tab=nonsense");
    expect(text()).toContain("No meetings booked");
    await click(btnStart("Past"));
    expect(text()).toContain("No past meetings");
    expect(booking.meetings).toHaveBeenCalledWith(expect.objectContaining({ scope: "past" }));
  });

  it("Cancel asks first; Keep it does nothing; confirming cancels exactly that meeting", async () => {
    booking.meetings.mockResolvedValue([m("a", 5), m("b", 30)]);
    await render(<BookingPagesPage />, "/booking-pages");
    await click(buttons().filter((b) => b.textContent?.trim().endsWith("Cancel"))[1]);
    expect(text()).toContain("Cancel this meeting?");
    expect(text()).toContain("Guest b");
    expect(booking.cancel).not.toHaveBeenCalled();
    await click(btn("Keep it"));
    expect(booking.cancel).not.toHaveBeenCalled();
    await click(buttons().filter((b) => b.textContent?.trim().endsWith("Cancel"))[1]);
    await click(btn("Cancel meeting"));
    expect(booking.cancel).toHaveBeenCalledTimes(1);
    expect(booking.cancel).toHaveBeenCalledWith("b");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Meeting cancelled" }));
  });

  it("a failed cancel keeps the dialog open and says why (no success toast)", async () => {
    booking.meetings.mockResolvedValue([m("a", 5)]);
    booking.cancel.mockRejectedValue(Object.assign(new Error("x"), { response: { data: { message: "Meeting not found" }, status: 404 } }));
    await render(<BookingPagesPage />, "/booking-pages");
    await click(buttons().find((b) => b.textContent?.trim().endsWith("Cancel")));
    await click(btn("Cancel meeting"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: "Meeting cancelled" }));
    expect(text()).toContain("Cancel this meeting?");
  });

  it("Move: pick a time, confirm; a taken time shows the other times and keeps the dialog", async () => {
    booking.meetings.mockResolvedValue([m("a", 5)]);
    await render(<BookingPagesPage />, "/booking-pages");
    await click(buttons().find((b) => b.textContent?.trim().endsWith("Move")));
    expect(booking.slotsFor).toHaveBeenCalledWith("a");
    expect(btn("Move meeting")?.disabled).toBe(true);
    const times = buttons().filter((b) => /^\d{1,2}:\d{2} (am|pm)$/.test(b.textContent ?? ""));
    expect(times.length).toBe(3);
    expect(times[0].textContent).toBe("10:00 am"); // shown in the owner's zone, not the browser's
    await click(times[1]);
    expect(btn("Move meeting")?.disabled).toBe(false);
    booking.reschedule.mockRejectedValueOnce(Object.assign(new Error("x"), { response: { status: 409, data: { code: "SLOT_TAKEN", alternatives: [slot("2026-12-14T16:00:00.000Z")] } } }));
    await click(btn("Move meeting"));
    expect(booking.reschedule).toHaveBeenCalledWith("a", "2026-12-10T15:30:00.000Z");
    expect(text()).toContain("just taken");
    expect(btn("Move meeting")?.disabled).toBe(true);
    const alt = buttons().filter((b) => /^\d{1,2}:\d{2} (am|pm)$/.test(b.textContent ?? ""));
    expect(alt.map((b) => b.textContent)).toEqual(["11:00 am"]);
    await click(alt[0]);
    await click(btn("Move meeting"));
    expect(booking.reschedule).toHaveBeenLastCalledWith("a", "2026-12-14T16:00:00.000Z");
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Meeting moved" }));
  });

  it("the Past tab offers no Move or Cancel and marks cancelled meetings", async () => {
    booking.meetings.mockResolvedValue([m("p", -30), m("q", -50, { status: "CANCELLED" })]);
    await render(<BookingPagesPage />, "/booking-pages?tab=past");
    expect(text()).toContain("Guest p");
    expect(text()).toContain("Cancelled");
    expect(buttons().some((b) => /Move|Cancel$/.test(b.textContent?.trim() ?? ""))).toBe(false);
  });

  it("tells a non-admin to ask an owner or admin when the AI cannot book yet; an admin is pointed to Settings", async () => {
    booking.availability.mockResolvedValue({ availability: av({ enabled: false }), bookingEnabled: false, own: true, canManageTeam: false });
    who.admin = false;
    await render(<BookingPagesPage />, "/booking-pages");
    expect(text()).toContain("Ask an owner or admin");
    who.admin = true;
    await render(<BookingPagesPage />, "/booking-pages");
    expect(text()).toContain("AI Sales Rep, Settings");
  });

  it("has no sample or placeholder data anywhere in the booking screens' source", () => {
    const files = [path.join(SRC, "pages/BookingPages.tsx"), path.join(SRC, "pages/PublicBooking.tsx"), ...fs.readdirSync(path.join(SRC, "features/ai-rep/booking")).filter((f) => /\.tsx?$/.test(f) && !/test/.test(f)).map((f) => path.join(SRC, "features/ai-rep/booking", f)), path.join(SRC, "features/ai-rep/components/MeetingsSettings.tsx")];
    for (const file of files) {
      const code = fs.readFileSync(file, "utf8");
      expect([file, /lorem ipsum|dummy|mock[A-Z_ ]|sampleData|fakeData|MOCK_|DEMO_|John Doe|Jane Doe|Acme|Sarah|@example\.com/i.test(code)]).toEqual([file, false]);
    }
  });

  it("is not a sidebar item (hidden at the owner's request, 2026-12-10); it is reached from the AI Sales Rep settings", () => {
    const paths = (modules: string[], permissions: string[], isOwner: boolean) =>
      getVisibleNavGroups({ enabledFeatures: new Set(["aiAssistant"]) as never, enabledTenantModules: modules, userPermissions: permissions, isOwnerOrAdmin: isOwner, isRoofing: false }).flatMap((g) => g.items.map((i) => i.path));
    expect(paths(["ai-assistant"], [], true)).not.toContain("/booking-pages");
    expect(paths(["ai-assistant"], ["sales_assistant.view"], false)).not.toContain("/booking-pages");
    expect(paths(["ai-assistant"], ["leads.view"], false)).not.toContain("/booking-pages");
    expect(paths([], ["sales_assistant.view"], false)).not.toContain("/booking-pages");
  });
});

// ───────────────────────────────────────────────────────── hours and link
describe("Hours and link tab", () => {
  it("every field has a name a screen reader can read", async () => {
    await render(<AvailabilityForm />);
    const fields = [...document.body.querySelectorAll("input, select, textarea")] as HTMLInputElement[];
    expect(fields.length).toBeGreaterThan(8);
    for (const f of fields) {
      const name = (f.getAttribute("aria-label") || [...(f.labels ?? [])].map((l) => l.textContent).join(" ")).trim();
      expect([f.outerHTML.slice(0, 80), name.length > 0]).toEqual([f.outerHTML.slice(0, 80), true]);
    }
  });

  it("copy link copies the real link and says so; a failed copy tells the person to copy by hand", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await render(<AvailabilityForm />);
    await click(btn("Copy link"));
    expect(writeText).toHaveBeenCalledWith(av().link);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Link copied" }));
    writeText.mockRejectedValue(new Error("denied"));
    await click(btn("Copy link"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Could not copy", variant: "destructive" }));
  });

  it("a new link first warns, in words, that the old link stops working; Keep this one changes nothing", async () => {
    // P4A-UI-BUG-2
    await render(<AvailabilityForm />);
    await click(btn("Make a new link"));
    expect(booking.regenerateLink).not.toHaveBeenCalled();
    expect(text()).toMatch(/old (link|one)[^.]*(stop|no longer|not work)/i);
    await click(btn("Keep this one"));
    expect(booking.regenerateLink).not.toHaveBeenCalled();
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    expect(booking.regenerateLink).toHaveBeenCalledTimes(1);
  });

  it("making a new link does not throw away hours the person has typed but not saved", async () => {
    // P4A-UI-BUG-3: after a real regenerate the server's availability has a new link, so the stored value changes.
    const fresh = av({ link: "https://app.example/book/NEWNEWNEWNEWNEWNEWNEWNEWNEWNEW12" });
    booking.regenerateLink.mockImplementation(async () => {
      booking.availability.mockResolvedValue({ availability: fresh, bookingEnabled: true, own: true, canManageTeam: true });
      return { availability: fresh };
    });
    await render(<AvailabilityForm />);
    const length = document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement;
    await setValue(length, "45");
    expect(length.value).toBe("45");
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    expect((document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement).value).toBe("45");
  });

  it("holds Save back for a window that ends before it starts, a length out of range, and no days", async () => {
    await render(<AvailabilityForm />);
    const [from, until] = [...document.body.querySelectorAll('input[type="time"]')] as HTMLInputElement[];
    await setValue(from, "18:00");
    expect(btn("Save availability")?.disabled).toBe(true);
    expect(text()).toContain("Must be later than the start");
    await setValue(from, "09:00");
    expect(btn("Save availability")?.disabled).toBe(true); // back to the stored values
    await setValue(document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement, "5");
    expect(btn("Save availability")?.disabled).toBe(true);
    await setValue(document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement, "30");
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await click(btn(d));
    expect(btn("Save availability")?.disabled).toBe(true);
    void until;
  });

  it("the switch only takes effect on Save, and says so", async () => {
    booking.availability.mockResolvedValue({ availability: av({ enabled: false }), bookingEnabled: false, own: true, canManageTeam: true });
    await render(<AvailabilityForm />);
    await click(document.body.querySelector('[role="switch"]'));
    expect(text()).toContain("Save to apply the switch");
    await click(btn("Save availability"));
    expect(booking.saveAvailability).toHaveBeenCalledWith(expect.objectContaining({ enabled: true }));
    expect(booking.saveAvailability.mock.calls[0][0]).not.toHaveProperty("link");
  });

  it("a server refusal is shown, not swallowed", async () => {
    booking.saveAvailability.mockRejectedValue(Object.assign(new Error("x"), { response: { status: 400, data: { message: "startTime: must be earlier than endTime" } } }));
    await render(<AvailabilityForm />);
    await setValue(document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement, "45");
    await click(btn("Save availability"));
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
  });

  it("Open it opens the booking page in a new tab without handing over the opener", async () => {
    await render(<AvailabilityForm />);
    const a = [...document.body.querySelectorAll("a")].find((x) => x.textContent === "Open it")!;
    expect(a.getAttribute("href")).toBe(av().link);
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toContain("noreferrer");
  });
});

// ───────────────────────────────────────────────────────── cards
describe("lead Meetings card", () => {
  it("shows the lead's meetings from the server, with the lead id, and an empty state", async () => {
    booking.meetings.mockResolvedValue([]);
    await render(<LeadMeetingsCard leadId="lead-1" canEdit />);
    expect(booking.meetings).toHaveBeenCalledWith(expect.objectContaining({ leadId: "lead-1", scope: "all" }));
    expect(text()).toContain("No meetings yet");
    booking.meetings.mockResolvedValue([m("a", 5, { leadId: "lead-1", leadName: "Ada" }), m("b", -48, { leadId: "lead-1", leadName: "Ada" })]);
    await render(<LeadMeetingsCard leadId="lead-1" canEdit />);
    expect(text()).toContain("Guest a");
    expect(text()).toContain("Guest b");
    expect([...document.body.querySelectorAll("a")].some((x) => x.getAttribute("href")?.startsWith("/leads/"))).toBe(false); // already on the lead
  });

  it("does not offer Move or Cancel on a meeting that already took place", async () => {
    // P4A-UI-BUG-4: the server refuses to move a started meeting.
    booking.meetings.mockResolvedValue([m("past", -48, { leadId: "lead-1" })]);
    await render(<LeadMeetingsCard leadId="lead-1" canEdit />);
    expect(text()).toContain("Guest past");
    expect(buttons().some((b) => /Move|Cancel$/.test(b.textContent?.trim() ?? ""))).toBe(false);
  });

  it("is hidden without the AI Sales Rep permission and read-only when the person may not edit the lead", async () => {
    who.view = false;
    await render(<LeadMeetingsCard leadId="lead-1" canEdit />);
    expect(booking.meetings).not.toHaveBeenCalled();
    expect(text()).not.toContain("Meetings");
    who.view = true;
    booking.meetings.mockResolvedValue([m("a", 5, { leadId: "lead-1" })]);
    await render(<LeadMeetingsCard leadId="lead-1" canEdit={false} />);
    expect(text()).toContain("Guest a");
    expect(buttons().some((b) => /Move|Cancel$/.test(b.textContent?.trim() ?? ""))).toBe(false);
  });

  it("a lead the person cannot open shows the server's refusal, not an empty list", async () => {
    booking.meetings.mockRejectedValue(Object.assign(new Error("x"), { response: { status: 404, data: { message: "Lead not found" } } }));
    await render(<LeadMeetingsCard leadId="lead-9" canEdit />);
    expect(text()).toContain("Could not load meetings");
    expect(text()).not.toContain("No meetings yet");
  });
});

describe("dashboard card", () => {
  it("shows nothing when there is no meeting or no access, and does not call the server without access", async () => {
    await render(<UpcomingMeetingsCard allowed={false} />);
    expect(booking.meetings).not.toHaveBeenCalled();
    expect(text()).toBe("");
    await render(<UpcomingMeetingsCard allowed />);
    expect(text()).toBe("");
  });

  it("lists the next real meetings with working links, in the owner's zone, and leaves cancelled ones out", async () => {
    // P4A-UI-BUG-1 (dashboard side)
    booking.meetings.mockResolvedValue([m("a", 5, { leadId: "lead-1", leadName: "Ada L", source: "SMS", startsAt: "2026-12-10T15:00:00.000Z" }), m("b", 30), m("c", 40, { status: "CANCELLED", guestName: "Gone Person" })]);
    await render(<UpcomingMeetingsCard allowed />);
    expect(booking.meetings).toHaveBeenCalledWith({ scope: "upcoming", limit: 5 });
    expect(text()).toContain("Guest a");
    expect(text()).toContain("Thursday, December 10, 10:00 am"); // America/Toronto from the availability
    expect(text()).toContain("AI booked");
    expect(text()).toContain("2 coming up");
    expect(text()).not.toContain("Gone Person");
    const hrefs = [...document.body.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toContain("/booking-pages");
    expect(hrefs).toContain("/leads/lead-1");
    expect(document.body.querySelector('a[aria-label="Open Ada L"]')).not.toBeNull();
  });

  it("a failed load shows Try again, which loads again", async () => {
    booking.meetings.mockRejectedValueOnce(new Error("down")).mockResolvedValue([m("a", 5)]);
    await render(<UpcomingMeetingsCard allowed />);
    expect(text()).toContain("Could not load them");
    await click(btn("Try again"));
    expect(text()).toContain("Guest a");
  });
});

// ───────────────────────────────────────────────────────── the AI switch
describe("AI Sales Rep settings: Book meetings automatically", () => {
  const settings = (on: boolean) => ({ bookingEnabled: on }) as never;
  const sw = () => document.body.querySelector('[role="switch"][aria-label="Book meetings automatically"]') as HTMLButtonElement;

  it("is switched off and disabled, with a reason, until the booking hours are on", async () => {
    // P4A-UI-BUG-5
    booking.availability.mockResolvedValue({ availability: av({ enabled: false }), bookingEnabled: false, own: true, canManageTeam: true });
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    expect(sw().getAttribute("aria-checked")).toBe("false");
    expect(sw().disabled).toBe(true);
    expect(text()).toMatch(/turn on your booking hours/i);
    await click(sw());
    expect(aiRep.updateSettings).not.toHaveBeenCalled();
  });

  it("turns on and off with the hours on, and is locked for a read-only person", async () => {
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    expect(sw().disabled).toBe(false);
    await click(sw());
    expect(aiRep.updateSettings).toHaveBeenCalledWith({ bookingEnabled: true });
    await render(<MeetingsSettings settings={settings(true)} readOnly={false} />);
    await click(sw());
    expect(aiRep.updateSettings).toHaveBeenLastCalledWith({ bookingEnabled: false });
    aiRep.updateSettings.mockClear();
    await render(<MeetingsSettings settings={settings(true)} readOnly />);
    expect(sw().disabled).toBe(true);
    await click(sw());
    expect(aiRep.updateSettings).not.toHaveBeenCalled();
  });

  it("links to the hours tab and to the meetings", async () => {
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    const hrefs = [...document.body.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(expect.arrayContaining(["/booking-pages?tab=availability", "/booking-pages"]));
  });
});

// ───────────────────────────────────────────────────────── the public booking page
describe("public booking page /book/:token", () => {
  const PAGE = { businessName: "Acme Roofing", hostName: "Sam", title: "Intro call", meetingMinutes: 30, timezone: "America/Toronto" };
  beforeEach(() => {
    pub.page.mockResolvedValue(PAGE);
    pub.slots.mockResolvedValue({ timezone: "America/Toronto", meetingMinutes: 30, slots: SLOTS });
    pub.book.mockResolvedValue({ ...PAGE, guestName: "Pat", startsAt: SLOTS[0].startsAt, endsAt: SLOTS[0].endsAt, status: "BOOKED", canChange: true, bookingOpen: true, manageToken: "MANAGETOKEN0123456789012345678901" });
  });
  const zone = () => byId("booking-zone") as unknown as HTMLSelectElement;
  const times = () => buttons().filter((b) => /^\d{1,2}:\d{2} (am|pm)$/.test(b.textContent ?? ""));
  const fill = async (name = "Pat Lee", email = "pat@x.example", phone = "") => {
    await setValue(byId("bk-name"), name);
    await setValue(byId("bk-email"), email);
    if (phone) await setValue(byId("bk-phone"), phone);
  };

  it("loads without any sign-in call, shows the host, and none of the CRM", async () => {
    await publicApp(`/book/${TOKEN}`);
    expect(pub.page).toHaveBeenCalledWith(TOKEN);
    for (const fn of Object.values(booking)) expect(fn).not.toHaveBeenCalled();
    expect(text()).toContain("Acme Roofing");
    expect(text()).toContain("Intro call with Sam");
    expect(text()).toContain("30 minutes");
    expect(document.body.querySelector("nav, aside, [data-testid='sidebar'], header")).toBeNull();
    expect(document.querySelectorAll("h1")).toHaveLength(1);
  });

  it("names the time zone, asks for slots in that zone, and shows the times in it", async () => {
    await publicApp(`/book/${TOKEN}`);
    expect(document.querySelector('label[for="booking-zone"]')?.textContent).toBe("Times shown in");
    expect(pub.slots).toHaveBeenLastCalledWith(TOKEN, { tz: zone().value });
    await setValue(zone(), "Asia/Dubai");
    expect(pub.slots).toHaveBeenLastCalledWith(TOKEN, { tz: "Asia/Dubai" });
    expect(times().map((t) => t.textContent)).toEqual(["7:00 pm", "7:30 pm"]);
    await click(times()[0]);
    expect(text()).toMatch(/7:00 pm\s*GMT\+4/);
  });

  it("picking a time shows a labelled form; Confirm needs a name and a plausible email; the phone is optional", async () => {
    await publicApp(`/book/${TOKEN}?ref=abc.def`);
    await setValue(zone(), "America/Toronto");
    expect(document.querySelector("form")).toBeNull();
    await click(times()[0]);
    for (const [id, label] of [["bk-name", "Your name"], ["bk-email", "Email"], ["bk-phone", "Phone (optional)"]] as const) {
      expect(document.querySelector(`label[for="${id}"]`)?.textContent).toBe(label);
    }
    expect(btn("Confirm booking")?.disabled).toBe(true);
    await fill("Pat Lee", "not-an-email");
    expect(btn("Confirm booking")?.disabled).toBe(true);
    await fill("   ", "pat@x.example");
    expect(btn("Confirm booking")?.disabled).toBe(true);
    await fill("Pat Lee", "pat@x.example");
    expect(btn("Confirm booking")?.disabled).toBe(false);
    await click(btn("Confirm booking"));
    expect(pub.book).toHaveBeenCalledTimes(1);
    const [token, input] = pub.book.mock.calls[0];
    expect(token).toBe(TOKEN);
    expect(input).toMatchObject({ startsAt: SLOTS[0].startsAt, name: "Pat Lee", email: "pat@x.example", timezone: "America/Toronto", ref: "abc.def" });
    expect(input).not.toHaveProperty("phone");
  });

  it("sends the phone when given, and the note", async () => {
    await publicApp(`/book/${TOKEN}`);
    await click(times()[0]);
    await fill("Pat Lee", "pat@x.example", "+1 416 555 0100");
    await setValue(byId("bk-note"), "Roof quote");
    await click(btn("Confirm booking"));
    expect(pub.book.mock.calls[0][1]).toMatchObject({ phone: "+1 416 555 0100", note: "Roof quote" });
  });

  it("the success page names the time and zone and links to add-to-calendar and manage", async () => {
    await publicApp(`/book/${TOKEN}`);
    await setValue(zone(), "America/Toronto");
    await click(times()[0]);
    await fill();
    await click(btn("Confirm booking"));
    expect(text()).toContain("You are booked");
    expect(document.querySelector('[data-testid="booked-time"]')?.textContent).toMatch(/Thursday, December 10, 10:00 am\s*EST/);
    expect(text()).toContain("pat@x.example");
    const hrefs = [...document.body.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(hrefs).toContainEqual(["Add to calendar", "/api/v1/public/booking/manage/MANAGETOKEN0123456789012345678901/ics"]);
    expect(hrefs).toContainEqual(["Change or cancel", "/book/manage/MANAGETOKEN0123456789012345678901"]);
    expect(document.querySelector("form")).toBeNull();
  });

  it("a double click on Confirm sends one booking", async () => {
    let release: (v: unknown) => void = () => undefined;
    pub.book.mockReturnValue(new Promise((r) => { release = r; }));
    await publicApp(`/book/${TOKEN}`);
    await click(times()[0]);
    await fill();
    const confirm = btn("Confirm booking")!;
    await click(confirm);
    expect(btnStart("Booking…")?.disabled).toBe(true);
    await click(btnStart("Booking…"));
    const form = document.querySelector("form")!;
    await act(async () => { form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    expect(pub.book).toHaveBeenCalledTimes(1);
    release({ ...PAGE, guestName: "Pat", startsAt: SLOTS[0].startsAt, endsAt: SLOTS[0].endsAt, status: "BOOKED", canChange: true, bookingOpen: true });
    await flush();
  });

  it("a taken time says so, offers the other times, keeps what was typed, and books the new choice", async () => {
    pub.book.mockRejectedValueOnce(new PublicBookingError("That time was just taken.", "SLOT_TAKEN", 409, [slot("2026-12-14T16:00:00.000Z"), slot("2026-12-14T16:30:00.000Z")]));
    await publicApp(`/book/${TOKEN}`);
    await setValue(zone(), "America/Toronto");
    await click(times()[0]);
    await fill("Pat Lee", "pat@x.example", "+14165550100");
    await click(btn("Confirm booking"));
    expect(alerts().join(" ")).toContain("just taken");
    expect(times().map((t) => t.textContent)).toEqual(["11:00 am", "11:30 am"]);
    await click(times()[0]);
    expect(byId("bk-name").value).toBe("Pat Lee");
    expect(byId("bk-phone").value).toBe("+14165550100");
    await click(btn("Confirm booking"));
    expect(pub.book).toHaveBeenLastCalledWith(TOKEN, expect.objectContaining({ startsAt: "2026-12-14T16:00:00.000Z" }));
    expect(text()).toContain("You are booked");
  });

  it("another failure is shown in words and the form can be sent again", async () => {
    pub.book.mockRejectedValueOnce(new PublicBookingError("Too many bookings just now. Please try again later.", "REFUSED", 400));
    await publicApp(`/book/${TOKEN}`);
    await click(times()[0]);
    await fill();
    await click(btn("Confirm booking"));
    expect(alerts().join(" ")).toContain("Too many bookings");
    expect(btn("Confirm booking")?.disabled).toBe(false);
    await click(btn("Confirm booking"));
    expect(text()).toContain("You are booked");
  });

  it("a bad or switched-off link gives one neutral message, with no booking form and no business name", async () => {
    pub.page.mockRejectedValue(new PublicBookingError("This booking link is not available.", "NOT_FOUND", 404));
    await publicApp(`/book/${TOKEN}`);
    expect(text()).toContain("This page is not available");
    expect(text()).toContain("This booking link is not available");
    expect(text()).not.toMatch(/Acme|switched off|disabled|turned off/i);
    expect(document.querySelector("form, select")).toBeNull();
  });

  it("shows loading, no-free-times, and a slot error with a working Try again", async () => {
    pub.slots.mockReturnValue(new Promise(() => undefined));
    await publicApp(`/book/${TOKEN}`);
    expect(text()).toContain("Finding free times…");
    pub.slots.mockReset();
    pub.slots.mockResolvedValue({ timezone: "America/Toronto", slots: [] });
    await publicApp(`/book/${TOKEN}`);
    expect(text()).toContain("There are no free times right now");
    pub.slots.mockReset();
    pub.slots.mockRejectedValueOnce(new PublicBookingError("Could not reach the server. Check your connection and try again.", "NETWORK", 0)).mockResolvedValue({ timezone: "America/Toronto", slots: SLOTS });
    await publicApp(`/book/${TOKEN}`);
    expect(alerts().join(" ")).toContain("Could not load the free times");
    await click(btn("Try again"));
    expect(times().length).toBeGreaterThan(0);
  });

  it("the day choices can be used from the keyboard with the arrow keys", async () => {
    // P4A-UI-BUG-6: the days are role="tab", so people expect Arrow keys to move between them.
    await publicApp(`/book/${TOKEN}`);
    await setValue(zone(), "America/Toronto");
    const tabs = [...document.body.querySelectorAll('[role="tab"]')] as HTMLElement[];
    expect(tabs).toHaveLength(2);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    await act(async () => { tabs[0].focus(); tabs[0].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    const after = [...document.body.querySelectorAll('[role="tab"]')] as HTMLElement[];
    expect(after[1].getAttribute("aria-selected")).toBe("true");
  });

  it("every control can be reached and named: native buttons, labelled inputs, a labelled zone select", async () => {
    await publicApp(`/book/${TOKEN}`);
    await click(times()[0]);
    for (const el of [...document.body.querySelectorAll("input, select, textarea")] as HTMLInputElement[]) expect([el.id, (el.labels?.length ?? 0) > 0]).toEqual([el.id, true]);
    for (const el of [...document.body.querySelectorAll('[role="tab"], [aria-pressed]')] as HTMLElement[]) expect(el.tagName).toBe("BUTTON");
    expect(document.querySelector("form")?.getAttribute("aria-label")).toBe("Your details");
  });
});

// ───────────────────────────────────────────────────────── the manage page
describe("manage page /book/manage/:token", () => {
  const BASE = { businessName: "Acme Roofing", hostName: "Sam", title: "Intro call", meetingMinutes: 30, timezone: "America/Toronto", guestName: "Pat", startsAt: SLOTS[0].startsAt, endsAt: SLOTS[0].endsAt, status: "BOOKED", canChange: true, bookingOpen: true };
  const times = () => buttons().filter((b) => /^\d{1,2}:\d{2} (am|pm)$/.test(b.textContent ?? ""));
  beforeEach(() => {
    pub.meeting.mockResolvedValue(BASE);
    pub.meetingSlots.mockResolvedValue({ timezone: "America/Toronto", slots: [SLOTS[1], SLOTS[2]] });
    pub.move.mockResolvedValue({ ...BASE, startsAt: SLOTS[1].startsAt, endsAt: SLOTS[1].endsAt });
    pub.cancel.mockResolvedValue({ ...BASE, status: "CANCELLED", canChange: false });
  });
  const open = () => publicApp(`/book/manage/${TOKEN}`);
  const setZone = (z: string) => setValue(byId("booking-zone") as never, z);

  it("shows the meeting in the chosen zone and offers calendar, move and cancel", async () => {
    await open();
    expect(pub.meeting).toHaveBeenCalledWith(TOKEN);
    await setZone("America/Toronto");
    expect(document.querySelector('[data-testid="meeting-time"]')?.textContent).toMatch(/10:00 am\s*EST/);
    expect(text()).toContain("Your meeting");
    for (const l of ["Pick another time", "Cancel meeting"]) expect(btn(l)).toBeTruthy();
    expect([...document.body.querySelectorAll("a")].some((a) => a.textContent === "Add to calendar" && a.getAttribute("href")?.endsWith(`/manage/${TOKEN}/ics`))).toBe(true);
  });

  it("moves to another time, never offering the meeting's own current slot twice, and says it was moved", async () => {
    await open();
    await setZone("America/Toronto");
    await click(btn("Pick another time"));
    expect(times().map((t) => t.textContent)).toEqual(["10:30 am"]);
    await click(times()[0]);
    await click(btnStart("Move to"));
    expect(pub.move).toHaveBeenCalledTimes(1);
    expect(pub.move).toHaveBeenCalledWith(TOKEN, SLOTS[1].startsAt);
    expect(text()).toContain("Your meeting was moved");
    expect(document.querySelector('[data-testid="meeting-time"]')?.textContent).toMatch(/10:30 am/);
  });

  it("a taken time shows other times; the limit message is shown as it came", async () => {
    pub.move.mockRejectedValueOnce(new PublicBookingError("That time was just taken. Here are other times.", "SLOT_TAKEN", 409, [slot("2026-12-15T16:00:00.000Z")]));
    await open();
    await setZone("America/Toronto");
    await click(btn("Pick another time"));
    await click(times()[0]);
    await click(btnStart("Move to"));
    expect(alerts().join(" ")).toContain("just taken");
    expect(times().map((t) => t.textContent)).toEqual(["11:00 am"]);
    pub.move.mockRejectedValueOnce(new PublicBookingError("This meeting has been moved too many times. Please contact us.", "REFUSED", 400));
    await click(times()[0]);
    await click(btnStart("Move to"));
    expect(alerts().join(" ")).toContain("moved too many times");
  });

  it("cancel asks first; Keep it leaves the meeting; Yes cancels once; the page then says cancelled and offers no more changes", async () => {
    await open();
    await click(btn("Cancel meeting"));
    expect(text()).toContain("Cancel this meeting?");
    await click(btn("Keep it"));
    expect(pub.cancel).not.toHaveBeenCalled();
    await click(btn("Cancel meeting"));
    await click(btn("Yes, cancel it"));
    expect(pub.cancel).toHaveBeenCalledTimes(1);
    expect(text()).toContain("Meeting cancelled");
    expect(text()).toContain("Your meeting was cancelled");
    expect(btn("Cancel meeting")).toBeUndefined();
    expect(btn("Pick another time")).toBeUndefined();
    expect(text()).toContain("Download cancellation");
  });

  it("a meeting that has started cannot be changed, and says why", async () => {
    pub.meeting.mockResolvedValue({ ...BASE, canChange: false });
    await open();
    expect(text()).toContain("already started");
    expect(btn("Cancel meeting")).toBeUndefined();
    expect(btn("Pick another time")).toBeUndefined();
  });

  it("when the host stopped offering times, the guest can still cancel and is told why there is no move", async () => {
    pub.meeting.mockResolvedValue({ ...BASE, bookingOpen: false });
    await open();
    expect(btn("Pick another time")).toBeUndefined();
    expect(btn("Cancel meeting")).toBeTruthy();
    expect(text()).toContain("New times are not being offered");
  });

  it("an unknown link gives the neutral message", async () => {
    pub.meeting.mockRejectedValue(new PublicBookingError("This booking link is not available.", "NOT_FOUND", 404));
    await open();
    expect(text()).toContain("This page is not available");
    expect(text()).not.toMatch(/Acme|Pat/);
  });
});
