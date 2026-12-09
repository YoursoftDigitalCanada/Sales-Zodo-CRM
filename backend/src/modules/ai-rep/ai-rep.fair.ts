// Fair batches for the periodic jobs: one row of every tenant before a second row of any, oldest-waiting tenant first,
// so a tenant with many stuck rows only gets the places the others leave over and can never hold the front.

/** The first row of every list, then the second of every list ..., at most `limit` rows in all. */
export function roundRobin<T>(lists: T[][], limit: number): T[] {
  const out: T[] = [];
  for (let i = 0; out.length < limit; i++) {
    let any = false;
    for (const list of lists) {
      if (i < list.length) {
        any = true;
        if (out.length < limit) out.push(list[i]);
      }
    }
    if (!any) break;
  }
  return out;
}
