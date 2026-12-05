/** The user's own calendar day (YYYY-MM-DD), not the UTC one. */
export function localDay(date = new Date()) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Start of a local calendar day, as an instant the server can compare. */
export function localDayStart(day: string) {
  return new Date(`${day}T00:00:00`).toISOString();
}

/** End of a local calendar day, so the whole "To" day is included. */
export function localDayEnd(day: string) {
  return new Date(`${day}T23:59:59.999`).toISOString();
}

/** A local day `days` before today. */
export function localDayAgo(days: number, now = new Date()) {
  const date = new Date(now);
  date.setDate(date.getDate() - days);
  return localDay(date);
}
