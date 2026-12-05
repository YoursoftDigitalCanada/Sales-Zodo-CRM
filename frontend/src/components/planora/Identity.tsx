import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { hueFrom, initialsOf, vars, z } from "./utils";

type AvatarProps = {
  name: string;
  src?: string | null;
  /** Template px; scaled with the UI. */
  size?: number;
  ring?: boolean;
  className?: string;
};

/** Planora `.avatar`: initials on a gradient picked from the name. */
export function Avatar({ name, src, size = 36, ring = false, className }: AvatarProps) {
  return (
    <span
      className={cn("pl-avatar-tile", ring && "is-ring", className)}
      style={vars({ width: z(size), height: z(size), fontSize: z(Math.round(size * 0.36)), "--h": hueFrom(name) })}
      title={name}
    >
      {src ? <img src={src} alt="" /> : initialsOf(name)}
    </span>
  );
}

/** Overlapping avatars with a "+n" tile (template `.stack`). */
export function AvatarStack({ names, max = 4, size = 30 }: { names: string[]; max?: number; size?: number }) {
  const shown = names.slice(0, max);
  const more = names.length - shown.length;
  return (
    <span className="pl-avatar-stack">
      {shown.map((name, i) => (
        <Avatar key={`${name}-${i}`} name={name} size={size} ring />
      ))}
      {more > 0 ? (
        <span
          className="pl-avatar-tile is-ring"
          style={vars({ width: z(size), height: z(size), fontSize: z(11), background: "var(--pl-soft-2)", color: "var(--pl-ink-2)" })}
        >
          +{more}
        </span>
      ) : null}
    </span>
  );
}

/** Planora `.logo`: tinted square for a company, product or record type. */
export function EntityLogo({ name, src, size = 36, color, className }: { name: string; src?: string | null; size?: number; color?: string; className?: string }) {
  return (
    <span
      className={cn("pl-logo", className)}
      style={vars({
        width: z(size),
        height: z(size),
        fontSize: z(Math.round(size * 0.38)),
        "--lc": color ?? `hsl(${hueFrom(name)} 62% 52%)`,
      })}
    >
      {src ? <img src={src} alt="" /> : initialsOf(name).slice(0, 2)}
    </span>
  );
}

/** Planora `.person`: avatar or logo, a bold name and a muted second line. */
export function PersonCell({ name, sub, media, src, size = 38 }: { name: string; sub?: ReactNode; media?: ReactNode; src?: string | null; size?: number }) {
  return (
    <span className="pl-person">
      {media ?? <Avatar name={name} src={src} size={size} />}
      <span>
        <strong>{name}</strong>
        {sub ? <small>{sub}</small> : null}
      </span>
    </span>
  );
}
