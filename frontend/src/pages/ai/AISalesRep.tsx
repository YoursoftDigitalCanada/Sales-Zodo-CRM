import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Segmented } from "@/components/planora/tpl/ui";
import { TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { aiRepApi } from "@/features/ai-rep/services/ai-rep-service";
import {
  AI_REP_TABS,
  ApprovalsTab,
  KnowledgeTab,
  LeadsTab,
  OverviewTab,
  SettingsTab,
  type AiRepTab,
} from "@/features/ai-rep/components";
import { aiRepKeys } from "@/features/ai-rep/components/useAiRep";
import { ResultsTab } from "@/features/ai-rep/reports/ResultsTab";
import { usePermissionSnapshot } from "@/hooks/usePermissionAccess";
import "@/features/ai-rep/ai-rep.css";

export default function AISalesRepPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") as AiRepTab | null;
  const { isOwnerOrAdmin } = usePermissionSnapshot();
  // Results are business-wide numbers: owners and admins only (the server refuses everyone else too).
  const allowed = AI_REP_TABS.filter((t) => t !== "results" || isOwnerOrAdmin);
  const tab: AiRepTab = requested && allowed.includes(requested) ? requested : "overview";
  const setTab = (next: AiRepTab) => setParams(next === "overview" ? {} : { tab: next }, { replace: true });

  const overview = useQuery({ queryKey: aiRepKeys.overview, queryFn: () => aiRepApi.overview(), refetchInterval: 60_000 });
  const pending = overview.data?.pendingApprovals;

  const items = [
    { value: "overview", label: "Overview", icon: "grid" },
    { value: "leads", label: "Leads", icon: "users" },
    { value: "approvals", label: "Approvals", icon: "checkCircle", count: pending || undefined },
    { value: "knowledge", label: "Knowledge", icon: "note" },
    ...(isOwnerOrAdmin ? [{ value: "results", label: "Results", icon: "chart" }] : []),
    { value: "settings", label: "Settings", icon: "gear" },
  ];

  return (
    <TplPage rootClass="ms-page wtp-ai-rep">
      <TplHead page="/ai/sales-rep" />
      <div className="ai-rep-tabs">
        <Segmented items={items} value={tab} onChange={setTab} label="AI Sales Rep sections" />
      </div>
      {overview.isError && !overview.data && tab !== "overview" ? (
        <TplAlert
          tone="amber"
          action={<button type="button" className="btn soft sm" onClick={() => void overview.refetch()} disabled={overview.isFetching}>{overview.isFetching ? "Loading…" : "Try again"}</button>}
        >
          Could not load the AI Sales Rep summary, so the Approvals count is not shown.
        </TplAlert>
      ) : null}
      {tab === "overview" ? <OverviewTab onTab={setTab} /> : null}
      {tab === "leads" ? <LeadsTab /> : null}
      {tab === "approvals" ? <ApprovalsTab /> : null}
      {tab === "knowledge" ? <KnowledgeTab /> : null}
      {tab === "results" ? <ResultsTab /> : null}
      {tab === "settings" ? <SettingsTab /> : null}
    </TplPage>
  );
}
