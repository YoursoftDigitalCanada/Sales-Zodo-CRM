// Which messaging channel a plan step uses: WhatsApp when the lead has WhatsApp consent, an active template for the
// purpose exists and WhatsApp is on; otherwise SMS when SMS is possible; otherwise the step is skipped.
// "Possible" means the same checks the guard makes about the channel and the lead (switched on, consent, a number
// that is not on the opt-out list, India rule, a healthy connection), not the hours or the daily limits (those
// only decide WHEN, never WHICH).

import { prisma } from '../../config/database';
import { MessageGuardLead, MessageGuardSettings, preflight } from './ai-rep.message-guard';
import { AiRepTemplatePurpose } from './ai-rep.types';
import type { MessagingChannel } from './messaging/messaging-connection';
import { whatsappProviderOf } from './messaging/meta-connection';

export interface ChosenTemplate {
  id: string;
  contentSid: string;
  name: string;
  language: string;
  variables: string[];
}

export type ChannelChoice =
  | { channel: 'WHATSAPP'; to: string; template: ChosenTemplate }
  | { channel: 'SMS'; to: string }
  | { channel: null; reason: string };

/** The tenant's active template for a purpose (newest first), or null. */
export async function findTemplate(tenantId: string, purpose: AiRepTemplatePurpose): Promise<ChosenTemplate | null> {
  // A template belongs to the provider it was made for: only the tenant's chosen provider's templates are used, and a
  // Meta template only while Meta lists it as APPROVED.
  const provider = await whatsappProviderOf(tenantId);
  const row = await prisma.aiRepWhatsAppTemplate.findFirst({
    where: { tenantId, purpose, active: true, provider, ...(provider === 'META' ? { providerStatus: 'APPROVED' } : {}) },
    orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
  });
  if (!row) return null;
  const variables = Array.isArray(row.variables) ? (row.variables as unknown[]).filter((v): v is string => typeof v === 'string') : [];
  return { id: row.id, contentSid: row.contentSid, name: row.name, language: row.language, variables };
}

export async function chooseMessageChannel(
  settings: MessageGuardSettings,
  tenantId: string,
  lead: MessageGuardLead,
  purpose: AiRepTemplatePurpose,
  now: Date = new Date(),
): Promise<ChannelChoice> {
  const reasons: string[] = [];
  const possible = async (channel: MessagingChannel) => {
    const r = await preflight(settings, tenantId, lead, { channel, purpose: 'PLAN', template: channel === 'WHATSAPP' }, now);
    if (r.ok) return r.to;
    reasons.push('reason' in r ? r.reason : 'the channel is paused');
    return null;
  };

  if (settings.whatsappEnabled) {
    const template = await findTemplate(tenantId, purpose);
    if (template) {
      const to = await possible('WHATSAPP');
      if (to) return { channel: 'WHATSAPP', to, template };
    } else {
      reasons.push(`No approved WhatsApp template for ${purpose}`);
    }
  } else {
    reasons.push('WhatsApp is switched off');
  }

  if (settings.smsEnabled) {
    const to = await possible('SMS');
    if (to) return { channel: 'SMS', to };
  } else {
    reasons.push('SMS is switched off');
  }
  return { channel: null, reason: reasons.join('; ') || 'No messaging channel is possible' };
}
