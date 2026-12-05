import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Chip } from "@/components/planora/tpl/ui";
import Icon from "@/components/planora/tpl/Icon";
import { agentApi } from "@/features/ai-agent";
import { useState } from "react";

const CATEGORY: Record<string, { tone: string; label: string }> = {
  interested: { tone: "green", label: "Interested" },
  meeting_request: { tone: "green", label: "Wants a meeting" },
  question: { tone: "accent", label: "Question" },
  not_interested: { tone: "muted", label: "Not interested" },
  unsubscribe: { tone: "red", label: "Unsubscribed" },
  out_of_office: { tone: "muted", label: "Away" },
  wrong_person: { tone: "amber", label: "Wrong person" },
  other: { tone: "muted", label: "Other" },
};

/** Today's numbers, plus an optional AI summary with sorted replies. */
export function BriefingPanel({ aiReady, onAsk }: { aiReady: boolean; onAsk: (prompt: string) => void }) {
  const [withSummary, setWithSummary] = useState(false);
  const query = useQuery({
    queryKey: ["ai-agent", "briefing", withSummary],
    queryFn: () => agentApi.briefing(withSummary),
    staleTime: 5 * 60_000,
  });
  const b = query.data;
  const stat = (n: number | undefined, label: string, tone: string) => (
    <div className="agx-stat"><strong style={{ color: n ? `var(--${tone})` : undefined }}>{n ?? "–"}</strong><small>{label}</small></div>
  );

  return (
    <div className="agx-brief">
      <div className="agx-brief-head">
        <strong>Today</strong>
        {aiReady && !withSummary ? (
          <button type="button" className="agx-link" onClick={() => setWithSummary(true)}><Icon name="sparkle" size={13} /> Summarise &amp; sort replies</button>
        ) : null}
      </div>
      {query.isError ? <p className="agx-warn">Briefing is not available right now.</p> : null}
      <div className="agx-stats">
        {stat(b?.overdueTasks.length, "overdue tasks", "red")}
        {stat(b?.tasksDueToday.length, "due today", "accent")}
        {stat(b?.stalledLeads.length, "stalled leads", "amber")}
        {stat(b?.replies.length, "new replies", "green")}
      </div>
      {query.isFetching && withSummary ? <p className="agx-sub muted">Writing your summary…</p> : null}
      {b?.summary ? <div className="agx-summary">{b.summary}</div> : null}
      {b?.replies.some((r) => r.category) ? (
        <ul className="agx-replies">
          {b.replies.filter((r) => r.category).slice(0, 5).map((r) => (
            <li key={r.id}>
              <Chip tone={CATEGORY[r.category!]?.tone || "muted"} className="agx-chip">{CATEGORY[r.category!]?.label || r.category}</Chip>
              <span><strong>{r.from.replace(/<.*>/, "").trim() || r.from}</strong> — {r.nextStep}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {b?.stalledLeads.length ? (
        <button type="button" className="ms-pick agx-pick" onClick={() => onAsk("Look at my stalled leads and suggest a short follow-up email for the top three.")}>
          <Icon name="clock" size={15} /> <span>Follow up on {b.stalledLeads.length} stalled lead{b.stalledLeads.length === 1 ? "" : "s"}</span>
        </button>
      ) : null}
      {b?.overdueTasks.length ? (
        <Link className="ms-pick agx-pick" to="/tasks"><Icon name="check" size={15} /> <span>Open overdue tasks</span></Link>
      ) : null}
    </div>
  );
}
