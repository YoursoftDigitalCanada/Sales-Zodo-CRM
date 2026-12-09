import { useEffect, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Card, Chip, Menu, SearchInput, Select } from "@/components/planora/tpl/ui";
import { TplAlert, TplEmpty, TplLoading } from "@/pages/workspace-tpl/parts";
import { confirmDialog } from "@/components/ui/confirm-dialog";
import { aiRepApi } from "../services/ai-rep-service";
import { ENROLLMENT_STATUS_LIST, errorText, nextActionName, outcomeLabel, statusLabel, statusTone, stepLabel } from "../ai-rep-format";
import type { AiRepEnrollment, AiRepStatus } from "../types";
import { useAiRepAction } from "./useAiRep";

const STATUS_OPTIONS = [
  { value: "", label: "All statuses" },
  ...ENROLLMENT_STATUS_LIST.map((s) => ({ value: s, label: statusLabel(s) })),
];

/** The API accepts a search of at most 120 characters. */
const MAX_SEARCH = 120;
const PAGE_SIZE = 100;

const whenText = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "";

function nextActionText(row: AiRepEnrollment): string {
  if (row.status === "PENDING_APPROVAL") return "Waiting for your approval";
  if (row.status === "WAITING_HUMAN") return "Waiting for you";
  if (row.status !== "ACTIVE" || !row.nextActionAt) return "";
  return `${nextActionName(row.nextActionType)} · ${whenText(row.nextActionAt)}`;
}

export function LeadsTab() {
  const [status, setStatus] = useState<string>("");
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = window.setTimeout(() => setQ(search.trim().slice(0, MAX_SEARCH).trim()), 300);
    return () => window.clearTimeout(t);
  }, [search]);

  const list = useInfiniteQuery({
    queryKey: ["ai-rep", "enrollments", status, q],
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      aiRepApi.list({
        status: (status || undefined) as AiRepStatus | undefined,
        q: q || undefined,
        limit: PAGE_SIZE,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    getNextPageParam: (last) => last.nextCursor || undefined,
  });

  const pause = useAiRepAction((id: string) => aiRepApi.pause(id), "Paused");
  const resume = useAiRepAction((id: string) => aiRepApi.resume(id), "Resumed");
  const stop = useAiRepAction((id: string) => aiRepApi.stop(id), "Stopped");
  const takeover = useAiRepAction((id: string) => aiRepApi.takeover(id), "You took over this lead");

  const askStop = async (row: AiRepEnrollment) => {
    const name = row.lead?.name || "this lead";
    if (await confirmDialog(`Stop the AI Sales Rep for ${name}? It will send nothing more to them.`, { title: "Stop for this lead", confirmLabel: "Stop", destructive: true })) stop.mutate(row.id);
  };
  const askTakeover = async (row: AiRepEnrollment) => {
    const name = row.lead?.name || "this lead";
    if (await confirmDialog(`Take over ${name}? The AI Sales Rep stops and you handle the lead yourself.`, { title: "Take over", confirmLabel: "Take over", destructive: false })) takeover.mutate(row.id);
  };

  const rows = list.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <Card className="wtp-table-card" d={200}>
      <div className="toolbar wtp-row">
        <SearchInput value={search} onChange={setSearch} placeholder="Search by name, company or email…" />
        <Select value={status} options={STATUS_OPTIONS} onChange={setStatus} label="Filter by status" />
      </div>
      {list.isLoading ? (
        <TplLoading label="Loading leads…" />
      ) : list.isError && !list.data ? (
        <div className="wtp-pad">
          <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void list.refetch()}>Try again</button>}>
            Could not load leads. {errorText(list.error)}
          </TplAlert>
        </div>
      ) : rows.length === 0 ? (
        <TplEmpty
          icon="users"
          title={status || q ? "No leads match" : "No leads yet"}
          body={status || q ? "Try a different status or search." : "Assign leads to AI Sales Rep from the leads list and they will appear here."}
          action={<Link to="/leads" className="btn accent sm">Go to leads</Link>}
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>Company</th>
                  <th>Status</th>
                  <th>Emails sent</th>
                  <th>Next action</th>
                  <th>Outcome</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const open = !["STOPPED", "COMPLETED"].includes(row.status);
                  const actions = [
                    row.status === "PAUSED" ? { label: "Resume", icon: "play", run: () => resume.mutate(row.id) } : null,
                    open && row.status !== "PAUSED" ? { label: "Pause", icon: "pause", run: () => pause.mutate(row.id) } : null,
                    open ? { label: "Stop", icon: "close", tone: "red", run: () => void askStop(row) } : null,
                    open ? { label: "Take over", icon: "user", run: () => void askTakeover(row) } : null,
                  ].filter(Boolean);
                  return (
                    <tr key={row.id}>
                      <td>
                        {row.lead ? <Link to={`/leads/${encodeURIComponent(row.lead.id)}`} className="wtp-strong">{row.lead.name}</Link> : <span className="wtp-muted">Lead removed</span>}
                      </td>
                      <td>{row.lead?.companyName || ""}</td>
                      <td><Chip tone={statusTone(row.status)} dot>{statusLabel(row.status)}</Chip></td>
                      <td>{stepLabel(row.step, row.emailSteps)}</td>
                      <td>{nextActionText(row)}</td>
                      <td>{outcomeLabel(row.outcome)}</td>
                      <td>{actions.length ? <Menu items={actions} label="Lead actions" /> : null}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {list.isError && !list.isFetching ? (
            <div className="wtp-pad">
              {list.isFetchNextPageError ? (
                <TplAlert>Could not load more leads. {errorText(list.error)}</TplAlert>
              ) : (
                <TplAlert action={<button type="button" className="btn soft sm" onClick={() => void list.refetch()}>Try again</button>}>
                  Could not refresh leads. {errorText(list.error)}
                </TplAlert>
              )}
            </div>
          ) : null}
          {list.hasNextPage ? (
            <div className="wtp-pad wtp-row">
              <button type="button" className="btn soft sm" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {list.isFetchingNextPage ? "Loading…" : list.isFetchNextPageError ? "Try loading more again" : "Load more"}
              </button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
