// The words of a plan message. WhatsApp templates are filled from facts (the template text was approved by the
// provider; only the variables change). SMS text is built from fixed wording plus the same facts, so a message
// never states anything that is not in the lead record or the business knowledge.

import { prisma } from '../../config/database';
import { plainText } from './ai-rep.message-replies';
import { SMS_OPT_OUT_LINE } from './messaging/messaging-keywords';
import { SMS_MAX_CHARS } from './ai-rep.message-guard';
import { AiRepKnowledge, AiRepTemplatePurpose } from './ai-rep.types';

export interface MessageFacts {
  LEAD_FIRST_NAME: string;
  REP_NAME: string;
  BUSINESS_NAME: string;
  PRODUCT: string;
}

const clip = (v: string, n: number) => {
  const one = variableText(v, Number.MAX_SAFE_INTEGER);
  return one.length > n ? one.slice(0, n - 1).trimEnd() + '.' : one;
};

/** The owner's name and the business name, for the sender line of a message. */
export async function messageFacts(
  enrollment: { tenantId: string; ownerUserId: string },
  lead: { firstName: string | null; companyName?: string | null },
  product: string | null | undefined,
): Promise<MessageFacts> {
  const [owner, tenant] = await Promise.all([
    prisma.user.findFirst({ where: { id: enrollment.ownerUserId }, select: { firstName: true } }),
    prisma.tenant.findFirst({ where: { id: enrollment.tenantId }, select: { name: true } }),
  ]);
  return {
    LEAD_FIRST_NAME: clip(plainText(lead.firstName || '') || 'there', 40),
    REP_NAME: clip(plainText(owner?.firstName || '') || 'the team', 40),
    BUSINESS_NAME: clip(plainText(tenant?.name || '') || 'our team', 60),
    PRODUCT: clip(plainText(product || '') || 'our service', 80),
  };
}

/** A template variable: one line (no line break, no tab), single spaces only, and not longer than the limit. */
export const VARIABLE_MAX_CHARS = 200;
export function variableText(value: string, max: number = VARIABLE_MAX_CHARS): string {
  const one = String(value ?? '').replace(/[\s\u0085\u2028\u2029]+/g, ' ').trim();
  return one.length > max ? one.slice(0, max - 1).trimEnd() + '.' : one;
}

/** Template variables in the order the template uses them ({{1}}, {{2}}, ...). Unknown names give an empty value. */
export function fillVariables(names: string[], facts: MessageFacts): string[] {
  return names.map((n) => (n in facts ? variableText(facts[n as keyof MessageFacts]) : ''));
}

/** The approved text with its {{1}}... filled, for the conversation view and the record. */
export function renderTemplate(preview: string | null | undefined, name: string, values: string[]): string {
  if (!preview) return `[WhatsApp template "${name}": ${values.filter(Boolean).join(', ')}]`;
  return plainText(preview.replace(/\{\{\s*(\d+)\s*\}\}/g, (_m, i: string) => values[Number(i) - 1] ?? ''));
}

const LINES: Record<AiRepTemplatePurpose, (f: MessageFacts, cta: string) => string> = {
  INTRO: (f, cta) => `Hi ${f.LEAD_FIRST_NAME}, this is ${f.REP_NAME} from ${f.BUSINESS_NAME}. We help with ${f.PRODUCT}. ${cta}`,
  MISSED_CALL: (f) => `Hi ${f.LEAD_FIRST_NAME}, ${f.REP_NAME} from ${f.BUSINESS_NAME} here. Sorry I missed you on the phone. Is there a better time to talk about ${f.PRODUCT}?`,
  FOLLOW_UP: (f, cta) => `Hi ${f.LEAD_FIRST_NAME}, ${f.REP_NAME} from ${f.BUSINESS_NAME} following up about ${f.PRODUCT}. ${cta}`,
};

/** An SMS: the wording for the purpose, then the opt-out line. Always within the SMS length. */
export function renderSms(purpose: AiRepTemplatePurpose, facts: MessageFacts, knowledge: AiRepKnowledge): string {
  const link = (knowledge.bookingLink || '').trim();
  const ask = plainText(knowledge.callToAction || '') ? `Would you be open to ${plainText(knowledge.callToAction)}?` : 'Can we find a time to talk?';
  const cta = link ? `You can pick a time here: ${link}` : ask;
  const room = SMS_MAX_CHARS - SMS_OPT_OUT_LINE.length - 1;
  // The booking link goes out exactly as the owner wrote it.
  const keep = link ? [link] : [];
  let body = plainText(LINES[purpose](facts, cta), keep);
  if (body.length > room) body = plainText(LINES[purpose](facts, link ? '' : 'Can we talk?'), keep).slice(0, room).trimEnd();
  return `${body} ${SMS_OPT_OUT_LINE}`;
}
