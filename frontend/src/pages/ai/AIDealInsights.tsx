import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AiRecordPicker, type AiRecordOption } from "@/features/sales-ai/components/AiRecordPicker";
import { getProjects } from "@/features/projects/services/projects-service";
import { getDealInsights } from "@/features/sales-ai";

export default function AIDealInsightsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [dealId, setDealId] = useState("");
  const [result, setResult] = useState<any>(null);
  const [contextMessage, setContextMessage] = useState("");
  const handledContextRef = useRef("");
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

  return (
    <div className="page-shell">
      <div className="mx-auto max-w-4xl space-y-5">
        <div className="flex items-center gap-3"><div className="rounded-lg bg-primary/10 p-2 text-primary"><Lightbulb /></div><div><h1 className="crm-toolbar-title">Deal Insights AI</h1><p className="text-sm text-muted-foreground">Analyze risk, stuck reasons, next best action, and follow-up messaging.</p></div></div>
        <section className="rounded-card border border-border bg-card p-5"><div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><AiRecordPicker label="Deal" value={dealId} options={dealOptions} onChange={setDealId} placeholder="Choose a deal to analyze" searchPlaceholder="Search deal or organization..." loading={dealsQuery.isLoading} /><Button onClick={() => mutation.mutate()} disabled={!dealId || mutation.isPending}>Analyze Deal</Button></div>{contextMessage ? <p role="status" className={`mt-3 text-sm ${dealId ? "text-brand-active" : "text-destructive"}`}>{contextMessage}</p> : null}</section>
        {result ? <section className="grid gap-4 rounded-card border border-border bg-card p-5 md:grid-cols-2"><div><p className="text-sm text-muted-foreground">Risk Level</p><p className="text-2xl font-semibold text-foreground">{result.riskLevel}</p><p className="mt-4 text-sm font-semibold text-foreground">Stuck Reason</p><p className="text-sm text-muted-foreground">{result.stuckReason}</p><p className="mt-4 text-sm font-semibold text-foreground">Next Best Action</p><p className="text-sm text-muted-foreground">{result.nextBestAction}</p></div><div><p className="text-sm font-semibold text-foreground">Suggested Email</p><Textarea className="mt-2 min-h-[260px]" value={result.suggestedEmail || ""} readOnly /></div></section> : null}
      </div>
    </div>
  );
}
