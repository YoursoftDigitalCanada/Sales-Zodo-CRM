// The Planora app frame around every signed-in CRM route:
// page background → rounded frame → [violet band | top bar + page].
import { Fragment, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useWorkspaceCurrency } from "@/lib/workspace-currency";
import { AppRail } from "./AppRail";
import { PageStage } from "./PageStage";
import { WorkspaceNavigationProvider } from "./WorkspaceNavigation";
import { WorkspaceTopBar } from "./WorkspaceTopBar";

interface WorkspaceShellProps {
  children: ReactNode;
  onOpenSearch: () => void;
  onCreate: () => void;
  onSave: () => void;
  onExport: () => void;
}

export function WorkspaceShell({ children, onOpenSearch, onCreate, onSave, onExport }: WorkspaceShellProps) {
  const location = useLocation();
  const currency = useWorkspaceCurrency();
  return (
    <WorkspaceNavigationProvider>
      <div className="pl-app">
        <div className="pl-shell">
          <AppRail />
          <div className="pl-content" data-crm-route={location.pathname} data-testid="crm-reference-workspace">
            <WorkspaceTopBar onOpenSearch={onOpenSearch} onCreate={onCreate} onSave={onSave} onExport={onExport} />
            <main className="pl-main">
              <PageStage path={location.pathname}>
                {/* Redraw the page when the workspace currency loads or changes, so tpl money formats pick it up. */}
                <Fragment key={currency}>{children}</Fragment>
              </PageStage>
            </main>
          </div>
        </div>
      </div>
    </WorkspaceNavigationProvider>
  );
}
