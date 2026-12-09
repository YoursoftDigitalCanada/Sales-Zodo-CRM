// Which lead does a phone number belong to, and which numbers of a lead can get messages. Numbers go through
// voice/phone.ts (E.164, with the lead's country for national numbers).

import { prisma } from '../../../config/database';
import { toE164 } from '../voice/phone';
import type { MessagingChannel } from './messaging-connection';

export interface MessageLeadNumbers {
  phone?: string | null;
  mobileNo?: string | null;
  country?: string | null;
}

/** The lead's numbers in E.164, mobile first (more likely to take messages), without repeats. */
export function leadMessageNumbers(lead: MessageLeadNumbers): string[] {
  const out: string[] = [];
  for (const raw of [lead.mobileNo, lead.phone]) {
    const n = toE164(raw, lead.country);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

/** The number a message goes to: the first one that is not on this channel's opt-out list. */
export function pickMessageNumber(numbers: string[], suppressed: Set<string>): string | null {
  return numbers.find((n) => !suppressed.has(n)) ?? null;
}

/** "whatsapp:+14165550123" or "+14165550123" -> E.164, or null. */
export function parseTwilioAddress(value: string | null | undefined): { number: string; channel: MessagingChannel } | null {
  const raw = String(value ?? '').trim();
  const channel: MessagingChannel = /^whatsapp:/i.test(raw) ? 'WHATSAPP' : 'SMS';
  const number = toE164(raw.replace(/^whatsapp:/i, '').trim());
  return number ? { number, channel } : null;
}

interface Candidate {
  id: string;
  phone: string | null;
  mobileNo: string | null;
  country: string | null;
  updatedAt: Date;
}

/**
 * The lead in this tenant whose phone or mobile number is this E.164 number. The database narrows by the number's
 * last digits (written in any format); each candidate is then confirmed with the same normalisation used for
 * sending. Two or more matches: the one with an open enrollment, else the most recently updated.
 */
export async function findLeadByNumber(tenantId: string, number: string): Promise<({ id: string; enrollmentId: string | null } & MessageLeadNumbers) | null> {
  const digits = number.replace(/\D/g, '');
  if (digits.length < 7) return null;
  const tail = `%${digits.slice(-8)}`;
  const rows = await prisma.$queryRaw<Candidate[]>`
    SELECT "id", "phone", "mobileNo", "country", "updatedAt"
    FROM "Lead"
    WHERE "tenantId" = ${tenantId}
      AND (regexp_replace(coalesce("phone", ''), '\\D', '', 'g') LIKE ${tail}
        OR regexp_replace(coalesce("mobileNo", ''), '\\D', '', 'g') LIKE ${tail})
    ORDER BY "updatedAt" DESC
    LIMIT 50`;
  const matches = rows.filter((r) => leadMessageNumbers(r).includes(number));
  if (!matches.length) return null;
  const open = await prisma.aiRepEnrollment.findMany({
    where: { tenantId, leadId: { in: matches.map((m) => m.id) }, status: { in: ['PENDING_APPROVAL', 'ACTIVE', 'PAUSED', 'WAITING_HUMAN'] } },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, leadId: true },
  });
  const withOpen = matches.find((m) => open.some((e) => e.leadId === m.id));
  const chosen = withOpen ?? matches[0];
  return { id: chosen.id, enrollmentId: open.find((e) => e.leadId === chosen.id)?.id ?? null, phone: chosen.phone, mobileNo: chosen.mobileNo, country: chosen.country };
}
