export function getWebsiteAnalyticsActionDateRange(dateFrom: string, dateTo: string, now = new Date()) {
  return {
    dateFrom: dateFrom ? new Date(`${dateFrom}T00:00:00`).toISOString() : new Date(0).toISOString(),
    dateTo: dateTo ? new Date(`${dateTo}T23:59:59`).toISOString() : now.toISOString(),
  };
}
