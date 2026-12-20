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

  if (!totals.size) return [];
  // Walk every month from the first to the last record so months with no activity show as 0
  // instead of collapsing the trend.
  const sorts = [...totals.values()].map((point) => point.sort);
  const first = new Date(Math.min(...sorts));
  const last = new Date(Math.max(...sorts));
  const points: number[] = [];
  for (
    let cursor = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), 1));
    cursor.getTime() <= last.getTime();
    cursor = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1))
  ) {
    const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, "0")}`;
    points.push(totals.get(key)?.value || 0);
  }
  return points.slice(-7);
}

/** Sums amounts per currency code (upper-cased, CAD when missing). */
export function totalsByCurrency<T>(records: T[], getCurrency: (record: T) => unknown, getValue: (record: T) => number) {
  const totals = new Map<string, number>();
  records.forEach((record) => {
    const value = Number(getValue(record));
    if (!Number.isFinite(value)) return;
    const currency = String(getCurrency(record) || "CAD").trim().toUpperCase() || "CAD";
    totals.set(currency, (totals.get(currency) || 0) + value);
  });
  return totals;
}

/** Largest amount that can be applied to an invoice: its balance due, plus this payment's own amount when editing. */
export function maxPaymentAmount(amountDue: unknown, editingAmount: unknown = 0) {
  return Math.round((Number(amountDue || 0) + Number(editingAmount || 0)) * 100) / 100;
}
