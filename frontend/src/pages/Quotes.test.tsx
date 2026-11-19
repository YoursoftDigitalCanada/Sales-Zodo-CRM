// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import QuotesPage from "./Quotes";

const { getQuotes, navigate, toast } = vi.hoisted(() => ({
  getQuotes: vi.fn(), navigate: vi.fn(), toast: vi.fn(),
}));
const searchParams = new URLSearchParams("quoteId=quote-1");

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => navigate,
  useSearchParams: () => [searchParams, vi.fn()],
}));
vi.mock("@/features/quotes", () => ({ getQuotes }));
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
});
