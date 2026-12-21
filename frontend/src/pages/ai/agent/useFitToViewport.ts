import { useLayoutEffect, type RefObject } from "react";

/** CSS custom property the fitted height is written to. */
export const FIT_HEIGHT_VAR = "--agx-fit-h";

function scrollParent(el: HTMLElement): HTMLElement {
  let node = el.parentElement;
  while (node && node !== document.body && node !== document.documentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return node;
    node = node.parentElement;
  }
  return (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
}

/**
 * Shrinks `ref` so the page around it no longer scrolls (UX-600): the chat
 * body inside it is then the only thing that scrolls on a phone. The CSS
 * fallback height is used first; when the page overflows by N px the element
 * gets N px less, never below `min`.
 */
export function fitToViewport(el: HTMLElement, min: number) {
  el.style.removeProperty(FIT_HEIGHT_VAR);
  const scroller = scrollParent(el);
  const natural = el.offsetHeight;
  const excess = scroller.scrollHeight - scroller.clientHeight;
  if (excess <= 0 || !natural) return;
  el.style.setProperty(FIT_HEIGHT_VAR, `${Math.max(min, Math.floor(natural - excess))}px`);
}

export function useFitToViewport(ref: RefObject<HTMLElement | null>, enabled: boolean, min = 260) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (!enabled) {
      el.style.removeProperty(FIT_HEIGHT_VAR);
      return undefined;
    }
    let frame = 0;
    const run = () => fitToViewport(el, min);
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        run();
      });
    };
    run();
    window.addEventListener("resize", schedule);
    window.visualViewport?.addEventListener("resize", schedule);
    // Alerts or banners above the chat change where it starts.
    const observer = typeof ResizeObserver !== "undefined" && el.parentElement ? new ResizeObserver(schedule) : null;
    if (observer && el.parentElement) observer.observe(el.parentElement);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
      window.visualViewport?.removeEventListener("resize", schedule);
      observer?.disconnect();
      el.style.removeProperty(FIT_HEIGHT_VAR);
    };
  }, [ref, enabled, min]);
}
