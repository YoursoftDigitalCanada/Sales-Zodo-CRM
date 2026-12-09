// Phone numbers for AI calls: normalise to E.164 using the lead's country, and
// look up a single timezone for countries that have only one.

interface CountryInfo {
  iso: string;
  dial: string; // calling code without "+"
  names: string[]; // lower-case names the CRM may hold in Lead.country
  zone?: string; // IANA zone, only for countries with a single timezone
  /** National numbers are this long (digits): every length a number of this country can have. */
  lengths: number[];
  /**
   * Where the length depends on how the number starts (digits after the country code and trunk zero): the first
   * rule whose pattern matches decides, and its lengths are exact. Without a match, `lengths` applies.
   */
  byStart?: Array<[RegExp, number[]]>;
  /** The leading 0 belongs to the number (Italy): it is kept after the country code and never taken as a trunk zero. */
  keepZero?: boolean;
}

const range = (from: number, to: number): number[] => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// Deliberately small: the countries the owner sells to plus a few common ones.
// A country that is not listed needs a number written with "+" and a lead timezone.
const COUNTRIES: CountryInfo[] = [
  // Fixed plans: exact lengths.
  { iso: 'CA', dial: '1', names: ['canada', 'ca', 'can'], lengths: [10] }, // several zones
  { iso: 'US', dial: '1', names: ['united states', 'united states of america', 'usa', 'us', 'u.s.', 'u.s.a.'], lengths: [10] },
  { iso: 'IN', dial: '91', names: ['india', 'in', 'ind'], zone: 'Asia/Kolkata', lengths: [10] },
  { iso: 'AU', dial: '61', names: ['australia', 'au'], lengths: [9] }, // several zones
  { iso: 'SG', dial: '65', names: ['singapore', 'sg'], zone: 'Asia/Singapore', lengths: [8] },
  { iso: 'FR', dial: '33', names: ['france', 'fr'], zone: 'Europe/Paris', lengths: [9] },
  { iso: 'NL', dial: '31', names: ['netherlands', 'nl'], zone: 'Europe/Amsterdam', lengths: [9] },
  { iso: 'ES', dial: '34', names: ['spain', 'es'], zone: 'Europe/Madrid', lengths: [9] },
  { iso: 'CH', dial: '41', names: ['switzerland', 'ch'], zone: 'Europe/Zurich', lengths: [9] },
  // UAE: mobiles (5x) are 9 digits, landlines 8.
  { iso: 'AE', dial: '971', names: ['united arab emirates', 'uae', 'ae'], zone: 'Asia/Dubai', lengths: [8, 9], byStart: [[/^5/, [9]], [/^[2-4679]/, [8]]] },
  // Variable plans: a range, or by how the number starts.
  // UK: 10 digits (20, 3x, 7x mobiles ...); a few areas (01697 7, 01768 8, 01946 7, ...) have 9; 08 numbers 7 to 10.
  { iso: 'GB', dial: '44', names: ['united kingdom', 'uk', 'gb', 'great britain', 'england', 'scotland', 'wales'], zone: 'Europe/London', lengths: [7, 9, 10], byStart: [[/^[2357]/, [10]], [/^1/, [9, 10]], [/^8/, range(7, 10)]] },
  { iso: 'IE', dial: '353', names: ['ireland', 'ie'], zone: 'Europe/Dublin', lengths: range(7, 9) },
  { iso: 'NZ', dial: '64', names: ['new zealand', 'nz'], zone: 'Pacific/Auckland', lengths: range(8, 10) },
  { iso: 'DE', dial: '49', names: ['germany', 'de'], zone: 'Europe/Berlin', lengths: range(7, 13) },
  { iso: 'AT', dial: '43', names: ['austria', 'at'], zone: 'Europe/Vienna', lengths: range(7, 13) },
  { iso: 'IT', dial: '39', names: ['italy', 'it'], zone: 'Europe/Rome', lengths: range(6, 12), keepZero: true },
  { iso: 'BE', dial: '32', names: ['belgium', 'be'], zone: 'Europe/Brussels', lengths: [8, 9] },
];

/** The national lengths a number may have, by how it starts. */
function allowedLengths(country: CountryInfo, national: string): number[] {
  const rule = country.byStart?.find(([pattern]) => pattern.test(national));
  return rule ? rule[1] : country.lengths;
}

const normName = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function countryInfo(country: string | null | undefined): CountryInfo | null {
  if (!country || !country.trim()) return null;
  const key = normName(country);
  return COUNTRIES.find((c) => c.names.includes(key)) ?? null;
}

/** The IANA zone for a country that has exactly one, else null. */
export function singleZoneForCountry(country: string | null | undefined): string | null {
  return countryInfo(country)?.zone ?? null;
}

/**
 * E.164 ("+14165550123") or null when the number cannot be normalised.
 * Accepts "+", "00" prefixes and national numbers when the country is known.
 */
/** The known country whose calling code starts these digits (longest code first), if any. */
function countryByDialPrefix(digits: string): CountryInfo | null {
  return [...COUNTRIES].sort((x, y) => y.dial.length - x.dial.length).find((c) => digits.startsWith(c.dial)) ?? null;
}

/**
 * Is a number written with its country code long enough to be real? North America is exactly 10
 * digits after the 1; a country in the table needs one of the lengths it lists; any other country needs 6 digits after the code and 8 to 15 in all.
 */
function plausibleInternational(digits: string, country: CountryInfo | null): boolean {
  if (!/^[1-9]\d{7,14}$/.test(digits)) return false;
  if (!country) return digits.length >= 8; // the code of an unknown country is 1 to 3 digits: 6+ left
  const national = digits.slice(country.dial.length);
  if (country.dial === '1') return national.length === 10 && !/^[01]/.test(national);
  return allowedLengths(country, national).includes(national.length);
}

/**
 * E.164 ("+14165550123") or null when the number cannot be normalised.
 * Accepts "+", "00" prefixes and national numbers when the country is known.
 * A national trunk zero written after the country code ("+44 (0)20 ...", "+44 020 ...") is removed.
 */
export function toE164(raw: string | null | undefined, country?: string | null): string | null {
  if (!raw) return null;
  // Drop an extension ("x123", "ext 12") before looking at digits.
  const main = String(raw).replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, '').trim();
  if (!main) return null;
  const hasPlus = main.startsWith('+') || main.startsWith('00');
  // "(0)" is the optional trunk digit of an international number: it is never part of the number.
  let digits = (hasPlus ? main.replace(/\(\s*0\s*\)/g, '') : main).replace(/\D/g, '');
  if (!digits) return null;
  if (hasPlus) {
    if (main.startsWith('00')) digits = digits.slice(2);
    const known = countryByDialPrefix(digits);
    if (known && known.dial !== '1' && !known.keepZero && digits[known.dial.length] === '0') digits = known.dial + digits.slice(known.dial.length + 1);
    return plausibleInternational(digits, known) ? `+${digits}` : null;
  }
  const info = countryInfo(country);
  if (!info) return null;
  if (info.dial === '1') {
    // Already carries the country code ("1 416 555 0123").
    if (digits.startsWith('1') && digits.length === 11) return /^[01]/.test(digits.slice(1)) ? null : `+${digits}`;
    // North American numbers never start a national number with 0 or 1.
    return digits.length === 10 && !/^[01]/.test(digits) ? `+1${digits}` : null;
  }
  // Trunk prefix "0" outside North America, then the number as written nationally.
  const national = digits.startsWith('0') && !info.keepZero ? digits.slice(1) : digits;
  if (allowedLengths(info, national).includes(national.length)) return `+${info.dial}${national}`;
  // Already carries the country code (with its own length rules).
  if (digits.startsWith(info.dial)) {
    const rest = digits.slice(info.dial.length);
    if (allowedLengths(info, rest).includes(rest.length)) return `+${digits}`;
  }
  return null;
}

/** The lead's callable number (phone first, then mobileNo) in E.164, with the field it came from. */
export function leadCallNumber(
  lead: { phone?: string | null; mobileNo?: string | null; country?: string | null },
): { number: string; field: 'phone' | 'mobileNo' } | null {
  for (const field of ['phone', 'mobileNo'] as const) {
    const n = toE164(lead[field], lead.country);
    if (n) return { number: n, field };
  }
  return null;
}
