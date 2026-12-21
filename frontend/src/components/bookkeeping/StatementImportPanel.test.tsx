// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StatementImportPanel, isStatementMoneyOut, money, statementCsvError } from "./StatementImportPanel";
import { getWorkspaceCurrency } from "@/lib/workspace-currency";

const { getImportSessions, getImportSession, getRawImportTransactions } = vi.hoisted(() => ({
  getImportSessions: vi.fn(),
  getImportSession: vi.fn(),
  getRawImportTransactions: vi.fn(),
}));

vi.mock("@/features/bookkeeping", () => ({
  getImportSessions,
  getImportSession,
  getRawImportTransactions,
  createImportSession: vi.fn(),
  downloadStatementExport: vi.fn(),
  finalizeImportSession: vi.fn(),
  processImportSession: vi.fn(),
  updateRawImportTransaction: vi.fn(),
  uploadStatementCsv: vi.fn(),
}));

describe("statement import workspace", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    getImportSessions.mockReset().mockResolvedValue({ data: [
      { id: "bank-session", name: "Bank statement - bank.csv" },
      { id: "card-session", name: "Credit card statement - card.csv" },
    ] });
    getImportSession.mockReset().mockImplementation(async (id: string) => ({
      id, status: id === "card-session" ? "FINALIZED" : "REVIEW",
    }));
    getRawImportTransactions.mockReset().mockImplementation(async (id: string) => ({ data: [{
      id: `${id}-row`,
      status: id === "card-session" ? "FINALIZED" : "CATEGORIZED",
      duplicateScore: 0,
      normalizedData: { date: "2026-09-28", description: "QA charge", amount: 42.5, currency: "CAD", type: "DEBIT" },
    }] }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("selects a session belonging to the active tab and blocks reposting a finalized card statement", async () => {
    const props = {
      accounts: [], categories: [], vendors: [], onPosted: vi.fn(),
    };
    await act(async () => root.render(<StatementImportPanel {...props} mode="BANK" />));
    expect(getImportSession).toHaveBeenLastCalledWith("bank-session");
    expect(container.textContent).toContain("Bank statement - bank.csv");

    await act(async () => root.render(<StatementImportPanel {...props} mode="CREDIT_CARD" />));
    expect(getImportSession).toHaveBeenLastCalledWith("card-session");
    expect(container.textContent).toContain("Credit card statement - card.csv");
    const postButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Post ready transactions"));
    expect(postButton?.disabled).toBe(true);
  });

  it("formats rows with blank or non-ISO currencies instead of crashing", () => {
    // Blank or non-ISO codes fall back to the workspace currency (Settings > General).
    expect(money(12, "")).toBe(money(12, getWorkspaceCurrency()));
    expect(money(12, "$")).toBe(money(12, getWorkspaceCurrency()));
    expect(money(12, "usd")).toContain("12.00");
  });

  it("rejects non-CSV, empty and oversized statement files before upload", () => {
    expect(statementCsvError(new File(["a,b"], "statement.pdf", { type: "application/pdf" }))).toMatch(/\.csv/);
    expect(statementCsvError(new File([], "statement.csv", { type: "text/csv" }))).toMatch(/empty/);
    const big = new File(["x"], "big.csv", { type: "text/csv" });
    Object.defineProperty(big, "size", { value: 6 * 1024 * 1024 });
    expect(statementCsvError(big)).toMatch(/5 MB/);
    expect(statementCsvError(new File(["a,b"], "ok.csv", { type: "text/csv" }))).toBeNull();
  });

  it("shows outgoing transfers as money out", () => {
    expect(isStatementMoneyOut("TRANSFER", "DEBIT")).toBe(true);
    expect(isStatementMoneyOut("TRANSFER", "CREDIT")).toBe(false);
    expect(isStatementMoneyOut("EXPENSE", "CREDIT")).toBe(true);
    expect(isStatementMoneyOut("INCOME", "CREDIT")).toBe(false);
  });

  it("asks for confirmation before posting ready rows", async () => {
    await act(async () => root.render(<StatementImportPanel accounts={[]} categories={[]} vendors={[]} onPosted={vi.fn()} mode="BANK" />));
    const postButton = [...container.querySelectorAll("button")]
      .find((button) => button.textContent?.includes("Post ready transactions"));
    expect(postButton?.disabled).toBe(false);
    await act(async () => postButton?.click());
    expect(document.body.textContent).toContain("Post 1 transaction to the ledger?");
  });
});
