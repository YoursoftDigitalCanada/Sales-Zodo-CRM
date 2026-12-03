import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { CrmPageHeaderMeta } from "@/components/crm/CrmPageHeader";
import { Button } from "@/components/ui/button";
import { AiRecordPicker, type AiRecordOption } from "@/features/sales-ai/components/AiRecordPicker";
import { getLeadById, getLeads } from "@/features/leads/services/leads-service";
import { formatLeadScore } from "@/features/leads/lead-presentation";
import { scoreLead } from "@/features/sales-ai";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";

function ScoringResult({ leadId, available }: { leadId: string; available: boolean }) {
  const queryClient = useQueryClient();
  const canUpdate = useCanPerformAction("leads", "update");
  const mutation = useMutation({
    mutationFn: (confirmUpdate: boolean) => scoreLead({ leadId, confirmUpdate }),
    onSuccess: (_result, confirmed) => {
      if (confirmed) void queryClient.invalidateQueries({ queryKey: ["ai-records", "leads"] });
    },
  });
  const result = mutation.data;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => mutation.mutate(false)} disabled={!leadId || !available || mutation.isPending}>
          {mutation.isPending ? "Scoring..." : "Re-score Lead"}
        </Button>
        {!leadId ? <p className="text-xs text-muted-foreground">Select a lead above to run AI scoring.</p> : null}
      </div>
      {mutation.isError ? <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">Unable to score this lead. Please try again.</p> : null}
      {result ? (
        <section className="space-y-4 border-t border-border pt-5">
          <div className="flex flex-wrap items-center gap-4">
            <div className="rounded-2xl bg-primary/10 px-5 py-4 text-center">
              <p className="text-4xl font-extrabold tracking-[-0.03em] text-primary">{formatLeadScore(result.score, result.scoreMax)}</p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">AI Score</p>
            </div>
            <span className="rounded-full bg-brand-surface px-4 py-1.5 text-sm font-semibold text-brand-active">{result.temperature}</span>
          </div>
          <p className="rounded-xl border border-border bg-background px-4 py-3 text-sm text-muted-foreground">{result.recommendedNextAction}</p>
          <ul className="space-y-2 rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground">{(result.reasons || []).map((reason: string) => <li key={reason} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />{reason}</li>)}</ul>
          {canUpdate ? <Button onClick={() => mutation.mutate(true)} disabled={mutation.isPending || (mutation.isSuccess && mutation.variables === true)}>Apply Score to Lead</Button> : null}
          {mutation.isSuccess && mutation.variables === true ? <p role="status" className="text-sm text-success">Score applied to lead.</p> : null}
        </section>
      ) : null}
    </div>
  );
}

export default function AILeadScoringPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const leadId = searchParams.get("leadId") || "";
  const leadsQuery = useQuery({ queryKey: ["ai-records", "leads"], queryFn: () => getLeads({ limit: 200 }) });
  const selectedLeadQuery = useQuery({
    queryKey: ["ai-records", "leads", leadId],
    queryFn: () => getLeadById(leadId),
    enabled: Boolean(leadId),
  });
  const records = [...(leadsQuery.data || [])];
  if (selectedLeadQuery.data && !records.some((lead) => String(lead.id) === leadId)) records.unshift(selectedLeadQuery.data);
  const leadOptions = records.map((lead) => ({
    id: String(lead.id),
    label: [lead.firstName, lead.lastName].filter(Boolean).join(" ") || String(lead.fullName || lead.email || "Lead"),
    detail: [lead.email, lead.organization || lead.companyName].filter(Boolean).join(" · "),
  } satisfies AiRecordOption));
  const backLabel = leadId ? "Back to lead" : "Back to leads";
  return (
    <div className="page-shell">
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 py-5 md:px-6">
        <header className="crm-page-header">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="icon" className="shrink-0" title={backLabel}><Link to={leadId ? `/leads/${encodeURIComponent(leadId)}` : "/leads"} aria-label={backLabel}><ArrowLeft className="h-5 w-5" /></Link></Button>
            <CrmPageHeaderMeta page="/ai/lead-scoring" />
          </div>
        </header>
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <AiRecordPicker label="Lead" value={leadId} options={leadOptions} onChange={(value) => {
            setSearchParams((current) => { const next = new URLSearchParams(current); next.set("leadId", value); return next; }, { replace: true });
          }} placeholder="Choose a lead to score" searchPlaceholder="Search lead name or email..." loading={leadsQuery.isLoading && !selectedLeadQuery.data} />
          {leadsQuery.isError || selectedLeadQuery.isError ? <p role="alert" className="mt-3 text-sm text-destructive">Unable to load lead information. Please refresh and try again.</p> : null}
          <div className="mt-5">
            <ScoringResult key={leadId} leadId={leadId} available={Boolean(selectedLeadQuery.data)} />
          </div>
        </div>
      </div>
    </div>
  );
}
