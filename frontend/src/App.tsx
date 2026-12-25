// src/App.tsx

import { applyFreshTenantAccess } from "@/features/auth/lib/refresh-tenant-access";
import { lazy, Suspense, type ReactElement, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { GlobalCommandPalette } from "@/components/GlobalCommandPalette";
import { useCalculatorStore } from "@/features/calculator/calculator-store";
import { SessionTakeoverGuard } from "@/components/SessionTakeoverGuard";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { onLiveChange } from "@/lib/live-events";
import { BrowserRouter, Navigate, Routes, Route, useLocation, useNavigate, useParams } from "react-router-dom";
import { ThemeProvider, useTheme } from "next-themes";
import { CopilotContextProvider } from "@/contexts/CopilotContext";
import { WorkspaceShell } from "@/components/shell/WorkspaceShell";
import { SidebarSuppressionContext } from "@/components/shell/WorkspaceNavigation";
import {
  AUTH_ACCESS_UPDATED_EVENT,
  AUTH_STORAGE_KEYS,
  getAccessToken,
  getStoredTenant,
  updateStoredAccessContext,
} from "@/features/auth/lib/auth-storage";
import { getCurrentAccessContext } from "@/features/auth/services/access-context-service";
import { WorkspaceBrandingProvider } from "@/features/settings/context/workspace-branding";
import { getGeneralSettings } from "@/features/settings/services/settings-service";
import { setWorkspaceCurrency } from "@/lib/workspace-currency";
import { canOpenRoute, canPerformAction } from "@/lib/access-control";
import { BlockedRouteRedirect } from "@/components/BlockedRouteRedirect";
import { isMacPlatform } from "@/lib/shortcuts";
import { isOnboardingRequired } from "@/lib/enabled-features";
import {
  isRoofingProductVariant,
  isRoofingPublicMarketingEnabled,
} from "@/lib/public-product-config";
import { toast } from "@/hooks/use-toast";
import { publicRoutes } from "../../corporate-site/public-routes.mjs";
import {
  closeAiShortcutPanel,
  openAiShortcutPanel,
  triggerCreateUiAction,
  triggerExportUiAction,
  triggerImportUiAction,
  triggerSaveUiAction,
} from "@/lib/app-shortcuts";
import {
  normalizeWorkspaceTheme,
  isDeviceFollowingSystemTheme,
  readStoredWorkspaceTheme,
  syncLegacyThemeStorage,
  WORKSPACE_THEME_STORAGE_KEY,
} from "@/lib/workspace-theme";

// Reference v2 design - scoped under .zodo-crm-v2 so it never leaks to non-redesigned pages. The wrapper class is applied per redesigned subtree (app shell + each ported page root), never app-wide, so untouched pages (Dashboard) stay pixel-identical.
import "@/styles/zodo-reference-scoped.css";

// Layout
import Layout from "./components/Layout";
import { FeatureGuard } from "@/components/FeatureGuard";
import { AccessGuard } from "@/components/AccessGuard";

// Route modules are lazy so finance, analytics, PDF, and legacy gated screens
// do not inflate the initial authenticated bundle.

const PRODUCT_TAB_TITLE = "Zodo Sales";
const PRODUCT_FAVICON = "/favicon.svg";
const LandingPage = lazy(() => import("./pages/LandingPage"));
const PlanoraReference = lazy(() => import("./pages/dev/PlanoraReference"));
const ProductPage = lazy(() => import("./pages/ProductPage"));
const ProductAiRoofEstimatorPage = lazy(() => import("./pages/ProductAiRoofEstimatorPage"));
const ProductJobManagementPage = lazy(() => import("./pages/ProductJobManagementPage"));
const ProductCustomerCrmPage = lazy(() => import("./pages/ProductCustomerCrmPage"));
const ProductProposalsPage = lazy(() => import("./pages/ProductProposalsPage"));
const ProductInvoicingPage = lazy(() => import("./pages/ProductInvoicingPage"));
const ProductMobileAppPage = lazy(() => import("./pages/ProductMobileAppPage"));
const SolutionsPage = lazy(() => import("./pages/SolutionsPage"));
const SolutionResidentialRoofersPage = lazy(() => import("./pages/SolutionResidentialRoofersPage"));
const SolutionCommercialRoofingPage = lazy(() => import("./pages/SolutionCommercialRoofingPage"));
const SolutionStormRestorationPage = lazy(() => import("./pages/SolutionStormRestorationPage"));
const SolutionMultiLocationPage = lazy(() => import("./pages/SolutionMultiLocationPage"));
const AIEstimatorPage = lazy(() => import("./pages/AIEstimatorPage"));
const PricingPage = lazy(() => import("./pages/PricingPage"));
const ContactPage = lazy(() => import("./pages/ContactPage"));
const PrivacyPolicyPage = lazy(() => import("./pages/PrivacyPolicyPage"));
const TermsOfServicePage = lazy(() => import("./pages/TermsOfServicePage"));
const SecurityInfoPage = lazy(() => import("./pages/SecurityInfoPage"));
const CompareJobNimbusPage = lazy(() => import("./pages/CompareJobNimbusPage"));
const CompareAccuLynxPage = lazy(() => import("./pages/CompareAccuLynxPage"));
const CompareRoofrPage = lazy(() => import("./pages/CompareRoofrPage"));
const CompareJobProgressPage = lazy(() => import("./pages/CompareJobProgressPage"));
const CompareLeapPage = lazy(() => import("./pages/CompareLeapPage"));
const PublicQuoteView = lazy(() => import("./pages/PublicQuoteView"));
const PublicContractSign = lazy(() => import("./pages/PublicContractSign"));
const Onboarding = lazy(() => import("./pages/Onboarding"));
const TasksPage = lazy(() => import("./pages/Tasks"));
const AllLeads = lazy(() => import("./pages/Leads/AllLeads"));
const Pipeline = lazy(() => import("./pages/Leads/Pipeline"));
const LeadDetailPage = lazy(() => import("./pages/Leads/LeadDetailPage"));
const ClientGroupPage = lazy(() => import("./pages/ClientGroups"));
const LeadSources = lazy(() => import("./pages/LeadSources/LeadSources"));
const LeadSourceDetail = lazy(() => import("./pages/LeadSources/LeadSourceDetail"));
const FormBuilderPage = lazy(() => import("./pages/Forms/FormBuilderPage"));
const PublicFormPage = lazy(() => import("./pages/Forms/PublicFormPage"));
const CalendarPage = lazy(() => import("./pages/Calendar"));
const ClientDetailPage = lazy(() => import("./pages/ClientDetail"));
const InvoiceList = lazy(() => import("./components/invoices/InvoiceList"));
const CreateInvoice = lazy(() => import("./components/invoices/CreateInvoice"));
const Index = lazy(() => import("./pages/Index"));
const NotFound = lazy(() => import("./pages/NotFound"));
const DealsPage = lazy(() => import("./pages/Deals"));
const ProjectDetailPage = lazy(() => import("./pages/ProjectDetail"));
const AddProjectPage = lazy(() => import("./pages/AddProject"));
const ClientListPage = lazy(() => import("./pages/ClientList"));
const OrganizationsPage = lazy(() => import("./pages/Organizations"));
const ClientContactListPage = lazy(() => import("./pages/ClientContactList"));
const KanbanPage = lazy(() => import("./pages/Kanban"));
const AddClientPage = lazy(() => import("./pages/AddClient"));
const LetterBoxPage = lazy(() => import("./pages/LetterBoxPage"));
const FileManagerPage = lazy(() => import("./pages/FileManager"));
const LoginPage = lazy(() => import("./pages/Login"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPassword"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPassword"));
const SignupPage = lazy(() => import("./pages/Signup"));
const UsersPage = lazy(() => import("./pages/Users"));
const InvoicePage = lazy(() => import("./pages/Invoice"));
const InvoiceDetailPage = lazy(() => import("./pages/InvoiceDetail"));
const SubscriptionsPage = lazy(() => import("./pages/Subscriptions"));
const PricingPlansPage = lazy(() => import("./pages/PricingPlans"));
const PaymentsPage = lazy(() => import("./pages/Payments"));
const BookkeepingPage = lazy(() => import("./pages/Bookkeeping"));
const AutomationPage = lazy(() => import("./pages/Automation"));
const ContractsPage = lazy(() => import("./pages/Contracts"));
const ContractCreatorPage = lazy(() => import("./pages/ContractCreator"));
const ChatPage = lazy(() => import("./pages/Chat"));
const TimeTrackingPage = lazy(() => import("./pages/TimeTracking"));
const InspectionListPage = lazy(() => import("./pages/Inspections/InspectionList"));
const InspectionFormPage = lazy(() => import("./pages/Inspections/InspectionForm"));
const InspectionDetailPage = lazy(() => import("./pages/Inspections/InspectionDetail"));
const ServicesPage = lazy(() => import("./pages/ServicesPage"));
const AllEmployeesPage = lazy(() => import("./pages/employees/AllEmployees"));
const DepartmentsPage = lazy(() => import("./pages/employees/Departments"));
const AttendancePage = lazy(() => import("./pages/employees/Attendance"));
const LeaveRequestsPage = lazy(() => import("./pages/employees/LeaveRequests"));
const RoofEstimator = lazy(() => import("./pages/RoofEstimator"));
const RoofEstimatorWizard = lazy(() => import("./pages/RoofEstimatorWizard"));
const RoofEstimatorPolygonEditor = lazy(() => import("./pages/RoofEstimatorPolygonEditor"));
const ConstructionEstimator = lazy(() => import("./pages/ConstructionEstimator"));
const AISalesAssistantPage = lazy(() => import("./pages/ai/AISalesAssistant"));
const AISalesRepPage = lazy(() => import("./pages/ai/AISalesRep"));
const BookingPagesPage = lazy(() => import("./pages/BookingPages"));
const PublicBookingPage = lazy(() => import("./pages/PublicBooking"));
const AIEmailGeneratorPage = lazy(() => import("./pages/ai/AIEmailGenerator"));
const AILeadScoringPage = lazy(() => import("./pages/ai/AILeadScoring"));
const AIDealInsightsPage = lazy(() => import("./pages/ai/AIDealInsights"));
const HelpCenterPage = lazy(() => import("./pages/HelpCenter"));
const IntegrationsPage = lazy(() => import("./pages/integrations/IntegrationsPage"));
const SettingsPage = lazy(() => import("./pages/settings/SettingsPage"));
const AnalyticsPage = lazy(() => import("./pages/analytics/AnalyticsPage"));
const WebsiteAnalyticsPage = lazy(() => import("./pages/WebsiteAnalytics"));
const SharedRecordingPage = lazy(() => import("./pages/SharedRecording"));
const ReportsPage = lazy(() => import("./pages/reports/ReportsPage"));
const QuotesPage = lazy(() => import("./pages/Quotes"));
const ProfilePage = lazy(() => import("./pages/Profile"));
const NotificationsPage = lazy(() => import("./pages/Notifications"));
const NotesPage = lazy(() => import("./pages/crm/NotesPage"));
const DataImportPage = lazy(() => import("./pages/crm/DataImportPage"));
const CallsPage = lazy(() => import("./pages/Calls"));
const SequencesPage = lazy(() => import("./pages/Sequences"));
const EmailTemplatesPage = lazy(() => import("./pages/EmailTemplates"));
const SupportPage = lazy(() => import("./pages/Support"));
const DocumentsPage = lazy(() => import("./pages/Documents"));
const RolesPage = lazy(() => import("./pages/roles/RolesPage"));
const GlobalAiFloatingButton = lazy(() => import("@/components/ai/GlobalAiFloatingButton").then((m) => ({ default: m.GlobalAiFloatingButton })));
const GlobalFloatingCalculator = lazy(() => import("@/features/calculator/GlobalFloatingCalculator").then((m) => ({ default: m.GlobalFloatingCalculator })));

/** How often the signed-in user's role and permissions are re-checked with the server. */
const ACCESS_SYNC_MS = 60_000;


function readAuthCacheScope(): string {
  const tenantId = getStoredTenant()?.id || "";
  try {
    const user = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEYS.user) || "null") as { id?: string } | null;
    return `${tenantId}:${user?.id || ""}`;
  } catch {
    return tenantId;
  }
}

const AuthScopedQueryCache = () => {
  useEffect(() => {
    let currentScope = readAuthCacheScope();
    const handleAccessUpdate = () => {
      const nextScope = readAuthCacheScope();
      if (nextScope !== currentScope) {
        queryClient.clear();
        currentScope = nextScope;
      }
    };

    window.addEventListener(AUTH_ACCESS_UPDATED_EVENT, handleAccessUpdate);
    return () => window.removeEventListener(AUTH_ACCESS_UPDATED_EVENT, handleAccessUpdate);
  }, []);

  return null;
};

const RouteLoadingFallback = () => (
  <div
    className="flex min-h-[240px] items-center justify-center p-6"
    role="status"
    aria-live="polite"
  >
    <div className="h-5 w-5 animate-spin rounded-full border-2 border-border border-t-info" />
    <span className="sr-only">Loading page</span>
  </div>
);

const LegacyExpenseRedirect = () => {
  const { id } = useParams();
  const query = new URLSearchParams({ tab: "transactions" });
  if (id) query.set("expenseId", id);
  return <Navigate to={`/bookkeeping?${query.toString()}`} replace />;
};

const LegacyProjectRedirect = () => {
  const { id } = useParams();
  return <Navigate to={id ? `/deals?dealId=${encodeURIComponent(id)}` : "/deals"} replace />;
};

const BookingsRedirect = () => {
  const { bookingId } = useParams();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  if (bookingId) params.set("bookingId", bookingId);
  const query = params.toString();
  return <Navigate to={`/calendar${query ? `?${query}` : ""}`} replace />;
};

// The expense report lives in Bookkeeping. People who can view reports but not bookkeeping
// go back to Reports with a short explanation instead of bouncing through a blocked page.
const ExpensesReportRedirect = () => {
  if (canOpenRoute("/bookkeeping")) return <Navigate to="/bookkeeping?tab=reports" replace />;
  return <BlockedRouteRedirect to="/reports" reason="permission" />;
};

const LegacyProposalRedirect = () => {
  const location = useLocation();
  const token = new URLSearchParams(location.search).get("token")?.trim();
  if (token) return <Navigate to={`/proposal/sign/${encodeURIComponent(token)}`} replace />;
  // Old /proposal-view/:id links only work with their ?token. Without it there is
  // nothing to look up, so say so instead of firing requests for "invalid".
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 text-center">
      <div className="max-w-md space-y-3">
        <h1 className="text-xl font-semibold text-foreground">This proposal link is incomplete</h1>
        <p className="text-sm text-muted-foreground">
          The link is missing its access code. Ask the person who sent the proposal to send you the link again.
        </p>
      </div>
    </main>
  );
};

const WorkspaceThemeSync = () => {
  const { theme, setTheme } = useTheme();
  const accessToken = getAccessToken();

  useEffect(() => {
    if (isDeviceFollowingSystemTheme()) {
      setTheme("system");
      return;
    }
    const storedTheme = readStoredWorkspaceTheme();
    if (!storedTheme) {
      return;
    }

    setTheme(storedTheme);
    syncLegacyThemeStorage(storedTheme);
  }, [setTheme]);

  useEffect(() => {
    if (!theme || theme === "system") {
      return;
    }

    syncLegacyThemeStorage(normalizeWorkspaceTheme(theme));
  }, [theme]);

  useEffect(() => {
    if (!accessToken) {
      return;
    }

    let cancelled = false;

    const loadWorkspaceTheme = async () => {
      try {
        const general = await getGeneralSettings();
        if (cancelled) return;
        // Home currency for dashboards, reports and other money shown without a record currency.
        setWorkspaceCurrency(general.currency);
        if (isDeviceFollowingSystemTheme()) return;

        const nextTheme = normalizeWorkspaceTheme(general.theme);
        setTheme(nextTheme);
        syncLegacyThemeStorage(nextTheme);
      } catch {
        // Non-blocking: keep the last stored theme if settings are unavailable.
      }
    };

    void loadWorkspaceTheme();

    return () => {
      cancelled = true;
    };
  }, [accessToken, setTheme]);

  return null;
};

const SETTINGS_ROUTE_PERMISSIONS = [
  "settings.view",
  "settings.manage-integrations",
  "emails.view",
  "emails.send",
  "notifications.view",
  "users.view",
  "roles.view",
  "audit.view",
];

const EMAIL_ROUTE_PERMISSIONS = ["emails.view", "emails.send"];

const publicRoofingRoute = (element: ReactElement) =>
  isRoofingPublicMarketingEnabled ? element : <Navigate to="/product" replace />;

const roofingCrmRoute = (element: ReactElement) =>
  isRoofingProductVariant ? element : <Navigate to="/dashboard" replace />;

const resolveCreateRoute = (pathname: string): {
  path: string;
  permissionModule?: string;
  action?: "create";
} | null => {
  if (pathname.startsWith("/quotes") || pathname.startsWith("/proposals")) return { path: "/proposals?action=create", permissionModule: "quotes", action: "create" };
  if (pathname.startsWith("/invoice")) return { path: "/invoice/create", permissionModule: "invoices", action: "create" };
  if (pathname.startsWith("/client-list")) return { path: "/client-list/add", permissionModule: "clients", action: "create" };
  if (pathname.startsWith("/projects") || pathname.startsWith("/deals")) return { path: "/deals?create=1", permissionModule: "projects", action: "create" };
  if (pathname.startsWith("/inspections")) return { path: "/leads", permissionModule: "leads", action: "create" };
  return null;
};

const PUBLIC_SITE_PATHS = new Set([
  "/",
  "/login",
  "/signin",
  "/forgot-password",
  "/reset-password",
  "/signup",
  "/onboarding",
  "/product",
  "/solutions",
  "/ai-estimator",
  "/pricing",
  "/contact",
  "/privacy-policy",
  "/terms-of-service",
  "/security",
  "/compare",
]);

const isPublicPath = (pathname: string): boolean => {
  if (publicRoutes.has(pathname)) return true;
  if (PUBLIC_SITE_PATHS.has(pathname)) {
    return true;
  }
  if (pathname.startsWith("/product/")) {
    return true;
  }
  if (pathname.startsWith("/solutions/")) {
    return true;
  }
  if (pathname.startsWith("/compare/")) {
    return true;
  }
  if (pathname.startsWith("/quote/")) {
    return true;
  }
  if (pathname.startsWith("/proposal/sign/")) {
    return true;
  }
  if (pathname.startsWith("/contract/sign/")) {
    return true;
  }
  if (pathname.startsWith("/proposal-view/")) {
    return true;
  }
  if (pathname.startsWith("/estimate/sign/")) {
    return true;
  }
  if (pathname.startsWith("/forms/")) {
    return true;
  }
  if (pathname.startsWith("/book/")) {
    return true;
  }
  if (pathname.startsWith("/shared-recording/")) {
    return true;
  }
  return false;
};

const AppRoutes = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const openCalculator = useCalculatorStore((state) => state.openCalculator);
  const onboardingLocked =
    Boolean(getAccessToken()) &&
    isOnboardingRequired() &&
    !isPublicPath(location.pathname);
  const showPersistentSidebar = useMemo(
    () => !isPublicPath(location.pathname),
    [location.pathname],
  );
  useEffect(() => {
    // React links leaving the CRM must load the isolated public document, not the old marketing component.
    if (publicRoutes.has(location.pathname)) window.location.replace(window.location.href);
  }, [location.pathname]);

  // The browser tab always carries the Zodo product brand. A workspace's own
  // name and logo appear inside the app (sidebar, documents), never in the tab.
  // A layout effect, so public pages that set their own title in an effect win.
  useLayoutEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    document.title = PRODUCT_TAB_TITLE;

    const existingIcons = Array.from(document.querySelectorAll<HTMLLinkElement>("link[rel~='icon']"));
    const icon = existingIcons[0] || document.createElement("link");
    icon.rel = "icon";
    icon.type = "image/svg+xml";
    icon.href = PRODUCT_FAVICON;

    if (!existingIcons.length) {
      document.head.appendChild(icon);
    }
  }, [location.pathname]);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }

    const root = document.documentElement;
    const userAgent = window.navigator.userAgent;
    const isIosSafari =
      /iP(ad|hone|od)/i.test(userAgent) &&
      /WebKit/i.test(userAgent) &&
      !/(CriOS|FxiOS|EdgiOS|OPiOS|OPT|DuckDuckGo|YaBrowser)/i.test(userAgent);

    const resetBottomOffset = () => {
      root.style.setProperty("--mobile-browser-bottom-offset", "0px");
    };

    if (!isIosSafari || !window.visualViewport) {
      resetBottomOffset();
      return;
    }

    let frameId = 0;

    const updateBottomOffset = () => {
      window.cancelAnimationFrame(frameId);
      frameId = window.requestAnimationFrame(() => {
        const viewport = window.visualViewport;
        if (!viewport) {
          resetBottomOffset();
          return;
        }

        const occludedBottom = Math.max(
          0,
          Math.round(window.innerHeight - viewport.height - viewport.offsetTop),
        );
        const activeElement = document.activeElement;
        const editingField =
          activeElement instanceof HTMLElement &&
          (activeElement.tagName === "INPUT" ||
            activeElement.tagName === "TEXTAREA" ||
            activeElement.tagName === "SELECT" ||
            activeElement.isContentEditable);
        const bottomOffset =
          occludedBottom > 120 && editingField
            ? 0
            : Math.min(80, occludedBottom);

        root.style.setProperty("--mobile-browser-bottom-offset", `${bottomOffset}px`);
      });
    };

    updateBottomOffset();

    window.visualViewport.addEventListener("resize", updateBottomOffset);
    window.visualViewport.addEventListener("scroll", updateBottomOffset);
    window.addEventListener("resize", updateBottomOffset);
    window.addEventListener("orientationchange", updateBottomOffset);

    return () => {
      window.cancelAnimationFrame(frameId);
      window.visualViewport?.removeEventListener("resize", updateBottomOffset);
      window.visualViewport?.removeEventListener("scroll", updateBottomOffset);
      window.removeEventListener("resize", updateBottomOffset);
      window.removeEventListener("orientationchange", updateBottomOffset);
      resetBottomOffset();
    };
  }, []);

  const lastAccessSyncRef = useRef(0);
  const syncAccessContext = useCallback(async (force = false) => {
    if (!getAccessToken()) {
      return;
    }
    // Permissions rarely change; a route change or focus inside a minute reuses the last check.
    const now = Date.now();
    if (!force && now - lastAccessSyncRef.current < ACCESS_SYNC_MS) {
      return;
    }
    lastAccessSyncRef.current = now;

    try {
      const currentAccessContext = await getCurrentAccessContext();
      updateStoredAccessContext({
        employee: currentAccessContext.employee,
        permissions: currentAccessContext.permissions,
      });
      // Pick up modules the workspace gained or lost since sign-in (NEW-069).
      applyFreshTenantAccess(currentAccessContext.tenant);
    } catch {
      // Non-blocking: route/API guards still enforce access server-side.
    }
  }, []);

  const handleOpenHelp = useCallback(() => {
    if (!canOpenRoute("/help")) {
      toast({
        title: "Help Center isn't available",
        description: "Your workspace or role doesn't include the Support module. Ask a workspace admin for access.",
      });
      return;
    }
    navigate("/help");
  }, [navigate]);

  const handleOpenAiAssistant = useCallback(() => {
    openAiShortcutPanel();
  }, []);

  const handleCreateShortcut = useCallback(async () => {
    const createRoute = resolveCreateRoute(location.pathname);
    if (createRoute) {
      if (
        createRoute.permissionModule
        && createRoute.action
        && !canPerformAction(createRoute.permissionModule, createRoute.action)
      ) {
        toast({
          title: "Access denied",
          description: "You no longer have permission to create records from this screen.",
          variant: "destructive",
        });
        return;
      }

      navigate(createRoute.path);
      return;
    }

    const triggered = await triggerCreateUiAction();
    if (!triggered) {
      setCommandPaletteOpen(true);
      toast({
        title: "Choose what to create",
        description: "Pick a create action from the command palette.",
      });
    }
  }, [location.pathname, navigate]);

  useEffect(() => {
    if (!getAccessToken()) {
      return;
    }

    void syncAccessContext();
  }, [location.pathname, syncAccessContext]);

  useEffect(() => {
    if (!getAccessToken()) {
      return;
    }

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        void syncAccessContext();
      }
    };

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncAccessContext();
      }
    }, ACCESS_SYNC_MS);

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    // A role, membership or workspace change arrives as a live signal: re-check now.
    const stopLive = onLiveChange(["access"], () => void syncAccessContext(true));

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      stopLive();
    };
  }, [syncAccessContext]);

  const handleSaveShortcut = useCallback(async () => {
    const triggered = await triggerSaveUiAction();
    if (!triggered) {
      toast({
        title: "No form to save",
        description: "Open a form or editor first, then press Command+S again.",
      });
    }
  }, []);

  const handleExportShortcut = useCallback(async () => {
    const triggered = await triggerExportUiAction();
    if (!triggered) {
      toast({
        title: "No export action found",
        description: "This screen does not have a visible export action right now.",
      });
    }
  }, []);

  const handleImportShortcut = useCallback(async () => {
    const triggered = await triggerImportUiAction();
    if (!triggered) {
      toast({
        title: "No import action found",
        description: "This screen does not have a visible import action right now.",
      });
    }
  }, []);

  useEffect(() => {
    if (!showPersistentSidebar) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const modifier = event.metaKey || event.ctrlKey;
      if (!modifier) {
        if (event.key === "Escape") {
          setCommandPaletteOpen(false);
          closeAiShortcutPanel();
        }
        return;
      }

      const key = event.key.toLowerCase();

      if (key === "k" && !event.shiftKey) {
        event.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      // While typing in a field, leave the browser's and the field's own shortcuts alone
      // (Ctrl+N, Ctrl+S, Ctrl+Shift+I…); only the search shortcut above stays global.
      const target = event.target as HTMLElement | null;
      const typing = Boolean(
        target
          && (target.isContentEditable
            || /^(input|textarea|select)$/i.test(target.tagName)),
      );
      if (typing) return;

      if (key === "p" && event.shiftKey) {
        event.preventDefault();
        setCommandPaletteOpen(true);
        return;
      }

      if (key === "n" && !event.shiftKey) {
        event.preventDefault();
        void handleCreateShortcut();
        return;
      }

      if (key === "/" || key === "?") {
        event.preventDefault();
        handleOpenHelp();
        return;
      }

      if (key === "a" && event.shiftKey) {
        event.preventDefault();
        handleOpenAiAssistant();
        return;
      }

      if (key === "s" && !event.shiftKey) {
        event.preventDefault();
        void handleSaveShortcut();
        return;
      }

      if (key === "e" && event.shiftKey) {
        event.preventDefault();
        void handleExportShortcut();
        return;
      }

      // Ctrl+Shift+I opens the developer tools on Windows and Linux; only take it on a Mac.
      if (key === "i" && event.shiftKey && (event.metaKey || isMacPlatform())) {
        event.preventDefault();
        void handleImportShortcut();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    handleCreateShortcut,
    handleExportShortcut,
    handleImportShortcut,
    handleOpenAiAssistant,
    handleOpenHelp,
    handleSaveShortcut,
    showPersistentSidebar,
  ]);

  if (onboardingLocked) {
    return <Navigate to="/onboarding" replace />;
  }

  if (publicRoutes.has(location.pathname)) return null;

  const routesContent = (
    <SidebarSuppressionContext.Provider value={showPersistentSidebar}>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
        {/* ========== PUBLIC ROUTES ========== */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/product" element={<ProductPage />} />
        <Route path="/product/ai-roof-estimator" element={publicRoofingRoute(<ProductAiRoofEstimatorPage />)} />
        <Route path="/product/job-management" element={<ProductJobManagementPage />} />
        <Route path="/product/customer-crm" element={<ProductCustomerCrmPage />} />
        <Route path="/product/proposals" element={<ProductProposalsPage />} />
        <Route path="/product/invoicing" element={<ProductInvoicingPage />} />
        <Route path="/product/mobile-app" element={<ProductMobileAppPage />} />
        <Route path="/solutions" element={<SolutionsPage />} />
        <Route path="/solutions/residential-roofers" element={publicRoofingRoute(<SolutionResidentialRoofersPage />)} />
        <Route path="/solutions/commercial-roofing" element={publicRoofingRoute(<SolutionCommercialRoofingPage />)} />
        <Route path="/solutions/storm-restoration" element={publicRoofingRoute(<SolutionStormRestorationPage />)} />
        <Route path="/solutions/multi-location" element={publicRoofingRoute(<SolutionMultiLocationPage />)} />
        <Route path="/ai-estimator" element={publicRoofingRoute(<AIEstimatorPage />)} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/terms-of-service" element={<TermsOfServicePage />} />
        <Route path="/security" element={<SecurityInfoPage />} />
        <Route path="/compare" element={isRoofingPublicMarketingEnabled ? <Navigate to="/compare/jobnimbus" replace /> : <Navigate to="/product" replace />} />
        <Route path="/compare/jobnimbus" element={publicRoofingRoute(<CompareJobNimbusPage />)} />
        <Route path="/compare/acculynx" element={publicRoofingRoute(<CompareAccuLynxPage />)} />
        <Route path="/compare/roofr" element={publicRoofingRoute(<CompareRoofrPage />)} />
        <Route path="/compare/jobprogress" element={publicRoofingRoute(<CompareJobProgressPage />)} />
        <Route path="/compare/leap" element={publicRoofingRoute(<CompareLeapPage />)} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signin" element={<LoginPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/quote/:token" element={<PublicQuoteView />} />
        <Route path="/proposal/sign/:token" element={<PublicQuoteView />} />
        <Route path="/contract/sign/:token" element={<PublicContractSign />} />
        <Route path="/proposal-view/:proposalId" element={<LegacyProposalRedirect />} />
        <Route path="/estimate/sign/:token" element={publicRoofingRoute(<PublicQuoteView />)} />
        <Route path="/forms/:publicId" element={<PublicFormPage />} />
        <Route path="/book/manage/:token" element={<PublicBookingPage mode="manage" />} />
        <Route path="/book/:token" element={<PublicBookingPage mode="book" />} />
        <Route path="/shared-recording/:token" element={<SharedRecordingPage />} />

        {/* ========== DASHBOARD ========== */}
        <Route
          path="/dashboard"
          element={
            <AccessGuard permissionModule="dashboard" action="view">
              <Index />
            </AccessGuard>
          }
        />
        <Route
          path="/tasks"
          element={
            <AccessGuard featureId="tasks" permissionModule="tasks" action="view">
              <TasksPage />
            </AccessGuard>
          }
        />

        {/* ========== LEAD ROUTES ========== */}
        <Route path="/deals" element={<AccessGuard featureId="projects" permissionModule="projects" action="view"><DealsPage /></AccessGuard>} />
        <Route path="/pipeline" element={<AccessGuard featureId="kanban" permissionModule="task_pipeline" action="view"><KanbanPage /></AccessGuard>} />
        <Route path="/meetings" element={<AccessGuard featureId="calendar" permissionModule="meetings" action="view"><CalendarPage /></AccessGuard>} />
        <Route path="/proposals" element={<AccessGuard featureId="finance" permissionModule="quotes" action="view"><QuotesPage /></AccessGuard>} />
        <Route path="/subscriptions" element={<AccessGuard featureId="finance" permissionModule="subscriptions" action="view"><SubscriptionsPage /></AccessGuard>} />
        <Route path="/pricing-plans" element={<AccessGuard featureId="finance" permissionModule="pricing_plans" action="view"><PricingPlansPage /></AccessGuard>} />
        <Route path="/payments" element={<AccessGuard featureId="finance" permissionModule="payments" action="view"><PaymentsPage /></AccessGuard>} />
        <Route path="/expenses" element={<Navigate to="/bookkeeping?tab=transactions" replace />} />
        <Route path="/expenses/:id" element={<LegacyExpenseRedirect />} />
        <Route path="/bookkeeping" element={<AccessGuard featureId="finance" permissionModule="bookkeeping" action="view"><BookkeepingPage /></AccessGuard>} />
        <Route path="/automation" element={<AccessGuard featureId="aiAssistant" permissionModule="automation" action="view"><AutomationPage /></AccessGuard>} />
        <Route path="/accounts" element={<AccessGuard featureId="clients" permissionModule="clients" action="view"><OrganizationsPage /></AccessGuard>} />
        <Route path="/organizations" element={<AccessGuard featureId="clients" permissionModule="clients" action="view"><OrganizationsPage /></AccessGuard>} />
        <Route path="/notes" element={<AccessGuard featureId="projects" permissionModule="projects" action="view"><NotesPage /></AccessGuard>} />
        <Route path="/calls" element={<AccessGuard featureId="letterbox" permissionModule="calls" action="view"><CallsPage /></AccessGuard>} />
        <Route path="/call-logs" element={<AccessGuard featureId="letterbox" permissionModule="calls" action="view"><CallsPage /></AccessGuard>} />
        <Route path="/sequences" element={<AccessGuard featureId="letterbox" permissionModule="sequences" action="view"><SequencesPage /></AccessGuard>} />
        <Route path="/email-templates" element={<AccessGuard featureId="letterbox" permissionModule="email_templates" action="view"><EmailTemplatesPage /></AccessGuard>} />
        <Route path="/data-import" element={<AccessGuard featureId="leads" permissionModule="leads" action="import"><DataImportPage /></AccessGuard>} />
        <Route path="/mail" element={<AccessGuard featureId="letterbox" anyOf={EMAIL_ROUTE_PERMISSIONS}><LetterBoxPage /></AccessGuard>} />
        <Route path="/letterbox" element={<Navigate to="/mail" replace />} />
        <Route path="/ai/sales-assistant" element={<AccessGuard featureId="aiAssistant" permissionModule="sales_assistant" action="view"><AISalesAssistantPage /></AccessGuard>} />
        <Route path="/ai/sales-rep" element={<AccessGuard featureId="aiAssistant" permissionModule="sales_assistant" action="view"><AISalesRepPage /></AccessGuard>} />
        <Route path="/booking-pages" element={<AccessGuard featureId="aiAssistant" permissionModule="sales_assistant" action="view"><BookingPagesPage /></AccessGuard>} />
        <Route path="/ai/email-generator" element={<AccessGuard featureId="aiAssistant" permissionModule="email_generator" action="view"><AIEmailGeneratorPage /></AccessGuard>} />
        <Route path="/ai/lead-scoring" element={<AccessGuard featureId="aiAssistant" permissionModule="lead_scoring" action="view"><AILeadScoringPage /></AccessGuard>} />
        <Route path="/ai/deal-insights" element={<AccessGuard featureId="aiAssistant" permissionModule="deal_insights" action="view"><AIDealInsightsPage /></AccessGuard>} />
        <Route path="/forecast" element={<AccessGuard featureId="analytics" permissionModule="forecast" action="view"><AnalyticsPage initialTab="forecast" /></AccessGuard>} />
        <Route path="/website-analytics" element={<AccessGuard featureId="analytics" permissionModule="website_analytics" action="view"><WebsiteAnalyticsPage /></AccessGuard>} />
        <Route
          path="/leads"
          element={
            <AccessGuard featureId="leads" permissionModule="leads" action="view">
              <AllLeads />
            </AccessGuard>
          }
        />
        <Route
          path="/leads/pipeline"
          element={
            <AccessGuard featureId="leads" permissionModule="leads" action="view">
              <Pipeline />
            </AccessGuard>
          }
        />
        <Route
          path="/leads/sources"
          element={
            <AccessGuard featureId="leads" permissionModule="lead-sources" action="view">
              <LeadSources />
            </AccessGuard>
          }
        />
        <Route path="/leads/sources/forms" element={<AccessGuard featureId="leads" permissionModule="forms" action="view"><FormBuilderPage /></AccessGuard>} />
        <Route path="/leads/sources/forms/new" element={<AccessGuard featureId="leads" permissionModule="forms" action="create"><FormBuilderPage /></AccessGuard>} />
        <Route path="/leads/sources/forms/:id" element={<AccessGuard featureId="leads" permissionModule="forms" action="view"><FormBuilderPage /></AccessGuard>} />
        <Route path="/leads/sources/forms/:id/edit" element={<AccessGuard featureId="leads" permissionModule="forms" action="update"><FormBuilderPage /></AccessGuard>} />
        <Route path="/leads/sources/forms/:id/submissions" element={<AccessGuard featureId="leads" permission="forms.submissions.view"><AccessGuard permissionModule="forms" action="view"><FormBuilderPage /></AccessGuard></AccessGuard>} />
        <Route path="/leads/sources/forms/:id/analytics" element={<AccessGuard featureId="leads" permission="forms.analytics.view"><AccessGuard permissionModule="forms" action="view"><FormBuilderPage /></AccessGuard></AccessGuard>} />
        <Route
          path="/lead-sources/:id"
          element={
            <AccessGuard featureId="leads" permissionModule="lead-sources" action="view">
              <LeadSourceDetail />
            </AccessGuard>
          }
        />
        <Route
          path="/leads/:id"
          element={
            <AccessGuard featureId="leads" permissionModule="leads" action="view">
              <LeadDetailPage />
            </AccessGuard>
          }
        />

        <Route path="/inspections" element={roofingCrmRoute(<AccessGuard featureId="leads" permissionModule="leads" action="view"><InspectionListPage /></AccessGuard>)} />
        <Route path="/inspections/new" element={roofingCrmRoute(<AccessGuard featureId="leads" permissionModule="leads" action="create"><InspectionFormPage /></AccessGuard>)} />
        <Route path="/inspections/:id" element={roofingCrmRoute(<AccessGuard featureId="leads" permissionModule="leads" action="view"><InspectionDetailPage /></AccessGuard>)} />

        {/* ========== CLIENT ROUTES ========== */}
        <Route
          path="/client-list"
          element={
            <AccessGuard featureId="clients" permissionModule="clients" action="view">
              <ClientListPage />
            </AccessGuard>
          }
        />
        <Route
          path="/client-list/add"
          element={
            <AccessGuard featureId="clients" permissionModule="clients" action="create">
              <AddClientPage />
            </AccessGuard>
          }
        />
        <Route
          path="/client-list/:id"
          element={
            <AccessGuard featureId="clients" permissionModule="clients" action="view">
              <ClientDetailPage />
            </AccessGuard>
          }
        />
        <Route
          path="/contacts"
          element={
            <AccessGuard featureId="clients" permissionModule="contacts" action="view">
              <ClientContactListPage />
            </AccessGuard>
          }
        />
        <Route path="/client-contact-list" element={<Navigate to="/contacts" replace />} />
        <Route
          path="/client-list/:id/edit"
          element={
            <AccessGuard featureId="clients" permissionModule="clients" action="update">
              <AddClientPage />
            </AccessGuard>
          }
        />
        <Route
          path="/clients/groups"
          element={
            <AccessGuard featureId="clients" permissionModule="groups" action="view">
              <ClientGroupPage />
            </AccessGuard>
          }
        />
        {/* /crm was an in-app marketing page that nothing linked to (UX-213); old links land on the dashboard. */}
        <Route path="/crm" element={<Navigate to="/dashboard" replace />} />

        <Route path="/projects" element={<Navigate to="/deals" replace />} />
        <Route path="/projects/add" element={<Navigate to="/deals?create=1" replace />} />
        <Route path="/projects/:id" element={<AccessGuard featureId="projects" permissionModule="projects" action="view">{isRoofingProductVariant ? <ProjectDetailPage /> : <LegacyProjectRedirect />}</AccessGuard>} />
        <Route path="/projects/:id/edit" element={<AccessGuard featureId="projects" permissionModule="projects" action="update">{isRoofingProductVariant ? <AddProjectPage /> : <LegacyProjectRedirect />}</AccessGuard>} />
        <Route path="/kanban" element={<Navigate to="/pipeline" replace />} />

        {/* ✅ Time Tracking Route */}
        <Route
          path="/time-tracking"
          element={
            <AccessGuard featureId="timeTracking" permissionModule="time-tracking" action="view">
              <TimeTrackingPage />
            </AccessGuard>
          }
        />

        {/* ========== FINANCE ROUTES ========== */}
        <Route
          path="/invoice"
          element={
            <AccessGuard featureId="finance" permissionModule="invoices" action="view">
              <InvoicePage />
            </AccessGuard>
          }
        />
        <Route
          path="/invoice/:id"
          element={
            <AccessGuard featureId="finance" permissionModule="invoices" action="view">
              <InvoiceDetailPage />
            </AccessGuard>
          }
        />
        {/* ========== QUOTES ROUTE ========== */}
        <Route
          path="/quotes"
          element={<Navigate to={`/proposals${location.search}`} replace />}
        />

        {/* ========== NOTIFICATIONS ROUTE ========== */}
        <Route
          path="/notifications"
          element={
            <AccessGuard permissionModule="notifications" action="view">
              <NotificationsPage />
            </AccessGuard>
          }
        />

        {/* ========== SUPPORT ROUTES ========== */}
        <Route
          path="/support/tickets"
          element={
            <AccessGuard featureId="support" permissionModule="support" action="view">
              <SupportPage />
            </AccessGuard>
          }
        />
        <Route
          path="/support/knowledge-base"
          element={
            <AccessGuard featureId="support" permissionModule="support" action="view">
              <SupportPage />
            </AccessGuard>
          }
        />
        <Route
          path="/support/faq"
          element={
            <AccessGuard featureId="support" permissionModule="support" action="view">
              <SupportPage />
            </AccessGuard>
          }
        />

        {/* ========== DOCUMENTS ROUTE ========== */}
        <Route
          path="/documents"
          element={
            <AccessGuard featureId="files" permissionModule="files" action="view">
              <DocumentsPage />
            </AccessGuard>
          }
        />
        <Route
          path="/contracts"
          element={
            <AccessGuard featureId="finance" permissionModule="contracts" action="view">
              <ContractsPage />
            </AccessGuard>
          }
        />
        <Route
          path="/contracts/new"
          element={
            <AccessGuard featureId="finance" permissionModule="contracts" action="create">
              <ContractCreatorPage />
            </AccessGuard>
          }
        />
        <Route
          path="/contracts/:id/edit"
          element={
            <AccessGuard featureId="finance" permissionModule="contracts" action="update">
              <ContractCreatorPage />
            </AccessGuard>
          }
        />
        <Route
          path="/contracts/:id"
          element={
            <AccessGuard featureId="finance" permissionModule="contracts" action="view">
              <ContractsPage />
            </AccessGuard>
          }
        />

        {/* Invoice routes using Layout wrapper */}
        <Route element={<Layout />}>
          <Route
            path="/invoice/list"
            element={
              <AccessGuard featureId="finance" permissionModule="invoices" action="view">
                <InvoiceList />
              </AccessGuard>
            }
          />
          <Route
            path="/invoice/create"
            element={
              <AccessGuard featureId="finance" permissionModule="invoices" action="create">
                <CreateInvoice />
              </AccessGuard>
            }
          />
          <Route
            path="/invoice/:id/edit"
            element={
              <AccessGuard featureId="finance" permissionModule="invoices" action="update">
                <CreateInvoice />
              </AccessGuard>
            }
          />
          {/* ✅ NEW: Employee Management Routes */}
          <Route
            path="/employees"
            element={
              <AccessGuard featureId="team" permissionModule="employees" action="view">
                <AllEmployeesPage />
              </AccessGuard>
            }
          />
          <Route
            path="/employees/all"
            element={
              <AccessGuard featureId="team" permissionModule="employees" action="view">
                <AllEmployeesPage />
              </AccessGuard>
            }
          />
          <Route
            path="/employees/departments"
            element={
              <AccessGuard featureId="team" permissionModule="employees" action="view">
                <DepartmentsPage />
              </AccessGuard>
            }
          />
          <Route
            path="/employees/attendance"
            element={
              <AccessGuard featureId="team" permissionModule="employees" action="view">
                <AttendancePage />
              </AccessGuard>
            }
          />
          <Route
            path="/employees/leave-requests"
            element={
              <AccessGuard featureId="team" permissionModule="employees" action="view">
                <LeaveRequestsPage />
              </AccessGuard>
            }
          />
        </Route>

        {/* ========== BUSINESS ROUTES ========== */}
        <Route path="/services" element={<AccessGuard featureId="finance" permissionModule="services" action="view"><ServicesPage /></AccessGuard>} />
        {/* Bookings live in the Calendar now; keep old links and bookmarks working. */}
        <Route path="/bookings" element={<BookingsRedirect />} />
        <Route path="/bookings/:bookingId" element={<BookingsRedirect />} />
        {/* <Route
          path="/bookings"
          element={
            <FeatureGuard featureId="calendar">
              <BookingsPage />
            </FeatureGuard>
          }
        /> */}
        {/* <Route
          path="/booking-pages"
          element={
            <FeatureGuard featureId="calendar">
              <BookingPagesPage />
            </FeatureGuard>
          }
        /> */}
        {/* <Route
          path="/ecommerce"
          element={
            <FeatureGuard featureId="api">
              <EcommercePage />
            </FeatureGuard>
          }
        /> */}

        {/* ========== TEAM / EMPLOYEE ROUTES ========== */}
        {/* Legacy employee page */}



        {/* Other Team Routes */}
        <Route
          path="/users"
          element={
            <AccessGuard featureId="team" permissionModule="users" action="view">
              <UsersPage />
            </AccessGuard>
          }
        />


        {/* ========== COMMUNICATION ROUTES ========== */}
        <Route
          path="/filemanager"
          element={
            <AccessGuard featureId="files" permissionModule="files" action="view">
              <FileManagerPage />
            </AccessGuard>
          }
        />
        <Route
          path="/calendar"
          element={
            <AccessGuard featureId="calendar" permissionModule="calendar" action="view">
              <CalendarPage />
            </AccessGuard>
          }
        />
        <Route path="/profile" element={<ProfilePage />} />

        {/* ✅ Chat Route */}
        <Route
          path="/chats"
          element={
            <AccessGuard featureId="chat" permissionModule="chat" action="view">
              <ChatPage />
            </AccessGuard>
          }
        />

        {/* ========== SETTINGS ROUTES ========== */}
        <Route path="/reports" element={<AccessGuard featureId="reports" permissionModule="reports" tenantModules={["reports"]} action="view"><ReportsPage /></AccessGuard>} />
        <Route path="/settings" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/profile" element={<SettingsPage />} />
        <Route path="/settings/appearance" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/general" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/company" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/billing" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/email" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/security" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/notifications" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/channels" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/team" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><SettingsPage /></AccessGuard>} />
        <Route path="/settings/integrations" element={<Navigate to="/integrations" replace />} />
        <Route path="/settings/integrations/whatsapp" element={<Navigate to="/integrations?focus=whatsapp" replace />} />
        <Route path="/integrations/whatsapp" element={<Navigate to="/integrations?focus=whatsapp" replace />} />
        <Route path="/onboarding" element={<Onboarding />} />

        {/* ========== AI MODULES ========== */}
        <Route
          path="/roof-estimator"
          element={roofingCrmRoute(
            <AccessGuard featureId="roofEstimator" permissionModule="roof-estimator" action="view">
              <RoofEstimator />
            </AccessGuard>
          )}
        />
        <Route
          path="/roof-estimator/new"
          element={roofingCrmRoute(
            <AccessGuard featureId="roofEstimator" permissionModule="roof-estimator" action="create">
              <RoofEstimatorWizard />
            </AccessGuard>
          )}
        />
        <Route
          path="/roof-estimator/:id/edit"
          element={roofingCrmRoute(
            <AccessGuard featureId="roofEstimator" permissionModule="roof-estimator" action="update">
              <RoofEstimatorWizard />
            </AccessGuard>
          )}
        />
        <Route
          path="/roof-estimator/editor"
          element={roofingCrmRoute(
            <AccessGuard featureId="roofEstimator" permissionModule="roof-estimator" action="create">
              <RoofEstimatorPolygonEditor />
            </AccessGuard>
          )}
        />
        <Route
          path="/construction-estimator"
          element={roofingCrmRoute(
            <AccessGuard featureId="roofEstimator" permissionModule="roof-estimator" action="create">
              <ConstructionEstimator />
            </AccessGuard>
          )}
        />
        <Route
          path="/construction-estimator/:id"
          element={roofingCrmRoute(
            <AccessGuard featureId="roofEstimator" permissionModule="roof-estimator" action="view">
              <ConstructionEstimator />
            </AccessGuard>
          )}
        />

        {/* ========== HELP CENTER ========== */}
        <Route path="/help" element={<AccessGuard featureId="support" permissionModule="support" action="view"><HelpCenterPage /></AccessGuard>} />

        {/* ========== INTEGRATIONS ========== */}
        <Route path="/integrations" element={<AccessGuard anyOf={SETTINGS_ROUTE_PERMISSIONS}><IntegrationsPage /></AccessGuard>} />

        {/* ========== ANALYTICS ========== */}
        <Route
          path="/analytics"
          element={
            <AccessGuard featureId="analytics" permissionModule="analytics" action="view">
              <AnalyticsPage />
            </AccessGuard>
          }
        />

        {/* ========== REPORTS ========== */}
        <Route
          path="/reports/sales"
          element={
            <AccessGuard featureId="reports" permissionModule="reports" tenantModules={["reports"]} action="view">
              <ReportsPage />
            </AccessGuard>
          }
        />
        <Route
          path="/reports/revenue"
          element={
            <AccessGuard featureId="reports" permissionModule="reports" tenantModules={["reports"]} action="view">
              <ReportsPage />
            </AccessGuard>
          }
        />
        <Route
          path="/reports/expenses"
          element={<ExpensesReportRedirect />}
        />
        <Route
          path="/reports/custom"
          element={
            <AccessGuard featureId="reports" permissionModule="reports" tenantModules={["reports"]} action="view">
              <ReportsPage />
            </AccessGuard>
          }
        />

        {/* ========== ROLES ========== */}
        <Route
          path="/roles"
          element={
            <AccessGuard featureId="team" permissionModule="roles" action="view">
              <RolesPage />
            </AccessGuard>
          }
        />

        {/* Design kit reference, development builds only */}
        {import.meta.env.DEV ? <Route path="/design/planora" element={<PlanoraReference />} /> : null}

        {/* ========== 404 CATCH-ALL ========== */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </SidebarSuppressionContext.Provider>
  );

  return (
    <>
      {showPersistentSidebar ? (
        <WorkspaceShell
          onOpenSearch={() => setCommandPaletteOpen(true)}
          onCreate={() => void handleCreateShortcut()}
          onSave={() => void handleSaveShortcut()}
          onExport={() => void handleExportShortcut()}
        >
          {routesContent}
        </WorkspaceShell>
      ) : (
        routesContent
      )}
      {showPersistentSidebar ? (
        <>
          <GlobalCommandPalette
            open={commandPaletteOpen}
            onOpenChange={setCommandPaletteOpen}
            onCreate={() => void handleCreateShortcut()}
            onExport={() => void handleExportShortcut()}
            onImport={() => void handleImportShortcut()}
            onOpenHelp={handleOpenHelp}
            onOpenAi={handleOpenAiAssistant}
            onOpenCalculator={() => openCalculator()}
          />
          <SessionTakeoverGuard />
          {/* Loaded after the first paint: they pull in the animation and drag/resize libraries. */}
          <Suspense fallback={null}>
            <GlobalAiFloatingButton />
            <GlobalFloatingCalculator />
          </Suspense>
        </>
      ) : null}
    </>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <AuthScopedQueryCache />
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem storageKey={WORKSPACE_THEME_STORAGE_KEY}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
          <WorkspaceBrandingProvider>
            <CopilotContextProvider>
              <WorkspaceThemeSync />
              <AppRoutes />
            </CopilotContextProvider>
          </WorkspaceBrandingProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
