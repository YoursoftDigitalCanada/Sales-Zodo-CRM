import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, CardHead } from "@/components/planora/tpl/ui";
import { ago } from "@/components/planora/tpl/format";
import { Icon, TplAlert, TplEmpty, TplKpis, TplLoading } from "@/pages/workspace-tpl/parts";
import { aiRepApi } from "../services/ai-rep-service";
import { eventLabel, missingText, knowledgeMissing, errorText } from "../ai-rep-format";
import { aiRepKeys, useAiRepSettings } from "./useAiRep";
import type { AiRepTab } from "./tabs";

export function OverviewTab({ onTab }: { onTab: (tab: AiRepTab) => void }) {
  const settings = useAiRepSettings();
  const overview = useQuery({ queryKey: aiRepKeys.overview, queryFn: () => aiRepApi.overview(), refetchInterval: 60_000 });

  if (overview.isLoading || settings.isLoading) return <TplLoading label="Loading the overview…" />;
  if (overview.isError || !overview.data) {
    return (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void overview.refetch()}>Try again</button>}>
        Could not load the overview. {errorText(overview.error)}
      </TplAlert>
    );
  }

  const data = overview.data;
  const s = settings.data?.settings;
  const missing = knowledgeMissing(s?.knowledge);
  const counts = data.counts;
  const tiles = [
    { id: "working", label: "Being worked", value: counts.ACTIVE ?? 0, icon: "sparkle", tone: "green" },
    { id: "approval", label: "Waiting for approval", value: counts.PENDING_APPROVAL ?? 0, icon: "clock", tone: "amber", onClick: () => onTab("approvals") },
    { id: "you", label: "Waiting for you", value: counts.WAITING_HUMAN ?? 0, icon: "bell", tone: "red", onClick: () => onTab("leads") },
    { id: "sent", label: "Emails sent (7 days)", value: data.emailsSent7Days, icon: "send", tone: "accent", note: `${data.emailsSentToday} today` },
    { id: "replies", label: "Replies (7 days)", value: data.replies7Days, icon: "mail", tone: "accent" },
    { id: "interested", label: "Interested", value: data.interested, icon: "star", tone: "green" },
  ];

  return (
    <div className="wtp-stack">
      {s && !s.enabled ? (
        <TplAlert
          tone="amber"
          action={
            <button type="button" className="btn accent sm" onClick={() => onTab(missing.length ? "knowledge" : "settings")}>
              {missing.length ? "Fill in knowledge" : "Open settings"}
            </button>
          }
        >
          AI Sales Rep is switched off. {missing.length ? `Fill in your business knowledge first. ${missingText(missing)}` : "Switch it on in Settings when you are ready."}
        </TplAlert>
      ) : null}
      {s?.enabled && s.paused ? <TplAlert tone="amber">Everything is paused. Nothing will be sent until you resume in Settings.</TplAlert> : null}
      {settings.data && !settings.data.aiConfigured ? <TplAlert tone="amber">The AI service is not configured on this server, so emails cannot be written yet.</TplAlert> : null}

      <TplKpis tiles={tiles} cols={3} />

      <Card className="wtp-table-card" d={300}>
        <CardHead title="Latest activity" sub="Everything the AI Sales Rep did, newest first" />
        {data.latestEvents.length === 0 ? (
          <TplEmpty icon="sparkle" title="Nothing yet" body="Assign leads to AI Sales Rep from the leads list, and their activity will show here." />
        ) : (
          <ul className="wtp-list wtp-pad">
            {data.latestEvents.map((event) => (
              <li key={event.id} className="wtp-item">
                <div>
                  <strong>{event.summary}</strong>
                  <small>{eventLabel(event.type)} · {ago(new Date(event.createdAt).getTime())}</small>
                </div>
                <Link to={`/leads/${encodeURIComponent(event.leadId)}`} className="btn outline sm" aria-label="Open the lead">
                  <Icon name="arrowUpRight" size={14} /> Lead
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
