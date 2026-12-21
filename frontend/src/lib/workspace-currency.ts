import { useSyncExternalStore } from "react";

/**
 * The workspace's home currency (Settings > General > Currency), shared by every page that
 * shows money without a per-record currency: dashboards, reports, analytics, KPIs.
 * App.tsx sets it from the general settings once the user is signed in; until then the
 * last value seen on this device is used, falling back to USD.
 */
const STORAGE_KEY = "zodo-workspace-currency";
const FALLBACK = "USD";

const listeners = new Set<() => void>();

function isValidCurrency(code: string): boolean {
  try {
    new Intl.NumberFormat("en-US", { style: "currency", currency: code });
    return true;
  } catch {
    return false;
  }
}

function readStored(): string {
  if (typeof window === "undefined") return FALLBACK;
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored && isValidCurrency(stored) ? stored : FALLBACK;
  } catch {
    return FALLBACK;
  }
}

let current = readStored();

export function getWorkspaceCurrency(): string {
  return current;
}

/** Sets the workspace currency (ISO code, e.g. "CAD"). Unknown codes are ignored. */
export function setWorkspaceCurrency(code: string | null | undefined): void {
  const next = String(code || "").trim().toUpperCase();
  if (!next || next === current || !isValidCurrency(next)) return;
  current = next;
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    // Storage unavailable: the currency applies for this visit only.
  }
  listeners.forEach((listener) => listener());
}

const symbolCache = new Map<string, string>();

/** Short symbol for a currency, e.g. "$" for USD or CAD, "€" for EUR, "₹" for INR. */
export function currencySymbol(code: string = current): string {
  const cached = symbolCache.get(code);
  if (cached) return cached;
  let symbol = code;
  try {
    symbol =
      new Intl.NumberFormat("en-US", { style: "currency", currency: code, currencyDisplay: "narrowSymbol" })
        .formatToParts(0)
        .find((part) => part.type === "currency")?.value || code;
  } catch {
    symbol = code;
  }
  symbolCache.set(code, symbol);
  return symbol;
}

/** Formats an amount in the workspace currency, e.g. "$1,250" or "€1,250.50". */
export function formatWorkspaceMoney(amount: number, fractionDigits = 0, code: string = current): string {
  const value = Number.isFinite(amount) ? amount : 0;
  const digits = value.toLocaleString("en-US", { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits });
  return `${value < 0 ? "-" : ""}${currencySymbol(code)}${digits.replace(/^-/, "")}`;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * The workspace currency code, re-rendering when it changes. Pages that format money with
 * tpl/format.ts (money, usd, compact) should call this once so they redraw when the
 * currency loads.
 */
export function useWorkspaceCurrency(): string {
  return useSyncExternalStore(subscribe, getWorkspaceCurrency, getWorkspaceCurrency);
}
