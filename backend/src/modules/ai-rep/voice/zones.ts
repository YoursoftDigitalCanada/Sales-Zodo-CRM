// Canada and the United States: country and timezone from a province or state, a Canadian postal code, or a phone area code.
// Both countries have several zones, so the country alone is not enough to know when a lead may be called.
// Places that cannot be decided (Nunavut, an unknown code) give null, never a guess.

export interface PlaceGuess {
  country: 'CA' | 'US';
  zone: string | null;
}

const VAN = 'America/Vancouver';
const EDM = 'America/Edmonton';
const TOR = 'America/Toronto';
const HAL = 'America/Halifax';
const NY = 'America/New_York';
const CHI = 'America/Chicago';
const DEN = 'America/Denver';
const LA = 'America/Los_Angeles';

interface Region {
  country: 'CA' | 'US';
  code: string;
  names: string[];
  /** The zone most of the region lives in. */
  zone: string | null;
  areaCodes: string;
  /** Area codes in another zone of the same region. */
  other?: Record<string, string>;
}

const r = (country: 'CA' | 'US', code: string, name: string, zone: string | null, areaCodes: string, other?: Record<string, string>): Region => ({ country, code, names: name.split('|'), zone, areaCodes, other });

const REGIONS: Region[] = [
  r('CA', 'BC', 'british columbia', VAN, '236 250 257 604 672 778'),
  r('CA', 'AB', 'alberta', EDM, '368 403 587 780 825'),
  r('CA', 'SK', 'saskatchewan', 'America/Regina', '306 474 639'),
  r('CA', 'MB', 'manitoba', 'America/Winnipeg', '204 431 584'),
  r('CA', 'ON', 'ontario', TOR, '226 249 289 343 365 382 416 437 519 548 613 647 683 705 742 753 807 905 942'),
  r('CA', 'QC', 'quebec|québec', TOR, '263 354 367 418 438 450 468 514 579 581 819 873'),
  r('CA', 'NB', 'new brunswick', 'America/Moncton', '428 506'),
  r('CA', 'NS', 'nova scotia', HAL, '782 902'),
  r('CA', 'PE', 'prince edward island|pei', HAL, ''),
  r('CA', 'NL', 'newfoundland and labrador|newfoundland', 'America/St_Johns', '709 879'),
  r('CA', 'YT', 'yukon', 'America/Whitehorse', ''),
  r('CA', 'NT', 'northwest territories', EDM, ''),
  r('CA', 'NU', 'nunavut', null, '867'), // 867 is all three territories
  r('US', 'AL', 'alabama', CHI, '205 251 256 334 659 938'),
  r('US', 'AK', 'alaska', 'America/Anchorage', '907'),
  r('US', 'AZ', 'arizona', 'America/Phoenix', '480 520 602 623 928'),
  r('US', 'AR', 'arkansas', CHI, '327 479 501 870'),
  r('US', 'CA', 'california', LA, '209 213 279 310 323 341 350 369 408 415 424 442 510 530 559 562 619 626 628 650 657 661 669 707 714 747 760 805 818 820 831 840 858 909 916 925 949 951'),
  r('US', 'CO', 'colorado', DEN, '303 719 720 970 983'),
  r('US', 'CT', 'connecticut', NY, '203 475 860 959'),
  r('US', 'DE', 'delaware', NY, '302'),
  r('US', 'DC', 'district of columbia|washington dc|washington d.c.', NY, '202 771'),
  r('US', 'FL', 'florida', NY, '239 305 321 324 352 386 407 448 561 645 656 689 727 728 754 772 786 813 850 863 904 941 954', { '850': CHI, '448': CHI }),
  r('US', 'GA', 'georgia', NY, '229 404 470 478 678 706 762 770 912 943'),
  r('US', 'HI', 'hawaii', 'Pacific/Honolulu', '808'),
  r('US', 'ID', 'idaho', 'America/Boise', '208 986'),
  r('US', 'IL', 'illinois', CHI, '217 224 309 312 331 447 464 618 630 708 730 773 779 815 847 861 872'),
  r('US', 'IN', 'indiana', 'America/Indiana/Indianapolis', '219 260 317 463 574 765 812 930', { '219': CHI }),
  r('US', 'IA', 'iowa', CHI, '319 515 563 641 712'),
  r('US', 'KS', 'kansas', CHI, '316 620 785 913'),
  r('US', 'KY', 'kentucky', NY, '270 364 502 606 859', { '270': CHI, '364': CHI }),
  r('US', 'LA', 'louisiana', CHI, '225 318 337 504 985'),
  r('US', 'ME', 'maine', NY, '207'),
  r('US', 'MD', 'maryland', NY, '227 240 301 410 443 667'),
  r('US', 'MA', 'massachusetts', NY, '339 351 413 508 617 774 781 857 978'),
  r('US', 'MI', 'michigan', 'America/Detroit', '231 248 269 313 517 586 616 679 734 810 906 947 989'),
  r('US', 'MN', 'minnesota', CHI, '218 320 507 612 651 763 924 952'),
  r('US', 'MS', 'mississippi', CHI, '228 471 601 662 769'),
  r('US', 'MO', 'missouri', CHI, '235 314 417 557 573 636 660 816 975'),
  r('US', 'MT', 'montana', DEN, '406'),
  r('US', 'NE', 'nebraska', CHI, '308 402 531'),
  r('US', 'NV', 'nevada', LA, '702 725 775'),
  r('US', 'NH', 'new hampshire', NY, '603'),
  r('US', 'NJ', 'new jersey', NY, '201 551 609 640 732 848 856 862 908 973'),
  r('US', 'NM', 'new mexico', DEN, '505 575'),
  r('US', 'NY', 'new york', NY, '212 315 329 332 347 363 516 518 585 607 624 631 646 680 716 718 838 845 914 917 929 934'),
  r('US', 'NC', 'north carolina', NY, '252 336 472 704 743 828 910 919 980 984'),
  r('US', 'ND', 'north dakota', CHI, '701'),
  r('US', 'OH', 'ohio', NY, '216 220 234 283 326 330 380 419 436 440 513 567 614 740 937'),
  r('US', 'OK', 'oklahoma', CHI, '405 539 572 580 918'),
  r('US', 'OR', 'oregon', LA, '458 503 541 971'),
  r('US', 'PA', 'pennsylvania', NY, '215 223 267 272 412 445 484 570 582 610 717 724 814 835 878'),
  r('US', 'RI', 'rhode island', NY, '401'),
  r('US', 'SC', 'south carolina', NY, '803 821 839 843 854 864'),
  r('US', 'SD', 'south dakota', CHI, '605'),
  r('US', 'TN', 'tennessee', CHI, '423 615 629 731 865 901 931', { '423': NY, '865': NY }),
  r('US', 'TX', 'texas', CHI, '210 214 254 281 325 346 361 409 430 432 469 512 682 713 726 737 806 817 830 832 903 915 936 940 945 956 972 979', { '915': DEN }),
  r('US', 'UT', 'utah', DEN, '385 435 801'),
  r('US', 'VT', 'vermont', NY, '802'),
  r('US', 'VA', 'virginia', NY, '276 434 540 571 686 703 757 804 826 948'),
  r('US', 'WA', 'washington|washington state', LA, '206 253 360 425 509 564'),
  r('US', 'WV', 'west virginia', NY, '304 681'),
  r('US', 'WI', 'wisconsin', CHI, '262 274 353 414 534 608 715 920'),
  r('US', 'WY', 'wyoming', DEN, '307'),
];

const BY_AREA = new Map(REGIONS.flatMap((region) => region.areaCodes.split(' ').filter(Boolean).map((code) => [code, region] as const)));

/** The first letter of a Canadian postal code. X (Nunavut and the Northwest Territories) is left out. */
const POSTAL: Record<string, string> = { A: 'NL', B: 'NS', C: 'PE', E: 'NB', G: 'QC', H: 'QC', J: 'QC', K: 'ON', L: 'ON', M: 'ON', N: 'ON', P: 'ON', R: 'MB', S: 'SK', T: 'AB', V: 'BC', Y: 'YT' };

/** The area code of a North American number: "+1 ...", or ten digits written without a country code. */
function areaCode(raw: string | null | undefined): string | null {
  const main = (raw ?? '').replace(/\s*(?:ext\.?|extension|x|#)\s*\d+\s*$/i, '').trim();
  const digits = main.replace(/\D/g, '');
  const national = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits.length === 10 && !main.startsWith('+') && !main.startsWith('00') ? digits : null;
  return national && /^[2-9]\d{2}[2-9]/.test(national) ? national.slice(0, 3) : null;
}

/** Where a North American phone number belongs. Null for any other number. */
export function placeFromPhone(raw: string | null | undefined): PlaceGuess | null {
  const code = areaCode(raw);
  const region = code ? BY_AREA.get(code) : undefined;
  return code && region ? { country: region.country, zone: region.other?.[code] ?? region.zone } : null;
}

/**
 * Where a North American address is. `phone` only helps a region with two zones (El Paso in Texas). Short codes such as
 * "WA" or "CA" mean something else elsewhere, so `northAmerica` must say the lead is known to be in Canada or the US.
 */
export function placeFromAddress(a: { state?: string | null; zipCode?: string | null; phone?: string | null; northAmerica: boolean; country?: 'CA' | 'US' | null }): PlaceGuess | null {
  const state = (a.state ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  const fits = (region: Region) => !a.country || region.country === a.country;
  let region = state && a.northAmerica ? REGIONS.find((x) => fits(x) && (x.code.toLowerCase() === state || x.names.includes(state))) : undefined;
  const postal = (a.zipCode ?? '').trim().toUpperCase();
  if (!region && a.country !== 'US' && /^[A-Z]\d[A-Z][ -]?\d[A-Z]\d$/.test(postal)) region = REGIONS.find((x) => x.country === 'CA' && x.code === POSTAL[postal[0]]);
  if (!region) return null;
  const code = areaCode(a.phone);
  const zone = (code && BY_AREA.get(code) === region && region.other?.[code]) || region.zone;
  return { country: region.country, zone };
}
