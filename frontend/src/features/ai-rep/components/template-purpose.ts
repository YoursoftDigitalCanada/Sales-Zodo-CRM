import { PURPOSE_LABELS } from "../ai-rep-format";
import type { WhatsAppTemplate } from "../types";

export const KNOWN_PURPOSES = ["INTRO", "MISSED_CALL", "FOLLOW_UP"] as const;
export const hasPurpose = (t: Pick<WhatsAppTemplate, "purpose">): boolean => (KNOWN_PURPOSES as readonly string[]).includes(t.purpose);
export const purposeText = (t: Pick<WhatsAppTemplate, "purpose">): string => (hasPurpose(t) ? PURPOSE_LABELS[t.purpose] : "Purpose not chosen yet");
export const isUnapprovedMeta = (t: WhatsAppTemplate): boolean => t.provider === "META" && Boolean(t.providerStatus) && t.providerStatus !== "APPROVED";


/** Active templates that are never picked because a newer one is on for the same provider, purpose and language (the newest is used first). */
export function shadowedTemplates(items: WhatsAppTemplate[]): Set<string> {
  const groups = new Map<string, WhatsAppTemplate[]>();
  for (const t of items) {
    if (!t.active || !hasPurpose(t)) continue;
    const key = `${t.provider ?? "TWILIO"}|${t.purpose}|${t.language}`;
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  const out = new Set<string>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
    for (const t of sorted.slice(1)) out.add(t.id);
  }
  return out;
}
