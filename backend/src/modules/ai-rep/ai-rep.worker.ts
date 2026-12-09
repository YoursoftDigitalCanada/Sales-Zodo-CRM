// src/modules/ai-rep/ai-rep.worker.ts
// Every minute: pick a few enrollments that are due or may have a reply, claim
// each with a short lease, and hand them to the engine one at a time.
// Turn off with AI_REP_WORKER=off.
import { retryPendingDoNotCall } from './ai-rep.calls';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { processEnrollment } from './ai-rep.engine';

const TICK_MS = 60 * 1000;
const BATCH_SIZE = 10;
const LEASE_MS = 5 * 60 * 1000;
const REPLY_CHECK_MS = 5 * 60 * 1000;
const WATCHED_STATUSES = ['ACTIVE', 'PENDING_APPROVAL', 'WAITING_HUMAN', 'PAUSED'];

let timer: NodeJS.Timeout | null = null;
let startupTimer: NodeJS.Timeout | null = null;
let running = false;

const leaseFree = (at: Date) => [{ leaseUntil: null }, { leaseUntil: { lte: at } }];

/**
 * One pass. Returns how many enrollments were processed. Never overlaps itself.
 * Pass `fixedNow` only in tests; otherwise the clock is read again for each claim,
 * so a slow enrollment cannot leave the next lease already expired when written.
 */
export async function runTick(fixedNow?: Date): Promise<number> {
    if (running) return 0;
    running = true;
    const clock = () => fixedNow ?? new Date();
    let processed = 0;
    try {
        const now = clock();
        const candidates = await prisma.aiRepEnrollment.findMany({
            where: {
                status: { in: WATCHED_STATUSES },
                AND: [
                    { OR: leaseFree(now) },
                    {
                        OR: [
                            { status: 'ACTIVE', nextActionAt: { lte: now } },
                            { updatedAt: { lte: new Date(now.getTime() - REPLY_CHECK_MS) } },
                        ],
                    },
                ],
            },
            orderBy: { updatedAt: 'asc' },
            take: BATCH_SIZE,
            select: { id: true, tenantId: true, updatedAt: true },
        });

        for (const candidate of candidates) {
            try {
                const claimedAt = clock();
                // Also require updatedAt to be what we read: any other claim or engine write
                // moves it (@updatedAt), so a stale candidate list cannot re-claim a row that
                // another worker process has just handled and released.
                const claim = await prisma.aiRepEnrollment.updateMany({
                    where: {
                        id: candidate.id,
                        tenantId: candidate.tenantId,
                        OR: leaseFree(claimedAt),
                        ...(candidate.updatedAt ? { updatedAt: candidate.updatedAt } : {}),
                    },
                    data: { leaseUntil: new Date(claimedAt.getTime() + LEASE_MS) },
                });
                if (claim.count === 0) continue;
                try {
                    await processEnrollment(candidate.id, claimedAt);
                } finally {
                    // "Last checked" is updatedAt; make sure it moves even if the engine wrote nothing.
                    await prisma.aiRepEnrollment.updateMany({
                        where: { id: candidate.id, tenantId: candidate.tenantId },
                        data: { updatedAt: new Date() },
                    }).catch(() => undefined);
                }
                processed++;
            } catch (error) {
                logger.error('[AI Rep worker] enrollment failed', { enrollmentId: candidate.id, error: (error as Error).message });
            }
        }
    } finally {
        running = false;
    }
    return processed;
}

export const aiRepWorker = {
    start() {
        if (timer || (process.env.AI_REP_WORKER || '').toLowerCase() === 'off') return;
        const tick = () => {
            void retryPendingDoNotCall().catch((error) => logger.warn('[AI Rep worker] do-not-call retry failed', { error: (error as Error).message }));
            void runTick().catch((error) => logger.error('[AI Rep worker] tick failed', { error: (error as Error).message }));
        };
        timer = setInterval(tick, TICK_MS);
        timer.unref?.();
        startupTimer = setTimeout(() => {
            startupTimer = null;
            tick();
        }, 20_000);
        startupTimer.unref?.();
    },
    stop() {
        if (timer) clearInterval(timer);
        if (startupTimer) clearTimeout(startupTimer);
        timer = null;
        startupTimer = null;
    },
};
