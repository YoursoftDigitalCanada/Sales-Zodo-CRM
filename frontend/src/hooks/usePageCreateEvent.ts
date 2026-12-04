import { useEffect, useRef } from "react";

/**
 * Wires a page's own create flow to the global command bar primary action.
 * The WorkspaceCommandBar dispatches a route-specific `zodo:*-create` event
 * instead of every page rendering a second create button, so pages listen
 * here and open their own editor/dialog. Keeps the top header as the single
 * visible create action on desktop while mobile (where the command bar is
 * hidden) keeps its in-page button.
 */
export function usePageCreateEvent(eventName: string, handler: () => void, enabled = true): void {
  const handlerRef = useRef(handler);
  handlerRef.current = handler;

  useEffect(() => {
    if (!enabled) return;
    const listener = () => handlerRef.current();
    window.addEventListener(eventName, listener);
    return () => window.removeEventListener(eventName, listener);
  }, [eventName, enabled]);
}
