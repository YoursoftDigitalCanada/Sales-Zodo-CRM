// src/modules/ai-rep/ai-rep.worker.ts
// Every minute: pick a few enrollments that are due or may have a reply, claim
// each with a short lease, and hand them to the engine one at a time.
// Turn off with AI_REP_WORKER=off.
import { retryPendingDoNotCall } from './ai-rep.dnc';
import { settleOrphanCalls } from './ai-rep.call-engine';
import { purgeOldWebhookEvents } from './voice/voice-webhook';
import { recoverVoiceConnections } from './voice/voice-health';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { processEnrollment } from './ai-rep.engine';

const TICK_MS = 60 * 1000;
const BATCH_SIZE = 10;
const LEASE_MS = 5 * 60 * 1000;
const REPLY_CHECK_MS = 5 * 60 * 1000;
/** One enrollment may take this long; the lease is 5 minutes, so a hung one is let go before another worker can claim it. */
const ENROLLMENT_TIMEOUT_MS = 4 * 60 * 1000;
/** A tick still "running" after this long is hung (a database or network call that never returned): a new one may start. */
const STALE_TICK_MS = 15 * 60 * 1000;
const WATCHED_STATUSES = ['ACTIVE', 'PENDING_APPROVAL', 'WAITING_HUMAN', 'PAUSED'];

let timer: NodeJS.Timeout | null = null;
let startupTimer: NodeJS.Timeout | null = null;
let running = false;
let runningSince = 0;
let maintaining = false;
let maintainingSince = 0;

/** Rejects when `work` takes too long, so a hung enrollment cannot hold the whole tick (and the `running` flag) forever. */
function withTimeout<T>(work: Promise<T>, ms: number, label: string): Promise<T> {
    let timer: NodeJS.Timeout;
    const limit = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} did not finish in ${Math.round(ms / 1000)} seconds`)), ms);
        timer.unref?.();
    });
    work.catch(() => undefined);
    return Promise.race([work, limit]).finally(() => clearTimeout(timer));
}

const leaseFree = (at: Date) => [{ leaseUntil: null }, { leaseUntil: { lte: at } }];

/**
 * One pass. Returns how many enrollments were processed. Never overlaps itself.
 * Pass `fixedNow` only in tests; otherwise the clock is read again for each claim,
 * so a slow enrollment cannot leave the next lease already expired when written.
 */
export async function runTick(fixedNow?: Date): Promise<number> {
    if (running && Date.now() - runningSince < STALE_TICK_MS) return 0;
    running = true;
    const startedMs = (runningSince = Date.now());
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
                    await withTimeout(processEnrollment(candidate.id, claimedAt), ENROLLMENT_TIMEOUT_MS, `enrollment ${candidate.id}`);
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
        // A stale tick that finally returns must not clear the flag of the tick that replaced it.
        if (runningSince === startedMs) running = false;
    }
    return processed;
}

/**
 * Housekeeping that is not tied to one enrollment, each part on its own so one failing part never blocks the others:
 * retry do-not-call notices, test a paused calling connection (at most every 15 minutes per tenant),
 * close open calls of leads the engine no longer reaches, and drop old webhook de-duplication rows.
 */
export async function runMaintenance(now: Date = new Date()): Promise<void> {
    if (maintaining && Date.now() - maintainingSince < STALE_TICK_MS) return;
    maintaining = true;
    const startedMs = (maintainingSince = Date.now());
    try {
        const steps: Array<[string, () => Promise<unknown>]> = [
            ['do-not-call retry', () => retryPendingDoNotCall()],
            ['connection recovery', () => recoverVoiceConnections(now)],
            ['open calls of stopped leads', () => settleOrphanCalls(now)],
            ['webhook event cleanup', () => purgeOldWebhookEvents(now)],
        ];
        for (const [label, work] of steps) {
            try {
                await work();
            } catch (error) {
                logger.warn(`[AI Rep worker] ${label} failed`, { error: (error as Error).message });
            }
        }
    } finally {
        if (maintainingSince === startedMs) maintaining = false;
    }
}

export const aiRepWorker = {
    start() {
        if (timer || (process.env.AI_REP_WORKER || '').toLowerCase() === 'off') return;
        const tick = () => {
            void runMaintenance().catch((error) => logger.warn('[AI Rep worker] maintenance failed', { error: (error as Error).message }));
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
