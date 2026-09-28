import { importQueue } from '../queues/queue-factory';
import { logger } from '../../../common/utils/logger';
import { eventStoreService } from '../event-store/event-store.service';
import { importSessionService } from './import-session.service';

export class AccountingCommandDispatcher {
  
  /**
   * Command: Start a new CSV Import Session
   * Creates the session in the DB, uploads the file records, and queues the Import Worker.
   */
  async startImportSession(tenantId: string, files: any[], userId?: string): Promise<string> {
    if (!tenantId) throw new Error('Tenant context is required');
    if (!Array.isArray(files) || files.length === 0) throw new Error('At least one CSV file is required');

    const session = await importSessionService.createSession(tenantId, undefined, userId);

    for (const file of files) {
      const fileName = String(file.originalname || file.filename || file.name || '').trim();
      const fileContent = typeof file.content === 'string'
        ? file.content
        : Buffer.isBuffer(file.buffer)
          ? file.buffer.toString('utf8')
          : '';
      if (!fileName || !fileContent) {
        throw new Error('Every import file must include a filename and CSV content');
      }
      await importSessionService.uploadAndCreateRawTransactions(
        session.id,
        tenantId,
        fileContent,
        fileName,
        file.accountId,
        userId,
      );
    }

    // 2. Append Event
    await eventStoreService.appendEvent({
      tenantId,
      aggregateId: session.id,
      aggregateType: 'IMPORT_SESSION',
      eventType: 'ImportSessionStarted',
      payload: { filesCount: files.length, source: 'FILE_UPLOAD', userId },
    });

    // 3. Dispatch to Queue
    await importQueue.add('process-session', {
      tenantId,
      sessionId: session.id,
      version: 1,
      idempotencyKey: `start-import-${session.id}`
    }, { jobId: `import-${session.id}` });

    logger.info(`Started Import Session ${session.id} for tenant ${tenantId}`);
    return session.id;
  }

  /**
   * Command: Manual Transaction Review
   * Accepts user overrides for a transaction and pushes to the validation queue.
   */
  async reviewTransaction(tenantId: string, transactionId: string, overrides: any, userId?: string): Promise<void> {
    await eventStoreService.appendEvent({
      tenantId,
      aggregateId: transactionId,
      aggregateType: 'TRANSACTION',
      eventType: 'TransactionReviewedByUser',
      payload: { overrides, userId },
    });

    // Trigger validation worker to re-evaluate with overrides
    // ...
  }
}

export const accountingCommands = new AccountingCommandDispatcher();
