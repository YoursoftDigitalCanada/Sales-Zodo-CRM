import { useLocation } from "react-router-dom";
import { resolveCrmPage } from "@/config/crm-pages";
import { cn } from "@/lib/utils";

/**
 * Decorative SVG motifs rendered inside the single unified CRM page header.
 * Resolution is route-driven from the page registry, so every module gets its
 * own artwork without any per-page markup. All colours come from sales tokens.
 */
export type PageArtMotif =
  | "bars" | "network" | "doc" | "chat" | "wave" | "clock"
  | "donut" | "card" | "funnel" | "radar";

const ROUTE_MOTIF: Record<string, PageArtMotif> = {
  "/dashboard": "bars",
  "/calendar": "clock",
  "/tasks": "doc",
  "/leads": "radar",
  "/leads/sources": "funnel",
  "/leads/sources/forms": "doc",
  "/organizations": "network",
  "/contacts": "network",
  "/deals": "funnel",
  "/notes": "doc",
  "/pipeline": "funnel",
  "/meetings": "clock",
  "/calls": "wave",
  "/inspections": "doc",
  "/time-tracking": "clock",
  "/sequences": "network",
  "/email-templates": "chat",
  "/proposals": "doc",
  "/contracts": "doc",
  "/invoice": "card",
  "/payments": "card",
  "/bookkeeping": "donut",
  "/services": "donut",
  "/subscriptions": "donut",
  "/pricing-plans": "bars",
  "/mail": "chat",
  "/chats": "chat",
  "/notifications": "wave",
  "/documents": "doc",
  "/ai/sales-assistant": "radar",
  "/ai/email-generator": "chat",
  "/ai/lead-scoring": "radar",
  "/ai/deal-insights": "bars",
  "/users": "network",
  "/roles": "network",
  "/employees": "network",
  "/reports": "bars",
  "/forecast": "bars",
  "/website-analytics": "bars",
  "/settings": "card",
  "/integrations": "network",
  "/automation": "network",
  "/data-import": "funnel",
  "/help": "doc",
};

const SECTION_MOTIF: Record<string, PageArtMotif> = {
  Overview: "bars",
  Workspace: "doc",
  CRM: "network",
  Sales: "funnel",
  Finance: "card",
  Communication: "chat",
  AI: "radar",
  Team: "network",
  Analytics: "bars",
  Settings: "card",
  Support: "doc",
};

export function resolvePageArt(route?: string): PageArtMotif {
  const meta = resolveCrmPage(route ?? "");
  const key = meta?.path ?? route ?? "";
  return ROUTE_MOTIF[key] ?? (meta?.section ? SECTION_MOTIF[meta.section] : undefined) ?? "network";
}

function MotifArt({ motif }: { motif: PageArtMotif }) {
  const P = "hsl(var(--primary))";
  const S = "hsl(var(--success))";
  const W = "hsl(var(--warning))";
  const I = "hsl(var(--info))";
  switch (motif) {
    case "funnel":
      return (
        <svg viewBox="0 0 220 64" fill="none" className="h-12 w-auto">
          {[0, 1, 2, 3, 4].map((i) => (
            <rect key={i} x={i * 44 + 4} y={8 + i * 4} width={36} height={48 - i * 8} rx={8} fill={P} opacity={0.85 - i * 0.14} />
          ))}
          <circle cx={204} cy={14} r={6} fill={S} opacity="0.9" />
          <path d="M196 36 L204 28 L212 36" stroke={S} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case "bars":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <rect x="14" y="46" width="26" height="30" rx="7" fill={P} opacity="0.35" />
          <rect x="50" y="30" width="26" height="46" rx="7" fill={P} opacity="0.55" />
          <rect x="86" y="40" width="26" height="36" rx="7" fill={P} opacity="0.45" />
          <rect x="122" y="18" width="26" height="58" rx="7" fill={P} opacity="0.85" />
          <path d="M14 24 C48 18 78 30 108 14 C132 2 160 12 188 6" stroke={S} strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="188" cy="6" r="4" fill={S} />
          <path d="M170 62 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 z" fill={W} opacity="0.7" />
        </svg>
      );
    case "network":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <path d="M40 24 L110 42 M110 42 L176 20 M110 42 L92 70 M110 42 L168 64" stroke={P} strokeOpacity="0.4" strokeWidth="2" />
          <circle cx="110" cy="42" r="14" fill={P} opacity="0.85" />
          <circle cx="40" cy="24" r="8" fill={I} opacity="0.8" />
          <circle cx="176" cy="20" r="8" fill={S} opacity="0.8" />
          <circle cx="92" cy="70" r="7" fill={W} opacity="0.8" />
          <circle cx="168" cy="64" r="7" fill={P} opacity="0.5" />
          <path d="M20 58 l2 6 6 2 -6 2 -2 6 -2 -6 -6 -2 6 -2 z" fill={P} opacity="0.6" />
        </svg>
      );
    case "doc":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <rect x="60" y="8" width="76" height="68" rx="10" fill={P} opacity="0.1" />
          <rect x="60" y="8" width="76" height="68" rx="10" stroke={P} strokeOpacity="0.5" strokeWidth="2" />
          <path d="M74 26 h48 M74 40 h48 M74 54 h30" stroke={P} strokeWidth="3" strokeLinecap="round" opacity="0.55" />
          <path d="M150 62 l10 -24 a6 6 0 0 1 11 5 l-12 23 z" fill={W} opacity="0.85" />
          <circle cx="46" cy="20" r="5" fill={S} opacity="0.7" />
          <circle cx="182" cy="24" r="4" fill={I} opacity="0.7" />
        </svg>
      );
    case "chat":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <path d="M40 14 h70 a12 12 0 0 1 12 12 v22 a12 12 0 0 1 -12 12 h-8 v14 l-18 -14 h-44 a12 12 0 0 1 -12 -12 v-22 a12 12 0 0 1 12 -12 z" fill={P} opacity="0.16" />
          <path d="M40 14 h70 a12 12 0 0 1 12 12 v22 a12 12 0 0 1 -12 12 h-8 v14 l-18 -14 h-44 a12 12 0 0 1 -12 -12 v-22 a12 12 0 0 1 12 -12 z" stroke={P} strokeOpacity="0.55" strokeWidth="2" />
          <path d="M62 36 h34 M62 46 h22" stroke={P} strokeWidth="3" strokeLinecap="round" opacity="0.6" />
          <rect x="138" y="30" width="64" height="40" rx="10" fill={S} opacity="0.18" />
          <path d="M152 46 h36 M152 56 h20" stroke={S} strokeWidth="3" strokeLinecap="round" opacity="0.65" />
          <circle cx="196" cy="22" r="5" fill={W} opacity="0.8" />
        </svg>
      );
    case "wave":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <path d="M96 18 a30 30 0 0 1 0 48 M112 8 a48 48 0 0 1 0 68 M128 2 a62 62 0 0 1 0 80" stroke={P} strokeOpacity="0.45" strokeWidth="3" strokeLinecap="round" />
          <path d="M40 22 l10 -6 a8 8 0 0 1 10 5 l3 9 a6 6 0 0 1 -3 8 l-8 3 a26 26 0 0 1 -14 -16 z" fill={P} opacity="0.85" />
          <circle cx="180" cy="30" r="5" fill={S} />
          <circle cx="192" cy="52" r="4" fill={I} opacity="0.7" />
        </svg>
      );
    case "clock":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <circle cx="110" cy="42" r="32" fill={P} opacity="0.1" />
          <circle cx="110" cy="42" r="32" stroke={P} strokeOpacity="0.55" strokeWidth="2.5" />
          <path d="M110 22 v20 l14 8" stroke={P} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M110 10 v-6 M142 42 h6 M110 74 v6 M78 42 h-6" stroke={S} strokeWidth="3" strokeLinecap="round" opacity="0.7" />
          <circle cx="52" cy="24" r="5" fill={W} opacity="0.8" />
          <circle cx="172" cy="62" r="5" fill={I} opacity="0.8" />
        </svg>
      );
    case "donut":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <circle cx="96" cy="42" r="30" stroke={P} strokeOpacity="0.18" strokeWidth="14" />
          <circle cx="96" cy="42" r="30" stroke={P} strokeWidth="14" strokeLinecap="round" strokeDasharray="118 200" transform="rotate(-90 96 42)" />
          <circle cx="96" cy="42" r="30" stroke={S} strokeWidth="14" strokeLinecap="round" strokeDasharray="42 200" transform="rotate(64 96 42)" opacity="0.9" />
          <rect x="146" y="18" width="10" height="10" rx="3" fill={P} />
          <rect x="162" y="20" width="34" height="6" rx="3" fill={P} opacity="0.35" />
          <rect x="146" y="38" width="10" height="10" rx="3" fill={S} />
          <rect x="162" y="40" width="26" height="6" rx="3" fill={S} opacity="0.35" />
          <rect x="146" y="58" width="10" height="10" rx="3" fill={W} />
          <rect x="162" y="60" width="30" height="6" rx="3" fill={W} opacity="0.35" />
        </svg>
      );
    case "card":
      return (
        <svg viewBox="0 0 220 84" fill="none" className="h-14 w-auto">
          <rect x="34" y="16" width="92" height="56" rx="10" fill={P} opacity="0.14" />
          <rect x="34" y="16" width="92" height="56" rx="10" stroke={P} strokeOpacity="0.55" strokeWidth="2" />
          <path d="M34 32 h92" stroke={P} strokeOpacity="0.5" strokeWidth="2" />
          <rect x="46" y="46" width="26" height="8" rx="4" fill={P} opacity="0.6" />
          <circle cx="110" cy="24" r="4" fill={W} />
          <circle cx="101" cy="24" r="4" fill={S} opacity="0.8" />
          <path d="M150 60 V26 a10 10 0 0 1 10 -10 h14" stroke={S} strokeWidth="3" strokeLinecap="round" />
          <path d="M170 10 l8 6 -8 6" stroke={S} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="168" cy="52" r="9" fill={S} opacity="0.18" />
        </svg>
      );
    case "radar":
      return (
        <svg viewBox="0 0 240 120" fill="none" className="h-16 w-auto">
          <circle cx="120" cy="60" r="52" fill={P} opacity="0.12" />
          <circle cx="120" cy="60" r="52" stroke={P} strokeOpacity="0.35" strokeWidth="1.5" strokeDasharray="5 5" />
          <circle cx="120" cy="60" r="34" stroke={P} strokeOpacity="0.45" strokeWidth="1.5" />
          <circle cx="120" cy="60" r="16" stroke={P} strokeOpacity="0.6" strokeWidth="1.5" />
          <circle cx="120" cy="60" r="5" fill={P} />
          <path d="M76 34 L120 60 M168 42 L120 60 M150 94 L120 60" stroke={P} strokeOpacity="0.3" strokeWidth="1.5" />
          <circle cx="76" cy="34" r="5" fill={W} />
          <circle cx="168" cy="42" r="5" fill={S} />
          <circle cx="150" cy="94" r="5" fill={I} />
          <path d="M204 16 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3 z" fill={P} opacity="0.7" />
          <path d="M28 52 l2 5 5 2 -5 2 -2 5 -2 -5 -5 -2 5 -2 z" fill={S} opacity="0.7" />
        </svg>
      );
  }
}

/**
 * Route-aware header artwork. Rendered inside the canonical CRM page header, so
 * a page needs no extra markup or bar to carry its graphics.
 */
export function PageHeaderArt({ route, className }: { route?: string; className?: string }) {
  const { pathname } = useLocation();
  const motif = resolvePageArt(route ?? pathname);
  return (
    <div className={cn("crm-page-header-art", className)} aria-hidden="true">
      <MotifArt motif={motif} />
    </div>
  );
}

/**
 * Full-page artwork layer mounted once inside the workspace shell. It paints a
 * route-driven illustrated wallpaper behind every module: brand light pools, a
 * token dot grid and oversized line-art motifs, all at very low opacity so text
 * and cards stay perfectly legible. Renders no interactive content.
 */
export function PageCanvasArt({ route }: { route?: string }) {
  const { pathname } = useLocation();
  const motif = resolvePageArt(route ?? pathname);
  return (
    <div className="crm-page-canvas" aria-hidden="true">
      <div className="crm-page-canvas-inner">
        <div className="crm-page-canvas-grid" />
        <div className="crm-page-canvas-pool crm-page-canvas-pool-a" />
        <div className="crm-page-canvas-pool crm-page-canvas-pool-b" />
        <div className="crm-page-canvas-pool crm-page-canvas-pool-c" />
        <div className="crm-page-canvas-motif crm-page-canvas-motif-tr">
          <MotifArt motif={motif} />
        </div>
        <div className="crm-page-canvas-motif crm-page-canvas-motif-bl">
          <MotifArt motif={motif === "funnel" ? "bars" : "funnel"} />
        </div>
        <div className="crm-page-canvas-motif crm-page-canvas-motif-br">
          <MotifArt motif={motif === "network" ? "donut" : "network"} />
        </div>
        <div className="crm-page-canvas-ring crm-page-canvas-ring-a" />
        <div className="crm-page-canvas-ring crm-page-canvas-ring-b" />
      </div>
    </div>
  );
}
