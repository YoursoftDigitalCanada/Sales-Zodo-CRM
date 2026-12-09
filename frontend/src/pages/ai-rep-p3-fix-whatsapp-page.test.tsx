// @vitest-environment jsdom
// Fix round 1 (M6): the WhatsApp page states only what is true; the client-record button explains itself to keyboard
// and touch; the lead page uses the server's number choice.
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ messagingSummary: vi.fn(), saveMessagingConnection: vi.fn(), removeMessagingConnection: vi.fn(), testMessagingConnection: vi.fn(), templates: vi.fn(), sendTestMessage: vi.fn(), leadMessaging: vi.fn(), conversation: vi.fn() }));
vi.mock("@/features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("../features/ai-rep/services/ai-rep-service", () => ({ aiRepApi: api }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog: vi.fn() }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true, usePermissionSnapshot: () => ({ isOwnerOrAdmin: true, permissions: [] }) }));

import WhatsAppIntegrationPage from "./integrations/WhatsAppIntegrationPage";
import { WhatsAppActionButton } from "@/features/whatsapp/components/WhatsAppActionButton";
import { leadMessagingNumber } from "@/features/whatsapp/whatsapp-store";
import { TooltipProvider } from "@/components/ui/tooltip";

let root: Root; let container: HTMLDivElement;
const flush = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); }); };
async function render(ui: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  await act(async () => root.render(<QueryClientProvider client={client}><MemoryRouter><TooltipProvider>{ui}</TooltipProvider></MemoryRouter></QueryClientProvider>));
  await flush();
}
const text = () => document.body.textContent ?? "";

beforeEach(() => {
  Object.values(api).forEach((fn) => fn.mockReset());
  localStorage.clear();
  api.messagingSummary.mockResolvedValue({ connected: true, smsFrom: "+14165550001", whatsappFrom: "+14165550002", smsEnabled: true, whatsappEnabled: true, smsPaused: false, whatsappPaused: false, lastOkAt: null });
  api.templates.mockResolvedValue({ items: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); document.body.innerHTML = ""; });

describe("fix: the WhatsApp page claims only real features", () => {
  for (const plan of ["standard", "premium"]) {
    it(`${plan} plan: no team assignment, analytics or multiple numbers, and one number per account`, async () => {
      localStorage.setItem("tenant", JSON.stringify({ plan }));
      await render(<WhatsAppIntegrationPage />);
      expect(text()).not.toMatch(/team assignment|analytics|multiple numbers|more numbers|more capacity|full scale/i);
      expect(text()).not.toContain("Enabled");
      expect(text()).toContain("1/1");
      expect(text()).toContain("One number per account");
      expect(text()).not.toContain("Ready to connect");
    });
  }
  it("keeps its sections", async () => {
    await render(<WhatsAppIntegrationPage />);
    for (const heading of ["Choose your WhatsApp provider", "What this workspace can do", "Active WhatsApp numbers", "Lead and client actions", "CRM-ready message handling"]) expect(text()).toContain(heading);
  });
});

describe("fix: the client-record button explains why it is disabled, to keyboard and touch", () => {
  it("the wrapper takes focus; Enter, Space and a tap show the reason; Escape closes it; it is described by the note", async () => {
    await render(<WhatsAppActionButton contactName="Acme" phoneNumber="+14165550123" />);
    const wrapper = document.body.querySelector('[role="group"][tabindex="0"]') as HTMLElement;
    expect(wrapper).toBeTruthy();
    const note = document.getElementById(wrapper.getAttribute("aria-describedby")!)!;
    expect(note.hidden).toBe(true);
    expect(note.textContent).toContain("kept on the lead's page");
    await act(async () => { wrapper.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(note.hidden).toBe(false);
    await act(async () => { wrapper.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(note.hidden).toBe(true);
    await act(async () => { wrapper.click(); });
    expect(note.hidden).toBe(false);
    await act(async () => { wrapper.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true })); });
    expect(note.hidden).toBe(true);
    expect(wrapper.getAttribute("aria-label")).toContain("kept on the lead's page");
  });
});

describe("fix: the number the lead page offers", () => {
  it("is the mobile number first, as on the server, else the phone", () => {
    expect(leadMessagingNumber({ mobileNo: "+14165550111", phone: "+14165550222" })).toBe("+14165550111");
    expect(leadMessagingNumber({ mobileNo: "  ", phone: "+14165550222" })).toBe("+14165550222");
    expect(leadMessagingNumber({ mobileNo: null, phone: null })).toBeNull();
  });
});
