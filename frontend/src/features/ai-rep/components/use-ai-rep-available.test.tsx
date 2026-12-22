// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const { getStoredTenant, getSettings } = vi.hoisted(() => ({ getStoredTenant: vi.fn(), getSettings: vi.fn() }));
vi.mock("@/hooks/usePermissionAccess", () => ({ useCanPerformAction: () => true }));
vi.mock("@/features/auth/lib/auth-storage", () => ({ getStoredTenant }));
vi.mock("../services/ai-rep-service", () => ({ aiRepApi: { getSettings } }));

import { useAiRepAvailable, useAiRepEnabled } from "./useAiRep";

function Probe({ onRender }: { onRender: (value: { available: boolean; enabled: boolean }) => void }) {
  onRender({ available: useAiRepAvailable(), enabled: useAiRepEnabled() });
  return null;
}

async function renderProbe() {
  const seen: Array<{ available: boolean; enabled: boolean }> = [];
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => {
    root.render(<QueryClientProvider client={new QueryClient()}><Probe onRender={(v) => seen.push(v)} /></QueryClientProvider>);
  });
  await act(async () => new Promise((r) => setTimeout(r, 0)));
  await act(async () => root.unmount());
  return seen[seen.length - 1];
}

afterEach(() => vi.clearAllMocks());

describe("AI Sales Rep gating (NEW-048)", () => {
  it("asks nothing of /ai-rep when the workspace has no AI module", async () => {
    getStoredTenant.mockReturnValue({ enabledModules: ["leads", "deals"] });
    expect(await renderProbe()).toEqual({ available: false, enabled: false });
    expect(getSettings).not.toHaveBeenCalled();
  });

  it("loads the settings when the AI module is on", async () => {
    getStoredTenant.mockReturnValue({ enabledModules: ["leads", "ai-assistant"] });
    getSettings.mockResolvedValue({ settings: { enabled: true } });
    expect((await renderProbe()).available).toBe(true);
    expect(getSettings).toHaveBeenCalled();
  });
});
