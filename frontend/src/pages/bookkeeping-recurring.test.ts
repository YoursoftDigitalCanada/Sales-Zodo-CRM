import { describe, expect, it } from "vitest";
import { recurringAssetAccounts, recurringCategories, recurringPostingCurrency } from "./bookkeeping-recurring";

const accounts = [
  { id: "cash", name: "Bank", type: "ASSET", currency: "CAD", isActive: true },
  { id: "usd", name: "US Bank", type: "ASSET", currency: "USD", isActive: true },
  { id: "sales", name: "Revenue", type: "INCOME", currency: "CAD", isActive: true },
  { id: "expense", name: "Office Expense", type: "EXPENSE", currency: "CAD", isActive: true },
  { id: "inactive", name: "Old Bank", type: "ASSET", currency: "CAD", isActive: false },
];
const categories = [
  { id: "services", name: "Services", type: "INCOME", accountId: "sales", isActive: true },
  { id: "office", name: "Office", type: "EXPENSE", accountId: "expense", isActive: true },
  { id: "unmapped", name: "Unmapped", type: "EXPENSE", accountId: null, isActive: true },
];

describe("recurring bookkeeping posting choices", () => {
  it("offers only active asset accounts and compatible mapped categories", () => {
    expect(recurringAssetAccounts(accounts).map((account) => account.id)).toEqual(["cash", "usd"]);
    expect(recurringCategories(categories, accounts, "INCOME", "cash").map((category) => category.id)).toEqual(["services"]);
    expect(recurringCategories(categories, accounts, "EXPENSE", "usd")).toEqual([]);
  });

  it("uses the selected account currency and rejects unbalanced selections", () => {
    const data = { name: "Monthly service", type: "INCOME", amount: "100", frequency: "MONTHLY", accountId: "cash", categoryId: "services" };
    expect(recurringPostingCurrency(data, accounts, categories)).toBe("CAD");
    expect(() => recurringPostingCurrency({ ...data, categoryId: "unmapped" }, accounts, categories)).toThrow("mapped category");
    expect(() => recurringPostingCurrency({ ...data, accountId: "usd" }, accounts, categories)).toThrow("mapped category");
  });
});
