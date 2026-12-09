// src/modules/ai-rep/ai-rep.worker.ts
// Every minute: pick a few enrollments that are due or may have a reply, claim
// each with a short lease, and hand them to the engine one at a time.
// Turn off with AI_REP_WORKER=off.
import { sweepMeetings } from './booking/notices';
import { purgeNoticeCaps } from './booking/limits';
import { retryPendingDoNotCall } from './ai-rep.dnc';
import { settleOrphanCalls } from './ai-rep.call-engine';
import { purgeOldWebhookEvents } from './voice/voice-webhook';
import { recoverVoiceConnections } from './voice/voice-health';
import { reconcileUnknownMessages, recoverMessagingChannels } from './messaging/messaging-health';
import { prisma } from '../../config/database';
import { logger } from '../../common/utils/logger';
import { processEnrollment } from './ai-rep.engine';
import { registerLease } from './ai-rep.lease';
import { warnIfOverlapRuleMissing } from './booking/overlap-rule';
import { unansweredInboundCandidates } from './ai-rep.wakeups';

const TICK_MS = 60 * 1000;
const BATCH_SIZE = 10;
const LEASE_MS = 5 * 60 * 1000;
const REPLY_CHECK_MS = 5 * 60 * 1000;
/** One enrollment may take this long; the lease is 5 minutes, so a hung one is let go before another worker can claim it. */
const ENROLLMENT_TIMEOUT_MS = 4 * 60 * 1000;
/** A tick still "running" after this long is hung (a database or network call that never returned): a new one may start. */
const STALE_TICK_MS = 15 * 60 * 1000;
/** A run still going after this long is forgotten by the worker (its lease expired long ago). */
const IN_FLIGHT_MAX_MS = 30 * 60 * 1000;
const REPLY_RESERVE = 2;
/** Places per tick for inbound messages that are due but have no wake-up. */
const ANSWER_RESERVE = 2;
const WATCHED_STATUSES = ['ACTIVE', 'PENDING_APPROVAL', 'WAITING_HUMAN', 'PAUSED'];

let timer: NodeJS.Timeout | null = null;
let startupTimer: NodeJS.Timeout | null = null;
let running = false;
let runningSince = 0;
const inFlight = new Map<string, { at: number }>(); // rows whose run has not finished in this process, even if the tick stopped waiting for it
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

/** Claims one candidate with a lease and runs the engine on it. True when the engine ran to its end. */
async function claimAndRun(candidate: { id: string; tenantId: string; updatedAt: Date | null }, clock: () => Date): Promise<boolean> {
            try {
                // An earlier run of this row that is still going (abandoned as too slow) keeps it out of the batch, but only
                // up to a hard limit: a run that never settles must not hold the row until a restart (the lease fence stops
                // such a run from sending or saving if it ever wakes up). Compared by clock, not by timer.
                const earlier = inFlight.get(candidate.id);
                if (earlier && Date.now() - earlier.at < IN_FLIGHT_MAX_MS) return false;
                const claimedAt = clock();
                const leaseUntil = new Date(claimedAt.getTime() + LEASE_MS);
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
                    data: { leaseUntil },
                });
                if (claim.count === 0) return false;
                try {
                    registerLease(candidate.id, leaseUntil);
                    const work = Promise.resolve(processEnrollment(candidate.id, claimedAt));
                    // Held until the run ends, or released after a hard limit: a run that never settles must not keep its
                    // enrollment out of the worker until a restart (the lease fence stops a late run from sending).
                    const token = { at: Date.now() };
                    inFlight.set(candidate.id, token);
                    const done = () => {
                        if (inFlight.get(candidate.id) === token) inFlight.delete(candidate.id); // never a newer run's entry
                    };
                    void work.then(done, done);
                    await withTimeout(work, ENROLLMENT_TIMEOUT_MS, `enrollment ${candidate.id}`);
                } finally {
                    // "Last checked" is updatedAt; make sure it moves even if the engine wrote nothing.
                    await prisma.aiRepEnrollment.updateMany({
                        where: { id: candidate.id, tenantId: candidate.tenantId },
                        data: { updatedAt: new Date() },
                    }).catch(() => undefined);
                }
                return true;
            } catch (error) {
                logger.error('[AI Rep worker] enrollment failed', { enrollmentId: candidate.id, error: (error as Error).message });
                return false;
            }
}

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
        // Work that is due comes first, so a pile of rows waiting for a person (checked for replies every 5 minutes)
        // cannot push a due call or email out of the batch. Reply checks keep REPLY_RESERVE places whenever there are
        // any (oldest check first, and a checked row moves to the back through updatedAt), so due work cannot starve
        // them either; places a side does not need go to the other side.
        const select = { id: true, tenantId: true, updatedAt: true } as const;
        const due = await prisma.aiRepEnrollment.findMany({
            where: { status: 'ACTIVE', nextActionAt: { lte: now }, OR: leaseFree(now) },
            orderBy: { updatedAt: 'asc' },
            take: BATCH_SIZE,
            select,
        });
        const dueFirst = due.slice(0, BATCH_SIZE - REPLY_RESERVE);
        const replyChecks = await prisma.aiRepEnrollment.findMany({
            where: {
                status: { in: WATCHED_STATUSES },
                AND: [
                    { OR: leaseFree(now) },
                    { updatedAt: { lte: new Date(now.getTime() - REPLY_CHECK_MS) } },
                    // rows that are due are the first read's business
                    { OR: [{ status: { not: 'ACTIVE' } }, { nextActionAt: null }, { nextActionAt: { gt: now } }] },
                ],
            },
            orderBy: { updatedAt: 'asc' },
            take: BATCH_SIZE - dueFirst.length,
            select,
        });
        const candidates = [...dueFirst, ...replyChecks, ...due.slice(dueFirst.length, dueFirst.length + (BATCH_SIZE - dueFirst.length - replyChecks.length))];
        // Inbound WhatsApp / SMS messages that are due to be answered but have no wake-up (given up while the AI was paused):
        // a couple of places of their own, never taken from the work above.
        const answers = await unansweredInboundCandidates(now, ANSWER_RESERVE).catch(() => []);
        for (const a of answers) if (!candidates.some((c) => c.id === a.id)) candidates.push(a);

        for (const candidate of candidates) {
            if (await claimAndRun(candidate, clock)) processed++;
        }
    } finally {
        // A stale tick that finally returns must not clear the flag of the tick that replaced it.
        if (runningSince === startedMs) running = false;
    }
    return processed;
}

/**
 * Leads whose WhatsApp or SMS is waiting for its answer time (the batching delay). Separate from the main pass so a
 * tenant without messaging never pays for it: the query is one cheap read of the settings first, then an indexed read of rows that carry a wake-up time.
 */
export async function runMessageWakeups(fixedNow?: Date): Promise<number> {
    const clock = () => fixedNow ?? new Date();
    const now = clock();
    // No tenant has WhatsApp or SMS on: nothing to look at, and the enrollment table is not read at all.
    const anyOn = await prisma.aiRepSettings.findFirst({ where: { OR: [{ smsEnabled: true }, { whatsappEnabled: true }] }, select: { tenantId: true } });
    if (!anyOn) return 0;
    // Shared out between tenants: the tenants that waited longest come first (a row that was looked at moves to the back
    // through updatedAt), a few rows each, so rows the engine cannot act on (a paused AI) never hold the others back.
    const where = { status: { in: WATCHED_STATUSES }, messageDueAt: { lte: now }, OR: leaseFree(now) };
    const tenants = await prisma.aiRepEnrollment.groupBy({ by: ['tenantId'], where, _min: { updatedAt: true }, orderBy: { _min: { updatedAt: 'asc' } }, take: BATCH_SIZE });
    const perTenant = Math.max(1, Math.floor(BATCH_SIZE / Math.max(tenants.length, 1)));
    const rows: Array<{ id: string; tenantId: string; updatedAt: Date | null }> = [];
    for (const { tenantId } of tenants) {
        rows.push(...(await prisma.aiRepEnrollment.findMany({
            where: { ...where, tenantId },
            orderBy: [{ messageDueAt: 'asc' }, { updatedAt: 'asc' }],
            take: perTenant,
            select: { id: true, tenantId: true, updatedAt: true },
        })));
    }
    let processed = 0;
    for (const row of rows) if (await claimAndRun(row, clock)) processed++;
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
            ['messaging channel recovery', () => recoverMessagingChannels(now)],
            ['unconfirmed messages', () => reconcileUnknownMessages(now)],
            ['meeting confirmations and reminders', () => sweepMeetings(now)],
            ['booking counter cleanup', () => purgeNoticeCaps(now)],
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
        void warnIfOverlapRuleMissing(); // one clear line when the database overlap rule could not be installed
        const tick = () => {
            void runMaintenance().catch((error) => logger.warn('[AI Rep worker] maintenance failed', { error: (error as Error).message }));
            void runMessageWakeups().catch((error) => logger.error('[AI Rep worker] message wake-ups failed', { error: (error as Error).message }));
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
