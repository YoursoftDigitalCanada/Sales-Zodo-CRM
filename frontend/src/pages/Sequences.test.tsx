// @vitest-environment jsdom
import { act } from "react-dom/test-utils";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import SequencesPage from "./Sequences";

const { getSequences } = vi.hoisted(() => ({ getSequences: vi.fn() }));
vi.mock("@/features/engagement/services/engagement-service", () => ({ getSequences }));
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
});
