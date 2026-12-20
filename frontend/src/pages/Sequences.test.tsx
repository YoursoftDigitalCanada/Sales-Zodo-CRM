// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import SequencesPage from "./Sequences";

const { getSequences, updateSequence, confirmDialog } = vi.hoisted(() => ({ getSequences: vi.fn(), updateSequence: vi.fn(), confirmDialog: vi.fn() }));
vi.mock("@/features/engagement/services/engagement-service", () => ({ getSequences, updateSequence }));
vi.mock("@/components/ui/confirm-dialog", () => ({ confirmDialog }));
vi.mock("@/components/ui/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useSearchParams: () => [new URLSearchParams(), vi.fn()],
}));
vi.mock("@/components/crm/WorkspaceUi", () => ({
  WorkspaceHero: ({ title, accent }: { title: string; accent: string }) => <h1>{title} {accent}</h1>,
  WorkspaceMetric: () => null,
}));

describe("Sequences page", () => {
  it("renders the empty workspace without an enrollment or deep-link target", async () => {
    getSequences.mockResolvedValue([]);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      await act(async () => root.render(<QueryClientProvider client={client}><SequencesPage /></QueryClientProvider>));
      // The template page head joins title words with a non-breaking space.
      expect(container.textContent?.replace(/\u00a0/g, " ")).toContain("Sales Sequences");
      await vi.waitFor(() => expect(container.textContent).toContain("Create a sequence to automate your sales follow-up."));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.clear();
    }
  });

  it("asks before pausing a sequence, because pausing cancels open follow-up tasks", async () => {
    getSequences.mockResolvedValue([{ id: "seq-1", sequenceName: "Lead chase", status: "ACTIVE", targetType: "Lead", steps: [{ type: "task", title: "Call", delayDays: 0 }] }]);
    updateSequence.mockResolvedValue({});
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    try {
      await act(async () => root.render(<QueryClientProvider client={client}><SequencesPage /></QueryClientProvider>));
      const toggle = await vi.waitFor(() => {
        const el = container.querySelector<HTMLButtonElement>('[aria-label="Pause Lead chase"]');
        expect(el).not.toBeNull();
        return el!;
      });

      confirmDialog.mockResolvedValueOnce(false);
      await act(async () => toggle.click());
      expect(confirmDialog).toHaveBeenCalledTimes(1);
      expect(updateSequence).not.toHaveBeenCalled();

      confirmDialog.mockResolvedValueOnce(true);
      await act(async () => toggle.click());
      await vi.waitFor(() => expect(updateSequence).toHaveBeenCalledWith("seq-1", { status: "PAUSED" }));
    } finally {
      await act(async () => root.unmount());
      container.remove();
      client.clear();
    }
  });
});
