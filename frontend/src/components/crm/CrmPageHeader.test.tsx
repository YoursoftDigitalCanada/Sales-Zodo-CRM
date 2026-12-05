// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CrmPageHeaderMeta } from "./CrmPageHeader";

describe("CrmPageHeaderMeta", () => {
  let container: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("renders an explicit page outside a router", async () => {
    await act(async () => root.render(<CrmPageHeaderMeta page="/documents" />));
    expect(container.textContent).toContain("CRM Documents");
    expect(container.querySelector("h1")?.getAttribute("aria-label")).toBe("CRM Documents");
  });

  it("resolves the current route and shows the section eyebrow inside a router", async () => {
    await act(async () => root.render(
      <MemoryRouter initialEntries={["/documents"]}>
        <CrmPageHeaderMeta />
      </MemoryRouter>,
    ));
    expect(container.textContent).toContain("CRM Documents");
    expect(container.querySelector(".crm-page-header-eyebrow")?.textContent).toBeTruthy();
  });
});
