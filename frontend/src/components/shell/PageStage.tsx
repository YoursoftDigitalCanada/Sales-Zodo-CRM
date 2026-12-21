// The template's page stage (template App.jsx › Main), around every CRM route.
// Each page plays a short entrance and marks itself "settled" soon after, so rows
// and cards that arrive later from the API appear at once.
//
// The template's original entrance started every card at opacity 0 with long
// staggers (about 1.5–2 s of near-blank page) and held cards below the fold back
// until they were scrolled into view. Both made the app feel slow even with the
// data already there, so the entrance is now short and nothing waits for a scroll
// (see the .pl-stage rules in styles/planora/tpl/_overrides.css).
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

const SETTLE_MS = 450;
/* tight stagger so a tab switch feels instant */
const NAV_STAGGER = 0.2;

function Stage({ children }: { children: ReactNode }) {
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div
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
