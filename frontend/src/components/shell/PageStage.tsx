// The template's page stage (template App.jsx › Main), around every CRM route:
// each page plays the quick tab-switch entrance, marks itself "settled" after
// 1.7 s (so rows and cards that arrive later from the API animate in at once),
// and holds back cards below the fold until they scroll into view.
// CRM data loads after mount, so cards are picked up as they appear.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { prefersReduced } from "@/components/planora/tpl/motion";

const SETTLE_MS = 1700;
/* after the intro, pages enter with a much tighter stagger so a tab switch feels instant */
const NAV_STAGGER = 0.32;

function Stage({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, []);

  useEffect(() => {
    const root = ref.current;
    if (!root || prefersReduced() || typeof IntersectionObserver === "undefined" || typeof MutationObserver === "undefined") return undefined;
    const born = performance.now();
    const seen = new WeakSet<Element>();
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          if (!e.isIntersecting) return;
          const c = e.target as HTMLElement;
          if (performance.now() - born > 900) {
            /* revealed by scrolling: drop the intro delay, stagger left → right */
            const box = root.getBoundingClientRect();
            const x = (c.getBoundingClientRect().left - box.left) / Math.max(1, box.width);
            c.style.setProperty("--base", "0ms");
            c.style.setProperty("--d", `${Math.round(x * 260)}ms`);
          }
          delete c.dataset.wait;
          io.unobserve(c);
        }),
      { rootMargin: "0px 0px -70px 0px" },
    );
    const scan = () => {
      root.querySelectorAll<HTMLElement>(".pl-tpl .card").forEach((c) => {
        if (seen.has(c)) return;
        seen.add(c);
        if (c.getBoundingClientRect().top > window.innerHeight - 40) {
          c.dataset.wait = "1";
          io.observe(c);
        }
      });
    };
    scan();
    const mo = new MutationObserver(scan);
    mo.observe(root, { childList: true, subtree: true });
    /* only cards that land with the page wait; later ones just animate in */
    const stop = window.setTimeout(() => mo.disconnect(), SETTLE_MS);
    return () => {
      window.clearTimeout(stop);
      mo.disconnect();
      io.disconnect();
    };
  }, []);

  return (
    <div
      ref={ref}
      className={settled ? "pl-stage settled" : "pl-stage"}
      style={{ "--base": "0ms", "--stagger": NAV_STAGGER } as CSSProperties}
    >
      {children}
    </div>
  );
}

/** Replays the entrance whenever the page (path) changes. */
export function PageStage({ path, children }: { path: string; children: ReactNode }) {
  return <Stage key={path}>{children}</Stage>;
}
