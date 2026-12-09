// Phone numbers for AI calls: normalise to E.164 using the lead's country, and
// look up a single timezone for countries that have only one.

interface CountryInfo {
  iso: string;
  dial: string; // calling code without "+"
  names: string[]; // lower-case names the CRM may hold in Lead.country
  zone?: string; // IANA zone, only for countries with a single timezone
  /** National numbers are this long (digits), used to accept a number typed without "+". */
  lengths: number[];
}

// Deliberately small: the countries the owner sells to plus a few common ones.
// A country that is not listed needs a number written with "+" and a lead timezone.
const COUNTRIES: CountryInfo[] = [
  { iso: 'CA', dial: '1', names: ['canada', 'ca', 'can'], lengths: [10] }, // several zones
  { iso: 'US', dial: '1', names: ['united states', 'united states of america', 'usa', 'us', 'u.s.', 'u.s.a.'], lengths: [10] },
  { iso: 'GB', dial: '44', names: ['united kingdom', 'uk', 'gb', 'great britain', 'england', 'scotland', 'wales'], zone: 'Europe/London', lengths: [10] },
  { iso: 'IE', dial: '353', names: ['ireland', 'ie'], zone: 'Europe/Dublin', lengths: [8, 9] },
  { iso: 'IN', dial: '91', names: ['india', 'in', 'ind'], zone: 'Asia/Kolkata', lengths: [10] },
  { iso: 'NZ', dial: '64', names: ['new zealand', 'nz'], zone: 'Pacific/Auckland', lengths: [8, 9] },
  { iso: 'SG', dial: '65', names: ['singapore', 'sg'], zone: 'Asia/Singapore', lengths: [8] },
  { iso: 'AE', dial: '971', names: ['united arab emirates', 'uae', 'ae'], zone: 'Asia/Dubai', lengths: [8, 9] },
  { iso: 'FR', dial: '33', names: ['france', 'fr'], zone: 'Europe/Paris', lengths: [9] },
  { iso: 'DE', dial: '49', names: ['germany', 'de'], zone: 'Europe/Berlin', lengths: [10, 11] },
  { iso: 'NL', dial: '31', names: ['netherlands', 'nl'], zone: 'Europe/Amsterdam', lengths: [9] },
];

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
export function toE164(raw: string | null | undefined, country?: string | null): string | null {
  if (!raw) return null;
  // Drop an extension ("x123", "ext 12") before looking at digits.
  const main = String(raw).replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, '').trim();
  if (!main) return null;
  const hasPlus = main.startsWith('+') || main.startsWith('00');
  let digits = main.replace(/\D/g, '');
  if (!digits) return null;
  if (hasPlus) {
    if (main.startsWith('00')) digits = digits.slice(2);
    return /^[1-9]\d{6,14}$/.test(digits) ? `+${digits}` : null;
  }
  const info = countryInfo(country);
  if (!info) return null;
  // Already carries the country code ("1 416 555 0123").
  if (digits.startsWith(info.dial) && info.lengths.includes(digits.length - info.dial.length)) return `+${digits}`;
  // Trunk prefix "0" outside North America.
  if (info.dial !== '1' && digits.startsWith('0')) digits = digits.slice(1);
  if (!info.lengths.includes(digits.length)) return null;
  // North American numbers never start a national number with 0 or 1.
  if (info.dial === '1' && /^[01]/.test(digits)) return null;
  return `+${info.dial}${digits}`;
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
