// src/components/time-tracking/utils.ts
import type { FilterPeriod } from "./types";

export const localDateKey = (date: Date): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function timeEntryPeriodStart(period: FilterPeriod, now: Date) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const thisWeek = new Date(today);
  thisWeek.setDate(today.getDate() - today.getDay());
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const lastWeek = new Date(thisWeek);
  lastWeek.setDate(thisWeek.getDate() - 7);

  if (period === "today") { const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1); return { start: today, end: tomorrow }; }
  if (period === "yesterday") return { start: yesterday, end: today };
  if (period === "lastWeek") return { start: lastWeek, end: thisWeek };
  if (period === "thisMonth") return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: null };
  return { start: thisWeek, end: null };
}

export function availableTimeEntryPeriods(now: Date): FilterPeriod[] {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return (["today", "yesterday", "thisWeek", "lastWeek", "thisMonth"] as FilterPeriod[])
    .filter((period) => timeEntryPeriodStart(period, now).start >= monthStart);
}

export const formatDuration = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  }
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

export const formatHoursMinutes = (seconds: number): string => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);

  if (hrs === 0) return `${mins}m`;
  if (mins === 0) return `${hrs}h`;
  return `${hrs}h ${mins}m`;
};

export const formatDecimalHours = (seconds: number): string => {
  const hours = seconds / 3600;
  return hours.toFixed(2);
};

export const formatTime = (date: Date): string => {
  return date.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
};

export const formatDate = (date: Date): string => {
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
};

export const formatFullDate = (date: Date): string => {
  return date.toLocaleDateString("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
  });
};

export const isToday = (date: Date): boolean => {
  const today = new Date();
  return (
    date.getDate() === today.getDate() &&
    date.getMonth() === today.getMonth() &&
    date.getFullYear() === today.getFullYear()
  );
};

export const isYesterday = (date: Date): boolean => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  return (
    date.getDate() === yesterday.getDate() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getFullYear() === yesterday.getFullYear()
  );
};

export const getWeekDates = (): Date[] => {
  const today = new Date();
  const dayOfWeek = today.getDay();
  const startOfWeek = new Date(today);
  startOfWeek.setDate(today.getDate() - dayOfWeek);

  const dates: Date[] = [];
  for (let i = 0; i < 7; i++) {
    const date = new Date(startOfWeek);
    date.setDate(startOfWeek.getDate() + i);
    dates.push(date);
  }
  return dates;
};

export const getStartOfDay = (date: Date): Date => {
  const start = new Date(date);
  start.setHours(0, 0, 0, 0);
  return start;
};

export const getEndOfDay = (date: Date): Date => {
  const end = new Date(date);
  end.setHours(23, 59, 59, 999);
  return end;
};

export const getStartOfWeek = (date: Date): Date => {
  const start = new Date(date);
  const day = start.getDay();
  start.setDate(start.getDate() - day);
  start.setHours(0, 0, 0, 0);
  return start;
};

export const getStartOfMonth = (date: Date): Date => {
  return new Date(date.getFullYear(), date.getMonth(), 1);
};

export const calculateEarnings = (seconds: number, hourlyRate: number): number => {
  const hours = seconds / 3600;
  return hours * hourlyRate;
};

let activeCurrency = "USD";

/** The workspace currency (Settings → General). Falls back to USD when unknown. */
export const setTimeTrackingCurrency = (code: string | null | undefined) => {
  const next = String(code || "").trim().toUpperCase();
  try {
    if (/^[A-Z]{3}$/.test(next)) {
      new Intl.NumberFormat(undefined, { style: "currency", currency: next });
      activeCurrency = next;
    }
  } catch {
    /* unknown code: keep the previous currency */
  }
};

export const getTimeTrackingCurrency = () => activeCurrency;

/** Symbol for the workspace currency, e.g. "$" or "€", for labels. */
export const currencySymbol = (): string =>
  new Intl.NumberFormat(undefined, { style: "currency", currency: activeCurrency }).formatToParts(0).find((part) => part.type === "currency")?.value || activeCurrency;

export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: activeCurrency,
  }).format(amount);
};

export const getProjectColor = (color: string): { bg: string; text: string; border: string } => {
  const colors: Record<string, { bg: string; text: string; border: string }> = {
    teal: { bg: "bg-primary/10", text: "text-primary", border: "border-primary" },
    gold: { bg: "bg-warning/10", text: "text-warning", border: "border-[#FBBF23]" },
    blue: { bg: "bg-info/10", text: "text-info", border: "border-info" },
    purple: { bg: "bg-primary/10", text: "text-primary", border: "border-primary" },
    red: { bg: "bg-destructive/10", text: "text-destructive", border: "border-destructive" },
    green: { bg: "bg-success/10", text: "text-success", border: "border-success" },
    orange: { bg: "bg-warning/10", text: "text-warning", border: "border-warning" },
    pink: { bg: "bg-primary/10", text: "text-primary", border: "border-primary" },
  };
  return colors[color] || colors.teal;
};

/** Swatch colour for a deal: named colours map to theme tokens, CSS colours (e.g. hsl(var(--info))) pass through. */
export const projectDotColor = (color: string | undefined): string => {
  if (!color || color === "teal") return "hsl(var(--primary))";
  if (color === "gold") return "hsl(var(--warning))";
  return color;
};

/**
 * Seconds shown on the running timer. While paused it stays frozen at the moment the pause began, so a
 * reload during a pause shows the real time instead of 00:00 (NEW-062).
 */
export function timerElapsedSeconds(
  state: { isRunning: boolean; isPaused: boolean; startTime: Date | null; pausedTime: number },
  pauseStartedAt: number | null | undefined,
  now: number = Date.now(),
): number {
  if (!state.isRunning || !state.startTime) return 0;
  const end = state.isPaused && pauseStartedAt ? pauseStartedAt : now;
  return Math.max(0, Math.floor((end - state.startTime.getTime()) / 1000 - state.pausedTime));
}
