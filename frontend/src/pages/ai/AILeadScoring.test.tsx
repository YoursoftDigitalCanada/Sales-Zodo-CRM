// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AILeadScoringPage from "./AILeadScoring";

const api = vi.hoisted(() => ({ scoreLead: vi.fn(), getLeads: vi.fn(), getLeadById: vi.fn() }));

vi.mock("@/features/sales-ai", () => ({ scoreLead: api.scoreLead }));
vi.mock("@/features/leads/services/leads-service", () => ({ getLeads: api.getLeads, getLeadById: api.getLeadById }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true, useHasPermission: () => true }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/features/sales-ai/components/AiRecordPicker", () => ({ AiRecordPicker: () => null }));
vi.mock("@/pages/workspace-tpl/parts", () => ({
  Icon: () => null,
  TplAlert: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  TplHead: () => null,
  TplPage: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

// Flush until the check passes, so slower CI machines don't race the async UI.
async function flushUntil(check: () => boolean, attempts = 100) {
  for (let i = 0; i < attempts && !check(); i += 1) await flush();
}

function button(container: HTMLElement, text: RegExp) {
  return Array.from(container.querySelectorAll("button")).find((b) => text.test(b.textContent || "")) as HTMLButtonElement | undefined;
}

describe("AI lead scoring: Apply Score to Lead (UX-611)", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.clearAllMocks();
    api.getLeads.mockResolvedValue([{ id: "lead-1", firstName: "Ada", lastName: "Lee" }]);
    api.getLeadById.mockResolvedValue({ id: "lead-1", firstName: "Ada", lastName: "Lee" });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("keeps the result on screen and shows Applying... while the apply request runs", async () => {
    const result = { score: 72, scoreMax: 100, temperature: "WARM", reasons: ["Opened the proposal"], recommendedNextAction: "Call this week", scoringMethod: "rules" };
    let finishApply: (value: unknown) => void = () => {};
    api.scoreLead.mockImplementation(({ confirmUpdate }: { confirmUpdate: boolean }) =>
      confirmUpdate ? new Promise((resolve) => { finishApply = resolve; }) : Promise.resolve(result));

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/ai/lead-scoring?leadId=lead-1"]}>
            <AILeadScoringPage />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushUntil(() => Boolean(button(container, /Score Lead/)) && !button(container, /Score Lead/)!.disabled);

    act(() => button(container, /Score Lead/)!.click());
    await flushUntil(() => (container.textContent || "").includes("Opened the proposal"));
    expect(container.textContent).toContain("Opened the proposal");

    act(() => button(container, /Apply Score to Lead/)!.click());
    await flushUntil(() => Boolean(button(container, /Applying\.\.\./)));
    expect(api.scoreLead).toHaveBeenLastCalledWith({ leadId: "lead-1", confirmUpdate: true });
    expect(button(container, /Applying\.\.\./)).toBeTruthy();
    expect(button(container, /Applying\.\.\./)!.disabled).toBe(true);
    expect(container.textContent).toContain("Opened the proposal");
    expect(button(container, /Re-score Lead/)).toBeTruthy();

    await act(async () => {
      finishApply(result);
    });
    await flushUntil(() => Boolean(button(container, /Score applied/)));
    expect(button(container, /Score applied/)).toBeTruthy();
    expect(container.textContent).toContain("Score applied to lead.");
    expect(container.textContent).toContain("Opened the proposal");
  });
});
