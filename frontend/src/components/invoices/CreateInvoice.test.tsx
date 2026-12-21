// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CreateInvoice from "./CreateInvoice";

const mocks = vi.hoisted(() => ({
  route: { search: "", invoiceId: undefined as string | undefined },
  permissions: { canUpdate: true },
  navigate: vi.fn(),
  toast: vi.fn(),
  createInvoice: vi.fn(),
  updateInvoice: vi.fn(),
  sendInvoice: vi.fn(),
  getInvoiceById: vi.fn(),
  getInvoiceCreationDefaults: vi.fn(),
  getProjectById: vi.fn(),
  getClients: vi.fn(),
  createClient: vi.fn(),
  getCompanyProfile: vi.fn(),
  getServices: vi.fn(),
  confirmDialog: vi.fn(),
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => mocks.navigate,
  useParams: () => ({ id: mocks.route.invoiceId }),
  useSearchParams: () => [new URLSearchParams(mocks.route.search)],
}));
vi.mock("@/hooks/usePermissionAccess", () => ({
  useCanPerformAction: () => mocks.permissions.canUpdate,
}));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog: mocks.confirmDialog }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock("@/services/invoiceService", () => ({
  createInvoice: mocks.createInvoice,
  updateInvoice: mocks.updateInvoice,
  sendInvoice: mocks.sendInvoice,
  getInvoiceById: mocks.getInvoiceById,
  getInvoiceCreationDefaults: mocks.getInvoiceCreationDefaults,
  downloadInvoicePdf: vi.fn(),
}));
vi.mock("@/features/projects/services/projects-service", () => ({ getProjectById: mocks.getProjectById }));
vi.mock("@/features/clients/services/clients-service", () => ({
  getClients: mocks.getClients,
  getAllClients: mocks.getClients,
  createClient: mocks.createClient,
}));
vi.mock("@/features/settings/services/settings-service", () => ({ getCompanyProfile: mocks.getCompanyProfile }));
vi.mock("@/features/services", () => ({ getServices: mocks.getServices }));
vi.mock("@/features/leads", () => ({ getLeadById: vi.fn() }));
vi.mock("@/features/settings/context/workspace-branding", () => ({
  useWorkspaceBranding: () => ({ branding: { companyName: "Test workspace" } }),
}));
vi.mock("@/components/address/AddressAutocompleteInput", () => ({
  default: ({ name, value, onValueChange, onBlur, disabled }: {
    name: string;
    value: string;
    onValueChange: (value: string) => void;
    onBlur: () => void;
    disabled?: boolean;
  }) => <input name={name} value={value} onChange={(event) => onValueChange(event.target.value)} onBlur={onBlur} disabled={disabled} />,
}));

const CLIENT_ID = "11111111-1111-4111-8111-111111111111";
const DEAL_ID = "22222222-2222-4222-8222-222222222222";
const SENT_ID = "33333333-3333-4333-8333-333333333333";
const DRAFT_ID = "44444444-4444-4444-8444-444444444444";
const NEW_ID = "55555555-5555-4555-8555-555555555555";
const QUOTE_ID = "66666666-6666-4666-8666-666666666666";

const project = {
  id: DEAL_ID,
  name: "Existing deal",
  client: { id: CLIENT_ID, clientName: "Acme Co", primaryEmail: "billing@acme.test", province: "ON" },
  invoices: [
    {
      id: SENT_ID,
      status: "SENT",
      invoiceNumber: "SENT-001",
      issueDate: "2026-09-25T00:00:00.000Z",
      dueDate: "2026-10-25T00:00:00.000Z",
      items: [{ itemName: "Sent work", quantity: 1, unitPrice: 100 }],
    },
    {
      id: DRAFT_ID,
      status: "DRAFT",
      invoiceNumber: "DRAFT-001",
      issueDate: "2026-09-24T00:00:00.000Z",
      dueDate: "2026-10-24T00:00:00.000Z",
      items: [{ itemName: "Draft work", quantity: 1, unitPrice: 80 }],
    },
  ],
};

// The full editor is heavy to render; keep slow CI machines from hitting the 5s default.
vi.setConfig({ testTimeout: 30000 });

describe("CreateInvoice write target", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
      clear: () => storage.clear(),
    });
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      unobserve() {}
      disconnect() {}
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-29T12:00:00.000Z"));
    mocks.route.search = "";
    mocks.route.invoiceId = undefined;
    mocks.permissions.canUpdate = true;
    for (const value of Object.values(mocks)) {
      if (vi.isMockFunction(value)) value.mockReset();
    }
    mocks.getProjectById.mockResolvedValue(project);
    mocks.getClients.mockResolvedValue([{ id: CLIENT_ID, clientName: "Acme Co", primaryEmail: "billing@acme.test" }]);
    mocks.getCompanyProfile.mockResolvedValue(null);
    mocks.getServices.mockResolvedValue([]);
    mocks.getInvoiceCreationDefaults.mockResolvedValue({
      invoicePrefix: "INV-", paymentTermsDays: 30, terms: null, currency: "CAD",
    });
    mocks.createInvoice.mockResolvedValue({ id: NEW_ID, status: "DRAFT" });
    mocks.updateInvoice.mockResolvedValue({ id: NEW_ID, status: "DRAFT" });
    mocks.sendInvoice.mockResolvedValue({ id: NEW_ID, status: "SENT" });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  const render = async () => {
    await act(async () => root.render(<MemoryRouter><CreateInvoice /></MemoryRouter>));
  };

  const setInput = async (name: string, value: string) => {
    const input = [...container.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].at(-1);
    expect(input, `missing input ${name}`).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const clickButton = async (label: string) => {
    const button = [...container.querySelectorAll("button")].find((item) => item.textContent?.trim() === label);
    expect(button, `missing button ${label}`).toBeDefined();
    await act(async () => button!.click());
  };

  it("creates a new Deal invoice without adopting either an existing SENT or DRAFT invoice", async () => {
    mocks.route.search = `?dealId=${DEAL_ID}`;
    await render();

    expect(container.textContent?.replace(/\u00a0/g, " ")).toContain("Create Deal Invoice");
    expect((container.querySelector('input[name="invoiceNumber"]') as HTMLInputElement).value).not.toBe("SENT-001");
    await setInput("items.0.name", "New work");
    await clickButton("Save Draft");

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({ projectId: DEAL_ID, items: [{ itemName: "New work" }] });
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
  });

  it("keeps an explicit quoteId on a new Deal invoice without adopting a Deal invoice", async () => {
    mocks.route.search = `?dealId=${DEAL_ID}&quoteId=${QUOTE_ID}`;
    await render();
    await setInput("items.0.name", "Quoted work");
    await clickButton("Save Draft");

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({ projectId: DEAL_ID, quoteId: QUOTE_ID });
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
  });

  it("shows the validation errors instead of silently ignoring Save when the client email is invalid", async () => {
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "not-an-email");
    await setInput("items.0.name", "New work");
    await clickButton("Save Draft");

    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({
      variant: "destructive",
      description: expect.stringContaining("Valid email required"),
    }));
    expect(container.textContent).toContain("Valid email required");
  });

  it("updates only a requested invoice ID found on the Deal", async () => {
    mocks.route.search = `?dealId=${DEAL_ID}&invoiceId=${DRAFT_ID}`;
    await render();
    await clickButton("Save Changes");

    expect(mocks.updateInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice.mock.calls[0][0]).toBe(DRAFT_ID);
    expect(mocks.createInvoice).not.toHaveBeenCalled();
    // The Deal review screen hides the schedule controls, so it must not overwrite the saved settings.
    expect(mocks.updateInvoice.mock.calls[0][1]).not.toHaveProperty("sendReminder");
    expect(mocks.updateInvoice.mock.calls[0][1]).not.toHaveProperty("isRecurring");
    expect(mocks.updateInvoice.mock.calls[0][1]).not.toHaveProperty("recurringFrequency");
  });

  it("does not fall back to another Deal invoice when the requested ID is absent", async () => {
    mocks.route.search = `?dealId=${DEAL_ID}&invoiceId=${NEW_ID}`;
    await render();

    expect(mocks.navigate).toHaveBeenCalledWith(`/deals?dealId=${DEAL_ID}`);
    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
  });

  it("blocks an explicit invoice edit for a create-only user", async () => {
    mocks.permissions.canUpdate = false;
    mocks.route.search = `?dealId=${DEAL_ID}&invoiceId=${DRAFT_ID}`;
    await render();

    const saveButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Save Changes");
    expect(saveButton?.disabled).toBe(true);
    await act(async () => saveButton!.click());
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
  });

  it("does not autosave or offer Send to an invoices.create-only user", async () => {
    mocks.permissions.canUpdate = false;
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await setInput("items.0.name", "New work");
    await act(async () => vi.advanceTimersByTimeAsync(3000));

    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
    const sendButton = [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Save & Send");
    expect(sendButton?.disabled).toBe(true);

    await clickButton("Save Draft");
    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
  });

  it("resumes only its own confirmed DRAFT for autosave updates", async () => {
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await act(async () => vi.advanceTimersByTimeAsync(2600));

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();

    await setInput("items.0.name", "Later work");
    await act(async () => vi.advanceTimersByTimeAsync(2600));

    expect(mocks.updateInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice.mock.calls[0][0]).toBe(NEW_ID);
    expect(mocks.updateInvoice.mock.calls[0][1]).toMatchObject({ status: "DRAFT" });
  });

  it("announces the autosaved draft and says on leave that it is kept, not discarded", async () => {
    mocks.confirmDialog.mockResolvedValue(false);
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await act(async () => vi.advanceTimersByTimeAsync(2600));

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Draft saved" }));
    expect(container.querySelector(".fin-autosave")?.textContent).toContain("Draft saved");

    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click());
    expect(mocks.confirmDialog).toHaveBeenCalledOnce();
    const message = mocks.confirmDialog.mock.calls[0][0] as string;
    expect(message).toContain("stays in your invoice list");
    expect(message).not.toContain("discard");
    expect(mocks.confirmDialog.mock.calls[0][1]).toMatchObject({ title: "Leave this invoice?", confirmLabel: "Leave page" });
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it("still warns that unsaved changes are discarded when nothing was autosaved", async () => {
    mocks.confirmDialog.mockResolvedValue(false);
    await render();
    await setInput("billedTo.businessName", "Brand New Ltd");
    await act(async () => vi.advanceTimersByTimeAsync(3000));

    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Back"]')!.click());
    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(mocks.confirmDialog).toHaveBeenCalledOnce();
    expect(mocks.confirmDialog.mock.calls[0][0]).toContain("discard");
  });

  it("opens a duplicate for review without creating anything until Save (UX-399)", async () => {
    mocks.route.search = `?duplicateOf=${SENT_ID}`;
    mocks.getInvoiceCreationDefaults.mockResolvedValue({
      invoicePrefix: "INV-", nextInvoiceNumber: "INV-00042", paymentTermsDays: 30, terms: null, currency: "CAD",
    });
    mocks.getInvoiceById.mockResolvedValue({
      id: SENT_ID,
      status: "SENT",
      invoiceNumber: "SENT-001",
      issueDate: "2026-09-01T00:00:00.000Z",
      dueDate: "2026-09-15T00:00:00.000Z",
      currency: "CAD",
      clientId: CLIENT_ID,
      client: { id: CLIENT_ID, clientName: "Acme Co", primaryEmail: "billing@acme.test", province: "ON" },
      clientBusinessName: "Acme Co",
      clientEmail: "billing@acme.test",
      items: [{ itemName: "Sent work", quantity: 2, unitPrice: 50 }],
      sendReminder: false,
      isRecurring: true,
      recurringFrequency: "monthly",
    });
    await render();
    await act(async () => vi.advanceTimersByTimeAsync(10));

    expect(mocks.getInvoiceById).toHaveBeenCalledWith(SENT_ID);
    expect(container.textContent?.replace(/\u00a0/g, " ")).toContain("Duplicate Invoice");
    expect((container.querySelector('input[name="invoiceNumber"]') as HTMLInputElement).value).toBe("INV-00042");
    expect([...container.querySelectorAll<HTMLInputElement>('input[name="items.0.name"]')].at(-1)?.value).toBe("Sent work");
    expect(container.querySelector('[role="checkbox"][aria-label="Send payment reminders"]')?.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector('[role="checkbox"][aria-label="Make this a recurring invoice"]')?.getAttribute("aria-checked")).toBe("false");
    expect(container.querySelector(".fin-autosave")).toBeNull();

    // Editing must not autosave a copy.
    await setInput("items.0.name", "Reviewed work");
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();

    await clickButton("Save Draft");
    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({
      invoiceNumber: "INV-00042",
      clientId: CLIENT_ID,
      sendReminder: false,
      isRecurring: false,
      items: [{ itemName: "Reviewed work", quantity: 2 }],
    });
    // Dated today with the source's 14-day payment window.
    expect(mocks.createInvoice.mock.calls[0][0].dueDate).toContain("2026-10-13");
  });

  it("does not PUT or create again after a non-draft create response", async () => {
    mocks.createInvoice.mockResolvedValue({ id: NEW_ID, status: "SENT" });
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await act(async () => vi.advanceTimersByTimeAsync(2600));

    await setInput("items.0.name", "Later work");
    await act(async () => vi.advanceTimersByTimeAsync(2600));

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice).not.toHaveBeenCalled();
  });

  const clickCheckbox = async (label: string) => {
    const checkbox = container.querySelector<HTMLButtonElement>(`[role="checkbox"][aria-label="${label}"]`);
    expect(checkbox, `missing checkbox ${label}`).not.toBeNull();
    await act(async () => checkbox!.click());
    return checkbox!;
  };

  it("sends reminders on and recurring off by default when saving a new invoice", async () => {
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await setInput("items.0.name", "New work");
    await clickButton("Save Draft");

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({
      sendReminder: true,
      isRecurring: false,
      recurringFrequency: null,
    });
  });

  it("saves the Payment Reminders and Recurring Invoice choices in the payload", async () => {
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await setInput("items.0.name", "New work");
    const reminders = await clickCheckbox("Send payment reminders");
    expect(reminders.getAttribute("aria-checked")).toBe("false");
    const recurring = await clickCheckbox("Make this a recurring invoice");
    expect(recurring.getAttribute("aria-checked")).toBe("true");
    expect(container.textContent).toContain("Frequency");
    await clickButton("Save Draft");

    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({
      sendReminder: false,
      isRecurring: true,
      recurringFrequency: "monthly",
    });
  });

  it("loads the saved reminder and recurring settings when editing an invoice", async () => {
    mocks.route.invoiceId = DRAFT_ID;
    mocks.getInvoiceById.mockResolvedValue({
      id: DRAFT_ID,
      status: "DRAFT",
      invoiceNumber: "DRAFT-001",
      issueDate: "2026-09-24T00:00:00.000Z",
      dueDate: "2026-10-24T00:00:00.000Z",
      currency: "CAD",
      clientId: CLIENT_ID,
      client: { id: CLIENT_ID, clientName: "Acme Co", primaryEmail: "billing@acme.test", province: "ON" },
      clientBusinessName: "Acme Co",
      clientEmail: "billing@acme.test",
      items: [{ itemName: "Draft work", quantity: 1, unitPrice: 80 }],
      sendReminder: false,
      isRecurring: true,
      recurringFrequency: "quarterly",
    });
    mocks.updateInvoice.mockResolvedValue({ id: DRAFT_ID, status: "DRAFT" });
    await render();

    const reminders = container.querySelector('[role="checkbox"][aria-label="Send payment reminders"]');
    const recurring = container.querySelector('[role="checkbox"][aria-label="Make this a recurring invoice"]');
    expect(reminders?.getAttribute("aria-checked")).toBe("false");
    expect(recurring?.getAttribute("aria-checked")).toBe("true");

    await clickButton("Save Changes");
    expect(mocks.updateInvoice).toHaveBeenCalledOnce();
    expect(mocks.updateInvoice.mock.calls[0][0]).toBe(DRAFT_ID);
    expect(mocks.updateInvoice.mock.calls[0][1]).toMatchObject({
      sendReminder: false,
      isRecurring: true,
      recurringFrequency: "quarterly",
    });
  });

  it("preselects the organization from ?clientId on a new invoice", async () => {
    mocks.route.search = `?clientId=${CLIENT_ID}`;
    await render();

    expect((container.querySelector('input[name="billedTo.businessName"]') as HTMLInputElement).value).toBe("Acme Co");
    expect((container.querySelector('input[name="billedTo.email"]') as HTMLInputElement).value).toBe("billing@acme.test");
    // A prefill alone must not autosave a draft.
    await act(async () => vi.advanceTimersByTimeAsync(3000));
    expect(mocks.createInvoice).not.toHaveBeenCalled();

    await setInput("items.0.name", "New work");
    await clickButton("Save Draft");
    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.createInvoice.mock.calls[0][0]).toMatchObject({ clientId: CLIENT_ID });
  });

  it("uses the server's next invoice number when available", async () => {
    mocks.getInvoiceCreationDefaults.mockResolvedValue({
      invoicePrefix: "INV-", nextInvoiceNumber: "INV-00042", paymentTermsDays: 30, terms: null, currency: "CAD",
    });
    await render();
    expect((container.querySelector('input[name="invoiceNumber"]') as HTMLInputElement).value).toBe("INV-00042");
  });

  it("does not autosave (or create an organization) for an organization that does not exist yet", async () => {
    await render();
    await setInput("billedTo.businessName", "Brand New Ltd");
    await setInput("billedTo.email", "ap@brandnew.test");
    await act(async () => vi.advanceTimersByTimeAsync(3000));

    expect(mocks.createClient).not.toHaveBeenCalled();
    expect(mocks.createInvoice).not.toHaveBeenCalled();
  });

  it("accepts fractional quantities and blocks a due date before the invoice date", async () => {
    await render();
    await setInput("billedTo.businessName", "Acme Co");
    await setInput("billedTo.email", "billing@acme.test");
    await setInput("items.0.name", "Consulting");
    await setInput("items.0.quantity", "2.5");
    await setInput("items.0.rate", "100");
    await setInput("invoiceDate", "2026-09-29");
    await setInput("dueDate", "2026-09-01");
    await clickButton("Save Draft");

    expect(mocks.createInvoice).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Due date cannot be before the invoice date");
    expect(container.textContent).not.toContain("Quantity must");

    await setInput("dueDate", "2026-10-29");
    await clickButton("Save Draft");
    expect(mocks.createInvoice).toHaveBeenCalledOnce();
    expect(mocks.createInvoice.mock.calls[0][0].items[0]).toMatchObject({ quantity: 2.5, lineTotal: 250 });
  });

  it("defaults the dates to the local day and adds payment-term days without drift", async () => {
    await render();
    expect((container.querySelector('input[name="invoiceDate"]') as HTMLInputElement).value).toBe("2026-09-29");
    expect((container.querySelector('input[name="dueDate"]') as HTMLInputElement).value).toBe("2026-10-29");
  });
});
