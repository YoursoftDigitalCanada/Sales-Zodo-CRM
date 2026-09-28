export function buildMonthlyTrend<T>(
  records: T[],
  getDate: (record: T) => unknown,
  getValue: (record: T) => number,
): number[] {
  const totals = new Map<string, { sort: number; value: number }>();

  records.forEach((record) => {
    const rawDate = String(getDate(record) || "").trim();
    const calendarDate = rawDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const date = calendarDate
      ? new Date(Date.UTC(Number(calendarDate[1]), Number(calendarDate[2]) - 1, Number(calendarDate[3])))
      : new Date(rawDate);
    if (Number.isNaN(date.getTime())) return;

    const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    const value = Number(getValue(record));
    if (!Number.isFinite(value)) return;
    const current = totals.get(key);
    totals.set(key, {
      sort: Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1),
      value: (current?.value || 0) + value,
    });
  });

  return [...totals.values()]
    .sort((left, right) => left.sort - right.sort)
    .slice(-7)
    .map((point) => point.value);
}
