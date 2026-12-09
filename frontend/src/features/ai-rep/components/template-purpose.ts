import { PURPOSE_LABELS } from "../ai-rep-format";
import type { WhatsAppTemplate } from "../types";

export const KNOWN_PURPOSES = ["INTRO", "MISSED_CALL", "FOLLOW_UP"] as const;
export const hasPurpose = (t: Pick<WhatsAppTemplate, "purpose">): boolean => (KNOWN_PURPOSES as readonly string[]).includes(t.purpose);
export const purposeText = (t: Pick<WhatsAppTemplate, "purpose">): string => (hasPurpose(t) ? PURPOSE_LABELS[t.purpose] : "Purpose not chosen yet");
export const isUnapprovedMeta = (t: WhatsAppTemplate): boolean => t.provider === "META" && Boolean(t.providerStatus) && t.providerStatus !== "APPROVED";

