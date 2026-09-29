import { Prisma } from '@prisma/client';
import { prisma } from '../../../config/database';
import { AppError } from '../../../common/errors/AppError';
import { activityLogger } from '../../../common/services/activity-logger.service';
import { bookkeepingService } from '../ledger/bookkeeping.service';

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

function isRetriablePostingConflict(error: unknown): boolean {
  return error !== null && typeof error === 'object'
    && ['P2034', 'P2002'].includes((error as { code?: string }).code || '');
}

class DeterministicAccountingEngine {
  
  /**
   * Safety Layer: Validates the AI suggested journal before allowing it to post
   */
  public async validateJournal(tenantId: string, aiJournal: any[]): Promise<ValidationResult> {
    if (!aiJournal || !Array.isArray(aiJournal) || aiJournal.length < 2) {
      return { isValid: false, errors: ['Journal must contain at least two lines'] };
    }

    let totalDebits = 0;
    let totalCredits = 0;
    const errors: string[] = [];

    // 1. Double Entry Validation (Debits == Credits)
    for (const line of aiJournal) {
      totalDebits += Number(line.debit) || 0;
      totalCredits += Number(line.credit) || 0;
    }

    if (Math.abs(totalDebits - totalCredits) > 0.01) {
      errors.push(`Double entry unbalanced: Debits (${totalDebits}) != Credits (${totalCredits})`);
    }

    // 2. Chart of Accounts Validation
    // Check if the suggested accounts actually exist or can be cleanly resolved
    for (const line of aiJournal) {
      if (!line.account) {
        errors.push('Missing account name in journal line');
        continue;
      }
      
      const accountExists = await prisma.bookkeepingAccount.findFirst({
        where: { tenantId, name: { contains: line.account, mode: 'insensitive' } }
      });
      
      // If we don't have a direct account match, we can either create it (if allowed) or flag for review.
      // We will flag it for review to ensure strict chart of accounts control.
      if (!accountExists) {
        // As a fallback check if it maps to a category
        const categoryExists = await prisma.bookkeepingCategory.findFirst({
          where: { tenantId, name: { contains: line.account, mode: 'insensitive' } }
        });
        
        if (!categoryExists && line.account !== 'Checking/Clearing') {
          errors.push(`Account/Category "${line.account}" not found in Chart of Accounts`);
        }
      }
    }

    return {
      isValid: errors.length === 0,
      errors
    };
  }

  /**
   * Finalizes a raw transaction by running it through the safety layer
   * Returns true if it successfully posted to the ledger, false if it was sent to review
   */
  public async processAndPost(rawTxId: string, tenantId: string, actorUserId?: string): Promise<boolean> {
    const rawTx = await prisma.rawTransaction.findFirst({
      where: { id: rawTxId, tenantId },
      include: { uploadedFile: { select: { accountId: true, provider: true, metadata: true } } },
    });
    if (!rawTx) throw new Error('Transaction not found');

    if (rawTx.status === 'FINALIZED' && rawTx.transactionId) return true;

    const norm = rawTx.normalizedData as Record<string, any>;
    const statement = (rawTx.uploadedFile?.metadata || {}) as Record<string, any>;
    const provider = rawTx.uploadedFile?.provider;
    const observedSide = norm?.type;
    const review = async (reason: string) => {
      await prisma.rawTransaction.update({
        where: { id: rawTxId },
        data: { status: 'NEEDS_REVIEW', requiresReview: true, validationStatus: [reason] },
      });
      return false;
    };
    if (!['DEBIT', 'CREDIT'].includes(observedSide)) {
      return review('Statement debit or credit side is missing');
    }
    let bankInflowSide: 'DEBIT' | 'CREDIT' = 'CREDIT';
    if (provider === 'CREDIT_CARD') {
      if (statement.accountConfirmed !== true || statement.statementTypeConfirmed !== 'CREDIT_CARD'
        || statement.directionConfirmed !== true || !['DEBIT', 'CREDIT'].includes(statement.cardPurchaseSide)) {
        return review('Confirm the credit-card account, statement type, and purchase direction before posting');
      }
      if (observedSide !== statement.cardPurchaseSide) {
        return review('Classify this card credit as a payment, refund, or reward and link its offset before posting');
      }
    } else if (provider === 'BANK') {
      const signedAmount = statement.directionFormat === 'SIGNED_AMOUNT';
      const twoColumns = statement.directionFormat === 'DEBIT_CREDIT_COLUMNS';
      if (statement.directionConfirmed !== true || (!signedAmount && !twoColumns)) {
        return review('Confirm the bank statement direction before posting');
      }
      if (signedAmount && (statement.accountConfirmed !== true || statement.statementTypeConfirmed !== 'BANK'
        || !['DEBIT', 'CREDIT'].includes(statement.bankInflowSide))) {
        return review('Confirm the bank account, statement type, and signed amount direction before posting');
      }
      if (['DEBIT', 'CREDIT'].includes(statement.bankInflowSide)) bankInflowSide = statement.bankInflowSide;
    } else if (provider === 'STRIPE' || provider === 'PAYPAL') {
      return review('Processor CSV imports are review-only and cannot be auto-posted by this importer');
    } else {
      return review('Confirm the statement account and bank or credit-card type before posting');
    }

    const overrides = (rawTx.manualOverrides as Record<string, any>) || {};
    const hasManualReview = Boolean(overrides.category || overrides.vendor || overrides.transactionType);

    if ((rawTx.requiresReview && !hasManualReview) || rawTx.duplicateScore >= 95) {
      // Sent explicitly to review or is a strict duplicate
      await prisma.rawTransaction.update({
        where: { id: rawTxId },
        data: { status: 'NEEDS_REVIEW' }
      });
      return false;
    }
    if (rawTx.matchedRawTxId && rawTx.status !== 'MATCHED' && !overrides.transactionType) {
      return review('Confirm or reject the possible transfer match, or review its transaction type before posting');
    }

    const fallbackType = provider === 'CREDIT_CARD' ? 'EXPENSE' : observedSide === bankInflowSide ? 'INCOME' : 'EXPENSE';
    const reviewedType = String(overrides.transactionType || '').trim().toUpperCase();
    const matchedTransfer = rawTx.status === 'MATCHED' && Boolean(rawTx.matchedRawTxId);
    let txType = reviewedType || String((provider === 'CREDIT_CARD' ? null : rawTx.aiTransactionType) || fallbackType).toUpperCase();
    if (!reviewedType && rawTx.transferType) {
      if (['STRIPE_PAYOUT', 'PAYPAL_SETTLEMENT', 'BANK_TRANSFER'].includes(rawTx.transferType)) {
        if (matchedTransfer) txType = 'TRANSFER';
      } else {
        txType = rawTx.transferType; // CASHBACK, REFUND, OWNER_DRAW, PAYROLL, etc.
      }
    }

    if (provider === 'CREDIT_CARD' && txType !== 'EXPENSE') {
      return review('Card purchases require a reviewed expense classification');
    }
    if (txType === 'TRANSFER' && !reviewedType && !matchedTransfer) {
      return review('Confirm the transfer match or review its transaction type before posting');
    }
    const transferDirection = observedSide === bankInflowSide ? 'IN' : 'OUT';
    if (provider === 'BANK') {
      const bankTypeDirection: Record<string, 'IN' | 'OUT'> = {
        INCOME: 'IN', CASHBACK: 'IN', REFUND: 'IN', OWNER_CONTRIBUTION: 'IN', LOAN_PRINCIPAL: 'IN',
        EXPENSE: 'OUT', PAYROLL: 'OUT', TAX_PAYMENT: 'OUT', OWNER_DRAW: 'OUT',
        LOAN_PAYMENT: 'OUT', CREDIT_CARD_PAYMENT: 'OUT', TRANSFER: transferDirection,
      };
      if (bankTypeDirection[txType] !== transferDirection) {
        return review('Transaction type conflicts with the confirmed bank statement direction');
      }
    }
    const categoryType = txType === 'INCOME' || txType === 'REFUND' ? 'INCOME' : 'EXPENSE';
    const requestedCategory = String(overrides.category || rawTx.aiCategory || '').trim();
    const categoryName = requestedCategory && requestedCategory.toLowerCase() !== 'uncategorized'
      ? requestedCategory
      : `Uncategorized ${categoryType === 'INCOME' ? 'Income' : 'Expense'}`;
    const category = await prisma.bookkeepingCategory.findFirst({
      where: { tenantId, name: { equals: categoryName, mode: 'insensitive' }, type: categoryType },
    });
    if (!category) {
      return review(`Map category "${categoryName}" to an active ${categoryType.toLowerCase()} account before posting`);
    }

    const vendorName = String(overrides.vendor || rawTx.aiVendor || '').trim();
    let vendor = null;
    if (vendorName && !['unknown', 'n/a', 'none'].includes(vendorName.toLowerCase())) {
      vendor = await prisma.bookkeepingVendor.findFirst({
        where: { tenantId, name: { equals: vendorName, mode: 'insensitive' } },
      });
      if (!vendor) {
        vendor = await prisma.bookkeepingVendor.create({
          data: { tenantId, name: vendorName, isActive: true },
        });
      }
    }

    const accountId = rawTx.uploadedFile?.accountId || null;
    if (!accountId) {
      await prisma.rawTransaction.update({
        where: { id: rawTxId },
        data: { status: 'NEEDS_REVIEW', requiresReview: true, validationStatus: ['Statement account is missing'] },
      });
      return false;
    }

    // AI journal suggestions are not posted; the ledger derives and validates the balanced journal.
    let posted: { id: string; created: boolean } | undefined;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        posted = await prisma.$transaction(async (database) => {
          const prior = await database.bookkeepingTransaction.findFirst({
            where: { tenantId, sourceType: 'CSV_IMPORT', sourceId: rawTxId }, select: { id: true },
          });
          const bkTx = await bookkeepingService.createTransaction(tenantId, {
            accountId,
            categoryId: category.id,
            vendorId: vendor?.id || null,
            transactionDate: norm.date,
            amount: Math.abs(Number(norm.amount)),
            type: txType,
            currency: norm.currency || 'CAD',
            description: norm.description,
            reference: norm.reference || null,
            status: 'POSTED',
            sourceType: 'CSV_IMPORT',
            sourceId: rawTxId,
            metadata: {
              syncStatus: 'synced',
              importSessionId: rawTx.sessionId,
              uploadedFileId: rawTx.uploadedFileId,
              rawTransactionId: rawTxId,
              provider: rawTx.uploadedFile?.provider || null,
              statementSide: observedSide,
              statementDirectionFormat: statement.directionFormat,
              ...(provider === 'CREDIT_CARD' ? { cardPurchaseSide: statement.cardPurchaseSide }
                : { bankInflowSide }),
              aiConfidence: rawTx.aiConfidence,
              aiReason: rawTx.aiReason,
              aiSuggestedTransactionType: rawTx.aiTransactionType,
              taxTreatment: rawTx.taxTreatment,
              ...(txType === 'TRANSFER' ? { transferDirection } : {}),
            },
          }, actorUserId, database);

          await database.bookkeepingTransaction.update({
            where: { id: bkTx.id },
            data: {
              hash: rawTx.hash,
              confidenceScore: rawTx.aiConfidence,
              importSessionId: rawTx.sessionId,
              uploadedFileId: rawTx.uploadedFileId,
              rawTransactionId: rawTxId,
              isTransfer: txType === 'TRANSFER',
            },
          });
          await database.rawTransaction.update({
            where: { id: rawTxId },
            data: {
              status: 'FINALIZED',
              transactionId: bkTx.id,
              aiTransactionType: txType,
              requiresReview: false,
              validationStatus: { passed: true },
            },
          });
          return { id: bkTx.id, created: !prior };
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
        break;
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 400) return review(error.message);
        if (!isRetriablePostingConflict(error)) throw error;

        const latest = await prisma.rawTransaction.findFirst({
          where: { id: rawTxId, tenantId },
          select: { status: true, transactionId: true },
        });
        if (latest?.status === 'FINALIZED' && latest.transactionId) return true;
        if (attempt === 3) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 25));
      }
    }
    if (!posted) throw new Error('Unable to complete accounting posting');

    if (posted.created) void activityLogger.log({
      tenantId, entityType: 'BookkeepingTransaction', entityId: posted.id, action: 'CREATE',
      module: 'bookkeeping', description: `Posted ${txType.toLowerCase()} transaction "${norm.description}"`,
      userId: actorUserId, metadata: { amount: Math.abs(Number(norm.amount)).toFixed(2) },
    });

    return true;
  }
}

export const deterministicAccountingEngine = new DeterministicAccountingEngine();
