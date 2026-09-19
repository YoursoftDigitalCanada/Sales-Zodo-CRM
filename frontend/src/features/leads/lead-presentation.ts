export function getStoredLeadScore(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100 ? value : null;
}

export function getLeadScorePercent(value: unknown, scale?: unknown): number | null {
  const score = getStoredLeadScore(value);
  if (score === null) return null;
  return scale === 100 || (scale == null && score > 10) ? score : null;
}

export function formatLeadScore(value: unknown, scale?: unknown): string {
  const score = getStoredLeadScore(value);
  if (score === null) return "Not scored";
  return getLeadScorePercent(score, scale) === null ? `${score} (scale unknown)` : `${score}/100`;
}

// Display-only: keep the original notes intact for demo-sync idempotency and edits.
export function getVisibleLeadNotes(notes: string | null | undefined): string {
  return String(notes || "")
    .split(/\r?\n/)
    .filter((line) => !/^\s*\[ZODO_DEMO_REQUEST:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}:(?:START|END)\]\s*$/i.test(line))
    .join("\n")
    .trim();
}
