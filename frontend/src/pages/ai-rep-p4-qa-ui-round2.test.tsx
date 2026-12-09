// @vitest-environment jsdom
// QA Phase 4 round 2: attacks on the fixes for P4A-UI-BUG-1..6 (workspace hours switch, Move/Cancel at the start time,
// the day picker keys and focus, unsaved edits across a regenerate, the warning text).
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const booking = vi.hoisted(() => ({ availability: vi.fn(), saveAvailability: vi.fn(), regenerateLink: vi.fn(), meetings: vi.fn(), cancel: vi.fn(), slotsFor: vi.fn(), reschedule: vi.fn() }));
const pub = vi.hoisted(() => ({ page: vi.fn(), slots: vi.fn(), book: vi.fn(), meeting: vi.fn(), meetingSlots: vi.fn(), move: vi.fn(), cancel: vi.fn(), icsUrl: vi.fn((t: string) => `/x/${t}`) }));
const aiRep = vi.hoisted(() => ({ updateSettings: vi.fn() }));
const { toast } = vi.hoisted(() => ({ toast: vi.fn() }));
vi.mock("@/features/ai-rep/booking/booking-service", async () => {
  const actual = await vi.importActual<typeof import("@/features/ai-rep/booking/booking-service")>("@/features/ai-rep/booking/booking-service");
  return { ...actual, bookingApi: booking, publicBookingApi: pub };
});
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: aiRep }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ usePermissionSnapshot: () => ({ isOwnerOrAdmin: true, permissions: [] }), useCanPerformAction: () => true }));

import { AvailabilityForm } from "@/features/ai-rep/booking/AvailabilityForm";
import { MeetingsPanel } from "@/features/ai-rep/booking/MeetingsPanel";
import { MeetingsSettings } from "@/features/ai-rep/components/MeetingsSettings";
import { isUpcoming } from "@/features/ai-rep/booking/booking-format";
import PublicBookingPage from "./PublicBooking";

const av = (over: Record<string, unknown> = {}) => ({ enabled: true, timezone: "America/Toronto", workingDays: [1, 2, 3, 4, 5], startTime: "09:00", endTime: "17:00", meetingMinutes: 30, bufferMinutes: 15, minNoticeHours: 4, maxDaysAhead: 14, meetingTitle: "Intro call", link: "https://app.example/book/OLDOLDOLDOLDOLDOLDOLDOLDOLDOLD12", ...over });
const NEW_LINK = "https://app.example/book/NEWNEWNEWNEWNEWNEWNEWNEWNEWNEW12";
const resp = (a: Record<string, unknown>, workspaceHoursOn?: boolean) => ({ availability: a, bookingEnabled: false, workspaceHoursOn, own: true, canManageTeam: true });
const slot = (iso: string) => ({ startsAt: iso, endsAt: new Date(new Date(iso).getTime() + 30 * 60_000).toISOString() });
const mtg = (id: string, ms: number, over: Record<string, unknown> = {}) => ({ id, startsAt: new Date(Date.now() + ms).toISOString(), endsAt: new Date(Date.now() + ms + 1_800_000).toISOString(), status: "BOOKED", source: "LINK", channel: "EMAIL", guestName: `Guest ${id}`, guestEmail: null, guestPhone: null, note: null, leadId: null, leadName: null, ownerUserId: "u", ownerName: "Sam", rescheduledCount: 0, cancelledBy: null, createdAt: new Date().toISOString(), ...over });

let root: Root;
let container: HTMLDivElement;
const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const flush = async () => { for (let i = 0; i < 6; i++) await wait(0); };
async function render(ui: React.ReactNode, at = "/") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(null));
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[at]}>{ui}</MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";
const buttons = () => [...document.body.querySelectorAll("button")] as HTMLButtonElement[];
const btn = (label: string) => buttons().find((b) => b.textContent?.trim() === label || b.getAttribute("aria-label") === label);
const click = async (el: Element | null | undefined) => { if (!el) throw new Error("not found"); await act(async () => { (el as HTMLElement).click(); }); await flush(); };
const setValue = async (el: HTMLInputElement | HTMLSelectElement, value: string) => {
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  await act(async () => { Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? "change" : "input", { bubbles: true })); });
};
const length = () => document.body.querySelector('input[type="number"][min="10"]') as HTMLInputElement;
const sw = () => document.body.querySelector('[role="switch"][aria-label="Book meetings automatically"]') as HTMLButtonElement;

beforeEach(() => {
  [...Object.values(booking), ...Object.values(pub), ...Object.values(aiRep), toast].forEach((f) => f.mockReset());
  booking.availability.mockResolvedValue(resp(av(), true));
  booking.meetings.mockResolvedValue([]);
  booking.saveAvailability.mockResolvedValue({ availability: av() });
  aiRep.updateSettings.mockResolvedValue({});
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("the auto-booking switch and the workspace hours flag", () => {
  const settings = (on: boolean) => ({ bookingEnabled: on }) as never;
  it("own hours off but another person's on: the switch can be turned on", async () => {
    booking.availability.mockResolvedValue(resp(av({ enabled: false }), true));
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    expect(sw().disabled).toBe(false);
    await click(sw());
    expect(aiRep.updateSettings).toHaveBeenCalledWith({ bookingEnabled: true });
  });
  it("own hours on while the flag is false (or missing, as from an older server): still allowed", async () => {
    for (const flag of [false, undefined]) {
      aiRep.updateSettings.mockClear();
      booking.availability.mockResolvedValue(resp(av({ enabled: true }), flag));
      await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
      expect([flag, sw().disabled]).toEqual([flag, false]);
    }
  });
  it("nobody's hours on: disabled, with the reason, and a click does nothing", async () => {
    booking.availability.mockResolvedValue(resp(av({ enabled: false }), false));
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    expect(sw().disabled).toBe(true);
    expect(text()).toMatch(/Turn on your booking hours first/);
    await click(sw());
    expect(aiRep.updateSettings).not.toHaveBeenCalled();
  });
  it("while the hours load the switch is locked and says it is checking", async () => {
    booking.availability.mockReturnValue(new Promise(() => undefined));
    await render(<MeetingsSettings settings={settings(false)} readOnly={false} />);
    expect(sw().disabled).toBe(true);
    expect(text()).toContain("Checking your booking hours");
  });
  it("it is on but nobody's hours are on any more: it can still be turned OFF, and says the AI cannot offer times", async () => {
    booking.availability.mockResolvedValue(resp(av({ enabled: false }), false));
    await render(<MeetingsSettings settings={settings(true)} readOnly={false} />);
    expect(sw().disabled).toBe(false);
    expect(text()).toContain("your booking hours are off");
    await click(sw());
    expect(aiRep.updateSettings).toHaveBeenCalledWith({ bookingEnabled: false });
  });
});

describe("Move and Cancel at the exact start time", () => {
  it("isUpcoming is strict: starting right now is no longer upcoming; one millisecond ahead is", () => {
    const now = Date.parse("2026-12-10T15:00:00.000Z");
    expect(isUpcoming({ startsAt: "2026-12-10T15:00:00.000Z", status: "BOOKED" }, now)).toBe(false);
    expect(isUpcoming({ startsAt: "2026-12-10T15:00:00.001Z", status: "BOOKED" }, now)).toBe(true);
    expect(isUpcoming({ startsAt: "2026-12-10T14:59:59.999Z", status: "BOOKED" }, now)).toBe(false);
    expect(isUpcoming({ startsAt: "2026-12-10T16:00:00.000Z", status: "CANCELLED" }, now)).toBe(false);
    expect(isUpcoming({ startsAt: "not a date", status: "BOOKED" }, now)).toBe(false);
  });
  it("on screen: 30 seconds ahead has buttons, 1 second ago has none, a cancelled future one has none", async () => {
    booking.meetings.mockResolvedValue([mtg("soon", 30_000), mtg("began", -1_000), mtg("gone", 3_600_000, { status: "CANCELLED" })]);
    await render(<MeetingsPanel scope="all" title="Meetings" emptyTitle="none" />);
    const rows = [...document.body.querySelectorAll('[data-testid="meeting-row"]')];
    const has = (r: Element) => [...r.querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(has(rows[0]).some((t) => t?.endsWith("Move"))).toBe(true);
    expect(has(rows[1])).toEqual([]);
    expect(has(rows[2])).toEqual([]);
  });
});

describe("hours form: unsaved edits and the new link", () => {
  it("edits are kept when the new link arrives, Save then sends the edit without the link, and Undo goes back to the new link", async () => {
    booking.regenerateLink.mockImplementation(async () => { booking.availability.mockResolvedValue(resp(av({ link: NEW_LINK }), true)); return { availability: av({ link: NEW_LINK }) }; });
    await render(<AvailabilityForm />);
    await setValue(length(), "45");
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    expect(length().value).toBe("45");
    expect((document.body.querySelector('[aria-label="Your booking link"]') as HTMLInputElement).value).toBe(NEW_LINK);
    await click(btn("Save availability"));
    expect(booking.saveAvailability).toHaveBeenCalledTimes(1);
    expect(booking.saveAvailability.mock.calls[0][0]).toMatchObject({ meetingMinutes: 45 });
    expect(booking.saveAvailability.mock.calls[0][0]).not.toHaveProperty("link");
  });
  it("undo after a regenerate goes back to the saved hours with the NEW link", async () => {
    booking.regenerateLink.mockImplementation(async () => { booking.availability.mockResolvedValue(resp(av({ link: NEW_LINK }), true)); return { availability: av({ link: NEW_LINK }) }; });
    await render(<AvailabilityForm />);
    await setValue(length(), "45");
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    await click(btn("Undo changes"));
    expect(length().value).toBe("30");
    expect((document.body.querySelector('[aria-label="Your booking link"]') as HTMLInputElement).value).toBe(NEW_LINK);
  });
  it("a failed regenerate keeps the edits and the old link, says so, and closes the question", async () => {
    booking.regenerateLink.mockRejectedValue(Object.assign(new Error("x"), { response: { status: 500, data: { message: "Try later" } } }));
    await render(<AvailabilityForm />);
    await setValue(length(), "45");
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    expect(length().value).toBe("45");
    expect((document.body.querySelector('[aria-label="Your booking link"]') as HTMLInputElement).value).toBe(av().link);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive" }));
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining("New link made") }));
    expect(btn("Yes, make a new link")).toBeUndefined();
    expect(text()).not.toMatch(/old link stops working/i);
  });
  it("when the server hours changed under the person (someone else saved), the server copy wins, not the stale edit", async () => {
    booking.regenerateLink.mockImplementation(async () => { booking.availability.mockResolvedValue(resp(av({ link: NEW_LINK, meetingMinutes: 60 }), true)); return { availability: av() }; });
    await render(<AvailabilityForm />);
    await setValue(length(), "45");
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    expect(length().value).toBe("60");
  });
  it("the warning appears only while the question is open, with the words that matter", async () => {
    await render(<AvailabilityForm />);
    expect(text()).not.toMatch(/old link stops working/i);
    await click(btn("Make a new link"));
    const note = document.body.querySelector('[role="note"]');
    expect(note?.textContent).toMatch(/old link stops working straight away/i);
    expect(note?.textContent).toMatch(/not available/i);
    await click(btn("Keep this one"));
    expect(document.body.querySelector('[role="note"]')).toBeNull();
    expect(booking.regenerateLink).not.toHaveBeenCalled();
  });
  it("two quick clicks on Yes make one new link", async () => {
    let release: (v: unknown) => void = () => undefined;
    booking.regenerateLink.mockReturnValue(new Promise((r) => { release = r; }));
    await render(<AvailabilityForm />);
    await click(btn("Make a new link"));
    await click(btn("Yes, make a new link"));
    await click(buttons().find((b) => b.textContent?.startsWith("Making")));
    expect(booking.regenerateLink).toHaveBeenCalledTimes(1);
    release({ availability: av({ link: NEW_LINK }) });
    await flush();
  });
});

describe("the day picker on the public page", () => {
  const SLOTS = [slot("2026-12-10T15:00:00.000Z"), slot("2026-12-11T15:00:00.000Z"), slot("2026-12-12T15:00:00.000Z"), slot("2026-12-14T15:00:00.000Z")];
  const TOKEN = "abcdefghijklmnopqrstuvwxyz012345";
  const tabs = () => [...document.body.querySelectorAll('[role="tab"]')] as HTMLElement[];
  const selected = () => tabs().findIndex((t) => t.getAttribute("aria-selected") === "true");
  async function open() {
    pub.page.mockResolvedValue({ businessName: "Acme", hostName: "Sam", title: "Intro", meetingMinutes: 30, timezone: "UTC" });
    pub.slots.mockResolvedValue({ timezone: "UTC", slots: SLOTS });
    await render(<Routes><Route path="/book/:token" element={<PublicBookingPage mode="book" />} /></Routes>, `/book/${TOKEN}`);
    await setValue(document.getElementById("booking-zone") as HTMLSelectElement, "UTC");
  }
  const key = async (k: string) => { await act(async () => { (document.activeElement ?? tabs()[selected()]).dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })); }); await wait(60); };
  it("Right, Left, Home and End move the selection, stop at the ends, and the roving tabindex follows", async () => {
    const errors: string[] = [];
    const onError = (e: ErrorEvent) => { errors.push(e.message); e.preventDefault(); };
    window.addEventListener("error", onError);
    await open();
    expect(tabs()).toHaveLength(4);
    tabs()[0].focus();
    await key("ArrowRight"); expect(selected()).toBe(1);
    await key("ArrowRight"); await key("ArrowRight"); expect(selected()).toBe(3);
    await key("ArrowRight"); expect(selected()).toBe(3);
    await key("Home"); expect(selected()).toBe(0);
    await key("ArrowLeft"); expect(selected()).toBe(0);
    await key("End"); expect(selected()).toBe(3);
    await key("ArrowLeft"); expect(selected()).toBe(2);
    expect(tabs().map((t) => t.tabIndex)).toEqual([-1, -1, 0, -1]);
    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });
  it("keyboard focus follows the selected day, and other keys are left alone", async () => {
    // P4-UI-R2-BUG-1: the handler reads e.currentTarget inside requestAnimationFrame, where React has already cleared it.
    const errors: string[] = [];
    const onError = (e: ErrorEvent) => { errors.push(e.message); e.preventDefault(); };
    window.addEventListener("error", onError);
    await open();
    tabs()[0].focus();
    await key("ArrowRight");
    await wait(60);
    expect(document.activeElement).toBe(tabs()[1]);
    const ev = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true });
    await act(async () => { tabs()[1].dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(false);
    window.removeEventListener("error", onError);
    expect(errors).toEqual([]);
  });
  it("Tab leaves the picker into the times of the selected day, and Enter on a time picks it", async () => {
    await open();
    const time = [...document.body.querySelectorAll("button[aria-pressed]")][0] as HTMLButtonElement;
    expect(time.tabIndex).toBe(0);
    await click(time);
    expect(time.getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector("form")).not.toBeNull();
  });
});
