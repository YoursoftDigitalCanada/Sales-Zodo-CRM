import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Segmented } from "@/components/planora/tpl/ui";
import { TplHead, TplPage } from "@/pages/workspace-tpl/parts";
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
import "@/features/ai-rep/ai-rep.css";

export default function AISalesRepPage() {
  const [params, setParams] = useSearchParams();
  const requested = params.get("tab") as AiRepTab | null;
  const tab: AiRepTab = requested && AI_REP_TABS.includes(requested) ? requested : "overview";
  const setTab = (next: AiRepTab) => setParams(next === "overview" ? {} : { tab: next }, { replace: true });

  const overview = useQuery({ queryKey: aiRepKeys.overview, queryFn: () => aiRepApi.overview(), refetchInterval: 60_000 });
  const pending = overview.data?.pendingApprovals;

  const items = [
    { value: "overview", label: "Overview", icon: "grid" },
    { value: "leads", label: "Leads", icon: "users" },
    { value: "approvals", label: "Approvals", icon: "checkCircle", count: pending || undefined },
    { value: "knowledge", label: "Knowledge", icon: "note" },
    { value: "settings", label: "Settings", icon: "gear" },
  ];

  return (
    <TplPage rootClass="ms-page wtp-ai-rep">
      <TplHead page="/ai/sales-rep" />
      <div className="ai-rep-tabs">
        <Segmented items={items} value={tab} onChange={setTab} label="AI Sales Rep sections" />
      </div>
      {tab === "overview" ? <OverviewTab onTab={setTab} /> : null}
      {tab === "leads" ? <LeadsTab /> : null}
      {tab === "approvals" ? <ApprovalsTab /> : null}
      {tab === "knowledge" ? <KnowledgeTab /> : null}
      {tab === "settings" ? <SettingsTab /> : null}
    </TplPage>
  );
}
