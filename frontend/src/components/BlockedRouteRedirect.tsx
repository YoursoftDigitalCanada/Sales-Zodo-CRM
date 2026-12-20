import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { toast } from "sonner";

export type BlockedReason = "feature" | "permission";

const MESSAGES: Record<BlockedReason, { title: string; body: string }> = {
  feature: {
    title: "That page isn't turned on for your workspace",
    body: "It isn't part of your plan or the module is switched off. The workspace owner can change this in Settings > Billing.",
  },
  permission: {
    title: "You don't have access to that page",
    body: "Your role doesn't include it. Ask a workspace admin to update your role in Roles & permissions.",
  },
};

/**
 * Sends the user to a page they can open, and says why. Used by the route guards
 * instead of a bare <Navigate>, which bounced people to the Dashboard silently.
 */
export function BlockedRouteRedirect({ to, reason }: { to: string; reason: BlockedReason }) {
  const location = useLocation();
  const from = location.pathname;

  useEffect(() => {
    const { title, body } = MESSAGES[reason];
    // A fixed id per path, so React's double effects or repeat bounces show one toast.
    toast.info(title, { id: `blocked-route:${from}`, description: `${from} — ${body}` });
  }, [from, reason]);

  return <Navigate to={to} replace state={{ from, blocked: reason }} />;
}
