// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Drawer, Modal } from "./ui";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const portal = () => document.getElementById("pl-tpl-portal");
const dialogs = () => portal()?.querySelectorAll('[role="dialog"]').length ?? 0;
const veil = () => portal()?.querySelector(".veil");

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  portal()?.remove();
  vi.useRealTimers();
});

describe.each([
  ["Modal", Modal],
  ["Drawer", Drawer],
])("%s", (_name, Popup: any) => {
  const render = (open: boolean) => act(() => root.render(<Popup open={open} onClose={() => {}} title="Invite team member">body</Popup>));

  it("draws nothing while closed, so loading a page never flashes it", () => {
    render(false);
    expect(dialogs()).toBe(0);
  });

  it("opens, plays its closing animation, then leaves the page", () => {
    render(false);
    render(true);
    expect(dialogs()).toBe(1);
    expect(veil()?.classList.contains("out")).toBe(false);

    render(false);
    expect(dialogs()).toBe(1);
    expect(veil()?.classList.contains("out")).toBe(true);

    act(() => vi.advanceTimersByTime(300));
    expect(dialogs()).toBe(0);
  });

  it("stays open when reopened during the closing animation", () => {
    render(true);
    render(false);
    act(() => vi.advanceTimersByTime(100));
    render(true);
    act(() => vi.advanceTimersByTime(500));
    expect(dialogs()).toBe(1);
    expect(veil()?.classList.contains("out")).toBe(false);
  });
});
