import { prisma } from '../../../config/database';
import { bookkeepingService } from '../ledger/bookkeeping.service';

async function main() {
  const tenantId = process.argv[2];
  if (!tenantId || process.argv.length !== 3) {
    throw new Error('Usage: historical-ledger-audit <tenant-id>');
  }
  const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
  if (!tenant) throw new Error('Tenant not found');

  const statusCounts: Record<string, number> = {};
  const reasonCounts: Record<string, number> = {};
  let transactionCursor: string | undefined;
  let linkedCursor: string | undefined;
  let journalCursor: string | undefined;
  let accountCursor: string | undefined;
  let openingCursor: string | undefined;
  let unresolvedTransactions = 0;
  let invalidLinkedTransactions = 0;
  let invalidPostedJournals = 0;
  let mismatchedAccounts = 0;
  let undatedOpenings = 0;

  do {
    const page = await bookkeepingService.inventoryHistoricalTransactions(tenantId, transactionCursor, 100);
    for (const item of page.items) {
      console.log(JSON.stringify({ kind: 'historicalTransaction', tenantId, ...item }));
      statusCounts[item.status] = (statusCounts[item.status] || 0) + 1;
      for (const reason of item.reasons) reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
      if (item.status !== 'ALREADY_BALANCED') unresolvedTransactions += 1;
    }
    transactionCursor = page.nextCursor || undefined;
  } while (transactionCursor);

  do {
    const page = await bookkeepingService.inventoryHistoricalLinkedTransactions(tenantId, linkedCursor, 100);
    for (const item of page.items) {
      console.log(JSON.stringify({ kind: 'linkedTransaction', tenantId, ...item }));
      if (item.status !== 'VALID_LINK') invalidLinkedTransactions += 1;
      for (const reason of item.reasons) reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    }
    linkedCursor = page.nextCursor || undefined;
  } while (linkedCursor);

  do {
    const page = await bookkeepingService.inventoryHistoricalPostedJournals(tenantId, journalCursor, 100);
    for (const item of page.items) {
      console.log(JSON.stringify({ kind: 'postedJournal', tenantId, ...item }));
      if (item.status !== 'VALID_JOURNAL') invalidPostedJournals += 1;
      for (const reason of item.reasons) reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    }
    journalCursor = page.nextCursor || undefined;
  } while (journalCursor);

  do {
    const page = await bookkeepingService.inventoryHistoricalAccountParity(tenantId, accountCursor, 100);
    for (const item of page.items) {
      console.log(JSON.stringify({ kind: 'accountParity', tenantId, ...item }));
      if (item.status !== 'MATCHED') mismatchedAccounts += 1;
      for (const reason of item.reasons) reasonCounts[reason] = (reasonCounts[reason] || 0) + 1;
    }
    accountCursor = page.nextCursor || undefined;
  } while (accountCursor);

  do {
    const page = await bookkeepingService.inventoryHistoricalOpenings(tenantId, openingCursor, 100);
    for (const item of page.items) {
      console.log(JSON.stringify({ kind: 'historicalOpening', tenantId, ...item }));
      if (item.status !== 'DATED') undatedOpenings += 1;
    }
    openingCursor = page.nextCursor || undefined;
  } while (openingCursor);

  let balanceSheet: Record<string, unknown>;
  try {
    const sheet = await bookkeepingService.balanceSheet(tenantId);
    balanceSheet = {
      currency: sheet.currency,
      assets: sheet.asset.total,
      liabilities: sheet.liability.total,
      equity: sheet.equity.total,
      difference: sheet.difference,
      isBalanced: sheet.isBalanced,
    };
  } catch (error) {
    balanceSheet = { error: error instanceof Error ? error.message : 'Balance sheet could not be calculated' };
  }

  const readyForAccountantReview = unresolvedTransactions === 0 && invalidLinkedTransactions === 0
    && invalidPostedJournals === 0 && mismatchedAccounts === 0 && undatedOpenings === 0
    && balanceSheet.isBalanced === true;
  console.log(JSON.stringify({
    kind: 'summary', tenantId, readOnly: true, statusCounts, reasonCounts,
    unresolvedTransactions, invalidLinkedTransactions, invalidPostedJournals,
    mismatchedAccounts, undatedOpenings, balanceSheet, readyForAccountantReview,
    warning: 'A balanced report alone does not prove historical source completeness or correct opening dates.',
  }));
  if (!readyForAccountantReview) process.exitCode = 2;
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : 'Historical ledger audit failed');
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
