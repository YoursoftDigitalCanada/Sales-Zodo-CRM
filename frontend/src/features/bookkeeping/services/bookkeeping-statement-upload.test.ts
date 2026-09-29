import { beforeEach, describe, expect, it, vi } from "vitest";
import { uploadStatementCsv } from "./bookkeeping-service";

const { post } = vi.hoisted(() => ({ post: vi.fn() }));
vi.mock("@/lib/axios", () => ({ default: { post } }));

const file = { name: "statement.csv", text: async () => "Date,Description,Amount\n2026-09-29,Sale,10.00" } as File;

describe("statement upload confirmation", () => {
  beforeEach(() => {
    post.mockReset();
    post.mockResolvedValue({ data: { data: { id: "upload-1" } } });
  });

  it("sends the selected bank account and inflow direction", async () => {
    await uploadStatementCsv("session-1", file, "bank-1", { statementType: "BANK", bankInflowSide: "CREDIT" });

    expect(post).toHaveBeenCalledWith("/bookkeeping/import-sessions/session-1/upload", {
      fileContent: await file.text(),
      fileName: "statement.csv",
      accountId: "bank-1",
      statementType: "BANK",
      bankInflowSide: "CREDIT",
    });
  });

  it("sends the selected card account and purchase direction", async () => {
    await uploadStatementCsv("session-2", file, "card-1", { statementType: "CREDIT_CARD", cardPurchaseSide: "DEBIT" });

    expect(post).toHaveBeenCalledWith("/bookkeeping/import-sessions/session-2/upload", {
      fileContent: await file.text(),
      fileName: "statement.csv",
      accountId: "card-1",
      statementType: "CREDIT_CARD",
      cardPurchaseSide: "DEBIT",
    });
  });
});
