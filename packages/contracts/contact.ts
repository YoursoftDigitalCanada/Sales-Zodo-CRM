import { z } from "zod";

const PERSON_NAME_REGEX = /^[\p{L}]+(?:[.' -][\p{L}]+)*$/u;
const CANADIAN_POSTAL_CODE_REGEX =
  /^[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ -]?\d[ABCEGHJ-NPRSTV-Z]\d$/i;
const NANP_PHONE_REGEX = /^[2-9]\d{2}[2-9]\d{6}$/;
/** Indian national significant number: 10 digits, never starting with 0 (mobiles start 6-9). */
const INDIAN_NATIONAL_NUMBER_REGEX = /^[1-9]\d{9}$/;
/** Digits plus the usual separators; "+" is only allowed at the start. */
const PHONE_CHARACTERS_REGEX = /^\+?[\d\s().\-/]+$/;

export const PERSON_NAME_VALIDATION_MESSAGE =
  "can only contain letters, spaces, apostrophes, periods, and hyphens.";
/** Example numbers shown in phone placeholders, hints and errors. */
export const PHONE_EXAMPLES = "(416) 555-0123, +1 212 555 0123 or +91 98765 43210";
export const PHONE_PLACEHOLDER = "(416) 555-0123 or +91 98765 43210";
export const PHONE_HINT = "Canadian, US or Indian number, e.g. (416) 555-0123 or +91 98765 43210.";
export const PHONE_VALIDATION_MESSAGE =
  `Enter a valid Canadian, US or Indian phone number, e.g. ${PHONE_EXAMPLES}.`;
/** @deprecated Use PHONE_VALIDATION_MESSAGE. Phones accept Canadian, US and Indian numbers. */
export const CANADIAN_PHONE_VALIDATION_MESSAGE = PHONE_VALIDATION_MESSAGE;
export const EMAIL_VALIDATION_MESSAGE = "Enter a valid email address.";
export const CANADIAN_POSTAL_CODE_VALIDATION_MESSAGE =
  "Enter a valid Canadian postal code (e.g. A1A 1A1).";

export function normalizeWhitespace(value?: string | null): string {
  return String(value || "")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeEmailAddress(value?: string | null): string {
  return normalizeWhitespace(value).toLowerCase();
}

export function normalizeCanadianPostalCode(value?: string | null): string {
  const normalized = normalizeWhitespace(value).toUpperCase().replace(/\s+/g, "");
  if (normalized.length !== 6) {
    return normalizeWhitespace(value).toUpperCase();
  }

  return `${normalized.slice(0, 3)} ${normalized.slice(3)}`;
}

export type PhoneRegion = "NANP" | "IN";

export interface ParsedPhoneNumber {
  /** NANP covers Canada and the US (+1); IN is India (+91). */
  region: PhoneRegion;
  countryCode: "1" | "91";
  /** The 10-digit national number, without country code or trunk 0. */
  nationalNumber: string;
}

/**
 * Parses a Canadian/US (NANP) or Indian phone number.
 *
 * - NANP: 10 digits, or 11 starting with 1 (optionally +1); area code and exchange start 2-9.
 * - India: +91, 91, 0091 or a trunk 0, then a 10-digit number not starting with 0
 *   (mobiles 6-9, landlines such as 011 2345 6789 or +91 80 2345 6789).
 *
 * A leading "+" must be followed by country code 1 or 91. Letters are not allowed.
 */
export function parsePhoneNumber(value?: string | null): ParsedPhoneNumber | null {
  const text = String(value || "").trim();
  if (!text || !PHONE_CHARACTERS_REGEX.test(text)) {
    return null;
  }

  let digits = text.replace(/\D/g, "");
  let international = text.startsWith("+");
  if (!international && digits.startsWith("00")) {
    digits = digits.slice(2);
    international = true;
  }

  if (!international && digits.length === 10 && NANP_PHONE_REGEX.test(digits)) {
    return { region: "NANP", countryCode: "1", nationalNumber: digits };
  }

  if (digits.length === 11 && digits.startsWith("1") && NANP_PHONE_REGEX.test(digits.slice(1))) {
    return { region: "NANP", countryCode: "1", nationalNumber: digits.slice(1) };
  }

  if (digits.startsWith("91")) {
    const rest = digits.slice(2);
    const national = rest.length === 11 && rest.startsWith("0") ? rest.slice(1) : rest;
    if (INDIAN_NATIONAL_NUMBER_REGEX.test(national)) {
      return { region: "IN", countryCode: "91", nationalNumber: national };
    }
  }

  if (!international && digits.length === 11 && digits.startsWith("0") && INDIAN_NATIONAL_NUMBER_REGEX.test(digits.slice(1))) {
    return { region: "IN", countryCode: "91", nationalNumber: digits.slice(1) };
  }

  return null;
}

/**
 * Formats a valid phone number for display: NANP as (416) 555-0123, Indian as +91 98765 43210.
 * Values that aren't valid are returned trimmed and unchanged.
 */
export function formatPhoneNumber(value?: string | null): string {
  const parsed = parsePhoneNumber(value);
  if (!parsed) {
    return normalizeWhitespace(value);
  }

  const n = parsed.nationalNumber;
  if (parsed.region === "IN") {
    return `+91 ${n.slice(0, 5)} ${n.slice(5)}`;
  }

  return `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
}

/**
 * @deprecated Use parsePhoneNumber. Returns the 10-digit NANP number, or null for anything else
 * (including Indian numbers).
 */
export function extractCanadianPhoneDigits(value?: string | null): string | null {
  const parsed = parsePhoneNumber(value);
  return parsed?.region === "NANP" ? parsed.nationalNumber : null;
}

export function isValidPersonName(value?: string | null): boolean {
  const normalized = normalizeWhitespace(value);
  return normalized.length > 0 && PERSON_NAME_REGEX.test(normalized);
}

export function isValidFullName(value?: string | null): boolean {
  const normalized = normalizeWhitespace(value);
  if (!normalized) {
    return false;
  }

  const segments = normalized.split(/\s+/);
  return segments.length >= 2 && segments.every((segment) => PERSON_NAME_REGEX.test(segment));
}

export function isValidEmailAddress(value?: string | null): boolean {
  const normalized = normalizeEmailAddress(value);
  return normalized.length > 0 && z.string().email().safeParse(normalized).success;
}

/** True for Canadian, US (NANP) and Indian phone numbers. */
export function isValidPhoneNumber(value?: string | null): boolean {
  return parsePhoneNumber(value) !== null;
}

/** @deprecated Use isValidPhoneNumber. Accepts Canadian, US and Indian numbers. */
export const isValidCanadianPhoneNumber = isValidPhoneNumber;

export function isValidCanadianPostalCode(value?: string | null): boolean {
  const normalized = normalizeWhitespace(value);
  return normalized.length > 0 && CANADIAN_POSTAL_CODE_REGEX.test(normalized);
}

export function getPersonNameError(
  value: string | null | undefined,
  label: string,
  options: { required?: boolean } = {},
): string | null {
  const normalized = normalizeWhitespace(value);

  if (!normalized) {
    return options.required ? `${label} is required.` : null;
  }

  if (!isValidPersonName(normalized)) {
    return `${label} ${PERSON_NAME_VALIDATION_MESSAGE}`;
  }

  return null;
}

export function getFullNameError(
  value: string | null | undefined,
  label: string,
  options: { required?: boolean } = {},
): string | null {
  const normalized = normalizeWhitespace(value);

  if (!normalized) {
    return options.required ? `${label} is required.` : null;
  }

  if (!isValidFullName(normalized)) {
    return `${label} must include at least first and last name and cannot contain numbers.`;
  }

  return null;
}

export function getEmailAddressError(
  value: string | null | undefined,
  label: string,
  options: { required?: boolean } = {},
): string | null {
  const normalized = normalizeEmailAddress(value);

  if (!normalized) {
    return options.required ? `${label} is required.` : null;
  }

  if (!isValidEmailAddress(normalized)) {
    return EMAIL_VALIDATION_MESSAGE;
  }

  return null;
}

export function getPhoneError(
  value: string | null | undefined,
  label: string,
  options: { required?: boolean } = {},
): string | null {
  const normalized = normalizeWhitespace(value);

  if (!normalized) {
    return options.required ? `${label} is required.` : null;
  }

  if (!isValidPhoneNumber(normalized)) {
    return PHONE_VALIDATION_MESSAGE;
  }

  return null;
}

/** @deprecated Use getPhoneError. Accepts Canadian, US and Indian numbers. */
export const getCanadianPhoneError = getPhoneError;

export function getCanadianPostalCodeError(
  value: string | null | undefined,
  label: string,
  options: { required?: boolean } = {},
): string | null {
  const normalized = normalizeWhitespace(value);

  if (!normalized) {
    return options.required ? `${label} is required.` : null;
  }

  if (!isValidCanadianPostalCode(normalized)) {
    return CANADIAN_POSTAL_CODE_VALIDATION_MESSAGE;
  }

  return null;
}
