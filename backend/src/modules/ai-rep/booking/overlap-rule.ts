// The database rule that two BOOKED meetings of one owner cannot overlap needs the btree_gist extension. A role that cannot
// install it still gets a working migration, just without the rule: the per-owner advisory lock and the re-check inside it
// still prevent double booking. This says so once at startup, with the steps to add the rule.
import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { logger } from '../../../common/utils/logger';

export type OverlapRuleState = 'installed' | 'missing';
type Db = { $queryRaw: <T = unknown>(query: Prisma.Sql) => Promise<T> };

export async function overlapRuleState(db: Db = prisma as unknown as Db): Promise<OverlapRuleState> {
  const rows = await db.$queryRaw<Array<{ ok: number }>>(Prisma.sql`SELECT 1 AS ok FROM pg_constraint WHERE conname = 'ai_rep_meeting_no_overlap'`);
  return rows.length > 0 ? 'installed' : 'missing';
}

let warned = false;
export const WARNING =
  'AI Sales Rep booking: the database rule against overlapping meetings is not installed (the btree_gist extension is missing). Double booking is still prevented by the per-owner lock. Install btree_gist as a database superuser, then run: npm run booking:add-overlap-rule';

/** Logs the warning at most once per process; never throws. */
export async function warnIfOverlapRuleMissing(db?: Db, log: { warn: (message: string) => void } = logger): Promise<OverlapRuleState | 'unknown'> {
  try {
    const state = await overlapRuleState(db);
    if (state === 'missing' && !warned) {
      warned = true;
      log.warn(WARNING);
    }
    return state;
  } catch {
    return 'unknown';
  }
}

export function resetOverlapWarningForTests(): void {
  warned = false;
}
