// @vitest-environment jsdom
import { act, createRef, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LedgerTopScrollbar, thumbGeometry } from "./LedgerTopScrollbar";

describe("thumbGeometry", () => {
  it("sizes and places the thumb by the visible share of the table", () => {
    expect(thumbGeometry(0, 1500, 500, 300)).toEqual({ size: 100, offset: 0, scrollable: true });
    expect(thumbGeometry(1000, 1500, 500, 300)).toEqual({ size: 100, offset: 200, scrollable: true });
    expect(thumbGeometry(0, 500, 500, 300).scrollable).toBe(false);
  });
});

describe("LedgerTopScrollbar (UX-445)", () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => { host = document.createElement("div"); document.body.appendChild(host); root = createRoot(host); });
  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    delete (HTMLElement.prototype as unknown as { clientWidth?: number }).clientWidth;
  });

  it("is a real, focusable track that scrolls the table with the keyboard and the wheel", () => {
    const scroller = document.createElement("div");
    Object.defineProperty(scroller, "scrollWidth", { value: 1500 });
    document.body.appendChild(scroller);
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get() { return this === scroller ? 500 : 300; } });
    const ref = createRef<HTMLDivElement>() as { current: HTMLDivElement | null };
    ref.current = scroller;

    act(() => root.render(<LedgerTopScrollbar target={ref as RefObject<HTMLDivElement>} />));
    const bar = host.querySelector<HTMLElement>('[data-testid="ledger-top-scrollbar"]');
    expect(bar).not.toBeNull();
    expect(bar!.getAttribute("role")).toBe("scrollbar");
    expect(bar!.tabIndex).toBe(0);
    expect(host.querySelector<HTMLElement>('[data-testid="ledger-top-scrollbar-thumb"]')!.style.width).toBe("100px");

    act(() => { bar!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })); });
    expect(scroller.scrollLeft).toBe(80);
    act(() => { bar!.dispatchEvent(new WheelEvent("wheel", { deltaY: 40, bubbles: true })); });
    expect(scroller.scrollLeft).toBe(120);
    scroller.remove();
  });
});
