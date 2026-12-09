// A per-tenant, per-scope lock held across the work of one set-up action (database advisory lock, released when the
// transaction ends, also when the process dies). Two clicks at once, or two servers, run one after the other.
import { prisma } from '../../config/database';

export async function withTenantLock<T>(tenantId: string, scope: string, work: () => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`ai-rep:${scope}:${tenantId}`}))`;
      return work();
    },
    { maxWait: 20_000, timeout: 120_000 },
  );
}
