import { emailsService } from '../../modules/emails/emails.service';
import { randomUUID } from 'crypto';
import { logger } from '../utils/logger';

class EmailSchedulerService {
    private interval: ReturnType<typeof setInterval> | null = null;
    private running = false;
    private readonly workerId = `email-scheduler:${process.pid}:${randomUUID()}`;

    start(intervalMs: number = 60 * 1000) {
        if (this.interval) return;
        void this.runCycle();
        this.interval = setInterval(() => {
            void this.runCycle();
        }, intervalMs);
        logger.info('[EmailScheduler] Started', { intervalMs, workerId: this.workerId });
    }

    stop() {
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
            logger.info('[EmailScheduler] Stopped', { workerId: this.workerId });
        }
    }

    private async runCycle() {
        if (this.running) return;
        this.running = true;
        try {
            await emailsService.sendDueScheduledDrafts(this.workerId);
        } catch (error) {
            logger.error('[EmailScheduler] Scheduled delivery cycle failed', {
                workerId: this.workerId,
                error: (error as Error)?.message || String(error),
            });
        } finally {
            this.running = false;
        }
    }
}

export const emailScheduler = new EmailSchedulerService();
