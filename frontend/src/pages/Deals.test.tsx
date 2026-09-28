// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DealDetailDialog, DealModal } from "./Deals";
import { loadAllDeals } from "./deal-list";

const { createDeal, getDealById, getDealMeetings, getDeals, getQuotes, toast } = vi.hoisted(() => ({
  createDeal: vi.fn(), getDealById: vi.fn(), getDealMeetings: vi.fn(), getDeals: vi.fn(), getQuotes: vi.fn(), toast: vi.fn(),
}));
vi.mock("@/features/projects/services/projects-service", () => ({ createDeal, getDealById, getDeals }));
vi.mock("./deal-meetings", () => ({ getDealMeetings }));
vi.mock("@/features/quotes/services/quotes-service", () => ({ getQuotes }));
vi.mock("@/components/ActivityTimeline", () => ({ ActivityTimeline: () => null }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast }) }));

const permissions = {
  updateDeal: false,
  viewMeetings: false,
  viewEmails: false,
  viewInvoices: false,
  viewSubscriptions: false,
  sendEmail: false,
  logCall: false,
  createProposal: false,
  viewProposal: false,
  createContract: false,
  createInvoice: false,
  uploadDocument: false,
  startSequence: false,
  viewSalesAssistant: false,
  viewDealInsights: false,
  viewEmailGenerator: false,
};
const deal = { id: "deal-1", name: "Sales opportunity", dealStatus: "Qualification" };

describe("deal detail states", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    getDealById.mockReset();
    getDealMeetings.mockReset();
    getDeals.mockReset();
    getQuotes.mockReset();
    createDeal.mockReset();
    toast.mockReset();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  const renderDetail = async (permissionOverrides: Partial<typeof permissions> = {}) => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <DealDetailDialog
          deal={deal}
          open
          onOpenChange={vi.fn()}
          onEdit={vi.fn()}
          onStageAction={vi.fn()}
          onCreateTask={vi.fn()}
          permissions={{ ...permissions, ...permissionOverrides }}
        />
      </QueryClientProvider>,
    ));
  };

  it("shows a retryable error rather than empty related records when deal detail fails", async () => {
    getDealById.mockRejectedValue(new Error("Unavailable"));
    await renderDetail({ viewMeetings: true });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Deal details could not be loaded"));
    expect(document.body.textContent).toContain("Retry");
    expect(document.body.textContent).not.toContain("No meetings linked");
  });

  it("does not request or expose meetings without Meetings view permission", async () => {
    getDealById.mockResolvedValue(deal);
    await renderDetail();

    await vi.waitFor(() => expect(document.body.textContent).toContain("Sales opportunity"));
    expect(getDealMeetings).not.toHaveBeenCalled();
    expect([...document.body.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).not.toContain("Meetings");
    expect(document.body.textContent).not.toContain("No meetings linked");
  });

  it("does not expose email, proposal, or billing data without their view permissions", async () => {
    getDealById.mockResolvedValue({
      ...deal,
      emails: [{ id: "email-1", subject: "Private email" }],
      invoices: [{ id: "invoice-1", invoiceNumber: "INV-SECRET" }],
      customerSubscriptions: [{ id: "sub-1", planName: "Private subscription" }],
    });
    await renderDetail();

    await vi.waitFor(() => expect(document.body.textContent).toContain("Sales opportunity"));
    const tabs = [...document.body.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent);
    expect(tabs).not.toContain("Emails");
    expect(tabs).not.toContain("Proposal");
    expect(tabs).not.toContain("Billing");
    expect(document.body.textContent).not.toContain("Private email");
    expect(document.body.textContent).not.toContain("INV-SECRET");
    expect(document.body.textContent).not.toContain("Private subscription");
    expect(getQuotes).not.toHaveBeenCalled();
  });

  it("shows CRM follow-up tasks linked to a Deal", async () => {
    getDealById.mockResolvedValue({
      ...deal,
      tasks: [{ id: "task-1", title: "Prepare demo", status: "TODO", dueDate: "2026-09-30T10:00:00.000Z" }],
      projectTasks: [],
    });
    await renderDetail();
    await vi.waitFor(() => expect(document.body.textContent).toContain("Sales opportunity"));
    const tasksTab = [...document.body.querySelectorAll('[role="tab"]')].find((tab) => tab.textContent === "Tasks");
    expect(tasksTab).toBeDefined();
    await act(async () => {
      tasksTab!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, ctrlKey: false }));
    });
    expect(document.body.textContent).toContain("Prepare demo");
    expect(document.body.textContent).not.toContain("No tasks yet");
  });

  it("labels mailbox navigation accurately when sending is allowed without inbox view", async () => {
    getDealById.mockResolvedValue(deal);
    await renderDetail({ sendEmail: true });

    await vi.waitFor(() => expect(document.body.textContent).toContain("Open Mail"));
    expect(document.body.textContent).not.toContain("Send Email");
    expect([...document.body.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent)).not.toContain("Emails");
  });

  it("loads every deals page before calculating pipeline totals", async () => {
    const firstPage = Array.from({ length: 200 }, (_, index) => ({ id: `deal-${index}`, name: `Deal ${index}` }));
    getDeals.mockResolvedValueOnce(firstPage).mockResolvedValueOnce([{ id: "deal-200", name: "Deal 200" }]);

    const result = await loadAllDeals();

    expect(result).toHaveLength(201);
    expect(getDeals).toHaveBeenNthCalledWith(1, { page: 1, limit: 200, sortBy: "updatedAt", sortOrder: "desc" });
    expect(getDeals).toHaveBeenNthCalledWith(2, { page: 2, limit: 200, sortBy: "updatedAt", sortOrder: "desc" });
  });

  const renderModal = async (email: string) => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const onOpenChange = vi.fn();
    await act(async () => root.render(
      <QueryClientProvider client={client}>
        <DealModal
          open
          onOpenChange={onOpenChange}
          initialDeal={{ id: "", name: "Sales opportunity", organization: "Legacy account label", clientId: "account-1", email }}
          owners={[]}
          clients={[{ id: "account-1", name: "Northstar" }]}
          leads={[]}
          sources={[]}
          canCreate
          canUpdate
        />
      </QueryClientProvider>,
    ));
    const save = [...document.body.querySelectorAll("button")].find((button) => button.textContent === "Save Deal");
    expect(save).toBeDefined();
    await act(async () => save!.click());
    return onOpenChange;
  };

  it("does not submit a new deal without a valid contact email", async () => {
    await renderModal("not-an-email");
    expect(createDeal).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Valid contact email required" }));
  });

  it("submits a new deal with the verified account and valid contact email", async () => {
    createDeal.mockResolvedValue({ id: "new-deal" });
    const onOpenChange = await renderModal("avery@example.com");
    await vi.waitFor(() => expect(createDeal).toHaveBeenCalledWith(expect.objectContaining({
      name: "Sales opportunity",
      clientId: "account-1",
      email: "avery@example.com",
    })));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
