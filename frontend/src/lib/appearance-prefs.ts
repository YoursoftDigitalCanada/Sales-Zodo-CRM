// Per-device appearance preferences (Settings › Appearance), mirroring the
// Planora template's prefs: accent colour, reduced motion, compact density and
// live data (background polling of notifications and nav badges).
// They are applied as attributes on <html>, which the copied template CSS reads
// ([data-accent], [data-motion], [data-density]).

export type AccentId =
  | "violet"
  | "indigo"
  | "grape"
  | "magenta"
  | "rose"
  | "red"
  | "orange"
  | "amber"
  | "green"
  | "teal"
  | "sky"
  | "blue";

export interface AppearancePrefs {
  accent: AccentId;
  reduced: boolean;
  compact: boolean;
  live: boolean;
  /** Quiet hours for desktop notifications: off, a nightly window, or weekends. */
  quiet: QuietHours;
}

export type QuietHours = "off" | "22-07" | "20-08" | "weekend";
export const QUIET_HOURS: { value: QuietHours; label: string }[] = [
  { value: "off", label: "Off" },
  { value: "22-07", label: "10 PM – 7 AM" },
  { value: "20-08", label: "8 PM – 8 AM" },
  { value: "weekend", label: "Weekends" },
];

export const ACCENTS: { id: AccentId; label: string; hex: string }[] = [
  { id: "violet", label: "Violet", hex: "#6c63f0" },
  { id: "indigo", label: "Indigo", hex: "#4f5bd5" },
  { id: "grape", label: "Grape", hex: "#8b4fd8" },
  { id: "magenta", label: "Magenta", hex: "#c447c8" },
  { id: "rose", label: "Rose", hex: "#e5487f" },
  { id: "red", label: "Red", hex: "#e0453a" },
  { id: "orange", label: "Orange", hex: "#f0743a" },
  { id: "amber", label: "Amber", hex: "#c4850b" },
  { id: "green", label: "Green", hex: "#22a05a" },
  { id: "teal", label: "Teal", hex: "#12a39b" },
  { id: "sky", label: "Sky", hex: "#1a9bd8" },
  { id: "blue", label: "Blue", hex: "#3d7bf5" },
];

const STORAGE_KEY = "zodo-appearance-prefs";
const DEFAULTS: AppearancePrefs = { accent: "violet", reduced: false, compact: false, live: true, quiet: "off" };

export function readAppearancePrefs(): AppearancePrefs {
  if (typeof window === "undefined") return { ...DEFAULTS };
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const accent = ACCENTS.some((a) => a.id === raw.accent) ? raw.accent : DEFAULTS.accent;
    return {
      accent,
      reduced: raw.reduced === true,
      compact: raw.compact === true,
      live: raw.live !== false,
      quiet: QUIET_HOURS.some((q) => q.value === raw.quiet) ? raw.quiet : DEFAULTS.quiet,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function applyAppearancePrefs(prefs: AppearancePrefs = readAppearancePrefs()): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.accent = prefs.accent;
  root.dataset.motion = prefs.reduced ? "reduced" : "full";
  root.dataset.density = prefs.compact ? "compact" : "comfy";
}

export function updateAppearancePrefs(patch: Partial<AppearancePrefs>): AppearancePrefs {
  const next = { ...readAppearancePrefs(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Storage can be unavailable (private mode); the change still applies for this visit.
  }
  applyAppearancePrefs(next);
  return next;
}

/** Whether background refreshes (notification bell, nav badges) should run. */
export function isLiveDataOn(): boolean {
  return readAppearancePrefs().live;
}

/** True while this device's quiet hours are on (desktop notifications are held back). */
export function isQuietHoursNow(now: Date = new Date(), quiet: QuietHours = readAppearancePrefs().quiet): boolean {
  if (quiet === "off") return false;
  if (quiet === "weekend") return now.getDay() === 0 || now.getDay() === 6;
  const [from, to] = quiet.split("-").map(Number);
  const hour = now.getHours();
  return from > to ? hour >= from || hour < to : hour >= from && hour < to;
}
