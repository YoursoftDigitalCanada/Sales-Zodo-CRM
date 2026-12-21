import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { Card, Chip, Empty, Menu, Modal, SearchInput } from "@/components/planora/tpl/ui";
import { ago, cx } from "@/components/planora/tpl/format";
import { useMedia, useNow } from "@/components/planora/tpl/hooks";
import { copyText } from "@/components/planora/tpl/files";
import { Icon, TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { askCopilot, type CopilotResponse } from "@/features/copilot";
import { agentApi, type AgentTurn, type ConversationSummary, type TranscriptEntry } from "@/features/ai-agent";
import { getProjects } from "@/features/projects/services/projects-service";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { ActionCards } from "./agent/ActionCards";
import { FinderTable } from "./agent/FinderTable";
import { BriefingPanel } from "./agent/BriefingPanel";
import { useVoice } from "./agent/useVoice";
import { useFitToViewport } from "./agent/useFitToViewport";
import "./ai-assistant.css";

const AGENT_PROMPTS = [
  "Give me my briefing for today",
  "Find 15 roofing contractors in Calgary, AB with their emails",
  "Which replies need an answer today?",
  "Draft follow-ups for my leads that went quiet",
  "Create a task to call my newest lead tomorrow at 10am",
];

const READ_ONLY_PROMPTS = [
  "Show hot leads",
  "Which deals are closing this week?",
  "Which reps have overdue tasks?",
  "Show high-value deals without next task",
  "Which subscriptions renew this month?",
];

const AGENT_WELCOME = "I can look things up and do the work: create and update leads, set tasks, write and send emails, run follow-ups that stop when someone replies, and find new businesses to prospect. Anything that changes your CRM or emails someone waits for your OK.";
const LEAD_FINDER_OFF = "Finding new businesses is not turned on for this workspace yet. Contact support if you would like to use it.";
const READ_ONLY_WELCOME = "Ask me about leads, accounts, contacts, deals, proposals, invoices, payments, subscriptions, sales reps, or lead sources.";

/** One message in the open chat. Saved entries come from the server; the rest exist only on this screen. */
interface ChatItem extends TranscriptEntry {
  /** Sent, waiting for the server. */
  sending?: boolean;
  /** Could not be sent; can be retried. */
  failed?: boolean;
  discoveryResults?: CopilotResponse["discoveryResults"];
}

interface AskVars {
  message: string;
  deal: { id: string; label: string } | null;
  tempId: string;
  view: number;
  conversationId?: string;
}

const errorText = (error: any) => error?.response?.data?.message || error?.response?.data?.error?.message || error?.message || "";
const localId = () => `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
const DAY_MS = 86_400_000;

function startOfDay(ts: number) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function dayLabel(ts: number, now: number) {
  const diff = Math.round((startOfDay(now) - startOfDay(ts)) / DAY_MS);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return new Date(ts).toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric", ...(diff > 300 ? { year: "numeric" } : {}) });
}

const timeOf = (ts: number) => new Date(ts).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

function groupConversations(list: ConversationSummary[], now: number) {
  const today = startOfDay(now);
  const groups: Array<{ label: string; items: ConversationSummary[] }> = [
    { label: "Pinned", items: [] },
    { label: "Today", items: [] },
    { label: "Yesterday", items: [] },
    { label: "Previous 7 days", items: [] },
    { label: "Older", items: [] },
  ];
  for (const c of list) {
    const t = new Date(c.lastMessageAt).getTime();
    const g = c.pinned ? 0 : t >= today ? 1 : t >= today - DAY_MS ? 2 : t >= today - 7 * DAY_MS ? 3 : 4;
    groups[g].items.push(c);
  }
  return groups.filter((g) => g.items.length);
}

export default function AISalesAssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const now = useNow(60_000);
  const narrow = useMedia("(max-width: 860px)");
  const wide = useMedia("(min-width: 1181px)");
  const canUseAssistant = useCanPerformAction("sales_assistant", "view");
  const statusQuery = useQuery({ queryKey: ["ai-agent", "status"], queryFn: agentApi.status, staleTime: 5 * 60_000, retry: 1 });
  const agentMode = Boolean(statusQuery.data?.configured);
  /** Still finding out whether the full agent is on: don't show the read-only assistant as if it were the answer. */
  const statusChecking = statusQuery.isLoading;
  /** The check failed and nothing is cached: say so instead of quietly showing the read-only assistant. */
  const statusFailed = statusQuery.isError && !statusQuery.data;

  const activeId = agentMode ? searchParams.get("c") || undefined : undefined;
  const [input, setInput] = useState("");
  const [items, setItems] = useState<ChatItem[]>([]);
  const [pendingIds, setPendingIds] = useState<string[]>([]);
  const [meta, setMeta] = useState<{ title: string; pinned: boolean; full: boolean } | null>(null);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "missing" | "error">("idle");
  const [reloadKey, setReloadKey] = useState(0);
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [info, setInfo] = useState(true);
  const [draftOpen, setDraftOpen] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [deleting, setDeleting] = useState<{ id: string; title: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  /** UX-598: a dialog opened from a ⋯ menu returns focus to that menu's button (the menu item is gone by then). */
  const returnFocusRef = useRef<string | null>(null);
  const restoreMenuFocus = useCallback(() => {
    const selector = returnFocusRef.current;
    returnFocusRef.current = null;
    if (!selector) return;
    window.requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(selector);
      target?.focus({ preventScroll: true });
    });
  }, []);
  const closeRenaming = useCallback(() => {
    setRenaming(null);
    restoreMenuFocus();
  }, [restoreMenuFocus]);
  const closeDeleting = useCallback(() => {
    setDeleting(null);
    restoreMenuFocus();
  }, [restoreMenuFocus]);
  const [contextDeal, setContextDeal] = useState<{ id: string; label: string } | null>(null);
  const [contextError, setContextError] = useState("");
  const handledContextRef = useRef("");
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  /** The conversation whose messages are on screen. */
  const loadedRef = useRef<string | undefined>(undefined);
  /** Changes whenever the screen switches chats, so late answers don't land in the wrong one. */
  const viewRef = useRef(0);
  const stickToBottom = useRef(true);

  /** What was typed before the microphone was switched on; speech is added after it instead of replacing it. */
  const voiceBaseRef = useRef("");
  const voice = useVoice((text, final) => {
    const base = voiceBaseRef.current;
    setInput(base && text ? `${base} ${text}` : base || text);
    if (final) composerRef.current?.focus();
  }, (message) => toast({ title: "Voice input", description: message, variant: "destructive" }));

  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  const historyQuery = useQuery({
    queryKey: ["ai-agent", "conversations", qDebounced],
    queryFn: () => agentApi.conversations(qDebounced || undefined),
    enabled: agentMode,
    staleTime: 30_000,
    placeholderData: (prev) => prev,
  });
  const refreshHistory = () => {
    void queryClient.invalidateQueries({ queryKey: ["ai-agent", "conversations"] });
    void queryClient.invalidateQueries({ queryKey: ["ai-agent", "status"] });
  };
  const conversations = useMemo(() => historyQuery.data || [], [historyQuery.data]);
  const groups = useMemo(() => groupConversations(conversations, now), [conversations, now]);
  const activeSummary = conversations.find((c) => c.id === activeId);

  /* ---------- deal context from ?dealId= ---------- */
  const targetType = String(searchParams.get("targetType") || "").trim().toLowerCase();
  const requestedDealId = searchParams.get("dealId")?.trim()
    || (["deal", "project", "opportunity"].includes(targetType) ? searchParams.get("targetId")?.trim() || "" : "");
  const dealsQuery = useQuery({
    queryKey: ["ai-sales-assistant", "deal-context"],
    queryFn: () => getProjects({ limit: 200, sortBy: "updatedAt", sortOrder: "desc" }),
    enabled: Boolean(requestedDealId),
  });
  const dealOptions = useMemo(() => (dealsQuery.data || []).map((deal: any) => ({
    id: String(deal.id),
    label: deal.name || deal.organization || deal.dealName || "Deal",
  })), [dealsQuery.data]);

  useEffect(() => {
    if (!requestedDealId || handledContextRef.current === requestedDealId || dealsQuery.isLoading) return;
    handledContextRef.current = requestedDealId;
    const deal = dealOptions.find((option) => option.id === requestedDealId);
    if (deal) {
      setContextDeal(deal);
      setContextError("");
      setDraftOpen(true);
      setInput((current) => current || `Review ${deal.label} and recommend the next best sales action.`);
      return;
    }
    setContextDeal(null);
    setContextError("The linked deal was not found or is not available to your account.");
    const next = new URLSearchParams(searchParams);
    ["dealId", "targetType", "targetId"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  }, [dealOptions, dealsQuery.isLoading, requestedDealId, searchParams, setSearchParams]);

  /* ---------- open a saved conversation ---------- */
  const setActive = useCallback((id: string | undefined, replace = false) => {
    const next = new URLSearchParams(searchParams);
    if (id) next.set("c", id);
    else next.delete("c");
    setSearchParams(next, { replace });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (!agentMode) return;
    if (!activeId) {
      if (loadedRef.current) {
        loadedRef.current = undefined;
        viewRef.current += 1;
        setItems([]);
        setPendingIds([]);
        setMeta(null);
        setLoadState("idle");
      }
      return;
    }
    if (loadedRef.current === activeId) return;
    loadedRef.current = activeId;
    viewRef.current += 1;
    setItems([]);
    setPendingIds([]);
    setMeta(null);
    setLoadState("loading");
    let cancelled = false;
    agentApi.conversation(activeId)
      .then((detail) => {
        if (cancelled) return;
        stickToBottom.current = true;
        setItems(detail.transcript);
        setPendingIds(detail.pendingActionIds);
        setMeta({ title: detail.title, pinned: detail.pinned, full: detail.full });
        setLoadState("idle");
        requestAnimationFrame(() => composerRef.current?.focus());
      })
      .catch((error) => {
        if (cancelled) return;
        setLoadState(error?.response?.status === 404 || error?.response?.status === 400 ? "missing" : "error");
      });
    return () => {
      cancelled = true;
      if (loadedRef.current === activeId) loadedRef.current = undefined;
    };
  }, [activeId, agentMode, reloadKey]);

  /* ---------- sending ---------- */
  const applyTurn = (turn: AgentTurn, replaceId?: string) => {
    setItems((list) => {
      const next = list.filter((i) => !(i.sending && i.id !== replaceId));
      const at = replaceId ? next.findIndex((i) => i.id === replaceId) : -1;
      if (at >= 0) next[at] = turn.userEntry ? { ...turn.userEntry } : { ...next[at], sending: false };
      if (turn.entry) next.push(turn.entry);
      return next;
    });
    setPendingIds(turn.status === "needs_approval" ? turn.actions.map((a) => a.id) : []);
    setMeta((m) => ({ title: turn.title, pinned: m?.pinned || false, full: m?.full || false }));
    if (turn.reply) voice.speak(turn.reply);
  };

  const askMutation = useMutation({
    mutationFn: async (vars: AskVars) => {
      if (agentMode) {
        const page = vars.deal ? `/projects (deal: ${vars.deal.label}, id ${vars.deal.id})` : "/ai/sales-assistant";
        return { turn: await agentApi.chat({ conversationId: vars.conversationId, message: vars.message, page }) };
      }
      return { legacy: await askCopilot(vars.message, { module: vars.deal ? "projects" : "general", entityId: vars.deal?.id, page: "/ai/sales-assistant" }) };
    },
    onSuccess: (data, vars) => {
      if (data.turn) {
        refreshHistory();
        if (vars.view !== viewRef.current) return;
        if (!vars.conversationId) {
          loadedRef.current = data.turn.conversationId;
          setActive(data.turn.conversationId, true);
        }
        applyTurn(data.turn, vars.tempId);
        return;
      }
      if (vars.view !== viewRef.current) return;
      setItems((list) => [
        ...list.map((i) => (i.id === vars.tempId ? { ...i, sending: false } : i)),
        { id: localId(), role: "assistant", at: Date.now(), text: data.legacy!.answer, discoveryResults: data.legacy!.discoveryResults },
      ]);
    },
    onError: (error: any, vars) => {
      if (agentMode) refreshHistory();
      if (vars.view !== viewRef.current) return;
      const reason = errorText(error);
      setItems((list) => [
        ...list.map((i) => (i.id === vars.tempId ? { ...i, sending: false, failed: true } : i)),
        { id: localId(), role: "assistant", at: Date.now(), error: true, text: `Sorry, I could not do that right now${reason ? ` (${reason})` : ""}.` },
      ]);
      if (/full/i.test(reason)) setMeta((m) => (m ? { ...m, full: true } : m));
    },
  });

  const decideMutation = useMutation({
    mutationFn: (vars: { entryId: string; decisions: Array<{ id: string; approve: boolean }>; view: number; conversationId: string }) =>
      agentApi.decide({ conversationId: vars.conversationId, decisions: vars.decisions, page: "/ai/sales-assistant" }),
    onMutate: ({ entryId, decisions }) => {
      const before = pendingIds;
      setItems((list) => list.map((m) => (m.id === entryId ? { ...m, decided: Object.fromEntries(decisions.map((d) => [d.id, d.approve])) } : m)));
      setPendingIds([]);
      return { before };
    },
    onSuccess: (turn, vars) => {
      refreshHistory();
      if (vars.view !== viewRef.current) return;
      applyTurn(turn);
    },
    onError: (error: any, vars, context) => {
      refreshHistory();
      if (vars.view !== viewRef.current) return;
      setItems((list) => [
        ...list.map((m) => (m.id === vars.entryId ? { ...m, decided: undefined } : m)),
        { id: localId(), role: "assistant", at: Date.now(), error: true, text: `That did not go through${errorText(error) ? ` (${errorText(error)})` : ""}. You can try again.` },
      ]);
      setPendingIds(context?.before || []);
    },
  });

  const busy = askMutation.isPending || decideMutation.isPending;
  const full = Boolean(meta?.full);
  const loadingChat = loadState === "loading" || statusChecking;

  const send = (raw = input, includeDealContext = true) => {
    const message = raw.trim();
    if (!message || busy || full || loadingChat || !canUseAssistant) return;
    const tempId = localId();
    stickToBottom.current = true;
    setDraftOpen(true);
    // Cards still waiting are closed by a new message; the server records them as not approved.
    if (pendingIds.length) {
      const closed = new Set(pendingIds);
      setItems((list) => list.map((m) => (m.actions?.some((a) => closed.has(a.id)) && !m.decided
        ? { ...m, decided: Object.fromEntries(m.actions.map((a) => [a.id, false])) }
        : m)));
      setPendingIds([]);
    }
    setItems((list) => [...list, { id: tempId, role: "user", text: message, at: Date.now(), sending: true }]);
    setInput("");
    askMutation.mutate({ message, deal: includeDealContext ? contextDeal : null, tempId, view: viewRef.current, conversationId: activeId });
  };

  const retry = (item: ChatItem) => {
    if (busy) return;
    setItems((list) => {
      const at = list.findIndex((i) => i.id === item.id);
      const next = list.filter((i) => i.id !== item.id);
      // Drop the error note that followed it.
      if (at >= 0 && next[at]?.error && next[at].id.startsWith("local-")) next.splice(at, 1);
      return next;
    });
    send(item.text, false);
  };

  /* ---------- conversation actions ---------- */
  const startNew = useCallback(() => {
    viewRef.current += 1;
    loadedRef.current = undefined;
    askMutation.reset();
    decideMutation.reset();
    setItems([]);
    setPendingIds([]);
    setMeta(null);
    setLoadState("idle");
    setInput("");
    setDraftOpen(true);
    setActive(undefined);
    requestAnimationFrame(() => composerRef.current?.focus());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setActive]);

  const openConversation = (id: string) => {
    if (id === activeId) {
      setDraftOpen(true);
      return;
    }
    setInput("");
    setDraftOpen(true);
    setActive(id);
  };

  const backToList = () => {
    setDraftOpen(false);
    if (activeId) setActive(undefined);
  };

  const updateMutation = useMutation({
    mutationFn: (vars: { id: string; title?: string; pinned?: boolean }) => agentApi.updateConversation(vars.id, { title: vars.title, pinned: vars.pinned }),
    onSuccess: (_d, vars) => {
      refreshHistory();
      if (vars.id === activeId) setMeta((m) => (m ? { ...m, ...(vars.title ? { title: vars.title } : {}), ...(vars.pinned !== undefined ? { pinned: vars.pinned } : {}) } : m));
    },
    onError: (error: any) => toast({ title: "Could not save", description: errorText(error) || "Try again.", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => agentApi.deleteConversation(id),
    onSuccess: (_d, id) => {
      queryClient.setQueriesData<ConversationSummary[]>({ queryKey: ["ai-agent", "conversations"] }, (list) => list?.filter((c) => c.id !== id));
      refreshHistory();
      if (id === activeId) startNew();
      toast({ title: "Conversation deleted" });
    },
    onError: (error: any) => toast({ title: "Could not delete", description: errorText(error) || "Try again.", variant: "destructive" }),
  });

  /* The top bar's "New Conversation" action. */
  useEffect(() => {
    const onNew = () => {
      if (!canUseAssistant) {
        toast({ title: "Access denied", description: "You do not have permission to use the AI sales assistant.", variant: "destructive" });
        return;
      }
      startNew();
    };
    window.addEventListener("zodo:sales-assistant-new", onNew);
    return () => window.removeEventListener("zodo:sales-assistant-new", onNew);
  }, [canUseAssistant, startNew, toast]);

  /* Keep the newest message in view, unless the user scrolled up to read. */
  useEffect(() => {
    const el = bodyRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [items, busy, loadState]);

  /* Grow the composer with its text. */
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const title = activeId ? meta?.title || activeSummary?.title || "Conversation" : "New conversation";
  const pinned = activeId ? Boolean(meta?.pinned ?? activeSummary?.pinned) : false;
  const prompts = agentMode ? AGENT_PROMPTS : READ_ONLY_PROMPTS;
  const showList = agentMode && (!narrow || (!activeId && !draftOpen));
  const showChat = !narrow || !agentMode || Boolean(activeId) || draftOpen;
  const withInfo = wide && info && agentMode;
  const empty = !items.length && loadState === "idle";
  const layoutRef = useRef<HTMLDivElement | null>(null);
  // UX-600: on phones and small tablets the chat fills what is left of the screen, so only .ms-body scrolls.
  useFitToViewport(layoutRef, narrow && showChat);

  const rowMenuSelector = (id: string) => `[data-conv-menu="${typeof CSS !== "undefined" && CSS.escape ? CSS.escape(id) : id}"] button`;
  const HEAD_MENU_SELECTOR = "[data-conv-head-menu] button";
  const rowMenu = (c: { id: string; title: string; pinned: boolean }) => [
    { label: "Rename", icon: "edit", run: () => { returnFocusRef.current = rowMenuSelector(c.id); setRenaming({ id: c.id, title: c.title }); } },
    { label: c.pinned ? "Unpin" : "Pin to top", icon: "pin", run: () => updateMutation.mutate({ id: c.id, pinned: !c.pinned }) },
    "divider",
    { label: "Delete", icon: "trash", tone: "danger", run: () => { returnFocusRef.current = rowMenuSelector(c.id); setDeleting({ id: c.id, title: c.title }); } },
  ];

  const copyChat = async () => {
    const text = items.filter((i) => i.text).map((i) => `${i.role === "user" ? "You" : "Sales AI"} (${new Date(i.at).toLocaleString()}):\n${i.text}`).join("\n\n");
    const ok = await copyText(`${title}\n\n${text}`);
    toast({ title: ok ? "Conversation copied" : "Copy blocked by the browser" });
  };

  /* ---------- render ---------- */
  const renderItem = (message: ChatItem, index: number) => {
    const prev = items[index - 1];
    const newDay = !prev || startOfDay(prev.at) !== startOfDay(message.at);
    const mine = message.role === "user";
    const wideBubble = Boolean(message.discoveryResults?.length || message.finder?.length || message.actions?.length);
    const waiting = Boolean(message.actions?.some((a) => pendingIds.includes(a.id)));
    return (
      <div key={message.id} className="agx-item">
        {newDay ? <div className="ms-day"><span>{dayLabel(message.at, now)}</span></div> : null}
        <div className={cx("ms-group", mine && "mine")} style={{ "--i": 0 } as React.CSSProperties}>
          {mine ? null : (
            <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": message.error ? "var(--red)" : "var(--accent)" } as React.CSSProperties}>
              <Icon name={message.error ? "info" : "sparkle"} size={15} stroke={2} />
            </span>
          )}
          <div className={cx("ms-bubbles", wideBubble && "agx-wide")}>
            <div className="ms-bwrap">
              <div className={cx("ms-b", wideBubble && "wtp-ai-wide", message.error && "agx-error", message.failed && "agx-failed")}>
                {message.completed?.length ? (
                  <ul className="agx-done">
                    {message.completed.map((c, i) => (
                      <li key={i} className={c.ok ? "ok" : "no"}>
                        <Icon name={c.ok ? "checkCircle" : "info"} size={14} /> {c.summary}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {message.discoveryResults?.length ? (
                  <>
                    <p className="wtp-ai-p">
                      Found {message.discoveryResults.length} businesses. Select results by typing <strong>select 1,2</strong>. Website status is Unknown when the source has not verified it.
                    </p>
                    <div className="table-wrap">
                      <table className="table wtp-ai-table">
                        <thead>
                          <tr><th>#</th><th>Business</th><th>City</th><th>Phone</th><th>Website</th></tr>
                        </thead>
                        <tbody>
                          {message.discoveryResults.map((result) => (
                            <tr key={`${result.number}-${result.sourceUrl}`}>
                              <td>{result.number}</td>
                              <td>
                                <strong>{result.name}</strong>
                                {result.duplicate ? <Chip tone="amber" className="wtp-ai-chip">Possible duplicate</Chip> : null}
                              </td>
                              <td>{result.city || "—"}</td>
                              <td>{result.phone || "—"}</td>
                              <td>{result.websiteStatus === "listed" ? "Listed" : result.websiteStatus === "not_listed" ? "Not listed" : "Unknown"}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                ) : message.text ? (
                  mine ? (
                    <span className="wtp-prose wtp-ai-text agx-user-text">{message.text}</span>
                  ) : (
                    <div className="wtp-prose wtp-ai-text agx-md">
                      <ReactMarkdown components={{ a: ({ node: _node, ...props }) => <a {...props} target="_blank" rel="noopener noreferrer" /> }}>{message.text}</ReactMarkdown>
                    </div>
                  )
                ) : null}
                {message.finder?.map((search) => (
                  <FinderTable
                    key={search.id}
                    search={search}
                    conversationId={activeId}
                    imported={message.imported?.[search.id]}
                    onImported={(text) => {
                      toast({ title: "Leads imported", description: text });
                      refreshHistory();
                    }}
                  />
                ))}
                {message.actions?.length ? (
                  <ActionCards
                    key={`${message.id}-${waiting}`}
                    actions={message.actions}
                    decided={message.decided}
                    closed={!waiting}
                    busy={busy}
                    onDecide={(decisions) => activeId && decideMutation.mutate({ entryId: message.id, decisions, view: viewRef.current, conversationId: activeId })}
                  />
                ) : null}
              </div>
            </div>
            <div className="agx-meta">
              <time dateTime={new Date(message.at).toISOString()}>{mine ? "You" : "Sales AI"} · {timeOf(message.at)}</time>
              {message.sending ? " · Sending…" : null}
              {message.failed ? (
                <>
                  {" · Not sent · "}
                  <button type="button" className="agx-link" onClick={() => retry(message)} disabled={busy}>Retry</button>
                </>
              ) : null}
              {!mine && message.text && !message.error ? (
                <button
                  type="button"
                  className="agx-copy"
                  aria-label="Copy reply"
                  data-tip="Copy"
                  onClick={async () => {
                    const ok = await copyText(message.text);
                    toast({ title: ok ? "Copied" : "Copy blocked by the browser" });
                  }}
                >
                  <Icon name="copy" size={13} />
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    );
  };

  const hello = (
    <div className="ms-hello agx-hello">
      <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)", width: 64, height: 64, borderRadius: 20 } as React.CSSProperties}>
        <Icon name="sparkle" size={28} stroke={2} />
      </span>
      <strong>{agentMode ? "What should we work on?" : "Ask about your pipeline"}</strong>
      <p>{agentMode ? AGENT_WELCOME : READ_ONLY_WELCOME}</p>
      {agentMode && !withInfo ? <div className="agx-hello-brief"><BriefingPanel aiReady={agentMode} onAsk={(prompt) => send(prompt, false)} /></div> : null}
      <div className="ms-hello-btns">
        {prompts.map((prompt) => (
          <button key={prompt} type="button" onClick={() => send(prompt, false)} disabled={busy || !canUseAssistant}>
            {prompt}
          </button>
        ))}
      </div>
      {agentMode && !withInfo && statusQuery.data && !statusQuery.data.leadFinder ? (
        <p className="agx-note">{LEAD_FINDER_OFF}</p>
      ) : null}
    </div>
  );

  return (
    <TplPage rootClass="ms-page wtp-ai-chat">
      <TplHead page="/ai/sales-assistant" />
      {contextError ? <TplAlert>{contextError}</TplAlert> : null}
      {statusFailed ? (
        <TplAlert
          tone="amber"
          action={(
            <button type="button" className="btn soft sm" onClick={() => void statusQuery.refetch()} disabled={statusQuery.isFetching}>
              {statusQuery.isFetching ? "Checking…" : "Try again"}
            </button>
          )}
        >
          Could not check whether the full Sales AI is available, so only the read-only assistant is shown: no saved chats or actions.
        </TplAlert>
      ) : null}
      <div ref={layoutRef} className={cx("ms", "agx-layout", withInfo && "with-info", !agentMode && "agx-solo")}>
        {showList ? (
          <Card className="ms-list agx-history" d={0}>
            <div className="agx-history-head rv" style={{ "--i": 0 } as React.CSSProperties}>
              <div>
                <strong>Conversations</strong>
                <small>Saved to your account · only you can see them</small>
              </div>
              <button type="button" className="btn accent sm" onClick={startNew} disabled={!canUseAssistant}>
                <Icon name="plus" size={15} /> New
              </button>
            </div>
            <SearchInput value={q} onChange={setQ} placeholder="Search conversations…" className="rv ms-search" />
            <div className="ms-convs agx-convs" role="list">
              {groups.map((group) => (
                <div key={group.label} className="agx-conv-group" role="presentation">
                  <small className="agx-group-label">{group.label}</small>
                  <ul>
                    {group.items.map((c, i) => (
                      <li key={c.id} style={{ "--i": i } as React.CSSProperties} className={cx("agx-conv-li", c.id === activeId && "is-active")} role="listitem">
                        <button
                          type="button"
                          className={cx("ms-conv", c.id === activeId && "on")}
                          onClick={() => openConversation(c.id)}
                          aria-current={c.id === activeId ? "true" : undefined}
                        >
                          <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": c.needsApproval ? "var(--amber)" : "var(--accent)" } as React.CSSProperties}>
                            <Icon name={c.needsApproval ? "clock" : "chat"} size={15} stroke={2} />
                          </span>
                          <span className="ms-conv-main">
                            <span className="ms-conv-top">
                              <strong>
                                {c.title}
                                {c.pinned ? <Icon name="pin" size={12} className="agx-flag" /> : null}
                              </strong>
                              <time>{ago(new Date(c.lastMessageAt).getTime(), now)}</time>
                            </span>
                            <span className="ms-conv-bot">
                              <small>{c.preview || "No messages yet"}</small>
                              {c.needsApproval ? <em className="agx-wait" title="Waiting for your OK">!</em> : null}
                            </span>
                          </span>
                        </button>
                        <span className="agx-conv-menu" data-conv-menu={c.id}><Menu items={rowMenu(c)} size={16} label={`Actions for ${c.title}`} /></span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
              {historyQuery.isLoading ? <p className="agx-note agx-center">Loading conversations…</p> : null}
              {historyQuery.isError ? (
                <p className="agx-note agx-center">
                  Could not load your conversations. <button type="button" className="agx-link" onClick={() => historyQuery.refetch()}>Try again</button>
                </p>
              ) : null}
              {!historyQuery.isLoading && !historyQuery.isError && !conversations.length ? (
                qDebounced ? (
                  <Empty icon="search" title={`No conversations match “${qDebounced}”`} body="Try other words from the title or last message." />
                ) : (
                  <Empty icon="chat" title="No conversations yet" body="Ask the assistant something; every chat is saved here." />
                )
              ) : null}
            </div>
          </Card>
        ) : null}

        {showChat ? (
          <Card className="ms-chat" d={80}>
            <header className="ms-head">
              {narrow && agentMode ? (
                <button type="button" className="icon-btn sm" onClick={backToList} aria-label="Back to conversations">
                  <Icon name="arrowLeft" size={18} />
                </button>
              ) : null}
              <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)", width: 44, height: 44 } as React.CSSProperties}>
                <Icon name="sparkle" size={20} stroke={2} />
              </span>
              <div className="ms-head-txt">
                {activeId ? (
                  <button type="button" className="agx-title-btn" onClick={() => setRenaming({ id: activeId, title })} title="Rename">
                    <strong>{title}</strong>
                    {pinned ? <Icon name="pin" size={13} className="agx-flag" /> : null}
                  </button>
                ) : (
                  <strong>{agentMode ? "New conversation" : "Sales AI"}</strong>
                )}
                <small className={cx(busy && "typing")}>
                  {busy ? "Working on it…" : agentMode ? "Sales AI · acts on your CRM, asks before changing anything" : "Leads, deals, invoices, reps and more"}
                </small>
              </div>
              <div className="ms-head-acts">
                {voice.canSpeak && !narrow ? (
                  <button type="button" className={cx("icon-btn sm", voice.speakReplies && "on")} onClick={voice.toggleSpeak}
                    aria-pressed={voice.speakReplies} aria-label={voice.speakReplies ? "Stop reading replies aloud" : "Read replies aloud"} data-tip={voice.speakReplies ? "Stop reading aloud" : "Read aloud"}>
                    <Icon name="wave" size={18} />
                  </button>
                ) : null}
                {agentMode ? (
                  <button type="button" className="icon-btn sm" onClick={startNew} aria-label="New conversation" data-tip="New chat" disabled={!canUseAssistant}>
                    <Icon name="plus" size={18} />
                  </button>
                ) : null}
                {wide && agentMode ? (
                  <button type="button" className={cx("icon-btn sm", info && "on")} onClick={() => setInfo((v) => !v)} aria-pressed={info} aria-label="Toggle details" data-tip="Details">
                    <Icon name="info" size={18} />
                  </button>
                ) : null}
                {activeId ? (
                  <span className="agx-head-menu" data-conv-head-menu="" style={{ display: "contents" }}>
                    <Menu
                      icon="dotsV"
                      label="Conversation actions"
                      items={[
                        { label: "Rename", icon: "edit", run: () => { returnFocusRef.current = HEAD_MENU_SELECTOR; setRenaming({ id: activeId, title }); } },
                        { label: pinned ? "Unpin" : "Pin to top", icon: "pin", run: () => updateMutation.mutate({ id: activeId, pinned: !pinned }) },
                        { label: "Copy conversation", icon: "copy", run: copyChat },
                        "divider",
                        { label: "Delete", icon: "trash", tone: "danger", run: () => { returnFocusRef.current = HEAD_MENU_SELECTOR; setDeleting({ id: activeId, title }); } },
                      ]}
                    />
                  </span>
                ) : !agentMode && items.length ? (
                  <button type="button" className="icon-btn sm" onClick={() => setConfirmClear(true)} aria-label="Clear chat" data-tip="Clear chat">
                    <Icon name="trash" size={18} />
                  </button>
                ) : null}
              </div>
            </header>

            <div
              className="ms-body"
              ref={bodyRef}
              onScroll={(e) => {
                const el = e.currentTarget;
                stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
              }}
            >
              {contextDeal ? (
                <div className="agx-context"><Chip tone="accent" dot>Deal: {contextDeal.label}</Chip></div>
              ) : null}
              {statusChecking ? (
                <div className="ms-hello"><span className="ms-b ms-dots" aria-label="Loading"><i /><i /><i /></span><p>Starting the assistant…</p></div>
              ) : loadState === "loading" ? (
                <div className="ms-hello"><span className="ms-b ms-dots" aria-label="Loading"><i /><i /><i /></span><p>Opening conversation…</p></div>
              ) : loadState === "missing" ? (
                <Empty icon="chat" title="This conversation is not available" body="It may have been deleted." action={<button type="button" className="btn accent sm" onClick={startNew}>Start a new one</button>} />
              ) : loadState === "error" ? (
                <Empty icon="info" title="Could not open this conversation" body="Check your connection and try again." action={<button type="button" className="btn accent sm" onClick={() => { loadedRef.current = undefined; setReloadKey((k) => k + 1); }}>Try again</button>} />
              ) : empty ? hello : items.map(renderItem)}
              {busy && loadState === "idle" ? (
                <div className="ms-group typing">
                  <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" } as React.CSSProperties}>
                    <Icon name="sparkle" size={15} stroke={2} />
                  </span>
                  <div className="ms-b ms-dots" aria-label="Working on it…"><i /><i /><i /></div>
                </div>
              ) : null}
            </div>

            {full ? (
              <div className="agx-full">
                <span>This conversation is full.</span>
                <button type="button" className="btn accent sm" onClick={startNew}>Start a new conversation</button>
              </div>
            ) : null}
            <form
              className="ms-composer"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              {voice.canListen ? (
                <button type="button" className={cx("agx-mic", voice.listening && "on")} onClick={() => {
                  if (!voice.listening) voiceBaseRef.current = input.trim();
                  voice.toggleListen();
                }}
                  aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your request"} title={voice.listening ? "Stop listening" : "Speak"}>
                  <Icon name="mic" size={18} />
                </button>
              ) : null}
              <textarea
                ref={composerRef}
                className="pl-bare"
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                disabled={full || loadingChat || !canUseAssistant}
                maxLength={4000}
                placeholder={!canUseAssistant ? "You do not have access to the sales assistant." : voice.listening ? "Listening…" : agentMode ? "Ask or tell me what to do…" : "Ask: Why is this deal stuck?"}
                aria-label="Message the sales assistant"
              />
              <button type="submit" className="ms-send" disabled={!input.trim() || busy || full || loadingChat || !canUseAssistant} aria-label="Send">
                <Icon name="send" size={18} />
              </button>
            </form>
            <p className="agx-hint">Enter to send · Shift + Enter for a new line{agentMode ? " · Nothing changes in your CRM until you approve it" : ""}</p>
          </Card>
        ) : null}

        {withInfo ? (
          <Card className="ms-info agx-info" d={160}>
            <div className="ms-info-top rv" style={{ "--i": 0 } as React.CSSProperties}>
              <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)", width: 64, height: 64, borderRadius: 20 } as React.CSSProperties}>
                <Icon name="sparkle" size={28} stroke={2} />
              </span>
              <strong>Sales AI</strong>
              <small>{statusQuery.data?.canSendEmail ? "Can draft and send email from your mailbox" : "Works on your CRM records"}</small>
            </div>
            <div className="ms-info-acts rv" style={{ "--i": 1 } as React.CSSProperties}>
              <button type="button" className="btn soft sm" onClick={startNew} disabled={!canUseAssistant}>
                <Icon name="plus" size={15} /> New chat
              </button>
              <button type="button" className="btn soft sm" onClick={() => send("Give me my briefing for today", false)} disabled={busy || full || !canUseAssistant}>
                <Icon name="sparkle" size={15} /> Briefing
              </button>
            </div>
            {statusQuery.data ? (
              <dl className="ms-info-list rv" style={{ "--i": 2 } as React.CSSProperties}>
                <div>
                  <dt>Requests today</dt>
                  <dd>{statusQuery.data.usedToday.turns} of {statusQuery.data.limits.turns}</dd>
                </div>
                <div>
                  <dt>Emails sent by AI today</dt>
                  <dd>{statusQuery.data.usedToday.emails} of {statusQuery.data.limits.emails}</dd>
                </div>
              </dl>
            ) : null}
            <p className="ms-info-sec rv" style={{ "--i": 3 } as React.CSSProperties}>Today</p>
            <BriefingPanel aiReady={agentMode} onAsk={(prompt) => send(prompt, false)} />
            <p className="ms-info-sec">Try asking</p>
            <ul className="wtp-list agx-tries">
              {prompts.map((prompt) => (
                <li key={prompt}>
                  <button type="button" className="ms-pick" onClick={() => send(prompt, false)} disabled={busy || full || !canUseAssistant}>
                    <Icon name="sparkle" size={14} stroke={2} />
                    <span>{prompt}</span>
                  </button>
                </li>
              ))}
            </ul>
            {statusQuery.data && !statusQuery.data.leadFinder ? (
              <p className="agx-note">{LEAD_FINDER_OFF}</p>
            ) : null}
          </Card>
        ) : null}
      </div>

      {renaming ? (
        <RenameDialog
          initial={renaming.title}
          onClose={closeRenaming}
          onSave={(value) => {
            updateMutation.mutate({ id: renaming.id, title: value });
            closeRenaming();
          }}
        />
      ) : null}

      {confirmClear ? (
        <Modal
          open
          onClose={() => setConfirmClear(false)}
          icon="trash"
          title="Clear this chat?"
          sub="These questions and answers are not saved anywhere, so they cannot be brought back."
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={() => setConfirmClear(false)}>Cancel</button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  setItems([]);
                  setConfirmClear(false);
                }}
              >
                Clear chat
              </button>
            </>
          )}
        />
      ) : null}

      {deleting ? (
        <Modal
          open
          onClose={closeDeleting}
          icon="trash"
          title="Delete conversation"
          sub={`Delete “${deleting.title}”? This removes the chat from your history. Leads, tasks and emails it created stay in your CRM.`}
          footer={(
            <>
              <button type="button" className="btn ghost" onClick={closeDeleting}>Cancel</button>
              <button
                type="button"
                className="btn danger"
                onClick={() => {
                  deleteMutation.mutate(deleting.id);
                  // The row (or, for the open chat, the header menu) is about to go away:
                  // land on the conversation search instead of <body>.
                  returnFocusRef.current = ".ms-search input";
                  closeDeleting();
                }}
              >
                Delete
              </button>
            </>
          )}
        />
      ) : null}
    </TplPage>
  );
}

function RenameDialog({ initial, onClose, onSave }: { initial: string; onClose: () => void; onSave: (value: string) => void }) {
  const [value, setValue] = useState(initial);
  const clean = value.trim();
  const save = () => {
    if (clean && clean !== initial) onSave(clean.slice(0, 200));
    else onClose();
  };
  return (
    <Modal
      open
      onClose={onClose}
      icon="edit"
      title="Rename conversation"
      dirty={value.trim() !== initial}
      footer={(
        <>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn accent" onClick={save} disabled={!clean}>Save</button>
        </>
      )}
    >
      <input
        className="input"
        value={value}
        maxLength={200}
        autoFocus
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          }
        }}
        aria-label="Conversation name"
      />
    </Modal>
  );
}
