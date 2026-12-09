import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, CardHead } from "@/components/planora/tpl/ui";
import { ago } from "@/components/planora/tpl/format";
import { Icon, TplAlert, TplEmpty, TplKpis, TplLoading } from "@/pages/workspace-tpl/parts";
import { aiRepApi } from "../services/ai-rep-service";
import { eventLabel, missingText, knowledgeMissing, errorText, messageErrorText } from "../ai-rep-format";
import { aiRepKeys, useAiRepSettings } from "./useAiRep";
import type { AiRepTab } from "./tabs";

export function OverviewTab({ onTab }: { onTab: (tab: AiRepTab) => void }) {
  const settings = useAiRepSettings();
  const overview = useQuery({ queryKey: aiRepKeys.overview, queryFn: () => aiRepApi.overview(), refetchInterval: 60_000 });
  const messaging = useQuery({ queryKey: [...aiRepKeys.all, "messaging-overview"], queryFn: () => aiRepApi.messagingOverview(), refetchInterval: 60_000, retry: false });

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

      {messaging.isError ? (
        <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void messaging.refetch()}>Try again</button>}>Could not load the message counts. {errorText(messaging.error)}</TplAlert>
      ) : null}
      {messaging.data && (messaging.data.enabled || messaging.data.sent7Days + messaging.data.received7Days + messaging.data.failed7Days > 0) ? (
        <>
          {messaging.data.paused.sms || messaging.data.paused.whatsapp ? (
            <TplAlert tone="amber">
              {[messaging.data.paused.sms ? "SMS" : "", messaging.data.paused.whatsapp ? "WhatsApp" : ""].filter(Boolean).join(" and ")} paused after repeated provider errors. It starts again by itself when the account answers. Check the messaging account in Settings.
            </TplAlert>
          ) : null}
          <TplKpis
            cols={4}
            tiles={[
              { id: "m-sent", label: "Messages sent (7 days)", value: messaging.data.sent7Days, icon: "send", tone: "accent", note: `${messaging.data.sentToday} today` },
              { id: "m-delivered", label: "Delivered (7 days)", value: messaging.data.delivered7Days, icon: "check", tone: "green" },
              { id: "m-failed", label: "Failed (7 days)", value: messaging.data.failed7Days, icon: "bell", tone: messaging.data.failed7Days > 0 ? "red" : "muted" },
              { id: "m-received", label: "Messages from leads (7 days)", value: messaging.data.received7Days, icon: "mail", tone: "accent" },
            ]}
          />
          {messaging.data.recentFailures.length > 0 ? (
            <Card className="wtp-table-card" d={320}>
              <CardHead title="Recent delivery failures" sub="Messages that did not reach the lead" />
              <ul className="wtp-list wtp-pad">
                {messaging.data.recentFailures.map((f) => (
                  <li key={f.id} className="wtp-item">
                    <div>
                      <strong>{f.leadName}: {f.channel === "SMS" ? "SMS" : "WhatsApp"}</strong>
                      <small>{messageErrorText(f.errorCode)}{f.errorCode && f.errorCode !== "UNCONFIRMED" ? ` (code ${f.errorCode})` : ""} · {ago(new Date(f.createdAt).getTime())}</small>
                    </div>
                    {f.leadId ? <Link to={`/leads/${encodeURIComponent(f.leadId)}`} className="btn outline sm" aria-label="Open the lead"><Icon name="arrowUpRight" size={14} /> Lead</Link> : null}
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </>
      ) : null}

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
