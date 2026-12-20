import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Card, CardHead, Chip } from "@/components/planora/tpl/ui";
import { Icon, TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { Textarea } from "@/components/ui/textarea";
import { AiRecordPicker, type AiRecordOption } from "@/features/sales-ai/components/AiRecordPicker";
import { getProjects } from "@/features/projects/services/projects-service";
import { getDealInsights } from "@/features/sales-ai";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { copyText } from "@/components/planora/tpl/files";

export default function AIDealInsightsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [dealId, setDealId] = useState("");
  const [result, setResult] = useState<any>(null);
  const [contextMessage, setContextMessage] = useState("");
  const handledContextRef = useRef("");
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const { toast } = useToast();
  const canUseInsights = useCanPerformAction("deal_insights", "view");
  const targetType = String(searchParams.get("targetType") || "").trim().toLowerCase();
  const requestedDealId = searchParams.get("dealId")?.trim()
    || (["deal", "project", "opportunity"].includes(targetType) ? searchParams.get("targetId")?.trim() || "" : "");
  const dealsQuery = useQuery({ queryKey: ["ai-records", "deals"], queryFn: () => getProjects({ limit: 200, sortBy: "updatedAt", sortOrder: "desc" }) });
  const dealOptions = useMemo(() => (dealsQuery.data || []).map((deal: any) => ({
      id: String(deal.id),
      label: deal.organization || deal.name || "Deal",
      detail: [deal.client?.clientName, deal.dealStatus].filter(Boolean).join(" · "),
    } satisfies AiRecordOption)), [dealsQuery.data]);
  const mutation = useMutation({ mutationFn: () => getDealInsights({ dealId }), onSuccess: setResult });

  useEffect(() => {
    if (!requestedDealId || handledContextRef.current === requestedDealId || dealsQuery.isLoading) return;
    handledContextRef.current = requestedDealId;
    const option = dealOptions.find((deal) => deal.id === requestedDealId);
    if (option) {
      setDealId(option.id);
      setContextMessage(`Deal selected from CRM: ${option.label}`);
      return;
    }

    setContextMessage("The linked deal was not found or is not available to your account.");
    const next = new URLSearchParams(searchParams);
    ["dealId", "targetType", "targetId"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  }, [dealOptions, dealsQuery.isLoading, requestedDealId, searchParams, setSearchParams]);

  /* The top bar's "Run Insights" action: analyze the chosen deal, or point at the picker. */
  useEffect(() => {
    const onRun = () => {
      if (!canUseInsights) {
        toast({ title: "Access denied", description: "You do not have permission to use deal insights.", variant: "destructive" });
        return;
      }
      if (mutation.isPending) return;
      if (!dealId) {
        const picker = pickerRef.current?.querySelector<HTMLElement>('[role="combobox"]');
        picker?.scrollIntoView({ behavior: "smooth", block: "center" });
        picker?.focus();
        picker?.click();
        toast({ title: "Choose a deal first", description: "Pick the deal you want analyzed, then run insights." });
        return;
      }
      mutation.mutate();
    };
    window.addEventListener("zodo:deal-insights-run", onRun);
    return () => window.removeEventListener("zodo:deal-insights-run", onRun);
  }, [canUseInsights, dealId, mutation, toast]);

  const risk = String(result?.riskLevel || "").toLowerCase();
  const templateEmail = Boolean(result) && result.aiAvailable !== true;
  const copyEmail = async () => {
    const ok = await copyText(result?.suggestedEmail || "");
    toast({ title: ok ? "Email copied" : "Copy blocked by the browser" });
  };
  const riskTone = risk.includes("high") ? "red" : risk.includes("medium") ? "amber" : risk ? "green" : "muted";
  return (
    <TplPage rootClass="wtp-ai-tool">
      <TplHead page="/ai/deal-insights" />
      <Card d={120}>
        <CardHead title="Deal Insights" sub="Risk level, likely blocker and next step are worked out with fixed rules from the deal's stage, activity and open tasks, plus a follow-up email draft." />
        <div className="wtp-ai-pick" ref={pickerRef}>
          <AiRecordPicker label="Deal" value={dealId} options={dealOptions} onChange={(value) => { setDealId(value); setResult(null); setContextMessage(""); mutation.reset(); }} placeholder="Choose a deal to analyze" searchPlaceholder="Search deal or organization..." loading={dealsQuery.isLoading} />
          <button type="button" className="btn accent" onClick={() => mutation.mutate()} disabled={!dealId || mutation.isPending}>
            <Icon name="sparkle" size={17} /> {mutation.isPending ? "Analyzing…" : "Analyze Deal"}
          </button>
        </div>
        {dealsQuery.isError ? (
          <div style={{ marginTop: 14 }}>
            <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void dealsQuery.refetch()} disabled={dealsQuery.isFetching}>{dealsQuery.isFetching ? "Loading…" : "Try again"}</button>}>
              Could not load your deals, so there is nothing to pick yet.
            </TplAlert>
          </div>
        ) : null}
        {mutation.isError ? <div style={{ marginTop: 14 }}><TplAlert>Unable to analyze this deal. Please try again.</TplAlert></div> : null}
        {contextMessage ? (
          <div style={{ marginTop: 14 }}>
            <TplAlert tone={dealId ? "accent" : "red"}><span role="status">{contextMessage}</span></TplAlert>
          </div>
        ) : null}
      </Card>
      {result ? (
        <div className="wtp-grid">
          <Card d={200}>
            <CardHead title="Assessment" sub="Rule-based: from stage, last activity, open tasks and proposal status." />
            <ul className="wtp-list">
              <li className="wtp-item">
                <div>
                  <small>Risk Level</small>
                  <strong className="wtp-ai-big">{result.riskLevel}</strong>
                </div>
                <Chip tone={riskTone} dot>{result.riskLevel}</Chip>
              </li>
              <li className="wtp-item">
                <div>
                  <small>Stuck Reason</small>
                  <span className="wtp-prose">{result.stuckReason}</span>
                </div>
              </li>
              <li className="wtp-item">
                <div>
                  <small>Next Best Action</small>
                  <span className="wtp-prose">{result.nextBestAction}</span>
                </div>
              </li>
            </ul>
          </Card>
          <Card d={260}>
            <CardHead
              title="Suggested Email"
              sub={templateEmail ? "Standard template: AI writing is not set up for this workspace. Edit it before sending." : "Drafted by AI. Review it before sending."}
            >
              <button type="button" className="btn outline sm" onClick={copyEmail} disabled={!result.suggestedEmail}>
                <Icon name="copy" size={15} /> Copy
              </button>
            </CardHead>
            <Textarea className="min-h-[260px]" value={result.suggestedEmail || ""} readOnly aria-label="Suggested email" />
          </Card>
        </div>
      ) : null}
    </TplPage>
  );
}
