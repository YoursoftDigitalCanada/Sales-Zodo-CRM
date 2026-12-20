import { detectUserLocalization } from "@/lib/user-localization";
import type { OnboardingPayload } from "@/lib/onboarding-config";

/* Locale helpers for the onboarding wizard: country, currency and timezone
   defaults, and timezone validation. */

const CURRENCY_BY_COUNTRY: Record<string, OnboardingPayload["settings"]["currency"]> = {
  US: "USD",
  CA: "CAD",
  GB: "GBP",
  AU: "AUD",
  IN: "INR",
  JP: "JPY",
  CN: "CNY",
  DE: "EUR",
  FR: "EUR",
  IT: "EUR",
  ES: "EUR",
  NL: "EUR",
  IE: "EUR",
  BE: "EUR",
  AT: "EUR",
  PT: "EUR",
  FI: "EUR",
};

function countryNameFromCode(code: string): string {
  if (!code) return "";
  try {
    return new Intl.DisplayNames(["en"], { type: "region" }).of(code.toUpperCase()) || "";
  } catch {
    return "";
  }
}

/* Accepts a country name ("Canada") or ISO code ("CA") and returns the ISO code. */
export function countryCodeFromValue(value: string | null | undefined): string {
  const trimmed = (value || "").trim();
  if (!trimmed) return "";
  if (/^[A-Za-z]{2}$/.test(trimmed)) return trimmed.toUpperCase();
  const lower = trimmed.toLowerCase();
  if (["usa", "united states of america", "us"].includes(lower)) return "US";
  if (["uk", "great britain", "england"].includes(lower)) return "GB";
  return Object.keys(CURRENCY_BY_COUNTRY).find((code) => countryNameFromCode(code).toLowerCase() === lower) || "";
}

const COUNTRY_FLAG_OFFSET = 0x1f1e6 - "A".charCodeAt(0);
export function countryFlag(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "🌐";
  return String.fromCodePoint(...code.split("").map((char) => char.charCodeAt(0) + COUNTRY_FLAG_OFFSET));
}

/* Country, currency, timezone and date format from the tenant's country when
   known, otherwise from the browser locale. */
export function detectLocaleSettings(tenantCountry?: string | null): OnboardingPayload["settings"] & { country: string } {
  const detected = detectUserLocalization();
  const country = countryCodeFromValue(tenantCountry) || detected.countryCode;

  return {
    country: (tenantCountry || "").trim() || countryNameFromCode(detected.countryCode),
    currency: CURRENCY_BY_COUNTRY[country] || "USD",
    timezone: detected.timezone,
    dateFormat: country === "US" ? "MM/DD/YYYY" : country === "JP" || country === "CN" ? "YYYY-MM-DD" : "DD/MM/YYYY",
  };
}

export function getSupportedTimezones(): string[] {
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone");
    if (supported?.length) return supported.includes("UTC") ? supported : ["UTC", ...supported];
  } catch {
    /* older browsers: fall back to validating free text */
  }
  return [];
}

export function isValidTimezone(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}
