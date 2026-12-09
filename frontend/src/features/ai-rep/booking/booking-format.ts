// Dates and times for the booking screens. Every time is shown in an explicit time zone, never the browser's by accident.
import type { Meeting, TimeSlot } from "./booking-service";

export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function validZone(zone: string | null | undefined): string | null {
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/** The visitor's own zone, falling back to UTC. */
export const browserZone = (): string => validZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? "UTC";

/** The common zones, plus the ones in use, so a select always contains the current value. */
export function zoneOptions(extra: Array<string | null | undefined> = []): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: (key: string) => string[] };
  const all = typeof intl.supportedValuesOf === "function" ? intl.supportedValuesOf("timeZone") : [];
  const base = all.length ? all : ["UTC", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Toronto", "Europe/London", "Europe/Paris", "Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Australia/Sydney"];
  return Array.from(new Set([...extra.filter((z): z is string => Boolean(validZone(z))), ...base]));
}

const fmt = (date: Date, zone: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: validZone(zone) ?? "UTC", ...options }).format(date);

export const dayKey = (iso: string, zone: string): string => {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: validZone(zone) ?? "UTC", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
  return parts; // YYYY-MM-DD
};
export const timeLabel = (iso: string, zone: string): string => fmt(new Date(iso), zone, { hour: "numeric", minute: "2-digit" }).replace(" AM", " am").replace(" PM", " pm");
export const dayLabel = (iso: string, zone: string): string => fmt(new Date(iso), zone, { weekday: "long", month: "long", day: "numeric" });
export const dayShort = (iso: string, zone: string): { weekday: string; day: string; month: string } => ({
  weekday: fmt(new Date(iso), zone, { weekday: "short" }),
  day: fmt(new Date(iso), zone, { day: "numeric" }),
  month: fmt(new Date(iso), zone, { month: "short" }),
});
export const dateTimeLabel = (iso: string, zone: string): string => `${dayLabel(iso, zone)}, ${timeLabel(iso, zone)}`;
export const zoneName = (iso: string, zone: string): string => new Intl.DateTimeFormat("en-US", { timeZone: validZone(zone) ?? "UTC", timeZoneName: "short" }).formatToParts(new Date(iso)).find((p) => p.type === "timeZoneName")?.value ?? zone;

export interface DayGroup {
  key: string;
  iso: string;
  slots: TimeSlot[];
}
/** Free times grouped by their day in `zone`, in order. */
export function groupByDay(slots: TimeSlot[], zone: string): DayGroup[] {
  const map = new Map<string, DayGroup>();
  for (const slot of [...slots].sort((a, b) => a.startsAt.localeCompare(b.startsAt))) {
    const key = dayKey(slot.startsAt, zone);
    const group = map.get(key) ?? { key, iso: slot.startsAt, slots: [] };
    group.slots.push(slot);
    map.set(key, group);
  }
  return [...map.values()];
}

export const SOURCE_LABELS: Record<string, string> = {
  LINK: "Booked by link",
  EMAIL: "Booked by AI over email",
  SMS: "Booked by AI over SMS",
  WHATSAPP: "Booked by AI over WhatsApp",
  OWNER: "Added by you",
  CALL: "Booked by AI on a call",
};
export const sourceLabel = (source: string | null | undefined): string => (source && Object.prototype.hasOwnProperty.call(SOURCE_LABELS, source) ? SOURCE_LABELS[source] : "Booked");
export const bookedByAi = (m: Pick<Meeting, "source">): boolean => m.source === "EMAIL" || m.source === "SMS" || m.source === "WHATSAPP" || m.source === "CALL";

export const isUpcoming = (m: Pick<Meeting, "startsAt" | "status">, now = Date.now()): boolean => m.status === "BOOKED" && new Date(m.startsAt).getTime() > now;

export const minutesLabel = (n: number): string => (n >= 60 && n % 60 === 0 ? `${n / 60} hour${n === 60 ? "" : "s"}` : `${n} minutes`);

/** Does a 24 h time string describe a window that ends after it starts? */
export const windowValid = (start: string, end: string): boolean => /^\d{2}:\d{2}$/.test(start) && /^\d{2}:\d{2}$/.test(end) && start < end;
