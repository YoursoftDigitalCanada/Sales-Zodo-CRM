// Planora side band: workspace logo, one icon per navigation group, and the
// account menu. On phones the band becomes the floating bottom dock (CSS only).
import { useLayoutEffect, useRef, useState } from "react";
import { useDockMagnify } from "./useDockMagnify";
import { Link } from "react-router-dom";
import { CreditCard, HelpCircle, LogOut, Settings, UserCog } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useWorkspaceProfile } from "@/components/useWorkspaceProfile";
import { canOpenRoute } from "@/lib/access-control";
import { useWorkspaceBranding } from "@/features/settings/context/workspace-branding";
import { logoutCurrentSession } from "@/features/auth/services/auth-service";
import { cn } from "@/lib/utils";
import { useWorkspaceNavigation } from "./WorkspaceNavigation";
import { prefetchProps } from "@/lib/route-prefetch";

const DEFAULT_LOGO = "/landing/zodofavicon512by512.svg";

/** Stable hue per name so each person keeps the same avatar gradient. */
function avatarHue(name: string) {
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

function ProfileAvatar({ size }: { size: number }) {
  const profile = useWorkspaceProfile();
  return (
    <span
      className="pl-avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), "--h": avatarHue(profile.name) } as React.CSSProperties}
    >
      {profile.avatar ? <img src={profile.avatar} alt="" /> : profile.initials}
    </span>
  );
}

function AccountMenu() {
  const profile = useWorkspaceProfile();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    await logoutCurrentSession().catch(() => undefined);
    window.location.href = "/login";
  };
  // /help needs the Support module; don't offer a link that would only bounce.
  const canOpenHelp = canOpenRoute("/help");

  return (
    <>
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="pl-band-user" aria-label="Account menu">
          <ProfileAvatar size={38} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="end" sideOffset={14} className="pl-menu">
        <div className="pl-menu-user">
          <ProfileAvatar size={42} />
          <div>
            <strong>{profile.name}</strong>
            <small>{profile.email || profile.role}</small>
          </div>
        </div>
        <DropdownMenuItem asChild className="pl-menu-item">
          <Link to="/profile">
            <UserCog size={18} aria-hidden />
            My profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="pl-menu-item">
          <Link to="/settings">
            <Settings size={18} aria-hidden />
            Settings
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className="pl-menu-item">
          <Link to="/settings/billing">
            <CreditCard size={18} aria-hidden />
            Plans &amp; billing
          </Link>
        </DropdownMenuItem>
        {canOpenHelp ? (
          <DropdownMenuItem asChild className="pl-menu-item">
            <Link to="/help">
              <HelpCircle size={18} aria-hidden />
              Help &amp; support
            </Link>
          </DropdownMenuItem>
        ) : null}
        <div className="pl-menu-sep" role="separator" />
        <DropdownMenuItem className="pl-menu-item is-danger" onSelect={() => setConfirmSignOut(true)}>
          <LogOut size={18} aria-hidden />
          Log out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
    <AlertDialog open={confirmSignOut} onOpenChange={(open) => !signingOut && setConfirmSignOut(open)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Log out of Zodo?</AlertDialogTitle>
          <AlertDialogDescription>Anything you haven&apos;t saved on this page will be lost.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={signingOut}>Stay signed in</AlertDialogCancel>
          <AlertDialogAction
            disabled={signingOut}
            onClick={(event) => {
              event.preventDefault();
              void signOut();
            }}
          >
            {signingOut ? "Logging out…" : "Log out"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}

export function AppRail() {
  const { groups, activeGroup, groupEntryPath } = useWorkspaceNavigation();
  const { branding } = useWorkspaceBranding();
  const bodyRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const logoUrl = branding?.logoUrl || DEFAULT_LOGO;
  const brandName = branding?.companyName?.trim() || "Sales CRM";
  const activeId = activeGroup?.id;
  // macOS-style magnification of the band icons under the cursor (template lib/dock.js)
  useDockMagnify(bodyRef, groups.length);

  // The white tile slides to the active group; written to the DOM so the band never re-renders.
  useLayoutEffect(() => {
    const body = bodyRef.current;
    const indicator = indicatorRef.current;
    if (!body || !indicator) return undefined;

    const place = () => {
      const item = activeId ? body.querySelector<HTMLElement>(`[data-group="${activeId}"]`) : null;
      if (!item) {
        indicator.style.opacity = "0";
        return;
      }
      indicator.style.opacity = "1";
      indicator.style.translate = `${item.offsetLeft}px ${item.offsetTop}px`;
      // Icons share the dock's width on phones, so there the tile takes the active icon's size.
      const phone = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 560px)").matches;
      indicator.style.width = phone ? `${item.offsetWidth}px` : "";
      indicator.style.height = phone ? `${item.offsetHeight}px` : "";
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(body);
    return () => observer.disconnect();
  }, [activeId, groups.length]);

  return (
    <aside className="pl-rail" data-shortcut-ignore="">
      <Link
        to={groups[0] ? groupEntryPath(groups[0]) : "/dashboard"}
        className={cn("pl-rail-logo", logoUrl !== DEFAULT_LOGO && "is-custom")}
        aria-label={`${brandName} home`}
      >
        <img src={logoUrl} alt="" />
      </Link>

      <nav className="pl-band" aria-label="Main">
        <svg className="pl-band-cap is-top" viewBox="0 0 124 80" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 0C0 44 124 26 124 80H0Z" />
        </svg>
        <div className="pl-band-body" ref={bodyRef}>
          <span className="pl-band-ind" ref={indicatorRef} />
          {groups.map((group, index) => {
            const Icon = group.icon;
            const isActive = group.id === activeId;
            const hasActivity = group.items.some((item) => (item.badge !== undefined && item.badge !== 0) || item.isNew);
            return (
              <Link
                key={group.id}
                to={groupEntryPath(group)}
                {...prefetchProps(groupEntryPath(group))}
                data-group={group.id}
                className={cn("pl-band-item", isActive && "is-active")}
                aria-label={group.title}
                aria-current={isActive ? "page" : undefined}
                style={{ "--i": index } as React.CSSProperties}
              >
                <Icon size={21} strokeWidth={1.9} aria-hidden />
                {hasActivity ? <i className="pl-band-dot" aria-hidden /> : null}
                <span className="pl-band-tip">{group.title}</span>
              </Link>
            );
          })}
          <i className="pl-band-sep" aria-hidden />
          <AccountMenu />
        </div>
        <svg className="pl-band-cap is-bottom" viewBox="0 0 124 80" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 80C0 36 124 54 124 0H0Z" />
        </svg>
      </nav>
    </aside>
  );
}
