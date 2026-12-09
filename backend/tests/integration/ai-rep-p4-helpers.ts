// Shared set-up for the Phase 4 (meeting booking) database tests (not a test file).
import { randomUUID } from 'crypto';

export { dbEnabled } from './ai-rep-p3-helpers';

const run = randomUUID().slice(0, 6);
let seq = 0;

export interface SeededOwner {
  tenantId: string;
  userId: string;
  employeeId: string;
  email: string;
}

/** A tenant, an Owner role, one user and employee. */
export async function seedOwner(prisma: any, o: { timezone?: string } = {}): Promise<SeededOwner> {
  const n = ++seq;
  const tenantId = randomUUID();
  await prisma.tenant.create({ data: { id: tenantId, name: `p4-${run}-${n}`, slug: `p4-${run}-${n}` } });
  if (o.timezone) await prisma.tenantSettings.create({ data: { tenantId, timezone: o.timezone } }).catch(() => undefined);
  const role = await prisma.role.create({ data: { tenantId, name: 'Owner', isSystemRole: true } });
  const email = `owner${n}-${run}@p4-qa.invalid`;
  const user = await prisma.user.create({ data: { email, passwordHash: 'not-a-real-hash', firstName: 'Sam', lastName: `Owner${n}` } as any });
  const employee = await prisma.employee.create({ data: { tenantId, userId: user.id, roleId: role.id } });
  return { tenantId, userId: user.id, employeeId: employee.id, email };
}

export async function cleanOwners(prisma: any, owners: SeededOwner[]): Promise<void> {
  for (const o of owners) {
    const t = o.tenantId;
    await prisma.aiRepMessage.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepMeeting.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepNoticeCap.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepAvailability.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepEvent.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepCall.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepEnrollment.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepWhatsAppTemplate.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepSuppression.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepMessagingConnection.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepMetaConnection.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepVoiceConnection.deleteMany({ where: { tenantId: t } });
    await prisma.aiRepSettings.deleteMany({ where: { tenantId: t } });
    await prisma.communicationLog.deleteMany({ where: { tenantId: t } });
    await prisma.emailSuppression.deleteMany({ where: { tenantId: t } });
    await prisma.calendarEventAttendee.deleteMany({ where: { tenantId: t } });
    await prisma.calendarEvent.deleteMany({ where: { tenantId: t } });
    await prisma.notification?.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
    await prisma.task?.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
    await prisma.leadActivity.deleteMany({ where: { lead: { tenantId: t } } });
    await prisma.lead.deleteMany({ where: { tenantId: t } });
    await prisma.auditLog?.deleteMany({ where: { tenantId: t } }).catch(() => undefined);
    await prisma.employee.deleteMany({ where: { tenantId: t } });
    await prisma.role.deleteMany({ where: { tenantId: t } });
    await prisma.user.deleteMany({ where: { id: o.userId } });
    await prisma.tenantSettings.deleteMany({ where: { tenantId: t } });
    await prisma.tenant.deleteMany({ where: { id: t } }).catch(() => undefined);
  }
}
