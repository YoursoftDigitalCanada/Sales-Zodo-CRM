import { useCallback, useEffect, useRef } from "react";
import { useLocation, useNavigate, type NavigateOptions, type To } from "react-router-dom";
import { confirmDialog } from "@/components/ui/confirm-dialog";

/**
 * Unsaved-changes guard for pages rendered under <BrowserRouter>, where react-router's
 * `useBlocker` is not available (it needs a data router).
 *
 * While `dirty` is true it:
 *  - warns on tab close / reload (beforeunload);
 *  - intercepts plain left clicks on same-origin in-app links (sidebar, header, in-page links)
 *    in the capture phase and asks before navigating;
 *  - pushes a same-URL "sentinel" history entry so the browser Back button lands on the page's
 *    own entry first (no route change); the guard then asks, and either goes back for real or
 *    restores the sentinel.
 *
 * Programmatic navigations never prompt. Use the returned `navigate` for the page's own
 * navigations (e.g. after a successful save): it removes the sentinel entry first, so
 * history stays clean, and then calls react-router's navigate.
 */

const SENTINEL_KEY = "__unsavedChangesSentinel";

export const UNSAVED_CHANGES_DIALOG = {
  title: "Discard unsaved changes?",
  confirmLabel: "Leave without saving",
  cancelLabel: "Keep editing",
} as const;

export interface UnsavedChangesGuardOptions {
  /** Message shown in the confirm dialog. */
  message?: string;
  /** Dialog title and leave-button label, when the default "discard" wording doesn't fit (e.g. a draft was autosaved). */
  title?: string;
  confirmLabel?: string;
  /** Called after the user confirms leaving, before navigation (e.g. clear the dirty flag). */
  onDiscard?: () => void;
}

export type GuardedNavigate = (to: To, options?: NavigateOptions) => Promise<void>;

const DEFAULT_MESSAGE = "You have unsaved changes. Leave without saving and discard them?";

function isSentinelState(state: unknown): boolean {
  return Boolean(state && typeof state === "object" && (state as Record<string, unknown>)[SENTINEL_KEY]);
}

function currentPath(): string {
  return window.location.pathname + window.location.search;
}

/** Route path an anchor click would navigate to, or null when the guard should not intercept it. */
export function interceptablePath(event: MouseEvent): string | null {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return null;
  const target = event.target;
  const element = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
  const anchor = element?.closest("a[href]") as HTMLAnchorElement | null;
  if (!anchor) return null;
  const linkTarget = anchor.getAttribute("target");
  if (linkTarget && linkTarget !== "_self") return null;
  if (anchor.hasAttribute("download")) return null;
  const href = anchor.getAttribute("href") || "";
  if (!href || href.startsWith("#")) return null;
  let url: URL;
  try {
    url = new URL(anchor.href, window.location.href);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.origin !== window.location.origin) return null; // full page load: beforeunload covers it
  if (url.pathname + url.search === currentPath()) return null; // hash-only or same URL
  return url.pathname + url.search + url.hash;
}

export function useUnsavedChangesGuard(dirty: boolean, options: UnsavedChangesGuardOptions = {}): { navigate: GuardedNavigate; confirmLeave: () => Promise<boolean> } {
  const routerNavigate = useNavigate();
  const location = useLocation();

  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const routerNavigateRef = useRef(routerNavigate);
  routerNavigateRef.current = routerNavigate;

  /** A confirm dialog opened by the guard is showing. */
  const askingRef = useRef(false);
  /** The user confirmed leaving; stop guarding until the page is dirty again. */
  const leavingRef = useRef(false);
  /** History pop the guard itself started (removing the sentinel). */
  const pendingPopRef = useRef<Promise<void> | null>(null);

  const confirmLeave = useCallback(async () => {
    askingRef.current = true;
    try {
      const { message, title, confirmLabel } = optionsRef.current;
      return await confirmDialog(message || DEFAULT_MESSAGE, {
        ...UNSAVED_CHANGES_DIALOG,
        ...(title ? { title } : {}),
        ...(confirmLabel ? { confirmLabel } : {}),
      });
    } finally {
      askingRef.current = false;
    }
  }, []);

  const pushSentinel = useCallback(() => {
    if (isSentinelState(window.history.state)) return;
    const base = window.history.state && typeof window.history.state === "object" ? window.history.state : {};
    window.history.pushState({ ...base, [SENTINEL_KEY]: true }, "", window.location.href);
  }, []);

  /** Step back off the sentinel entry (same URL, so the router does not change route). */
  const popSentinel = useCallback((): Promise<void> => {
    if (pendingPopRef.current) return pendingPopRef.current;
    if (!isSentinelState(window.history.state)) return Promise.resolve();
    const pending = new Promise<void>((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        window.removeEventListener("popstate", finish);
        window.clearTimeout(timer);
        resolve();
        // Clear after every popstate listener of this dispatch has run, so the guard's own
        // popstate handler still recognises this pop as ours.
        window.setTimeout(() => {
          if (pendingPopRef.current !== pending) return;
          pendingPopRef.current = null;
          // Still dirty after a guarded navigation (e.g. the page replaced its own URL): re-arm.
          if (dirtyRef.current && !leavingRef.current && !askingRef.current) pushSentinel();
        }, 0);
      };
      const timer = window.setTimeout(finish, 1000);
      window.addEventListener("popstate", finish);
      window.history.back();
    });
    pendingPopRef.current = pending;
    return pending;
  }, [pushSentinel]);

  const navigate = useCallback<GuardedNavigate>(async (to, navigateOptions) => {
    await popSentinel();
    routerNavigateRef.current(to, navigateOptions);
  }, [popSentinel]);

  // Tab close / reload.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (leavingRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  // In-app link clicks (capture phase, before react-router's <Link> handler runs).
  useEffect(() => {
    if (!dirty) return;
    const onClick = (event: MouseEvent) => {
      if (!dirtyRef.current || leavingRef.current) return;
      const path = interceptablePath(event);
      if (!path) return;
      event.preventDefault();
      event.stopPropagation();
      if (askingRef.current) return;
      void confirmLeave().then((ok) => {
        if (!ok) return;
        leavingRef.current = true;
        optionsRef.current.onDiscard?.();
        void navigate(path);
      });
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [dirty, confirmLeave, navigate]);

  // Browser Back / Forward.
  useEffect(() => {
    if (!dirty) return;
    const guardedPath = currentPath();
    const onPopState = (event: PopStateEvent) => {
      if (pendingPopRef.current || leavingRef.current || askingRef.current || !dirtyRef.current) return;
      if (isSentinelState(event.state)) return; // moved forward onto the sentinel
      // A jump to another URL (e.g. long-press history menu) has already been handed to the
      // router; only the single step back onto the page's own entry can be held here.
      if (currentPath() !== guardedPath) return;
      void confirmLeave().then((ok) => {
        if (ok) {
          leavingRef.current = true;
          optionsRef.current.onDiscard?.();
          window.history.back();
        } else if (currentPath() === guardedPath) {
          pushSentinel();
        }
      });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [dirty, confirmLeave, pushSentinel, location.pathname, location.search]);

  // Arm the sentinel while dirty (re-arm after the page replaces its own URL); remove it once clean.
  useEffect(() => {
    if (!dirty) return;
    leavingRef.current = false;
    return () => {
      if (!dirtyRef.current && !leavingRef.current && !askingRef.current) void popSentinel();
    };
  }, [dirty, popSentinel]);

  useEffect(() => {
    if (!dirty || leavingRef.current || askingRef.current || pendingPopRef.current) return;
    pushSentinel();
  }, [dirty, pushSentinel, location.pathname, location.search, location.key]);

  return { navigate, confirmLeave };
}
