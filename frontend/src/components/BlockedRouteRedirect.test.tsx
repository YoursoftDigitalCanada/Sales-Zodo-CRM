// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { BlockedRouteRedirect } from "./BlockedRouteRedirect";

const info = vi.fn();
vi.mock("sonner", () => ({ toast: { info: (...args: unknown[]) => info(...args) } }));

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

function Landing() {
  const location = useLocation();
  return <span data-testid="landing">{JSON.stringify(location.state)}</span>;
}

describe("BlockedRouteRedirect", () => {
  it("says why the page was not opened, then sends the user on", () => {
    const host = document.createElement("div");
    const root = createRoot(host);
    act(() =>
      root.render(
        <MemoryRouter initialEntries={["/automation"]}>
          <Routes>
            <Route path="/automation" element={<BlockedRouteRedirect to="/dashboard" reason="feature" />} />
            <Route path="/dashboard" element={<Landing />} />
          </Routes>
        </MemoryRouter>,
      ),
    );
    expect(info).toHaveBeenCalledWith(
      "That page isn't turned on for your workspace",
      expect.objectContaining({ id: "blocked-route:/automation" }),
    );
    expect(host.textContent).toContain('"blocked":"feature"');
    act(() => root.unmount());
  });
});
