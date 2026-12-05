import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import { Card, CardHead, Chip } from "@/components/planora/tpl/ui";
import { cx } from "@/components/planora/tpl/format";
import { Icon, TplAlert, TplHead, TplPage } from "@/pages/workspace-tpl/parts";
import { askCopilot, type CopilotResponse } from "@/features/copilot";
import { agentApi, type AgentAction, type AgentTurn, type FinderSearch } from "@/features/ai-agent";
import { getProjects } from "@/features/projects/services/projects-service";
import { useToast } from "@/components/ui/use-toast";
import { useCanPerformAction } from "@/hooks/usePermissionAccess";
import { ActionCards } from "./agent/ActionCards";
import { FinderTable } from "./agent/FinderTable";
import { BriefingPanel } from "./agent/BriefingPanel";
import { useVoice } from "./agent/useVoice";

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
const READ_ONLY_WELCOME = "Ask me about leads, accounts, contacts, deals, proposals, invoices, payments, subscriptions, sales reps, or lead sources.";
const CONVERSATION_KEY = "zodo-ai-agent-conversation";

interface ChatItem {
  role: "user" | "assistant";
  text: string;
  actions?: AgentAction[];
  decided?: Record<string, boolean>;
  finder?: FinderSearch[];
  completed?: AgentTurn["completed"];
  discoveryResults?: CopilotResponse["discoveryResults"];
  error?: boolean;
}

interface AssistantRequest {
  message: string;
  deal?: { id: string; label: string } | null;
}

const errorText = (error: any) => error?.response?.data?.message || error?.response?.data?.error?.message || error?.message || "";

export default function AISalesAssistantPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [input, setInput] = useState("");
  const [contextDeal, setContextDeal] = useState<{ id: string; label: string } | null>(null);
  const [contextError, setContextError] = useState("");
  const handledContextRef = useRef("");
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const { toast } = useToast();
  const canUseAssistant = useCanPerformAction("sales_assistant", "view");
  const statusQuery = useQuery({ queryKey: ["ai-agent", "status"], queryFn: agentApi.status, staleTime: 5 * 60_000, retry: 1 });
  const agentMode = Boolean(statusQuery.data?.configured);
  const [conversationId, setConversationId] = useState<string | undefined>(() => sessionStorage.getItem(CONVERSATION_KEY) || undefined);
  const [messages, setMessages] = useState<ChatItem[]>([]);
  const voice = useVoice((text, final) => {
    setInput(text);
    if (final) composerRef.current?.focus();
  });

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

  const rememberConversation = (id?: string) => {
    setConversationId(id);
    if (id) sessionStorage.setItem(CONVERSATION_KEY, id);
    else sessionStorage.removeItem(CONVERSATION_KEY);
  };

  const appendTurn = (turn: AgentTurn) => {
    rememberConversation(turn.conversationId);
    setMessages((items) => [...items, {
      role: "assistant",
      text: turn.reply,
      actions: turn.actions.length ? turn.actions : undefined,
      finder: turn.finder.length ? turn.finder : undefined,
      completed: turn.completed.length ? turn.completed : undefined,
    }]);
    voice.speak(turn.reply);
  };

  const askMutation = useMutation({
    mutationFn: async ({ message, deal }: AssistantRequest) => {
      if (agentMode) {
        const page = deal ? `/projects (deal: ${deal.label}, id ${deal.id})` : "/ai/sales-assistant";
        try {
          return { turn: await agentApi.chat({ conversationId, message, page }) };
        } catch (error: any) {
          // An expired conversation: start a fresh one once.
          if (conversationId && error?.response?.status === 400 && /expired|full/i.test(errorText(error))) {
            rememberConversation(undefined);
            return { turn: await agentApi.chat({ message, page }) };
          }
          throw error;
        }
      }
      return { legacy: await askCopilot(message, { module: deal ? "projects" : "general", entityId: deal?.id, page: "/ai/sales-assistant" }) };
    },
    onSuccess: (data) => {
      if (data.turn) appendTurn(data.turn);
      else if (data.legacy) setMessages((items) => [...items, { role: "assistant", text: data.legacy!.answer, discoveryResults: data.legacy!.discoveryResults }]);
      setInput("");
    },
    onError: (error: any) => {
      const reason = errorText(error);
      setMessages((items) => [...items, { role: "assistant", error: true, text: `Sorry, I could not do that right now${reason ? ` (${reason})` : ""}.` }]);
    },
  });

  const decideMutation = useMutation({
    mutationFn: (vars: { index: number; decisions: Array<{ id: string; approve: boolean }> }) =>
      agentApi.decide({ conversationId: conversationId!, decisions: vars.decisions, page: "/ai/sales-assistant" }),
    onMutate: ({ index, decisions }) => {
      setMessages((items) => items.map((m, i) => i === index ? { ...m, decided: Object.fromEntries(decisions.map((d) => [d.id, d.approve])) } : m));
    },
    onSuccess: (turn) => appendTurn(turn),
    onError: (error: any, { index }) => {
      setMessages((items) => [...items.map((m, i) => i === index ? { ...m, decided: undefined } : m),
        { role: "assistant", error: true, text: `That did not go through${errorText(error) ? ` (${errorText(error)})` : ""}. You can try again.` }]);
    },
  });

  const busy = askMutation.isPending || decideMutation.isPending;

  const send = (message = input, includeDealContext = true) => {
    if (!message.trim() || busy) return;
    setMessages((items) => [...items, { role: "user", text: message }]);
    askMutation.mutate({ message, deal: includeDealContext ? contextDeal : null });
  };

  useEffect(() => {
    if (!requestedDealId || handledContextRef.current === requestedDealId || dealsQuery.isLoading) return;
    handledContextRef.current = requestedDealId;
    const deal = dealOptions.find((option) => option.id === requestedDealId);
    if (deal) {
      setContextDeal(deal);
      setContextError("");
      setInput((current) => current || `Review ${deal.label} and recommend the next best sales action.`);
      return;
    }

    setContextDeal(null);
    setContextError("The linked deal was not found or is not available to your account.");
    const next = new URLSearchParams(searchParams);
    ["dealId", "targetType", "targetId"].forEach((key) => next.delete(key));
    setSearchParams(next, { replace: true });
  }, [dealOptions, dealsQuery.isLoading, requestedDealId, searchParams, setSearchParams]);

  const startNew = useCallback(() => {
    if (conversationId) void agentApi.discard(conversationId).catch(() => undefined);
    rememberConversation(undefined);
    askMutation.reset();
    decideMutation.reset();
    setMessages([]);
    setInput("");
    composerRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId]);

  /* The top bar's "New Conversation" action: clear the thread and put the cursor in the composer. */
  useEffect(() => {
    const onNew = () => {
      if (!canUseAssistant) {
        toast({ title: "Access denied", description: "You do not have permission to use the AI sales assistant.", variant: "destructive" });
        return;
      }
      if (busy) {
        toast({ title: "Still working", description: "Wait for the current answer to finish, then start a new conversation." });
        return;
      }
      startNew();
    };
    window.addEventListener("zodo:sales-assistant-new", onNew);
    return () => window.removeEventListener("zodo:sales-assistant-new", onNew);
  }, [busy, canUseAssistant, startNew, toast]);

  const bodyRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = bodyRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages.length, busy]);

  const welcome = agentMode ? AGENT_WELCOME : READ_ONLY_WELCOME;
  const prompts = agentMode ? AGENT_PROMPTS : READ_ONLY_PROMPTS;
  const shown: ChatItem[] = [{ role: "assistant", text: welcome }, ...messages];

  return (
    <TplPage rootClass="ms-page wtp-ai-chat">
      <TplHead page="/ai/sales-assistant" />
      {contextError ? <TplAlert>{contextError}</TplAlert> : null}
      <div className="ms">
        <Card className="ms-list wtp-ai-prompts" d={0}>
          <CardHead title={agentMode ? "Your sales agent" : "Ask about your pipeline"} sub={agentMode ? "It acts on your live CRM. Changes and emails need your OK." : "Answers come from your live CRM records."} />
          {agentMode ? <BriefingPanel aiReady={agentMode} onAsk={(prompt) => send(prompt, false)} /> : null}
          {contextDeal ? (
            <div className="wtp-row" style={{ marginBottom: 12 }}>
              <Chip tone="accent" dot>Deal: {contextDeal.label}</Chip>
            </div>
          ) : null}
          <ul className="wtp-list">
            {prompts.map((prompt, i) => (
              <li key={prompt} className="rv" style={{ "--i": i + 1 } as React.CSSProperties}>
                <button type="button" className="ms-pick" onClick={() => send(prompt, false)} disabled={busy}>
                  <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" } as React.CSSProperties}>
                    <Icon name="sparkle" size={16} stroke={2} />
                  </span>
                  <span>
                    <strong>{prompt}</strong>
                  </span>
                  <Icon name="arrowRight" size={15} />
                </button>
              </li>
            ))}
          </ul>
          {agentMode && statusQuery.data && !statusQuery.data.leadFinder ? (
            <p className="agx-sub muted agx-note">Finding new businesses uses the Google Places key from address search (GOOGLE_PLACES_API_KEY), which is not set on the server.</p>
          ) : null}
        </Card>

        <Card className="ms-chat" d={80}>
          <header className="ms-head">
            <span className="ct-kpi-ic" style={{ "--kc": "var(--accent)", width: 44, height: 44 } as React.CSSProperties}>
              <Icon name="sparkle" size={20} stroke={2} />
            </span>
            <div className="ms-head-txt">
              <strong>Sales AI</strong>
              <small className={cx(busy && "typing", "on")}>
                {busy ? "working…" : agentMode ? "Can act on your CRM · asks before changing anything" : "Leads, deals, invoices, reps and more"}
              </small>
            </div>
            <div className="agx-head-tools">
              {voice.canSpeak ? (
                <button type="button" className={cx("agx-icon-btn", voice.speakReplies && "on")} onClick={voice.toggleSpeak}
                  aria-pressed={voice.speakReplies} title={voice.speakReplies ? "Stop reading replies aloud" : "Read replies aloud"}>
                  <Icon name="wave" size={16} />
                </button>
              ) : null}
              {messages.length ? (
                <button type="button" className="agx-icon-btn" onClick={startNew} disabled={busy} title="New conversation">
                  <Icon name="refresh" size={16} />
                </button>
              ) : null}
            </div>
          </header>

          <div className="ms-body" ref={bodyRef}>
            {shown.map((message, index) => {
              const realIndex = index - 1;
              const wide = Boolean(message.discoveryResults?.length || message.finder?.length || message.actions?.length);
              return (
                <div key={index} className={cx("ms-group", message.role === "user" && "mine")} style={{ "--i": Math.min(index, 8) } as React.CSSProperties}>
                  {message.role === "user" ? null : (
                    <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" } as React.CSSProperties}>
                      <Icon name="sparkle" size={15} stroke={2} />
                    </span>
                  )}
                  <div className="ms-bubbles">
                    <div className="ms-bwrap">
                      <div className={cx("ms-b", wide && "wtp-ai-wide", message.error && "agx-error")}>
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
                          message.role === "assistant" ? (
                            <div className="wtp-prose wtp-ai-text agx-md"><ReactMarkdown>{message.text}</ReactMarkdown></div>
                          ) : (
                            <span className="wtp-prose wtp-ai-text">{message.text}</span>
                          )
                        ) : null}
                        {message.finder?.map((search) => (
                          <FinderTable key={search.id} search={search} onImported={(text) => toast({ title: "Leads imported", description: text })} />
                        ))}
                        {message.actions?.length ? (
                          <ActionCards
                            actions={message.actions}
                            decided={message.decided}
                            busy={busy}
                            onDecide={(decisions) => decideMutation.mutate({ index: realIndex, decisions })}
                          />
                        ) : null}
                      </div>
                    </div>
                    <time>{message.role === "assistant" ? "Sales AI" : "You"}</time>
                  </div>
                </div>
              );
            })}
            {busy ? (
              <div className="ms-group typing">
                <span className="ct-kpi-ic wtp-ai-ic" style={{ "--kc": "var(--accent)" } as React.CSSProperties}>
                  <Icon name="sparkle" size={15} stroke={2} />
                </span>
                <div className="ms-b ms-dots" aria-label="Working on it...">
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            ) : null}
          </div>

          <form
            className="ms-composer"
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
          >
            {voice.canListen ? (
              <button type="button" className={cx("agx-mic", voice.listening && "on")} onClick={voice.toggleListen}
                aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak your request"} title={voice.listening ? "Stop listening" : "Speak"}>
                <Icon name="mic" size={18} />
              </button>
            ) : null}
            <textarea
              ref={composerRef}
              rows={Math.min(4, Math.max(1, input.split("\n").length))}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder={voice.listening ? "Listening…" : agentMode ? "Ask or tell me what to do…" : "Ask: Why is this deal stuck?"}
              aria-label="Ask the sales assistant"
            />
            <button type="submit" className="ms-send" disabled={!input.trim() || busy} aria-label="Send">
              <Icon name="send" size={18} />
            </button>
          </form>
        </Card>
      </div>
    </TplPage>
  );
}
