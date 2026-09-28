import { Job } from 'bullmq';
import { QueueManager, QUEUES } from '../queue-factory';
import { eventStoreService } from '../../event-store/event-store.service';
import { importSessionService } from '../../api/import-session.service';
import { logger } from '../../../../common/utils/logger';

interface ImportSessionJob {
  tenantId: string;
  sessionId: string;
  version: number;
  idempotencyKey: string;
}

export const importWorker = QueueManager.createWorker(QUEUES.IMPORT, async (job: Job<ImportSessionJob>) => {
  const { tenantId, sessionId, version, idempotencyKey } = job.data;
  
  logger.info(`[ImportWorker] Starting import for session ${sessionId} (Tenant: ${tenantId})`);

  const session = await importSessionService.getSession(sessionId, tenantId);
  if (session.status === 'FINALIZED' || session.status === 'CANCELLED') {
    logger.info(`[ImportWorker] Skipping closed session ${sessionId}`);
    return;
  }

  const result = await importSessionService.processSession(sessionId, tenantId);
  await eventStoreService.appendEvent({
    tenantId,
    aggregateId: sessionId,
    aggregateType: 'IMPORT_SESSION',
    eventType: 'ImportSessionProcessed',
    payload: { version, idempotencyKey, result },
  });

  logger.info(`[ImportWorker] Completed session ${sessionId}`);
});
