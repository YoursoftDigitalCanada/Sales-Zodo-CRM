// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConsentMapPreview } from "./ConsentMapPreview";

describe("optional map permission", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
  it("makes no embed until requested and unloads it on withdrawal or an address change", () => {
    const render = (query: string) => act(() => root.render(<ConsentMapPreview query={query} />));
    const click = () => act(() => host.querySelector("button")!.click());
    render("Ottawa");
    expect(host.querySelector("iframe")).toBeNull();
    expect(host.textContent).toContain("IP address to Google");
    click();
    expect(host.querySelector("iframe")!.src).toContain("q=Ottawa");
    click();
    expect(host.querySelector("iframe")).toBeNull();
    click();
    render("Toronto");
    expect(host.querySelector("iframe")).toBeNull();
    render("Ottawa");
    expect(host.querySelector("iframe")).toBeNull();
    click();
    expect(host.querySelector("iframe")!.getAttribute("referrerpolicy")).toBe("no-referrer");
  });
});
