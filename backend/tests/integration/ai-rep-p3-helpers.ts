// Shared set-up for the Phase 3 database tests (not a test file).
import { randomUUID } from 'crypto';

export const dbEnabled = (): boolean => Boolean(process.env.AI_REP_QA_DATABASE_URL) && process.env.DATABASE_URL === process.env.AI_REP_QA_DATABASE_URL;

export interface Seeded {
  tenantId: string;
  smsFrom: string;
  waFrom: string;
  lead: any;
  leadPhone: string;
  enrollment: any;
}

let seq = 0;
const run = randomUUID().slice(0, 6);

export const baseSettings = (over: Record<string, unknown> = {}) => ({
  enabled: true,
  paused: false,
  smsEnabled: true,
  whatsappEnabled: true,
  smsIndiaDltConfirmed: false,
  requireMessagingConsent: true,
  messageStart: '09:00',
  messageEnd: '19:00',
  sendDays: [1, 2, 3, 4, 5],
  maxMessagesPerLeadPerDay: 2,
  maxMessagesPerDay: 200,
  ...over,
});

/** Wednesday 9 Dec 2026, 10:00 in Toronto (inside 09:00-19:00). */
export const WED_10AM_TORONTO = new Date('2026-12-09T15:00:00Z');

export async function seedTenant(prisma: any, saveMessagingConnection: any, opts: { connection?: boolean; leadOver?: Record<string, unknown>; settingsOver?: Record<string, unknown> } = {}): Promise<Seeded> {
  const n = ++seq;
  const tenantId = randomUUID();
  await prisma.tenant.create({ data: { id: tenantId, name: `p3g-${run}-${n}`, slug: `p3g-${run}-${n}` } });
  const smsFrom = `+1416556${String(1000 + n).padStart(4, '0')}`;
  const waFrom = `+1416556${String(5000 + n).padStart(4, '0')}`;
  await prisma.aiRepSettings.create({ data: { tenantId, enabled: true, smsEnabled: true, whatsappEnabled: true, ...(opts.settingsOver ?? {}) } });
  if (opts.connection !== false) {
    await saveMessagingConnection(tenantId, { accountSid: `AC${'1'.repeat(31)}${n % 10}`, authToken: 'p3-guard-token-0123456789abcdef', smsFrom, whatsappFrom: waFrom });
  }
  const leadPhone = `+1647556${String(2000 + n).padStart(4, '0')}`;
  const lead = await prisma.lead.create({
    data: { tenantId, firstName: 'Ada', lastName: `G${n}`, email: `ada${n}-${run}@x-qa.com`, phone: leadPhone, country: 'Canada', timezone: 'America/Toronto', smsConsent: true, whatsappConsent: true, ...(opts.leadOver ?? {}) },
  });
  const enrollment = await prisma.aiRepEnrollment.create({ data: { tenantId, leadId: lead.id, ownerUserId: 'u', ownerEmployeeId: null, nextActionType: 'WHATSAPP', nextActionAt: new Date() } });
  return { tenantId, smsFrom, waFrom, lead, leadPhone, enrollment };
}

export async function cleanTenants(prisma: any, tenants: string[]): Promise<void> {
  for (const t of tenants) {
    await prisma.aiRepMessage.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepWhatsAppTemplate.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepSuppression.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepCall.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepMessagingConnection.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepMetaConnection.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
    await prisma.communicationLog.deleteMany({ where: { tenantId: t } });
    await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: t } } });
    await prisma.lead.deleteMany({ where: { tenantId: t } });
    await prisma.tenant.deleteMany({ where: { id: t } });
  }
}
