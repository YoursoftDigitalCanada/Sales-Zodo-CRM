// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { FIT_HEIGHT_VAR, fitToViewport } from "./useFitToViewport";

function setup({ natural, scrollHeight, clientHeight }: { natural: number; scrollHeight: number; clientHeight: number }) {
  const scroller = document.createElement("div");
  scroller.style.overflowY = "auto";
  const el = document.createElement("div");
  scroller.appendChild(el);
  document.body.appendChild(scroller);
  Object.defineProperty(el, "offsetHeight", { configurable: true, get: () => natural });
  Object.defineProperty(scroller, "scrollHeight", { configurable: true, get: () => scrollHeight });
  Object.defineProperty(scroller, "clientHeight", { configurable: true, get: () => clientHeight });
  return el;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("fitToViewport (UX-600)", () => {
  it("takes the page overflow off the chat layout so the page stops scrolling", () => {
    // 375x812: the layout is 622px and the page scrolls by 336px.
    const el = setup({ natural: 622, scrollHeight: 812 + 336, clientHeight: 812 });
    fitToViewport(el, 260);
    expect(el.style.getPropertyValue(FIT_HEIGHT_VAR)).toBe("286px");
  });

  it("never goes below the minimum height", () => {
    const el = setup({ natural: 410, scrollHeight: 900, clientHeight: 600 });
    fitToViewport(el, 260);
    expect(el.style.getPropertyValue(FIT_HEIGHT_VAR)).toBe("260px");
  });

  it("leaves the CSS height alone when the page already fits", () => {
    const el = setup({ natural: 400, scrollHeight: 700, clientHeight: 700 });
    el.style.setProperty(FIT_HEIGHT_VAR, "123px");
    fitToViewport(el, 260);
    expect(el.style.getPropertyValue(FIT_HEIGHT_VAR)).toBe("");
  });
});
