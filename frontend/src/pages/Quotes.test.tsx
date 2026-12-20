// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuotesPage from "./Quotes";

const { getQuotes, sendQuoteEmail, navigate, toast } = vi.hoisted(() => ({
  getQuotes: vi.fn(), sendQuoteEmail: vi.fn(), navigate: vi.fn(), toast: vi.fn(),
}));
let searchParams = new URLSearchParams("quoteId=quote-1");

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
  useSearchParams: () => [searchParams, vi.fn()],
}));
vi.mock("@/features/quotes", () => ({ getQuotes, sendQuoteEmail }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));
vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => ({ isMobile: false }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));

describe("proposal detail quick actions", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    navigate.mockReset();
    toast.mockReset();
    sendQuoteEmail.mockReset();
    searchParams = new URLSearchParams("quoteId=quote-1");
    getQuotes.mockReset().mockResolvedValue({
      data: [{
        id: "quote-1", proposalId: "mirror-2", quoteNumber: "PRO-001",
        title: "Services proposal", status: "SIGNED", linkedProjectId: "deal-3",
        client: { id: "client-4", clientName: "Acme" }, items: [],
        subtotal: 125, taxAmount: 0, discountAmount: 0, total: 125,
        validUntil: "2026-10-31", createdAt: "2026-09-29", updatedAt: "2026-09-29",
      }],
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("passes the quote ID, not the proposal mirror ID, to Contract and Invoice", async () => {
    await act(async () => root.render(<QuotesPage />));
    await vi.waitFor(() => expect(document.body.textContent).toContain("Create Contract"));

    const action = (label: string) => [...document.body.querySelectorAll("button")]
      .find((button) => button.textContent?.includes(label));
    await act(async () => action("Create Contract")!.click());
    await act(async () => action("Create Invoice")!.click());

    expect(navigate).toHaveBeenCalledTimes(2);
    const contractUrl = new URL(navigate.mock.calls[0][0], "https://crm.test");
    const invoiceUrl = new URL(navigate.mock.calls[1][0], "https://crm.test");
    expect(contractUrl.pathname).toBe("/contracts/new");
    expect(contractUrl.searchParams.get("dealId")).toBe("deal-3");
    expect(contractUrl.searchParams.get("quoteId")).toBe("quote-1");
    expect(contractUrl.searchParams.has("create")).toBe(false);
    expect(contractUrl.searchParams.has("proposalId")).toBe(false);
    expect(invoiceUrl.pathname).toBe("/invoice/create");
    expect(invoiceUrl.searchParams.get("dealId")).toBe("deal-3");
    expect(invoiceUrl.searchParams.get("quoteId")).toBe("quote-1");
    expect(invoiceUrl.searchParams.has("proposalId")).toBe(false);
  });

  const draftQuote = (id: string, extra: Record<string, unknown> = {}) => ({
    id, quoteNumber: `PRO-${id}`, title: "Draft proposal", status: "DRAFT", linkedProjectId: null,
    client: { id: "client-4", clientName: "Acme" }, contact: { id: "contact-1", email: "buyer@example.com" }, items: [],
    subtotal: 100, taxAmount: 0, discountAmount: 0, total: 100, currency: "CAD",
    validUntil: "2099-10-31", createdAt: "2026-09-29", updatedAt: "2026-09-29", ...extra,
  });

  it("confirms before emailing a signature request and sends it only once", async () => {
    searchParams = new URLSearchParams("");
    getQuotes.mockResolvedValue({ data: [draftQuote("1")], meta: { page: 1, limit: 200, total: 1, totalPages: 1 } });
    let finish: () => void = () => {};
    sendQuoteEmail.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    await act(async () => root.render(<QuotesPage />));
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-1"));
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Send PRO-1 for signature"]')!.click());
    expect(sendQuoteEmail).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("buyer@example.com");
    const send = () => [...document.body.querySelectorAll("button")].find((button) => button.textContent === "Send");
    await act(async () => send()!.click());
    expect(sendQuoteEmail).toHaveBeenCalledTimes(1);
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Send PRO-1 for signature"]')!.click());
    expect(send()).toBeUndefined();
    await act(async () => { finish(); });
    expect(sendQuoteEmail).toHaveBeenCalledTimes(1);
  });

  it("loads every page of proposals and shows each proposal in its own currency", async () => {
    searchParams = new URLSearchParams("");
    getQuotes
      .mockResolvedValueOnce({ data: [draftQuote("1", { total: 250, currency: "USD" })], meta: { page: 1, limit: 200, total: 2, totalPages: 2 } })
      .mockResolvedValueOnce({ data: [draftQuote("2")], meta: { page: 2, limit: 200, total: 2, totalPages: 2 } });
    await act(async () => root.render(<QuotesPage />));
    await vi.waitFor(() => expect(document.body.textContent).toContain("PRO-2"));
    expect(getQuotes).toHaveBeenCalledWith({ limit: 200, page: 2 });
    expect(document.body.textContent).toContain("US$250");
  });
});
