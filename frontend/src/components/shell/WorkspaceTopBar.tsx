// Planora top bar: the active group's modules as tabs, the search bar that opens
// the command palette, and the route's actions. Action behaviour (events, save,
// export, create shortcuts) is unchanged from the old WorkspaceCommandBar.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTheme } from "next-themes";
import {
  ChevronDown,
  Download,
  Mail,
  MessageSquare,
  Moon,
  Plus,
  RotateCw,
  Save,
  Search,
  Settings,
  SlidersHorizontal,
  Sun,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { NotificationBell } from "@/components/NotificationBell";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { setDeviceFollowsSystemTheme, syncLegacyThemeStorage } from "@/lib/workspace-theme";
import { routeCopy } from "./route-actions";
import { useWorkspaceNavigation } from "./WorkspaceNavigation";
import type { NavItem } from "./navigation";
import { prefetchProps } from "@/lib/route-prefetch";

interface WorkspaceTopBarProps {
  onOpenSearch: () => void;
  onCreate: () => void;
  onSave: () => void;
  onExport: () => void;
}

const secondaryIcon = (action: string): LucideIcon =>
  action === "Export" ? Download : action === "Refresh" ? RotateCw : action === "Preferences" ? SlidersHorizontal : Mail;

function TabBadge({ item }: { item: NavItem }) {
  if (item.badge !== undefined && item.badge !== "" && item.badge !== 0) {
    return (
      <span className={cn("pl-tab-count", item.badgeColor === "red" && "is-red", item.badgeColor === "gold" && "is-gold")}>
        {item.badge}
      </span>
    );
  }
  return item.isNew ? <span className="pl-tab-new">New</span> : null;
}

function GroupTabs() {
  const { activeGroup, activeItem } = useWorkspaceNavigation();
  const tabsRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const activePath = activeItem?.path;

  // The underline slides to the active tab; written to the DOM so the bar never re-renders.
  useLayoutEffect(() => {
    const tabs = tabsRef.current;
    const indicator = indicatorRef.current;
    if (!tabs || !indicator) return undefined;

    const place = () => {
      const tab = activePath ? tabs.querySelector<HTMLElement>(`[data-path="${CSS.escape(activePath)}"]`) : null;
      if (!tab) {
        indicator.style.opacity = "0";
        return;
      }
      const label = tab.querySelector<HTMLElement>(".pl-tab-label") ?? tab;
      indicator.style.opacity = "1";
      indicator.style.width = `${label.offsetWidth}px`;
      indicator.style.transform = `translateX(${tab.offsetLeft + label.offsetLeft}px)`;
      if (tab.offsetLeft < tabs.scrollLeft || tab.offsetLeft + tab.offsetWidth > tabs.scrollLeft + tabs.clientWidth) {
        tab.scrollIntoView({ block: "nearest", inline: "center" });
      }
    };

    place();
    const observer = new ResizeObserver(place);
    observer.observe(tabs);
    void document.fonts?.ready.then(place);
    return () => observer.disconnect();
  }, [activePath, activeGroup]);

  if (!activeGroup) return <nav className="pl-tabs" aria-label="Sections" ref={tabsRef}><span className="pl-tabs-ind" ref={indicatorRef} /></nav>;

  return (
    <nav className="pl-tabs" aria-label={`${activeGroup.title} sections`} ref={tabsRef} key={activeGroup.id}>
      <span className="pl-tabs-ind" ref={indicatorRef} />
      {activeGroup.items.map((item, index) => {
        const Icon = item.icon;
        const isActive = item.path === activePath;
        return (
          <Link
            key={item.path}
            to={item.path}
            {...prefetchProps(item.path)}
            data-path={item.path}
            className={cn("pl-tab", isActive && "is-active")}
            aria-current={isActive ? "page" : undefined}
            style={{ "--i": index } as React.CSSProperties}
          >
            <Icon size={18} strokeWidth={1.9} aria-hidden />
            <span className="pl-tab-label">{item.title}</span>
            <TabBadge item={item} />
          </Link>
        );
      })}
    </nav>
  );
}

/** Space the search bar needs (template flex-basis) plus the gaps around it. */
const SEARCH_RESERVE = 240 + 14 * 2 + 20;

/**
 * Keeps the template layout (tabs, search, actions on one row) when the group’s
 * tabs fit, and moves the tabs to their own full-width row when they do not —
 * the template’s own narrow-screen layout. Groups like Finance have 8 modules.
 */
function useStackedTabs() {
  const ref = useRef<HTMLElement>(null);
  const location = useLocation();

  useLayoutEffect(() => {
    const bar = ref.current;
    if (!bar) return undefined;

    const update = () => {
      const tabs = bar.querySelector<HTMLElement>(".pl-tabs");
      const actions = bar.querySelector<HTMLElement>(".pl-top-actions");
      const lastTab = tabs?.lastElementChild as HTMLElement | null;
      if (!tabs || !actions || !lastTab) return;
      const tabsWidth = lastTab.offsetLeft + lastTab.offsetWidth;
      const available = bar.clientWidth - actions.offsetWidth - SEARCH_RESERVE;
      bar.classList.toggle("is-stacked", tabsWidth > available);
    };

    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    void document.fonts?.ready.then(update);
    return () => observer.disconnect();
  }, [location.pathname]);

  return ref;
}

function ThemeSwitch() {
  const { resolvedTheme, setTheme, theme } = useTheme();
  const current = (resolvedTheme || theme) === "dark" ? "dark" : "light";
  const choose = (next: "light" | "dark") => {
    setDeviceFollowsSystemTheme(false);
    setTheme(next);
    syncLegacyThemeStorage(next);
  };
  return (
    <div className="pl-seg" role="group" aria-label="Colour theme" data-value={current} data-testid="workspace-theme-toggle" style={{ "--i": 0 } as React.CSSProperties}>
      <span className="pl-seg-thumb" aria-hidden />
      <button type="button" aria-pressed={current === "light"} onClick={() => choose("light")} title="Light mode">
        <Sun size={15} aria-hidden />
        <span>Light</span>
      </button>
      <button type="button" aria-pressed={current === "dark"} onClick={() => choose("dark")} title="Dark mode">
        <Moon size={15} aria-hidden />
        <span>Dark</span>
      </button>
    </div>
  );
}

export function WorkspaceTopBar({ onOpenSearch, onCreate, onSave, onExport }: WorkspaceTopBarProps) {
  const location = useLocation();
  const copy = useMemo(() => routeCopy(location.pathname), [location.pathname]);
  const [priority, setPriority] = useState("all");
  // Each page starts unfiltered, so the select must too when the route changes.
  useEffect(() => setPriority("all"), [location.pathname]);
  const isCalendar = /^\/calendar(?:\/|$)/.test(location.pathname);
  const isDashboard = /^\/dashboard?$/.test(location.pathname);
  // Leads use temperature; the task pipeline uses task priorities (urgent…low).
  // Calendar events and meetings only carry high / medium / low.
  const isCalendarPriority = /^\/(?:calendar|meetings)(?:\/|$)/.test(location.pathname);
  const isLeadPriority = /^\/leads(?:\/|$)/.test(location.pathname);
  const hideAction = "hideAction" in copy && copy.hideAction === true;
  // The filter only shows where a page listens for it; elsewhere it would change nothing.
  const showPriority = !("showPriority" in copy && copy.showPriority === false) && "priorityEvent" in copy && Boolean(copy.priorityEvent);

  const handleAction = () => {
    if ("primaryEvent" in copy && copy.primaryEvent) {
      const detail = "primaryDetail" in copy ? copy.primaryDetail : undefined;
      window.dispatchEvent(detail === undefined ? new Event(copy.primaryEvent) : new CustomEvent(copy.primaryEvent, { detail }));
      return;
    }
    if (copy.intent === "save") return onSave();
    if (copy.intent === "export") return onExport();
    if (copy.intent === "refresh") {
      window.dispatchEvent(new Event("zodo:workspace-refresh"));
      return;
    }
    onCreate();
  };

  const PrimaryIcon: LucideIcon =
    copy.intent === "refresh"
      ? RotateCw
      : copy.action === "Save Changes"
        ? Save
        : copy.action === "Contact Support"
          ? MessageSquare
          : copy.intent === "export"
            ? Download
            : Plus;
  const SecondaryIcon = "secondaryAction" in copy ? secondaryIcon(copy.secondaryAction) : null;
  const topbarRef = useStackedTabs();

  return (
    <header className="pl-topbar" data-testid="workspace-command-bar" data-shortcut-ignore="" ref={topbarRef}>
      <GroupTabs />

      <button
        type="button"
        className="pl-searchbar"
        onClick={onOpenSearch}
        data-guidance="global-search"
        aria-label={`${copy.placeholder || "Search workspace"} (Ctrl K)`}
      >
        <Search size={18} aria-hidden />
        <span className="pl-searchbar-text">{copy.placeholder || "Search or type a command…"}</span>
        <span className="pl-kbd">⌘K</span>
      </button>

      <div className="pl-top-actions">
        <ThemeSwitch />
        <NotificationBell buttonClassName="pl-bell" />
        <Link to="/settings" className="pl-icon-btn is-gear" aria-label="Settings" style={{ "--i": 2 } as React.CSSProperties}>
          <Settings size={22} strokeWidth={1.9} aria-hidden />
        </Link>

        {showPriority ? (
          <label className="pl-select" style={{ "--i": 3 } as React.CSSProperties}>
            <Zap size={15} aria-hidden />
            <select
              value={priority}
              aria-label="Priority filter"
              onChange={(event) => {
                setPriority(event.target.value);
                if ("priorityEvent" in copy && copy.priorityEvent) {
                  window.dispatchEvent(new CustomEvent(copy.priorityEvent, { detail: event.target.value }));
                }
              }}
            >
              <option value="all">All priorities</option>
              {isDashboard ? (
                <>
                  <option value="at-risk">At Risk</option>
                  <option value="delayed">Delayed</option>
                  <option value="on-track">On Track</option>
                  <option value="completed">Completed</option>
                </>
              ) : isCalendarPriority ? (
                <>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </>
              ) : isLeadPriority ? (
                <>
                  <option value="hot">Hot</option>
                  <option value="warm">Warm</option>
                  <option value="cold">Cold</option>
                </>
              ) : (
                <>
                  <option value="urgent">Urgent</option>
                  <option value="high">High</option>
                  <option value="medium">Medium</option>
                  <option value="low">Low</option>
                </>
              )}
            </select>
            <ChevronDown size={15} aria-hidden />
          </label>
        ) : null}

        {"secondaryAction" in copy ? (
          <button
            type="button"
            className="pl-btn is-outline is-secondary"
            data-shortcut-ignore="true"
            onClick={() => window.dispatchEvent(new Event(copy.secondaryEvent))}
            style={{ "--i": 4 } as React.CSSProperties}
          >
            {SecondaryIcon ? <SecondaryIcon size={17} aria-hidden /> : null}
            <span>{copy.secondaryAction}</span>
          </button>
        ) : null}

        {isCalendar ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="pl-btn is-solid" aria-label="Add calendar item" data-shortcut-ignore="true" style={{ "--i": 5 } as React.CSSProperties}>
                <Plus size={18} strokeWidth={2.4} aria-hidden />
                <span className="pl-btn-label">Add Event</span>
                <ChevronDown size={15} aria-hidden />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="pl-menu">
              <DropdownMenuItem className="pl-menu-item" onClick={() => window.dispatchEvent(new CustomEvent("zodo:calendar-create", { detail: "work" }))}>
                Add Event
              </DropdownMenuItem>
              <DropdownMenuItem className="pl-menu-item" onClick={() => window.dispatchEvent(new CustomEvent("zodo:calendar-create", { detail: "meeting" }))}>
                Add Meeting
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : !hideAction ? (
          <button
            type="button"
            className="pl-btn is-solid"
            aria-label={copy.action}
            title={copy.action}
            data-shortcut-ignore="true"
            onClick={handleAction}
            style={{ "--i": 5 } as React.CSSProperties}
          >
            <PrimaryIcon size={18} strokeWidth={2.4} aria-hidden />
            <span className="pl-btn-label">{copy.action}</span>
          </button>
        ) : null}
      </div>
    </header>
  );
}
