import { createHash } from 'crypto';
import { prisma } from '../../../config/database';
import { csvParserService, type ParsedCSV, type ProviderType } from './csv-parser.service';
import { aiCategorizationService } from '../ai-brain/ai-categorization.service';
import { transferMatchingService } from '../transfer-intelligence/transfer-matching.service';
import { bookkeepingAuditService } from '../event-store/audit.service';
import { bookkeepingService } from '../ledger/bookkeeping.service';

const db = () => prisma as any;

type StatementSide = 'DEBIT' | 'CREDIT';
const PROCESSOR_POSTING_HOLD_REASON = 'Processor CSV imports are review-only and cannot be auto-posted by this importer';

export type StatementConfirmation = {
  statementType: 'BANK' | 'CREDIT_CARD';
  bankInflowSide?: StatementSide;
  cardPurchaseSide?: StatementSide;
};

function resolveStatementType(parsed: ParsedCSV, accountId?: string, confirmation?: StatementConfirmation) {
  const detected = parsed.provider;
  const confirmedType = confirmation?.statementType;
  if (confirmation && (!accountId || !['BANK', 'CREDIT_CARD'].includes(String(confirmedType)))) {
    throw new Error('Statement confirmation requires a selected account and bank or credit-card type');
  }
  if (confirmedType && ['BANK', 'CREDIT_CARD'].includes(detected) && confirmedType !== detected) {
    throw new Error('Confirmed statement type conflicts with the detected file type');
  }
  if (['STRIPE', 'PAYPAL'].includes(detected)) {
    if (confirmedType && confirmedType !== 'BANK') {
      throw new Error('Processor statement cannot be confirmed as a credit-card account');
    }
    if (confirmation?.cardPurchaseSide !== undefined) {
      throw new Error('Card purchase side does not apply to a processor statement');
    }
    // Processor exports may include gross activity, fees, and settlements rather than bank cash movements.
    const directionConfirmed = Boolean(accountId && confirmedType === 'BANK'
      && ['DEBIT', 'CREDIT'].includes(String(confirmation?.bankInflowSide))
      && parsed.directionFormat !== 'UNKNOWN');
    return { provider: detected as ProviderType, directionConfirmed,
      postingHoldReason: PROCESSOR_POSTING_HOLD_REASON };
  }
  if (!['BANK', 'CREDIT_CARD'].includes(detected) && !confirmedType) {
    throw new Error('Ambiguous statement requires a selected account and explicit bank or credit-card type confirmation');
  }
  const provider = (confirmedType || detected) as 'BANK' | 'CREDIT_CARD';
  const validSide = (side: unknown): side is StatementSide => side === 'DEBIT' || side === 'CREDIT';
  if (confirmation?.bankInflowSide !== undefined && (provider !== 'BANK' || !validSide(confirmation.bankInflowSide))) {
    throw new Error('Bank inflow side does not match the confirmed statement type');
  }
  if (confirmation?.cardPurchaseSide !== undefined && (provider !== 'CREDIT_CARD' || !validSide(confirmation.cardPurchaseSide))) {
    throw new Error('Card purchase side does not match the confirmed statement type');
  }
  const directionConfirmed = provider === 'BANK'
    ? parsed.directionFormat === 'DEBIT_CREDIT_COLUMNS' || validSide(confirmation?.bankInflowSide)
    : validSide(confirmation?.cardPurchaseSide);
  return { provider, directionConfirmed, postingHoldReason: null };
}

function isCreditCardAccount(account: Record<string, any>) {
  const subtype = String(account.subtype || '').toUpperCase().replace(/[\s-]+/g, '_');
  const name = `${account.name || ''} ${account.institutionName || ''}`.toLowerCase();
  return account.type === 'LIABILITY' && !account.isSystem
    && (subtype === 'CREDIT_CARD' || /credit card|mastercard|visa|amex/.test(name));
}

function assertStatementAccount(account: Record<string, any> | null, provider: string, currency: string) {
  if (!account?.isActive) throw new Error('Statement account is unavailable for this tenant');
  const validType = provider === 'CREDIT_CARD'
    ? isCreditCardAccount(account)
    : account.type === 'ASSET' && (account.isBankAccount || ['CHECKING', 'SAVINGS', 'CASH'].includes(String(account.subtype || '').toUpperCase()));
  if (!validType) throw new Error('Statement account type does not match the detected bank or credit-card file');
  if (String(account.currency || 'CAD').toUpperCase() !== currency) {
    throw new Error('Statement currency does not match the selected account');
  }
}

interface ProcessResult {
  totalRows: number;
  processed: number;
  duplicates: number;
  errors: string[];
}

interface FinalizeResult {
  totalCreated: number;
  totalSkipped: number;
  totalTransfers: number;
  journalEntriesCreated: number;
}

class ImportSessionService {

  // ─── Session Lifecycle ──────────────────────────────────────────────

  async createSession(tenantId: string, name?: string, actorUserId?: string) {
    const session = await prisma.importSession.create({
      data: {
        tenantId,
        name: name || `Import ${new Date().toISOString().slice(0, 10)}`,
        status: 'DRAFT',
        createdById: actorUserId || undefined,
      },
    });

    await bookkeepingAuditService.log({
      tenantId,
      entityType: 'IMPORT_SESSION',
      entityId: session.id,
      action: 'CREATE',
      afterValue: { name: session.name, status: session.status },
      userId: actorUserId,
    });

    return session;
  }

  async getSession(id: string, tenantId: string) {
    const session = await prisma.importSession.findFirst({
      where: { id, tenantId },
      include: {
        files: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!session) throw new Error('Import session not found');

    // Compute stats
    const stats = await prisma.rawTransaction.groupBy({
      by: ['status'],
      where: { sessionId: id, tenantId },
      _count: true,
    });

    const statusCounts: Record<string, number> = {};
    for (const s of stats) statusCounts[s.status] = (s as any)._count;

    return { ...session, statusCounts };
  }

  async listSessions(tenantId: string, query: { page?: number; limit?: number; status?: string } = {}) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 20, 100);
    const skip = (page - 1) * limit;

    const where: any = { tenantId };
    if (query.status) where.status = query.status;

    const [data, total] = await Promise.all([
      prisma.importSession.findMany({
        where,
        include: { files: { select: { id: true, fileName: true, status: true, rowCount: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.importSession.count({ where }),
    ]);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
    };
  }

  async cancelSession(id: string, tenantId: string, actorUserId?: string) {
    const session = await prisma.importSession.findFirst({ where: { id, tenantId } });
    if (!session) throw new Error('Import session not found');
    if (session.status === 'FINALIZED') throw new Error('Cannot cancel a finalized session');
    if (session.status === 'PROCESSING') throw new Error('Cannot cancel a processing session');
    const claim = await prisma.importSession.updateMany({
      where: { id, tenantId, status: { in: ['DRAFT', 'REVIEW'] } }, data: { status: 'CANCELLED' },
    });
    if (claim.count !== 1) throw new Error('Import session changed while cancelling');

    await bookkeepingAuditService.log({
      tenantId,
      entityType: 'IMPORT_SESSION',
      entityId: id,
      action: 'CANCEL',
      beforeValue: { status: session.status },
      afterValue: { status: 'CANCELLED' },
      userId: actorUserId,
    });
  }

  // ─── File Upload ────────────────────────────────────────────────────

  async uploadFile(
    sessionId: string,
    tenantId: string,
    fileContent: string,
    fileName: string,
    accountId?: string,
    actorUserId?: string,
    confirmation?: StatementConfirmation,
    transaction?: any,
  ) {
    const client = transaction || prisma;
    const session = await client.importSession.findFirst({ where: { id: sessionId, tenantId } });
    if (!session) throw new Error('Import session not found');
    if (['PROCESSING', 'FINALIZED', 'CANCELLED'].includes(session.status)) throw new Error('Session is closed');

    // Generate checksum for duplicate file detection
    const checksum = createHash('sha256').update(fileContent).digest('hex');

    // Check if this exact file was already uploaded
    const existingFile = await client.uploadedFile.findFirst({ where: { tenantId, checksum } });
    if (existingFile) throw new Error(`This file has already been uploaded (in session ${existingFile.sessionId})`);

    // Parse the CSV
    const parsed = csvParserService.parse(fileContent, fileName);
    if (!parsed.normalized.length) throw new Error('No valid transactions found in CSV file');
    if (parsed.rows && parsed.normalized.length !== parsed.rows.length) {
      throw new Error('Statement contains unrecognized or conflicting rows; partial imports are not allowed');
    }
    const { provider, directionConfirmed, postingHoldReason } = resolveStatementType(parsed, accountId, confirmation);
    const currencies = new Set(parsed.normalized.map((row) => String(row.currency || 'CAD').toUpperCase()));
    if (currencies.size !== 1) throw new Error('Statement contains mixed currencies; import each currency into its own account');
    const currency = currencies.values().next().value as string;
    const accountLast4 = new Set(parsed.normalized.map((row) => String(row.accountNumber || '').replace(/\D/g, '').slice(-4))
      .filter((digits) => digits.length === 4));
    if (accountLast4.size > 1) throw new Error('Statement contains multiple account numbers; import each account separately');

    // Determine or create account
    let resolvedAccountId = accountId;
    if (resolvedAccountId) {
      const selected = await client.bookkeepingAccount.findFirst({ where: { id: resolvedAccountId, tenantId, isActive: true } });
      assertStatementAccount(selected, provider, currency);
      if (accountLast4.size && selected?.accountNumberLast4
        && !accountLast4.has(String(selected.accountNumberLast4).replace(/\D/g, '').slice(-4))) {
        throw new Error('Statement account number does not match the selected account');
      }
    }
    if (!resolvedAccountId) {
      // Try to auto-detect from CSV data
      const firstRow = parsed.normalized[0];
      const accountName = this.buildAccountName(firstRow, provider, fileName);
      const accountType = provider === 'CREDIT_CARD' ? 'LIABILITY' : 'ASSET';
      const subtype = provider === 'CREDIT_CARD' ? 'CREDIT_CARD' : 'CHECKING';

      let account = await client.bookkeepingAccount.findFirst({ where: { tenantId, name: accountName } });
      if (!account) {
        account = await client.bookkeepingAccount.create({
          data: {
            tenantId,
            name: accountName,
            type: accountType,
            subtype,
            currency,
            isBankAccount: accountType === 'ASSET',
            isSystem: false,
            openingBalance: 0,
            currentBalance: 0,
          },
        });
      }
      assertStatementAccount(account, provider, currency);
      resolvedAccountId = account.id;
    }

    // Detect statement date range
    const dates = parsed.normalized.map(n => new Date(n.date)).filter(d => !isNaN(d.getTime())).sort((a, b) => a.getTime() - b.getTime());
    const statementStart = dates.length ? dates[0] : null;
    const statementEnd = dates.length ? dates[dates.length - 1] : null;

    // Create the uploaded file record
    const uploadedFile = await client.uploadedFile.create({
      data: {
        tenantId,
        sessionId,
        accountId: resolvedAccountId,
        fileName,
        originalName: fileName,
        provider,
        statementStart,
        statementEnd,
        checksum,
        rowCount: parsed.normalized.length,
        status: 'PENDING',
        metadata: {
          headers: parsed.headers,
          detectedProvider: parsed.provider,
          directionFormat: parsed.directionFormat || 'UNKNOWN',
          accountConfirmed: Boolean(accountId && confirmation),
          statementTypeConfirmed: confirmation?.statementType || null,
          bankInflowSide: confirmation?.bankInflowSide || null,
          cardPurchaseSide: confirmation?.cardPurchaseSide || null,
          directionConfirmed,
          postingHoldReason,
        },
      },
    });

    // Update session file count
    await client.importSession.update({
      where: { id: sessionId },
      data: { totalFiles: { increment: 1 } },
    });

    if (!transaction) {
      await bookkeepingAuditService.log({
        tenantId,
        entityType: 'UPLOADED_FILE',
        entityId: uploadedFile.id,
        action: 'UPLOAD',
        afterValue: { fileName, provider, rowCount: parsed.normalized.length, accountId: resolvedAccountId },
        userId: actorUserId,
      });
    }

    return { uploadedFile, parsed, postingHoldReason };
  }

  // ─── File Processing ────────────────────────────────────────────────

  async processFile(uploadedFileId: string, tenantId: string, actorUserId?: string): Promise<ProcessResult> {
    const file = await prisma.uploadedFile.findFirst({ where: { id: uploadedFileId, tenantId } });
    if (!file) throw new Error('Uploaded file not found');
    if (file.status === 'PROCESSED') throw new Error('File already processed');
    const session = await prisma.importSession.findFirst({ where: { id: file.sessionId, tenantId } });
    if (!session || ['FINALIZED', 'CANCELLED'].includes(session.status)) throw new Error('Import session is closed');

    await prisma.uploadedFile.update({ where: { id: uploadedFileId }, data: { status: 'PROCESSING' } });

    const errors: string[] = [];
    let processed = 0;
    let duplicates = 0;

    try {
      // Fetch the raw transactions already created for this file (from upload step)
      // Or re-parse if needed — but we create raw txs here since upload just stores metadata
      // Get the parsed data from the file — we need to re-read since we only stored metadata
      // For now, fetch existing raw transactions, or if none exist, they need to be created from processAllFiles
      const existingRawTxs = await prisma.rawTransaction.findMany({
        where: { uploadedFileId, tenantId },
      });

      if (!existingRawTxs.length) {
        // This shouldn't happen in normal flow, but handle it
        await prisma.uploadedFile.update({ where: { id: uploadedFileId }, data: { status: 'ERROR', errorMessage: 'No raw transactions found. Re-upload the file.' } });
        return { totalRows: 0, processed: 0, duplicates: 0, errors: ['No raw transactions to process'] };
      }

      // AI categorize in batches of 20
      const batchSize = 20;
      for (let i = 0; i < existingRawTxs.length; i += batchSize) {
        const batch = existingRawTxs.slice(i, i + batchSize);
        const normalizedBatch = batch.map((r: any) => r.normalizedData as any);

        try {
          const aiResults = await aiCategorizationService.batchCategorize(tenantId, normalizedBatch);

          for (let j = 0; j < batch.length; j++) {
            const rawTx = batch[j];
            const aiResult = aiResults[j];
            const status = aiCategorizationService.determineStatus(aiResult.confidence);

            await prisma.rawTransaction.update({
              where: { id: rawTx.id },
              data: {
                aiCategory: aiResult.category,
                aiVendor: aiResult.vendor,
                aiConfidence: aiResult.confidence,
                aiTransactionType: aiResult.transactionType,
                aiReason: aiResult.reason,
                transferScore: aiResult.possibleTransfer ? 90 : 0,
                status: rawTx.duplicateScore >= 95 ? 'SKIPPED' : rawTx.duplicateScore >= 75 ? 'NEEDS_REVIEW' : status,
                merchantConfidence: 0.5,
                taxTreatment: aiResult.taxTreatment,
                aiJournal: aiResult.journal as any,
                requiresReview: aiResult.requiresReview || status === 'NEEDS_REVIEW' || rawTx.duplicateScore >= 75,
                ...(rawTx.duplicateScore >= 75 && rawTx.duplicateScore < 95
                  ? { validationStatus: [rawTx.duplicateReason || 'Potential duplicate needs manual review'] } : {}),
                aiModelVersion: 'openai-or-fallback',
                decisionTimestamp: new Date(),
              },
            });

            await bookkeepingAuditService.log({
              tenantId,
              entityType: 'RAW_TRANSACTION',
              entityId: rawTx.id,
              action: 'AI_CATEGORIZE',
              aiResponse: aiResult,
              userId: actorUserId,
            });

            processed++;
          }
        } catch (batchError: any) {
          errors.push(`Batch ${Math.floor(i / batchSize) + 1} failed: ${batchError.message}`);
          // Mark as needs review
          for (const rawTx of batch) {
            if (rawTx.duplicateScore < 95) {
              await prisma.rawTransaction.update({
                where: { id: rawTx.id },
                data: { status: 'NEEDS_REVIEW', aiReason: 'AI categorization failed' },
              });
            }
            processed++;
          }
        }
      }

      duplicates = existingRawTxs.filter((r: any) => r.duplicateScore >= 95).length;

      // Update file status
      await prisma.uploadedFile.update({
        where: { id: uploadedFileId },
        data: { status: 'PROCESSED', processedCount: processed, duplicateCount: duplicates },
      });

    } catch (error: any) {
      await prisma.uploadedFile.update({
        where: { id: uploadedFileId },
        data: { status: 'ERROR', errorMessage: error.message },
      });
      errors.push(error.message);
    }

    return { totalRows: file.rowCount, processed, duplicates, errors };
  }

  async processSession(sessionId: string, tenantId: string, actorUserId?: string) {
    const session = await prisma.importSession.findFirst({ where: { id: sessionId, tenantId } });
    if (!session) throw new Error('Import session not found');
    if (['PROCESSING', 'FINALIZED', 'CANCELLED'].includes(session.status)) throw new Error('Import session is closed');
    const claim = await prisma.importSession.updateMany({
      where: { id: sessionId, tenantId, status: { in: ['DRAFT', 'REVIEW'] } }, data: { status: 'PROCESSING' },
    });
    if (claim.count !== 1) throw new Error('Import session changed while processing');

    try {
      const pendingFiles = await prisma.uploadedFile.findMany({
        where: { sessionId, tenantId, status: { in: ['PENDING'] } },
      });
      const results: ProcessResult[] = [];
      for (const file of pendingFiles) {
        results.push(await this.processFile(file.id, tenantId, actorUserId));
      }

      const matchResult = await transferMatchingService.matchSession(sessionId, tenantId);
      const totalRaw = await prisma.rawTransaction.count({ where: { sessionId, tenantId } });
      const totalDupes = await prisma.rawTransaction.count({ where: { sessionId, tenantId, duplicateScore: { gte: 95 } } });
      await prisma.importSession.update({
        where: { id: sessionId },
        data: { status: 'REVIEW', totalRawTx: totalRaw, totalDupes },
      });

      return { fileResults: results, matchResult };
    } catch (error) {
      await prisma.importSession.updateMany({
        where: { id: sessionId, tenantId, status: 'PROCESSING' }, data: { status: 'REVIEW' },
      });
      throw error;
    }
  }

  // ─── Upload + Create Raw Transactions ───────────────────────────────

  async uploadAndCreateRawTransactions(
    sessionId: string,
    tenantId: string,
    fileContent: string,
    fileName: string,
    accountId?: string,
    actorUserId?: string,
    confirmation?: StatementConfirmation,
  ) {
    const result = await prisma.$transaction(async (transaction) => {
      const { uploadedFile, parsed, postingHoldReason } = await this.uploadFile(
        sessionId, tenantId, fileContent, fileName, accountId, actorUserId, confirmation, transaction,
      );

    // Create raw transactions for each normalized row
    let duplicateCount = 0;
    const rawTxData: any[] = [];
    const seenHashes = new Set<string>();

    for (const normalized of parsed.normalized) {
      const hash = csvParserService.generateHash(normalized, uploadedFile.accountId || '');
      const legacyHash = csvParserService.generateLegacyHash(normalized, uploadedFile.accountId || '');
      const txDate = new Date(normalized.date);
      const amount = Number(normalized.amount);

      let duplicateScore = 0;
      let duplicateReason = '';
      let duplicateMatchedBy = '';
      let duplicateOfId: string | undefined = undefined;

      // Fingerprint 1: Strict Hash
      const existingTx1 = await transaction.bookkeepingTransaction.findFirst({ where: { tenantId, hash } });
      const existingRaw1 = await transaction.rawTransaction.findFirst({ where: { tenantId, hash, sessionId } });

      if (existingTx1 || existingRaw1 || seenHashes.has(hash)) {
        duplicateScore = 100;
        duplicateReason = 'Matched exact hash (date + amount + direction + description + account)';
        duplicateMatchedBy = 'STRICT_HASH';
        duplicateOfId = existingTx1?.id || existingRaw1?.transactionId || undefined;
      }
      seenHashes.add(hash);

      if (duplicateScore === 0) {
        const legacyTx = await transaction.bookkeepingTransaction.findFirst({ where: { tenantId, hash: legacyHash } });
        const legacyRaw = await transaction.rawTransaction.findFirst({ where: { tenantId, hash: legacyHash } });
        const legacyNormalized = legacyRaw?.normalizedData;
        const legacySide = legacyNormalized && typeof legacyNormalized === 'object' && !Array.isArray(legacyNormalized)
          ? legacyNormalized.type
          : undefined;
        const legacyMetadata = legacyTx?.metadata;
        const priorSide = String(legacySide || (legacyMetadata && typeof legacyMetadata === 'object' && !Array.isArray(legacyMetadata)
          ? legacyMetadata.statementSide
          : '') || '');
        if (legacyTx || legacyRaw) {
          if (!priorSide || priorSide === normalized.type) {
            duplicateScore = priorSide ? 100 : 90;
            duplicateReason = priorSide ? 'Matched an older same-direction import' : 'Possible older import with unknown direction';
            duplicateMatchedBy = 'LEGACY_HASH';
            duplicateOfId = legacyTx?.id || legacyRaw?.transactionId || legacyRaw?.id;
          }
        }
      }

      // Fingerprint 2: Merchant Hash (Date + Amount + Merchant)
      if (duplicateScore === 0 && normalized.merchant) {
        const fuzzyTx = await transaction.bookkeepingTransaction.findFirst({
          where: {
            tenantId,
            transactionDate: txDate,
            amount,
            description: { contains: normalized.merchant, mode: 'insensitive' },
            accountId: uploadedFile.accountId || undefined,
          }
        });
        if (fuzzyTx) {
          duplicateScore = 90;
          duplicateReason = `Matched date, amount, and merchant (${normalized.merchant})`;
          duplicateMatchedBy = 'MERCHANT_HASH';
          duplicateOfId = fuzzyTx.id;
        }
      }

      // Fingerprint 3: Reference Hash (Amount + Reference)
      if (duplicateScore === 0 && normalized.reference) {
        const refTx = await transaction.bookkeepingTransaction.findFirst({
          where: {
            tenantId,
            amount,
            reference: normalized.reference,
            accountId: uploadedFile.accountId || undefined,
          }
        });
        if (refTx) {
          duplicateScore = 85;
          duplicateReason = `Matched amount and reference (${normalized.reference})`;
          duplicateMatchedBy = 'REFERENCE_HASH';
          duplicateOfId = refTx.id;
        }
      }

      // Fingerprint 4: Amount + Date
      if (duplicateScore === 0) {
        const dateTx = await transaction.bookkeepingTransaction.findFirst({
          where: {
            tenantId,
            transactionDate: txDate,
            amount,
            accountId: uploadedFile.accountId || undefined,
          }
        });
        if (dateTx) {
          duplicateScore = 75;
          duplicateReason = `Matched amount and date only`;
          duplicateMatchedBy = 'AMOUNT_DATE';
          duplicateOfId = dateTx.id;
        }
      }

      // Cross-session check
      if (duplicateScore === 0) {
        const crossRaw = await transaction.rawTransaction.findFirst({
          where: {
            tenantId,
            sessionId: { not: sessionId },
            hash
          }
        });
        if (crossRaw) {
          duplicateScore = 95;
          duplicateReason = `Matched exact hash in another import session (${crossRaw.sessionId})`;
          duplicateMatchedBy = 'CROSS_SESSION';
          duplicateOfId = crossRaw.id;
        }
      }

      const isSkipped = duplicateScore >= 95;
      if (isSkipped) duplicateCount++;

      rawTxData.push({
        tenantId,
        sessionId,
        uploadedFileId: uploadedFile.id,
        originalRow: normalized.originalRow,
        normalizedData: {
          date: normalized.date,
          description: normalized.description,
          amount: normalized.amount,
          type: normalized.type,
          directionFormat: parsed.directionFormat,
          currency: normalized.currency,
          reference: normalized.reference,
          balance: normalized.balance,
          merchant: normalized.merchant,
          accountType: normalized.accountType,
          accountNumber: normalized.accountNumber,
        },
        hash,
        duplicateScore,
        duplicateReason: duplicateScore > 0 ? duplicateReason : null,
        duplicateMatchedBy: duplicateScore > 0 ? duplicateMatchedBy : null,
        duplicateOfId,
        status: isSkipped ? 'SKIPPED' : 'PENDING',
      });
    }

    // Bulk create raw transactions
    await transaction.rawTransaction.createMany({ data: rawTxData });

    // Update file with duplicate count
    await transaction.uploadedFile.update({
      where: { id: uploadedFile.id },
      data: { duplicateCount },
    });

    // Update session totals
    await transaction.importSession.update({
      where: { id: sessionId },
      data: {
        totalRawTx: { increment: rawTxData.length },
        totalDupes: { increment: duplicateCount },
      },
    });

      return {
      uploadedFile,
      totalRows: parsed.normalized.length,
      duplicates: duplicateCount,
      provider: uploadedFile.provider,
      postingHoldReason,
      };
    }, { isolationLevel: 'Serializable', timeout: 30000 });

    await bookkeepingAuditService.log({
      tenantId,
      entityType: 'UPLOADED_FILE',
      entityId: result.uploadedFile.id,
      action: 'UPLOAD',
      afterValue: { fileName, provider: result.provider, rowCount: result.totalRows, accountId: result.uploadedFile.accountId },
      userId: actorUserId,
    });

    return result;
  }

  // ─── Finalization ───────────────────────────────────────────────────

  async finalizeSession(sessionId: string, tenantId: string, actorUserId?: string): Promise<FinalizeResult> {
    const session = await prisma.importSession.findFirst({ where: { id: sessionId, tenantId } });
    if (!session) throw new Error('Import session not found');
    if (session.status === 'FINALIZED') throw new Error('Session already finalized');
    if (session.status === 'CANCELLED') throw new Error('Cannot finalize a cancelled session');
    if (session.status !== 'REVIEW') throw new Error('Process this import session before posting');
    const claim = await prisma.importSession.updateMany({
      where: { id: sessionId, tenantId, status: 'REVIEW' }, data: { status: 'PROCESSING' },
    });
    if (claim.count !== 1) throw new Error('Import session changed while posting');

    try {
      await bookkeepingService.setupIfEmpty(tenantId);
      const { deterministicAccountingEngine: deterministicAccountingService } = await import('../deterministic-engine/deterministic-accounting.service');
      let totalCreated = 0;
      let totalSkipped = 0;
      let totalTransfers = 0;

      const rawTxs = await prisma.rawTransaction.findMany({
        where: {
          sessionId,
          tenantId,
          duplicateScore: { lt: 95 },
          status: { in: ['CATEGORIZED', 'MATCHED', 'NEEDS_REVIEW', 'PENDING'] },
        },
      });

      for (const rawTx of rawTxs) {
        try {
          const posted = await deterministicAccountingService.processAndPost(rawTx.id, tenantId, actorUserId);
          if (posted) {
            if (rawTx.transferScore >= 80) totalTransfers++;
            else totalCreated++;
          } else {
            totalSkipped++; // Routed to review queue
          }
        } catch (err) {
          console.error(`Failed to process raw transaction ${rawTx.id}:`, err);
          totalSkipped++;
        }
      }

      await prisma.importSession.update({
        where: { id: sessionId },
        data: {
          status: totalSkipped > 0 ? 'REVIEW' : 'FINALIZED',
          completedAt: totalSkipped > 0 ? null : new Date(),
          totalCreated: { increment: totalCreated },
          totalSkipped,
        },
      });

      const journalEntriesCreated = totalCreated + totalTransfers;
      await bookkeepingAuditService.log({
        tenantId,
        entityType: 'IMPORT_SESSION',
        entityId: sessionId,
        action: 'FINALIZE',
        afterValue: { totalCreated, totalSkipped, totalTransfers, journalEntriesCreated },
        userId: actorUserId,
      });

      return { totalCreated, totalSkipped, totalTransfers, journalEntriesCreated };
    } catch (error) {
      await prisma.importSession.updateMany({
        where: { id: sessionId, tenantId, status: 'PROCESSING' }, data: { status: 'REVIEW' },
      });
      throw error;
    }
  }

  // ─── Raw Transaction Queries ────────────────────────────────────────

  async listRawTransactions(sessionId: string, tenantId: string, query: {
    status?: string;
    page?: number;
    limit?: number;
    search?: string;
  } = {}) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 50, 5000);
    const skip = (page - 1) * limit;

    const where: any = { sessionId, tenantId };
    if (query.status) where.status = query.status;

    const [data, total] = await Promise.all([
      prisma.rawTransaction.findMany({
        where,
        include: { uploadedFile: { select: { fileName: true, accountId: true, provider: true } } },
        orderBy: { createdAt: 'asc' },
        skip,
        take: limit,
      }),
      prisma.rawTransaction.count({ where }),
    ]);
    const postedIds = data.map((row) => row.transactionId).filter((id): id is string => Boolean(id));
    const posted = postedIds.length ? await prisma.bookkeepingTransaction.findMany({
      where: { tenantId, id: { in: postedIds } }, select: { id: true, type: true },
    }) : [];
    const postedTypes = new Map(posted.map((transaction) => [transaction.id, transaction.type]));

    return {
      data: data.map((row) => ({ ...row, postedType: row.transactionId ? postedTypes.get(row.transactionId) : undefined })),
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
    };
  }

  async updateRawTransaction(sessionId: string, rawTxId: string, tenantId: string, updates: {
    category?: string;
    vendor?: string;
    transactionType?: string;
    isTransfer?: boolean;
    status?: string;
  }) {
    const rawTx = await prisma.rawTransaction.findFirst({ where: { id: rawTxId, sessionId, tenantId } });
    if (!rawTx) throw new Error('Raw transaction not found');
    if (rawTx.status === 'FINALIZED') throw new Error('Cannot update a finalized transaction');
    const session = await prisma.importSession.findFirst({ where: { id: sessionId, tenantId } });
    if (!session || ['PROCESSING', 'FINALIZED', 'CANCELLED'].includes(session.status)) throw new Error('Import session is closed');

    const manualOverrides = { ...(rawTx.manualOverrides as any || {}), ...updates };
    const updateData: any = { manualOverrides };

    if (updates.isTransfer !== undefined) updateData.isTransfer = updates.isTransfer;
    if (updates.status) updateData.status = updates.status;

    // If user manually categorizes, mark as CATEGORIZED
    if (updates.category || updates.vendor || updates.transactionType) {
      if (!['MATCHED', 'FINALIZED', 'SKIPPED'].includes(rawTx.status)) {
        updateData.status = 'CATEGORIZED';
        updateData.requiresReview = false;
        updateData.validationStatus = [];
      }
    }

    await bookkeepingAuditService.log({
      tenantId,
      entityType: 'RAW_TRANSACTION',
      entityId: rawTxId,
      action: 'MANUAL_OVERRIDE',
      beforeValue: rawTx.manualOverrides,
      afterValue: manualOverrides,
    });

    return prisma.rawTransaction.update({ where: { id: rawTxId }, data: updateData });
  }

  async getReviewQueue(sessionId: string, tenantId: string, query: { page?: number; limit?: number } = {}) {
    return this.listRawTransactions(sessionId, tenantId, { ...query, status: 'NEEDS_REVIEW' });
  }

  async getDuplicates(sessionId: string, tenantId: string, query: { page?: number; limit?: number } = {}) {
    const page = query.page || 1;
    const limit = Math.min(query.limit || 50, 200);
    const skip = (page - 1) * limit;

    const where = { sessionId, tenantId, duplicateScore: { gte: 95 } };
    const [data, total] = await Promise.all([
      prisma.rawTransaction.findMany({
        where,
        include: { uploadedFile: { select: { fileName: true } } },
        orderBy: { createdAt: 'asc' },
        skip,
        take: limit,
      }),
      prisma.rawTransaction.count({ where }),
    ]);

    return {
      data,
      meta: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)), hasNextPage: page < Math.ceil(total / limit), hasPrevPage: page > 1 },
    };
  }

  async getMatches(sessionId: string, tenantId: string) {
    const matched = await prisma.rawTransaction.findMany({
      where: { sessionId, tenantId, transferScore: { gt: 0 } },
      include: { uploadedFile: { select: { fileName: true, accountId: true } } },
      orderBy: { createdAt: 'asc' },
    });

    // Group into pairs
    const pairs: any[] = [];
    const seen = new Set<string>();
    for (const tx of matched) {
      if (seen.has(tx.id)) continue;
      seen.add(tx.id);
      if (tx.matchedRawTxId) {
        const partner = matched.find((m: any) => m.id === tx.matchedRawTxId);
        if (partner) {
          seen.add(partner.id);
          pairs.push({ tx1: tx, tx2: partner, status: tx.status });
        } else {
          pairs.push({ tx1: tx, tx2: null, status: 'PENDING_MATCH' });
        }
      } else {
        pairs.push({ tx1: tx, tx2: null, status: 'PENDING_MATCH' });
      }
    }

    return { pairs, totalMatched: pairs.filter(p => p.tx2).length, totalPending: pairs.filter(p => !p.tx2).length };
  }

  // ─── Helpers ────────────────────────────────────────────────────────

  private buildAccountName(normalized: any, provider: string, fileName: string): string {
    const parts: string[] = [];

    if (provider === 'CREDIT_CARD') {
      const type = normalized.accountType || 'Credit Card';
      const last4 = normalized.accountNumber;
      parts.push(type);
      if (last4) parts.push(`*${last4}`);
    } else {
      const baseName = fileName.replace(/\.(csv|CSV)$/, '').replace(/[_-]/g, ' ').trim();
      if (baseName.length > 3 && baseName.length < 50) {
        parts.push(baseName);
      } else {
        parts.push('Bank Account');
        if (normalized.accountNumber) parts.push(`*${normalized.accountNumber}`);
      }
    }

    return parts.join(' ') || 'Imported Account';
  }
}

export const importSessionService = new ImportSessionService();
