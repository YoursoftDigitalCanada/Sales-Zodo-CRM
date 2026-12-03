import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { PieChart } from "lucide-react";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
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
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5 md:px-6">
        <header className="crm-page-header">
          <CrmPageHeaderMeta page="/ai/deal-insights" />
        </header>
        <section className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><PieChart size={18} /></div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Deal Intelligence</h2>
              <p className="text-[11px] text-muted-foreground">Risk signals, next-best actions and a drafted follow-up email per deal.</p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end"><AiRecordPicker label="Deal" value={dealId} options={dealOptions} onChange={setDealId} placeholder="Choose a deal to analyze" searchPlaceholder="Search deal or organization..." loading={dealsQuery.isLoading} /><Button onClick={() => mutation.mutate()} disabled={!dealId || mutation.isPending}>Analyze Deal</Button></div>
          {contextMessage ? <p role="status" className={`mt-3 text-sm ${dealId ? "text-brand-active" : "text-destructive"}`}>{contextMessage}</p> : null}
        </section>
        {result ? (
          <section className="grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-soft md:grid-cols-2">
            <div className="space-y-3">
              <div className="rounded-xl border border-border bg-background p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Risk Level</p>
                <p className="mt-1 text-2xl font-extrabold tracking-[-0.03em] text-foreground">{result.riskLevel}</p>
              </div>
              <div className="rounded-xl border border-border bg-background p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Stuck Reason</p>
                <p className="mt-1 text-sm text-muted-foreground">{result.stuckReason}</p>
              </div>
              <div className="rounded-xl border border-border bg-background p-4">
                <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Next Best Action</p>
                <p className="mt-1 text-sm text-muted-foreground">{result.nextBestAction}</p>
              </div>
            </div>
            <div>
              <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Suggested Email</p>
              <Textarea className="min-h-[260px]" value={result.suggestedEmail || ""} readOnly />
            </div>
          </section>
        ) : null}
      </div>
    </div>
  );
}
