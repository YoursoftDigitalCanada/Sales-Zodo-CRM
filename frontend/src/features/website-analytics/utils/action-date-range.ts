export function localDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function localDateDaysBefore(reference: Date, days: number): string {
  const date = new Date(reference);
  date.setDate(date.getDate() - days);
  return localDate(date);
}

export function localDayStartIso(date: string): string {
  return new Date(`${date}T00:00:00`).toISOString();
}

export function localDayEndIso(date: string): string {
  return new Date(`${date}T23:59:59.999`).toISOString();
}

export function getWebsiteAnalyticsActionDateRange(dateFrom: string, dateTo: string, now = new Date()) {
  return {
    dateFrom: dateFrom ? localDayStartIso(dateFrom) : new Date(0).toISOString(),
    dateTo: dateTo ? localDayEndIso(dateTo) : now.toISOString(),
  };
}
