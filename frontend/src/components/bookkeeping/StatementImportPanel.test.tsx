// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StatementImportPanel } from "./StatementImportPanel";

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
});
