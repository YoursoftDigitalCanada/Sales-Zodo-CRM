import { Link, useLocation } from "react-router-dom";

import { Card } from "@/components/planora/tpl/ui";
import { getAccessToken } from "@/features/auth/lib/auth-storage";
import { TplEmpty, TplPage } from "@/pages/workspace-tpl/parts";

/*
 * Signed in, this renders inside the workspace shell (App wraps the catch-all
 * route in WorkspaceShell), so it uses a normal Planora page card instead of a
 * full-screen block, and sends people back to the dashboard. Signed out it is a
 * standalone page that links to the public home page.
 * A missing route is an expected user event, so nothing is logged to the console.
 */
const NotFound = () => {
  const location = useLocation();
  const signedIn = Boolean(getAccessToken());

  if (signedIn) {
    return (
      <TplPage rootClass="wtp-not-found">
        <Card className="wtp-card-sm">
          <TplEmpty
            icon="search"
            title="Page not found"
            body={`There is no page at ${location.pathname}. It may have moved, or the link may be wrong.`}
            action={
              <Link to="/dashboard" className="btn accent">
                Go to dashboard
              </Link>
            }
          />
        </Card>
      </TplPage>
    );
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-sunken px-4">
      <div className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-2 text-xl text-body-text">Page not found</p>
        <p className="mb-6 text-sm text-muted-foreground">There is no page at {location.pathname}.</p>
        <Link to="/" className="text-info underline hover:text-info">
          Return to home
        </Link>
      </div>
    </main>
  );
};

export default NotFound;
