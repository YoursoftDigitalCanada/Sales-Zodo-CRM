import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, CardHead, Chip, Field } from "@/components/planora/tpl/ui";
import { TplAlert, TplEmpty, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { aiRepApi } from "../services/ai-rep-service";
import { errorText, statusLabel, statusTone } from "../ai-rep-format";
import type { AiRepEnrollment, AiRepStatus, EnrollmentList } from "../types";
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

const PAGE_SIZE = 100;
const NO_PAGE: EnrollmentList = { items: [], nextCursor: null };

/** Where the next page of each list starts; null means that list has no more rows. */
interface ApprovalCursors {
  pending: string | null;
  waiting: string | null;
}

const fetchList = (status: AiRepStatus, cursor: string | null, first: boolean): Promise<EnrollmentList> => {
  if (first) return aiRepApi.list({ status, limit: PAGE_SIZE });
  return cursor ? aiRepApi.list({ status, limit: PAGE_SIZE, cursor }) : Promise.resolve(NO_PAGE);
};

export function ApprovalsTab() {
  const pending = useInfiniteQuery({
    queryKey: ["ai-rep", "enrollments", "approvals"],
    initialPageParam: null as ApprovalCursors | null,
    queryFn: async ({ pageParam }) => {
      const first = pageParam === null;
      const [a, b] = await Promise.all([
        fetchList("PENDING_APPROVAL", pageParam?.pending ?? null, first),
        fetchList("WAITING_HUMAN", pageParam?.waiting ?? null, first),
      ]);
      return {
        rows: [...a.items, ...b.items].filter((r) => r.pendingDraft && (r.pendingDraft.subject || r.pendingDraft.bodyText)),
        next: { pending: a.nextCursor, waiting: b.nextCursor } as ApprovalCursors,
      };
    },
    getNextPageParam: (last) => (last.next.pending || last.next.waiting ? last.next : undefined),
  });

  if (pending.isLoading) return <TplLoading label="Loading drafts…" />;
  if (pending.isError && !pending.data) {
    return (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void pending.refetch()}>Try again</button>}>
        Could not load drafts. {errorText(pending.error)}
      </TplAlert>
    );
  }
  const rows = pending.data?.pages.flatMap((page) => page.rows) ?? [];
  const laterError = pending.isError && !pending.isFetching ? (
    pending.isFetchNextPageError ? (
      <TplAlert>Could not load more drafts. {errorText(pending.error)}</TplAlert>
    ) : (
      <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void pending.refetch()}>Try again</button>}>
        Could not refresh drafts. {errorText(pending.error)}
      </TplAlert>
    )
  ) : null;
  const more = (
    <>
      {laterError}
      {pending.hasNextPage ? (
        <div className="wtp-row">
          <button type="button" className="btn soft sm" disabled={pending.isFetchingNextPage} onClick={() => void pending.fetchNextPage()}>
            {pending.isFetchingNextPage ? "Loading…" : pending.isFetchNextPageError ? "Try loading more again" : "Load more"}
          </button>
        </div>
      ) : null}
    </>
  );
  if (rows.length === 0) {
    return (
      <div className="wtp-stack">
        <Card>
          <TplEmpty icon="checkCircle" title="Nothing to approve" body="Drafts that need your OK, and replies the AI Sales Rep is unsure about, show up here." />
        </Card>
        {more}
      </div>
    );
  }
  return (
    <div className="wtp-stack">
      {rows.map((row) => <DraftCard key={row.id} row={row} />)}
      {more}
    </div>
  );
}
