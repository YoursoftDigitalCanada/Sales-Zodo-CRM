import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, CardHead, Chip, Field } from "@/components/planora/tpl/ui";
import { TplAlert, TplEmpty, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText, statusLabel, statusTone } from "../ai-rep-format";
import type { AiRepEnrollment } from "../types";
import { useAiRepAction } from "./useAiRep";

function DraftCard({ row }: { row: AiRepEnrollment }) {
  const draft = row.pendingDraft;
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [body, setBody] = useState(draft?.bodyText ?? "");
  useEffect(() => {
    setSubject(draft?.subject ?? "");
    setBody(draft?.bodyText ?? "");
  }, [draft?.subject, draft?.bodyText]);

  const approve = useAiRepAction(
    (edits: { subject: string; body: string }) => {
      const edited = edits.subject.trim() !== (draft?.subject ?? "").trim() || edits.body.trim() !== (draft?.bodyText ?? "").trim();
      return aiRepApi.approve(row.id, edited ? { subject: edits.subject.trim(), body: edits.body.trim() } : undefined);
    },
    "Approved and sent",
  );
  const stop = useAiRepAction(() => aiRepApi.stop(row.id), "Stopped");

  const onStop = async () => {
    if (await confirmDialog(`Stop the AI Sales Rep for ${row.lead?.name || "this lead"}? The draft is discarded.`, { title: "Stop for this lead", confirmLabel: "Stop", destructive: true })) stop.mutate(undefined);
  };
  const busy = approve.isPending || stop.isPending;
  const isReply = draft?.kind === "REPLY";

  return (
    <Card className="ai-rep-draft" d={200}>
      <CardHead title={row.lead?.name || "Lead removed"} sub={[row.lead?.companyName, row.lead?.email].filter(Boolean).join(" · ")}>
        <Chip tone={statusTone(row.status)} dot>{statusLabel(row.status)}</Chip>
        <Chip tone="muted">{isReply ? "Reply to their message" : "Email"}</Chip>
      </CardHead>
      <div className="wtp-pad ai-rep-form">
        <Field label="Subject">
          <input value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} disabled={busy} />
        </Field>
        <Field label="Message">
          <textarea rows={9} value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} disabled={busy} />
        </Field>
        <p className="wtp-muted">An unsubscribe line is added when the email is sent.</p>
        <div className="wtp-row">
          <button type="button" className="btn accent" disabled={busy || !subject.trim() || !body.trim()} onClick={() => approve.mutate({ subject, body })}>
            {approve.isPending ? "Sending…" : "Approve and send"}
          </button>
          <button type="button" className="btn outline" disabled={busy} onClick={() => void onStop()}>Stop</button>
          {row.lead ? <Link to={`/leads/${encodeURIComponent(row.lead.id)}`} className="btn soft">Open lead</Link> : null}
        </div>
      </div>
    </Card>
  );
}

export function ApprovalsTab() {
  const pending = useQuery({ queryKey: ["ai-rep", "enrollments", "approvals"], queryFn: async () => {
    const [a, b] = await Promise.all([
      aiRepApi.list({ status: "PENDING_APPROVAL", limit: 100 }),
      aiRepApi.list({ status: "WAITING_HUMAN", limit: 100 }),
    ]);
    return [...a.items, ...b.items].filter((r) => r.pendingDraft && (r.pendingDraft.subject || r.pendingDraft.bodyText));
  } });

  if (pending.isLoading) return <TplLoading label="Loading drafts…" />;
  if (pending.isError) {
    return (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void pending.refetch()}>Try again</button>}>
        Could not load drafts. {errorText(pending.error)}
      </TplAlert>
    );
  }
  const rows = pending.data ?? [];
  if (rows.length === 0) {
    return (
      <Card>
        <TplEmpty icon="checkCircle" title="Nothing to approve" body="Drafts that need your OK, and replies the AI Sales Rep is unsure about, show up here." />
      </Card>
    );
  }
  return (
    <div className="wtp-stack">
      {rows.map((row) => <DraftCard key={row.id} row={row} />)}
    </div>
  );
}
