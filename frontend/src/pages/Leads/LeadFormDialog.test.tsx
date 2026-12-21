// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LeadFormDialog } from "./AllLeads";

vi.mock("@/lib/axios", () => ({
  default: { get: vi.fn().mockResolvedValue({ data: { data: [] } }), post: vi.fn() },
}));
vi.mock("@/features/users", () => ({ getEmployees: vi.fn().mockResolvedValue([]) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));
vi.mock("@/hooks/useIsMobile", () => ({ useIsMobile: () => ({ isMobile: false, isTablet: false }) }));
const { confirmDialog } = vi.hoisted(() => ({ confirmDialog: vi.fn() }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));

function typeInto(el: HTMLInputElement, value: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

const buttonByText = (text: string) =>
  [...document.body.querySelectorAll("button")].find((b) => b.textContent?.trim() === text) as HTMLButtonElement | undefined;

const existingLead = {
  id: "lead-1",
  firstName: "Jane",
  middleName: "Q",
  lastName: "Doe",
  email: "jane@example.com",
  phone: "416-555-0100",
  mobileNo: "416-555-0100",
  companyName: "Acme",
  status: "NEW",
  temperature: "WARM",
  source: "website",
  potentialValue: 0,
  tags: [],
} as never;

describe("LeadFormDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onClose = vi.fn();
  const onSubmit = vi.fn().mockResolvedValue(true);

  const render = async (lead: unknown) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter>
            <LeadFormDialog isOpen onClose={onClose} lead={lead as never} onSubmit={onSubmit} />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  };

  beforeEach(() => {
    confirmDialog.mockReset();
    onClose.mockReset();
    onSubmit.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("closes an untouched Add Lead dialog without asking to discard (UX-037)", async () => {
    await render(null);
    await act(async () => buttonByText("Cancel")!.click());
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes an untouched Edit lead dialog without asking to discard (UX-037)", async () => {
    await render(existingLead);
    await act(async () => buttonByText("Cancel")!.click());
    expect(confirmDialog).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("still asks before discarding typed changes (UX-037)", async () => {
    confirmDialog.mockResolvedValue(false);
    await render(null);
    const firstName = document.body.querySelector<HTMLInputElement>('input[placeholder="John"]')
      ?? [...document.body.querySelectorAll<HTMLInputElement>("input")].find((i) => /first/i.test(i.placeholder));
    expect(firstName).toBeTruthy();
    await act(async () => typeInto(firstName!, "Sam"));
    await act(async () => buttonByText("Cancel")!.click());
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it("has one submit button so Enter submits the form (UX-150)", async () => {
    await render(existingLead);
    const form = document.body.querySelector("form")!;
    const submits = form.querySelectorAll('button[type="submit"]');
    expect(submits).toHaveLength(1);
    expect(submits[0].textContent).toContain("Continue");
    // Submitting (what Enter in a field does) on the first tab moves on to the next tab.
    await act(async () => form.requestSubmit());
    expect(buttonByText("Previous")).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
