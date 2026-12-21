import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Card, CardHead, Chip, Ring } from "@/components/planora/tpl/ui";
import { Icon, TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { AiRecordPicker, type AiRecordOption } from "@/features/sales-ai/components/AiRecordPicker";
import { getLeadById, getLeads } from "@/features/leads/services/leads-service";
import { formatLeadScore } from "@/features/leads/lead-presentation";
import { scoreLead } from "@/features/sales-ai";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { useToast } from "@/components/ui/use-toast";

const TEMPERATURE: Record<string, { label: string; tone: string }> = {
  HOT: { label: "Hot", tone: "red" },
  WARM: { label: "Warm", tone: "amber" },
  COLD: { label: "Cold", tone: "accent" },
};

/** "HOT" -> Hot in red, "WARM" -> Warm in amber, "COLD" -> Cold; anything else as written. */
function temperatureChip(value: unknown) {
  const key = String(value || "").trim().toUpperCase();
  return TEMPERATURE[key] || { label: key ? key.charAt(0) + key.slice(1).toLowerCase() : "Unknown", tone: "muted" };
}

function ScoringResult({ leadId, available, onNeedLead }: { leadId: string; available: boolean; onNeedLead: () => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canUpdate = useCanPerformAction("leads", "update");
  const canScore = useCanPerformAction("lead_scoring", "view");
  /* Scoring and applying are separate requests (UX-611): applying must not clear the result
     on screen, so the ring, reasons and the "Applying..." button stay while it runs. */
  const scoring = useMutation({
    mutationFn: () => scoreLead({ leadId, confirmUpdate: false }),
  });
  const applying = useMutation({
    mutationFn: () => scoreLead({ leadId, confirmUpdate: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["ai-records", "leads"] });
    },
  });
  const busy = scoring.isPending || applying.isPending;
  const runScoring = useCallback(() => {
    applying.reset();
    scoring.mutate();
  }, [applying, scoring]);

  /* The top bar's "Run Scoring" action: same as Re-score Lead, or point at the lead picker. */
  useEffect(() => {
    const onRun = () => {
      if (!canScore) {
        toast({ title: "Access denied", description: "You do not have permission to use lead scoring.", variant: "destructive" });
        return;
      }
      if (busy) return;
      if (!leadId) {
        onNeedLead();
        toast({ title: "Choose a lead first", description: "Pick the lead you want scored, then run scoring." });
        return;
      }
      if (!available) {
        toast({ title: "Lead not ready", description: "The selected lead is still loading or unavailable. Try again in a moment." });
        return;
      }
      runScoring();
    };
    window.addEventListener("zodo:lead-scoring-run", onRun);
    return () => window.removeEventListener("zodo:lead-scoring-run", onRun);
  }, [available, busy, canScore, leadId, onNeedLead, runScoring, toast]);
  // While applying, keep showing the score that is being applied; afterwards show what the server saved.
  const result = applying.data ?? scoring.data;
  const max = Number(result?.scoreMax) || 100;
  const temperature = temperatureChip(result?.temperature);
  const ruleBased = result ? result.scoringMethod === "rules" || result.aiAvailable === false : true;
  const applied = applying.isSuccess;
  const ratio = result ? Math.max(0, Math.min(1, Number(result.score) / max)) : 0;
  return (
    <div className="wtp-stack">
      <div className="wtp-row">
        <button type="button" className="btn accent" onClick={runScoring} disabled={!leadId || !available || busy}>
          <Icon name="target" size={17} /> {scoring.isPending ? "Scoring..." : result ? "Re-score Lead" : "Score Lead"}
        </button>
        {!leadId ? <span className="wtp-muted">Select a lead above to score it.</span> : null}
      </div>
      {scoring.isError ? <TplAlert>Unable to score this lead. Please try again.</TplAlert> : null}
      {result ? (
        <section className="wtp-stack">
          <div className="wtp-row" style={{ gap: 18 }}>
            <Ring value={ratio} size={96} stroke={9}>
              <b className="ct-ring-val">{formatLeadScore(result.score, result.scoreMax)}</b>
            </Ring>
            <div>
              <small className="wtp-muted">{ruleBased ? "Lead score (rule-based)" : "AI score"}</small>
              <div className="wtp-row" style={{ marginTop: 6 }}>
                <Chip tone={temperature.tone} dot>{temperature.label}</Chip>
              </div>
            </div>
          </div>
          <div className="wtp-box wtp-prose">{result.recommendedNextAction}</div>
          <ul className="wtp-list">
            {(result.reasons || []).map((reason: string) => (
              <li key={reason} className="wtp-item">
                <Icon name="check" size={15} />
                <div><span className="wtp-prose">{reason}</span></div>
              </li>
            ))}
          </ul>
          {canUpdate ? (
            <div className="wtp-row">
              <button type="button" className="btn solid" onClick={() => applying.mutate()} disabled={busy || applied} aria-busy={applying.isPending || undefined}>
                {applying.isPending ? "Applying..." : applied ? "Score applied" : "Apply Score to Lead"}
              </button>
            </div>
          ) : null}
          {applying.isError ? <TplAlert>Could not apply the score to this lead. Please try again.</TplAlert> : null}
          {applied ? <TplAlert tone="green"><span role="status">Score applied to lead.</span></TplAlert> : null}
        </section>
      ) : null}
    </div>
  );
}

export default function AILeadScoringPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const leadId = searchParams.get("leadId") || "";
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const focusPicker = useCallback(() => {
    const picker = pickerRef.current?.querySelector<HTMLElement>('[role="combobox"]');
    picker?.scrollIntoView({ behavior: "smooth", block: "center" });
    picker?.focus();
    picker?.click();
  }, []);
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
    <TplPage rootClass="wtp-ai-tool">
      <TplHead page="/ai/lead-scoring">
        <Link to={leadId ? `/leads/${encodeURIComponent(leadId)}` : "/leads"} className="btn outline" aria-label={backLabel} title={backLabel}>
          <Icon name="arrowLeft" size={17} /> {backLabel}
        </Link>
      </TplHead>
      <Card d={120}>
        <CardHead title="Score a lead" sub="Scores the lead with fixed rules for fit, engagement and intent, using its CRM history." />
        <div ref={pickerRef}>
        <AiRecordPicker label="Lead" value={leadId} options={leadOptions} onChange={(value) => {
          setSearchParams((current) => { const next = new URLSearchParams(current); next.set("leadId", value); return next; }, { replace: true });
        }} placeholder="Choose a lead to score" searchPlaceholder="Search lead name or email..." loading={leadsQuery.isLoading && !selectedLeadQuery.data} />
        </div>
        {leadsQuery.isError || selectedLeadQuery.isError ? <div style={{ marginTop: 14 }}><TplAlert>Unable to load lead information. Please refresh and try again.</TplAlert></div> : null}
        <div style={{ marginTop: 20 }}>
          <ScoringResult key={leadId} leadId={leadId} available={Boolean(selectedLeadQuery.data)} onNeedLead={focusPicker} />
        </div>
      </Card>
    </TplPage>
  );
}
