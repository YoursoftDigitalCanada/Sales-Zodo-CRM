import type { BookkeepingRecord } from "@/features/bookkeeping";

const currency = (value: unknown) => String(value || "CAD").toUpperCase();

export function recurringAssetAccounts(accounts: BookkeepingRecord[]) {
  return accounts.filter((account) => account.type === "ASSET" && account.isActive !== false);
}

export function recurringCategories(categories: BookkeepingRecord[], accounts: BookkeepingRecord[], type: string, accountId: string) {
  const cashAccount = recurringAssetAccounts(accounts).find((account) => account.id === accountId);
  if (!cashAccount || !["INCOME", "EXPENSE"].includes(type)) return [];
  return categories.filter((category) => {
    if (category.type !== type || category.isActive === false || !category.accountId) return false;
    const postingAccount = accounts.find((account) => account.id === category.accountId);
    return postingAccount?.type === type && postingAccount.isActive !== false
      && currency(postingAccount.currency) === currency(cashAccount.currency);
  });
}

export function recurringPostingCurrency(data: BookkeepingRecord, accounts: BookkeepingRecord[], categories: BookkeepingRecord[]) {
  if (typeof data.name !== "string" || !data.name.trim()
    || !["INCOME", "EXPENSE"].includes(data.type)
    || !Number.isFinite(Number(data.amount)) || Number(data.amount) <= 0
    || !["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"].includes(data.frequency)) {
    throw new Error("Enter a name, type, positive amount, and frequency.");
  }
  const account = recurringAssetAccounts(accounts).find((entry) => entry.id === data.accountId);
  const category = recurringCategories(categories, accounts, data.type, data.accountId)
    .find((entry) => entry.id === data.categoryId);
  if (!account || !category) throw new Error("Select an active asset account and a mapped category for this rule.");
  return currency(account.currency);
}
