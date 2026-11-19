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
      <Button onClick={() => mutation.mutate(false)} disabled={!leadId || !available || mutation.isPending}>
        {mutation.isPending ? "Scoring..." : "Re-score Lead"}
      </Button>
      {mutation.isError ? <p role="alert" className="text-sm text-destructive">Unable to score this lead. Please try again.</p> : null}
      {result ? (
        <section className="space-y-4 border-t border-border pt-5">
          <div><p className="text-4xl font-semibold text-primary">{formatLeadScore(result.score, result.scoreMax)}</p><p className="mt-1 text-sm font-medium text-foreground">{result.temperature}</p></div>
          <p className="text-sm text-muted-foreground">{result.recommendedNextAction}</p>
          <ul className="list-disc space-y-2 pl-5 text-sm text-muted-foreground">{(result.reasons || []).map((reason: string) => <li key={reason}>{reason}</li>)}</ul>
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
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="crm-page-header">
          <div className="flex items-center gap-3">
            <Button asChild variant="ghost" size="icon" className="shrink-0" title={backLabel}><Link to={leadId ? `/leads/${encodeURIComponent(leadId)}` : "/leads"} aria-label={backLabel}><ArrowLeft className="h-5 w-5" /></Link></Button>
            <CrmPageHeaderMeta page="/ai/lead-scoring" />
          </div>
        </header>
        <AiRecordPicker label="Lead" value={leadId} options={leadOptions} onChange={(value) => {
          setSearchParams((current) => { const next = new URLSearchParams(current); next.set("leadId", value); return next; }, { replace: true });
        }} placeholder="Choose a lead to score" searchPlaceholder="Search lead name or email..." loading={leadsQuery.isLoading && !selectedLeadQuery.data} />
        {leadsQuery.isError || selectedLeadQuery.isError ? <p role="alert" className="text-sm text-destructive">Unable to load lead information. Please refresh and try again.</p> : null}
        <ScoringResult key={leadId} leadId={leadId} available={Boolean(selectedLeadQuery.data)} />
      </div>
    </div>
  );
}
