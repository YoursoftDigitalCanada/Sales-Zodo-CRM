import { Queue, Worker, QueueEvents, Job, WorkerOptions } from 'bullmq';
import { getRedisClient } from '../../../config/redis';
import { logger } from '../../../common/utils/logger';

// ─── Queue Configuration ─────────────────────────────────────────────

const defaultJobOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: {
    age: 3600, // keep for 1 hour
    count: 1000,
  },
  removeOnFail: {
    age: 24 * 3600 * 7, // keep failures for 7 days
  },
};

// ─── Shared Queue Factory ────────────────────────────────────────────

export class QueueManager {
  private static queues: Map<string, Queue> = new Map();
  private static workers: Map<string, Worker> = new Map();
  private static events: Map<string, QueueEvents> = new Map();
  private static closing: Promise<void> | null = null;

  private static connection(resourceName: string): any {
    const connection = getRedisClient() as any;
    if (!connection) logger.warn(`Redis not available, unable to initialize ${resourceName}`);
    return connection;
  }

  static getQueue(queueName: string): Queue {
    if (!this.queues.has(queueName)) {
      const q = new Queue(queueName, {
        connection: this.connection(`queue ${queueName}`),
        defaultJobOptions,
        prefix: 'queues:accounting',
      });
      this.queues.set(queueName, q);
    }
    return this.queues.get(queueName)!;
  }

  static createWorker(
    queueName: string,
    processor: (job: Job) => Promise<any>,
    options?: Partial<WorkerOptions>
  ): Worker {
    if (!this.workers.has(queueName)) {
      const worker = new Worker(queueName, processor, {
        connection: this.connection(`worker for ${queueName}`),
        concurrency: 5,
        prefix: 'queues:accounting',
        ...options,
      });

      worker.on('failed', (job, err) => {
        logger.error(`[${queueName}] Job ${job?.id} failed with error: ${err.message}`);
      });

      worker.on('completed', (job) => {
        logger.debug(`[${queueName}] Job ${job.id} completed successfully`);
      });

      this.workers.set(queueName, worker);
    }
    return this.workers.get(queueName)!;
  }

  static async closeAll(): Promise<void> {
    if (this.closing) return this.closing;
    this.closing = (async () => {
      const workers = Array.from(this.workers.values());
      const events = Array.from(this.events.values());
      const queues = Array.from(this.queues.values());
      this.workers.clear();
      this.events.clear();
      this.queues.clear();

      const failures: unknown[] = [];
      for (const resources of [workers, events, queues]) {
        const results = await Promise.allSettled(resources.map((resource) => resource.close()));
        results.forEach((result) => {
          if (result.status === 'rejected') failures.push(result.reason);
        });
      }
      if (failures.length > 0) throw new AggregateError(failures, 'Failed to close all accounting queue resources');
    })();

    try {
      await this.closing;
    } finally {
      this.closing = null;
    }
  }
}

// ─── Standardized Event Payload ──────────────────────────────────────

export interface BaseAccountingJob {
  tenantId: string;
  sessionId: string;
  rawTransactionId: string;
  version: number;
  idempotencyKey: string;
}

// ─── Exported Queues ─────────────────────────────────────────────────

export const QUEUES = {
  IMPORT: 'import-csv',
  MERCHANT_INTELLIGENCE: 'merchant-intelligence',
  DUPLICATE_INTELLIGENCE: 'duplicate-intelligence',
  TRANSFER_INTELLIGENCE: 'transfer-intelligence',
  AI_BRAIN: 'ai-brain',
  VALIDATION: 'validation',
  POSTING: 'posting',
  PROJECTION: 'projection'
} as const;

function lazyQueue(queueName: string): Queue {
  return new Proxy({} as Queue, {
    get(_target, property) {
      if (property === 'then') return undefined;
      const queue = QueueManager.getQueue(queueName) as any;
      const value = queue[property];
      return typeof value === 'function' ? value.bind(queue) : value;
    },
    set(_target, property, value) {
      (QueueManager.getQueue(queueName) as any)[property] = value;
      return true;
    },
  });
}

export const importQueue = lazyQueue(QUEUES.IMPORT);
export const merchantQueue = lazyQueue(QUEUES.MERCHANT_INTELLIGENCE);
export const duplicateQueue = lazyQueue(QUEUES.DUPLICATE_INTELLIGENCE);
export const transferQueue = lazyQueue(QUEUES.TRANSFER_INTELLIGENCE);
export const aiQueue = lazyQueue(QUEUES.AI_BRAIN);
export const validationQueue = lazyQueue(QUEUES.VALIDATION);
export const postingQueue = lazyQueue(QUEUES.POSTING);
export const projectionQueue = lazyQueue(QUEUES.PROJECTION);
